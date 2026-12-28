-- Claude and the Supplier price lines window (connector write access, supplier-code brands such as LAS MOBILI and INTERSTUHL).
--
-- What this adds:
--  * public.mcp_save_price_line_mappings: saves several price line links (mappings) of ONE product in ONE call, through the same
--    database writer the Supplier price lines window uses (supplier_price_review_write 'bindings'), after a preview in chat and
--    the person's yes there. Same roles as the window: current_user_can_approve_brand_prices(). Logged in mcp_change_log with
--    the mappings as they were before.
--  * public.mcp_undo_price_line_mappings: puts those mappings back as they were (a new link is switched off with
--    confirmed = false, an overwritten one gets its old rows back). Nothing is deleted. Only if nobody changed them since.
--  * public.mcp_mark_template_price_checked: records "Mark prices as checked" through the same writer ('template_check_set');
--    the app checks every line first with the same rules as the window. Logged.
--  * public.mcp_undo_template_price_check: switches that one sign-off off (new column undone_at). Nothing is deleted.
--  * supplier_template_checks_latest skips switched-off sign-offs.
--  * The connector lock lets connector tokens call these four functions as well.
-- No product price, quotation or total is written by any of these functions.
-- Undo of this migration: see the end of the file.

alter table public.supplier_template_checks add column if not exists undone_at timestamptz;
alter table public.supplier_template_checks add column if not exists undone_by uuid references public.profiles(id);

alter table public.mcp_change_log drop constraint if exists mcp_change_log_action_check;
alter table public.mcp_change_log add constraint mcp_change_log_action_check
  check (action in ('brand_price_check_apply', 'material_group_link', 'quotation_edit', 'price_line_mappings', 'template_price_check'));

-- Same function as today, with one added condition: a switched-off sign-off no longer counts.
create or replace function public.supplier_template_checks_latest(p_brand_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.current_user_can_review_brand_prices() then raise insufficient_privilege; end if;
  if p_brand_ids is null or cardinality(p_brand_ids) not between 1 and 50 then raise exception 'Choose between 1 and 50 brands'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('template_id', x.template_id, 'source_id', x.source_id, 'definition_id', x.definition_id,
      'pricing_version', x.pricing_version::text, 'line_count', x.line_count, 'checked_at', x.checked_at, 'checked_by_name', x.checked_by_name) order by x.source_id, x.template_id)
    from (select distinct on (c.source_id, c.template_id) c.source_id, c.template_id, c.definition_id, c.pricing_version, c.line_count, c.checked_at, (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = c.checked_by) as checked_by_name
          from public.supplier_template_checks c join public.supplier_source_definitions d on d.id = c.definition_id
          where d.brand_id = any(p_brand_ids) and c.undone_at is null
          order by c.source_id, c.template_id, c.checked_at desc, c.id desc) x), '[]'::jsonb);
end $$;

