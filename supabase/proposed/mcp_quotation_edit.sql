-- MCP quotation edits (Phase 3). Claude edits a quotation only through these two functions, after a preview and the person's yes.
-- Same permission as the app (current_user_can_manage_records or sales coordinator). Blocked once client confirmed,
-- on hold, cancelled, archived, completed, or locked by a Project / applied variation. Never deletes: a removed line is
-- switched off (is_active = false). Every edit is logged in mcp_change_log and can be undone while nobody saved after it.

-- 1. Change log: quotation edits have no product template.
alter table public.mcp_change_log alter column template_id drop not null;
alter table public.mcp_change_log add column if not exists quotation_id uuid references public.quotations(id);
alter table public.mcp_change_log drop constraint if exists mcp_change_log_action_check;
alter table public.mcp_change_log add constraint mcp_change_log_action_check
  check (action in ('brand_price_check_apply', 'material_group_link', 'quotation_edit'));

-- 2. Columns Claude may set on a line. Anything else is ignored.
create or replace function public.mcp_quotation_line_columns()
returns text[] language sql immutable set search_path = '' as $$
  select array['section_id','sort_order','parent_item_id','item_type','source_template_id','source_component_data',
    'item_code_snapshot','item_name_snapshot','brand_name_snapshot','category_name_snapshot',
    'specified_image_url_snapshot','proposed_image_url_snapshot','specification_snapshot','finish_selections_snapshot',
    'selected_options_snapshot','internal_components_snapshot','model_snapshot','finish_snapshot','size_snapshot',
    'qty','unit_label','unit_price','discount_type','discount_value','net_price','net_total','currency',
    'internal_cost','margin_type','margin_value','is_optional','include_in_total','is_rate_only','line_style','notes']
$$;