create or replace function public.mcp_save_price_line_mappings(p_template_id uuid, p_source_id uuid, p_bindings jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t_brand uuid; before_rows jsonb; after_rows jsonb; log_id uuid; n int;
begin
  if auth.uid() is null or not public.current_user_can_approve_brand_prices() then
    raise exception 'Brand price approver permission required.' using errcode = '42501'; end if;
  select brand_id into t_brand from public.product_templates where id = p_template_id and is_active;
  if t_brand is null then raise exception 'This product is unavailable.'; end if;
  if jsonb_typeof(p_bindings) is distinct from 'array' or jsonb_array_length(p_bindings) not between 1 and 200 then
    raise exception 'Send 1 to 200 links.' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_bindings) r where (r->>'brand_id')::uuid is distinct from t_brand) then
    raise exception 'Every link must belong to this product''s brand.' using errcode = '22023'; end if;
  if (select count(distinct jsonb_build_array(r->>'code', r->>'price_field', r->>'source_dimension')) from jsonb_array_elements(p_bindings) r) <> jsonb_array_length(p_bindings) then
    raise exception 'The same supplier line is sent twice.' using errcode = '22023'; end if;

  -- The mappings these identities had before (an existing one is overwritten by the writer), locked until the end.
  select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) into before_rows from (
    select b.* from public.supplier_price_bindings b
    where b.brand_id = t_brand and exists (select 1 from jsonb_array_elements(p_bindings) r
      where b.code = r->>'code' and b.price_field = r->>'price_field' and b.source_dimension = r->>'source_dimension')
    for update) b;

  -- The window's own writer: same checks (role, baseline, price field, verify_target) and the same rows.
  perform public.supplier_price_review_write('bindings', jsonb_build_object('bindings', p_bindings));
  -- A mapping that was switched off by an earlier undo counts again.
  update public.supplier_price_bindings b set confirmed = true, confirmed_by = auth.uid(), updated_at = now()
   where b.brand_id = t_brand and not b.confirmed and exists (select 1 from jsonb_array_elements(p_bindings) r
     where b.code = r->>'code' and b.price_field = r->>'price_field' and b.source_dimension = r->>'source_dimension');

  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'code', b.code, 'price_field', b.price_field, 'source_dimension', b.source_dimension, 'updated_at', b.updated_at)), '[]'::jsonb), count(*)
    into after_rows, n
    from public.supplier_price_bindings b
   where b.brand_id = t_brand and exists (select 1 from jsonb_array_elements(p_bindings) r
     where b.code = r->>'code' and b.price_field = r->>'price_field' and b.source_dimension = r->>'source_dimension');

  insert into public.mcp_change_log (user_id, action, template_id, before_state, changes)
  values (auth.uid(), 'price_line_mappings', p_template_id, jsonb_build_object('source_id', p_source_id, 'bindings', before_rows), after_rows)
  returning id into log_id;
  return jsonb_build_object('change_id', log_id, 'saved', n);
end $$;
revoke all on function public.mcp_save_price_line_mappings(uuid, uuid, jsonb) from public, anon;
grant execute on function public.mcp_save_price_line_mappings(uuid, uuid, jsonb) to authenticated;

create or replace function public.mcp_undo_price_line_mappings(p_change_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.mcp_change_log; item jsonb; old jsonb; cur public.supplier_price_bindings; n int := 0;
begin
  if auth.uid() is null or not public.current_user_can_approve_brand_prices() then
    raise exception 'Brand price approver permission required.' using errcode = '42501'; end if;
  select * into l from public.mcp_change_log where id = p_change_id and action = 'price_line_mappings' for update;
  if l.id is null or (l.user_id <> auth.uid() and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'system_owner')) then
    raise exception 'Change not found.'; end if;
  if l.undone_at is not null then raise exception 'This change was already undone.'; end if;
  -- First check all of them, so nothing is half undone.
  for item in select value from jsonb_array_elements(l.changes) loop
    select * into cur from public.supplier_price_bindings where id = (item->>'id')::uuid for update;
    if cur.id is null or cur.updated_at is distinct from (item->>'updated_at')::timestamptz then
      raise exception 'A link was changed after Claude saved it, so this can''t be undone automatically. Change it in the Supplier price lines window.'; end if;
  end loop;
  for item in select value from jsonb_array_elements(l.changes) loop
    select value into old from jsonb_array_elements(l.before_state->'bindings') where value->>'id' = item->>'id';
    if old is null then
      update public.supplier_price_bindings set confirmed = false, updated_at = now() where id = (item->>'id')::uuid;
    else
      update public.supplier_price_bindings
         set kind = old->>'kind', target_keys = array(select jsonb_array_elements_text(old->'target_keys')), baseline_snapshot = old->'baseline_snapshot',
             confirmed = (old->>'confirmed')::boolean, confirmed_by = (old->>'confirmed_by')::uuid, updated_at = now()
       where id = (item->>'id')::uuid;
    end if;
    old := null; n := n + 1;
  end loop;
  update public.mcp_change_log set undone_at = now(), undone_by = auth.uid() where id = l.id;
  return jsonb_build_object('change_id', l.id, 'links_put_back', n);
end $$;
revoke all on function public.mcp_undo_price_line_mappings(uuid) from public, anon;
grant execute on function public.mcp_undo_price_line_mappings(uuid) to authenticated;

create or replace function public.mcp_mark_template_price_checked(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; log_id uuid;
begin
  if auth.uid() is null or not public.current_user_can_approve_brand_prices() then
    raise exception 'Brand price approver permission required.' using errcode = '42501'; end if;
  -- The window's own writer: checks the role, the product's pricing version, the coverage and the imported version.
  r := public.supplier_price_review_write('template_check_set', p_payload);
  insert into public.mcp_change_log (user_id, action, template_id, before_state, changes)
  values (auth.uid(), 'template_price_check', (p_payload->>'template_id')::uuid, '{}'::jsonb,
    jsonb_build_array(jsonb_build_object('check_id', r->>'id', 'source_id', p_payload->>'source_id', 'definition_id', p_payload->>'definition_id', 'line_count', (p_payload->>'line_count')::int)))
  returning id into log_id;
  return jsonb_build_object('change_id', log_id, 'check_id', r->>'id');
end $$;
revoke all on function public.mcp_mark_template_price_checked(jsonb) from public, anon;
grant execute on function public.mcp_mark_template_price_checked(jsonb) to authenticated;

create or replace function public.mcp_undo_template_price_check(p_change_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.mcp_change_log; c public.supplier_template_checks;
begin
  if auth.uid() is null or not public.current_user_can_approve_brand_prices() then
    raise exception 'Brand price approver permission required.' using errcode = '42501'; end if;
  select * into l from public.mcp_change_log where id = p_change_id and action = 'template_price_check' for update;
  if l.id is null or (l.user_id <> auth.uid() and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'system_owner')) then
    raise exception 'Change not found.'; end if;
  if l.undone_at is not null then raise exception 'This change was already undone.'; end if;
  select * into c from public.supplier_template_checks where id = (l.changes->0->>'check_id')::uuid for update;
  if c.id is null then raise exception 'This sign-off is no longer there.'; end if;
  update public.supplier_template_checks set undone_at = now(), undone_by = auth.uid() where id = c.id and undone_at is null;
  insert into public.audit_activity_log(entity_type, entity_id, parent_entity_type, parent_entity_id, action, title, description, metadata, created_by)
    values ('supplier_template_check', c.template_id, 'supplier_source_definition', c.definition_id, 'supplier_template_check_undone',
      'Price check sign-off undone', 'A price check made through Claude was undone', jsonb_build_object('check_id', c.id, 'source_id', c.source_id, 'change_id', l.id), auth.uid());
  update public.mcp_change_log set undone_at = now(), undone_by = auth.uid() where id = l.id;
  return jsonb_build_object('change_id', l.id, 'check_id', c.id);
end $$;
revoke all on function public.mcp_undo_template_price_check(uuid) from public, anon;
grant execute on function public.mcp_undo_template_price_check(uuid) to authenticated;

-- Connector lock: also allow these four functions (the list below is today's live list plus the four).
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
             'rpc/mcp_apply_quotation_edit', 'rpc/mcp_undo_quotation_edit',
             'rpc/mcp_save_price_line_mappings', 'rpc/mcp_undo_price_line_mappings',
             'rpc/mcp_mark_template_price_checked', 'rpc/mcp_undo_template_price_check') then
    return;
  end if;

  perform pg_catalog.set_config('transaction_read_only', 'on', true);
end
$$;

-- Undo of this migration (run only if nothing uses it yet):
--   restore mcp_guard.check_request without the four names; drop the four functions;
--   restore supplier_template_checks_latest without "and c.undone_at is null";
--   the two new columns and the wider action list can stay (unused), or be dropped once no row uses them.