create or replace function public.mcp_can_edit_quotation(p_quotation_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare q public.quotations;
begin
  if not (coalesce(public.current_user_can_manage_records(), false) or coalesce(public.current_user_is_sales_coordinator(), false)) then
    return 'You do not have permission to edit quotations.'; end if;
  select * into q from public.quotations where id = p_quotation_id;
  if q.id is null then return 'Quotation not found.'; end if;
  if q.status in ('client_confirmed','on_hold','cancelled','archived','completed') then
    return 'This quotation is ' || replace(q.status, '_', ' ') || '. Make a revision to change it.'; end if;
  if coalesce(q.layout_settings, '{}'::jsonb) ? 'projectFile' or coalesce(q.layout_settings, '{}'::jsonb) ? 'variationApplied' then
    return 'This quotation is locked by its Project. Create a revision or a variation to change it.'; end if;
  return null;
end $$;

-- 3. Apply. p_changes is a list of {op, ...}:
--   {op:'update_line', line_id, fields:{...}}   {op:'remove_line', line_id}   {op:'restore_line', line_id}
--   {op:'move_line', line_id, section_id, sort_order}   {op:'rename_section', section_id, title}
--   {op:'add_line', key, fields:{section_id, ...}}
-- p_totals = {subtotal, discount_total, vat_amount, grand_total}, worked out by the app's own totals code.
create or replace function public.mcp_apply_quotation_edit(p_quotation_id uuid, p_base_version uuid, p_changes jsonb, p_totals jsonb, p_summary text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q public.quotations; blocked text; c jsonb; f jsonb; cols text; line public.quotation_items; sec public.quotation_sections;
  before_lines jsonb := '[]'::jsonb; before_sections jsonb := '[]'::jsonb; added jsonb := '[]'::jsonb; new_id uuid; log_id uuid;
  old_totals jsonb; allowed text[] := public.mcp_quotation_line_columns();
begin
  blocked := public.mcp_can_edit_quotation(p_quotation_id);
  if blocked is not null then raise exception '%', blocked using errcode = '42501'; end if;
  select * into q from public.quotations where id = p_quotation_id for update;
  if q.workspace_version <> p_base_version then
    raise exception 'The quotation was saved after the preview. Read it again and make a new preview.' using errcode = '40001'; end if;
  old_totals := jsonb_build_object('subtotal', q.subtotal, 'discount_total', q.discount_total, 'vat_amount', q.vat_amount, 'grand_total', q.grand_total);
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 or jsonb_array_length(p_changes) > 200 then
    raise exception 'Give 1 to 200 changes.' using errcode = '22023'; end if;

  for c in select value from jsonb_array_elements(p_changes) loop
    if c->>'op' in ('update_line','remove_line','restore_line','move_line') then
      select * into line from public.quotation_items where id = (c->>'line_id')::uuid and quotation_id = p_quotation_id for update;
      if line.id is null then raise exception 'Line % is not in this quotation.', c->>'line_id' using errcode = '22023'; end if;
      if not before_lines @> jsonb_build_array(jsonb_build_object('id', line.id)) then
        before_lines := before_lines || jsonb_build_array(to_jsonb(line)); end if;
    end if;

    if c->>'op' = 'update_line' then
      select jsonb_object_agg(key, value) into f from jsonb_each(c->'fields') where key = any(allowed) and key not in ('section_id','sort_order');
      if f is null then continue; end if;
      select string_agg(quote_ident(k), ',') into cols from jsonb_object_keys(f) k;
      execute format('update public.quotation_items set (%s) = (select %s from jsonb_populate_record(null::public.quotation_items, $1)) where id = $2', cols, cols)
        using f, line.id;
    elsif c->>'op' = 'remove_line' then
      -- Its accessory rows go with it; keep their old state for undo.
      select before_lines || coalesce(jsonb_agg(to_jsonb(child)), '[]'::jsonb) into before_lines
        from public.quotation_items child where child.parent_item_id = line.id and child.is_active
          and not before_lines @> jsonb_build_array(jsonb_build_object('id', child.id));
      update public.quotation_items set is_active = false where id = line.id or (parent_item_id = line.id and is_active);
    elsif c->>'op' = 'restore_line' then
      update public.quotation_items set is_active = true where id = line.id;
    elsif c->>'op' = 'move_line' then
      if not exists (select 1 from public.quotation_sections where id = (c->>'section_id')::uuid and quotation_id = p_quotation_id and is_active) then
        raise exception 'Section % is not in this quotation.', c->>'section_id' using errcode = '22023'; end if;
      update public.quotation_items set section_id = (c->>'section_id')::uuid, sort_order = coalesce((c->>'sort_order')::int, sort_order) where id = line.id;
    elsif c->>'op' = 'rename_section' then
      select * into sec from public.quotation_sections where id = (c->>'section_id')::uuid and quotation_id = p_quotation_id and is_active for update;
      if sec.id is null then raise exception 'Section % is not in this quotation.', c->>'section_id' using errcode = '22023'; end if;
      if coalesce(trim(c->>'title'), '') = '' then raise exception 'A section title is required.' using errcode = '22023'; end if;
      if not before_sections @> jsonb_build_array(jsonb_build_object('id', sec.id)) then
        before_sections := before_sections || jsonb_build_array(jsonb_build_object('id', sec.id, 'section_title', sec.section_title)); end if;
      update public.quotation_sections set section_title = left(trim(c->>'title'), 300) where id = sec.id;
    elsif c->>'op' = 'add_line' then
      select jsonb_object_agg(key, value) into f from jsonb_each(c->'fields') where key = any(allowed);
      if f is null or not exists (select 1 from public.quotation_sections where id = (f->>'section_id')::uuid and quotation_id = p_quotation_id and is_active) then
        raise exception 'A new line needs a section of this quotation.' using errcode = '22023'; end if;
      select string_agg(quote_ident(k), ',') into cols from jsonb_object_keys(f) k;
      execute format('insert into public.quotation_items (quotation_id, is_active, %s) select $1, true, %s from jsonb_populate_record(null::public.quotation_items, $2) returning id', cols, cols)
        into new_id using p_quotation_id, f;
      added := added || jsonb_build_array(jsonb_build_object('key', c->>'key', 'line_id', new_id));
    else
      raise exception 'Unknown change %.', c->>'op' using errcode = '22023';
    end if;
  end loop;

  update public.quotations set
    subtotal = (p_totals->>'subtotal')::numeric, discount_total = (p_totals->>'discount_total')::numeric,
    vat_amount = (p_totals->>'vat_amount')::numeric, grand_total = (p_totals->>'grand_total')::numeric
  where id = p_quotation_id;
  select * into q from public.quotations where id = p_quotation_id;

  insert into public.mcp_change_log (user_id, action, quotation_id, before_state, changes)
  values (auth.uid(), 'quotation_edit', p_quotation_id,
    jsonb_build_object('lines', before_lines, 'sections', before_sections, 'version', p_base_version,
      'totals', old_totals),
    jsonb_build_object('changes', p_changes, 'added', added, 'version_after', q.workspace_version, 'summary', left(p_summary, 500)))
  returning id into log_id;
  insert into public.audit_activity_log(entity_type, entity_id, action, title, description, created_by)
  values ('quotation', p_quotation_id, 'quotation_claude_edit', 'Quotation edited by Claude', left(coalesce(p_summary, q.quotation_no), 500), auth.uid());

  return jsonb_build_object('change_id', log_id, 'version', q.workspace_version, 'added', added);
end $$;

-- 4. Undo: only while nobody saved the quotation after Claude's edit.
create or replace function public.mcp_undo_quotation_edit(p_change_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.mcp_change_log; q public.quotations; blocked text; r jsonb; cols text; f jsonb;
  allowed text[] := public.mcp_quotation_line_columns();
begin
  select * into l from public.mcp_change_log where id = p_change_id and action = 'quotation_edit' for update;
  if l.id is null or (l.user_id <> auth.uid() and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'system_owner')) then
    raise exception 'Change not found.'; end if;
  if l.undone_at is not null then raise exception 'This change was already undone.'; end if;
  blocked := public.mcp_can_edit_quotation(l.quotation_id);
  if blocked is not null then raise exception '%', blocked using errcode = '42501'; end if;
  select * into q from public.quotations where id = l.quotation_id for update;
  if q.workspace_version::text <> l.changes->>'version_after' then
    raise exception 'The quotation was saved after Claude''s edit, so it can''t be undone automatically. Change it in the builder.'; end if;

  update public.quotation_items set is_active = false
    where id in (select (value->>'line_id')::uuid from jsonb_array_elements(l.changes->'added'));
  for r in select value from jsonb_array_elements(l.before_state->'lines') loop
    select jsonb_object_agg(key, value) into f from jsonb_each(r) where key = any(allowed) or key = 'is_active';
    select string_agg(quote_ident(k), ',') into cols from jsonb_object_keys(f) k;
    execute format('update public.quotation_items set (%s) = (select %s from jsonb_populate_record(null::public.quotation_items, $1)) where id = $2', cols, cols)
      using f, (r->>'id')::uuid;
  end loop;
  for r in select value from jsonb_array_elements(l.before_state->'sections') loop
    update public.quotation_sections set section_title = r->>'section_title' where id = (r->>'id')::uuid;
  end loop;
  update public.quotations set
    subtotal = (l.before_state->'totals'->>'subtotal')::numeric, discount_total = (l.before_state->'totals'->>'discount_total')::numeric,
    vat_amount = (l.before_state->'totals'->>'vat_amount')::numeric, grand_total = (l.before_state->'totals'->>'grand_total')::numeric
  where id = l.quotation_id;
  update public.mcp_change_log set undone_at = now(), undone_by = auth.uid() where id = l.id;
  return jsonb_build_object('change_id', l.id, 'quotation_id', l.quotation_id);
end $$;

revoke all on function public.mcp_quotation_line_columns(), public.mcp_can_edit_quotation(uuid),
  public.mcp_apply_quotation_edit(uuid, uuid, jsonb, jsonb, text), public.mcp_undo_quotation_edit(uuid) from public, anon;
grant execute on function public.mcp_can_edit_quotation(uuid), public.mcp_apply_quotation_edit(uuid, uuid, jsonb, jsonb, text),
  public.mcp_undo_quotation_edit(uuid) to authenticated;

-- 5. Connector lock: also allow the two new functions.
create or replace function mcp_guard.check_request()
returns void language plpgsql set search_path = '' as $$
begin
  if not mcp_guard.is_connector_token() then
    return;
  end if;

  if pg_catalog.current_setting('request.method', true) = 'POST'
     and pg_catalog.ltrim(coalesce(pg_catalog.current_setting('request.path', true), ''), '/')
         in ('rpc/mcp_save_draft', 'rpc/mcp_set_draft_status', 'rpc/mcp_apply_brand_price_check_product',
             'rpc/mcp_undo_price_change', 'rpc/mcp_finish_brand_price_check',
             'rpc/mcp_link_material_group', 'rpc/mcp_undo_material_link',
             'rpc/mcp_apply_quotation_edit', 'rpc/mcp_undo_quotation_edit') then
    return;
  end if;

  perform pg_catalog.set_config('transaction_read_only', 'on', true);
end
$$;
grant execute on function mcp_guard.check_request() to anon, authenticated, service_role, authenticator;

-- UNDO (run only if this is removed): put the guard back to the seven functions of mcp_materials.sql, then
--   drop function public.mcp_apply_quotation_edit(uuid, uuid, jsonb, jsonb, text), public.mcp_undo_quotation_edit(uuid),
--     public.mcp_can_edit_quotation(uuid), public.mcp_quotation_line_columns();
--   (leave the change log column and constraint; they are harmless.)
