-- Claude's finishing steps in the Product Library through the connector, after a preview in chat and the person's yes there.
-- Same people as Product Setup (mcp_can_link_products: manage records roles + sales coordinator).
--
-- What this adds:
--  * public.mcp_set_template_lifecycle: moves up to 50 products to Active, Archive or Discontinued, exactly as the
--    template list's Restore / Move to Archive / Mark discontinued do (is_active + lifecycle_status). Never deletes.
--    Refused for a product saved since the preview (updated_at). Activity log per product and mcp_change_log
--    (action 'template_lifecycle') with the old status.
--  * public.mcp_undo_template_lifecycle: puts the old status back, only for products nobody saved since.
--  * public.mcp_set_material_swatches: replaces the swatch picture of up to 50 materials of ONE group, from the
--    swatches uploaded to the caller's own pending material draft for that group (copied by the app to
--    product-images brand-materials/<brand>/<group>/claude-<draft id>-...). The old picture file is kept. Refused for a
--    material changed since the preview. When the draft holds no new materials it is marked applied. Logged
--    (action 'material_swatch_replace').
--  * public.mcp_undo_material_swatches: puts the old pictures back, only for materials nobody changed since.
--  * Storage: mcp_can_add_product_picture also lets a connector token ADD a swatch under brand-materials/<brand>/<group>/
--    with a claude-<draft id>- name of its own pending material draft for that group.
--  * The connector lock lets connector tokens call the four functions.
-- No price, quotation or total is written.
-- Undo of this migration: see the end of the file.

alter table public.mcp_change_log drop constraint if exists mcp_change_log_action_check;
alter table public.mcp_change_log add constraint mcp_change_log_action_check
  check (action in ('brand_price_check_apply', 'material_group_link', 'material_link_change', 'quotation_edit',
                    'price_line_mappings', 'template_price_check', 'template_links', 'template_draft_apply',
                    'supplier_coverage_add', 'template_lifecycle', 'material_swatch_replace'));

-- p_items: [{template_id, status: active|archived|discontinued, expect_updated_at}]
create or replace function public.mcp_set_template_lifecycle(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare item jsonb; t public.product_templates; before_rows jsonb := '[]'::jsonb; after_rows jsonb := '[]'::jsonb; log_id uuid; st text; saved public.product_templates;
begin
  if not public.mcp_can_link_products() then
    raise exception 'Only people who can set up products can let Claude change a product''s status.' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'Send 1 to 50 products.' using errcode = '22023'; end if;
  if (select count(distinct x->>'template_id') from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) then
    raise exception 'A product is sent twice.' using errcode = '22023'; end if;
  for item in select x from jsonb_array_elements(p_items) x loop
    st := item->>'status';
    if st not in ('active', 'archived', 'discontinued') then raise exception 'Invalid status.' using errcode = '22023'; end if;
    select * into t from public.product_templates where id = (item->>'template_id')::uuid for update;
    if t.id is null then raise exception 'Product not found.'; end if;
    if t.updated_at is distinct from (item->>'expect_updated_at')::timestamptz then
      raise exception '% was saved after the preview. Show a new preview.', t.template_name using errcode = '40001'; end if;
    if t.lifecycle_status = st and t.is_active = (st = 'active') then raise exception '% already has this status.', t.template_name using errcode = '22023'; end if;
    before_rows := before_rows || jsonb_build_array(jsonb_build_object('id', t.id, 'is_active', t.is_active, 'lifecycle_status', t.lifecycle_status));
    -- Same two columns as the template list's lifecycle actions.
    update public.product_templates set is_active = (st = 'active'), lifecycle_status = st where id = t.id returning * into saved;
    after_rows := after_rows || jsonb_build_array(jsonb_build_object('id', saved.id, 'status', st, 'updated_at', saved.updated_at));
    insert into public.audit_activity_log (entity_type, entity_id, action, title, description, metadata, created_by)
    values ('product_template', t.id, 'updated', t.template_name || case st when 'active' then ' restored' when 'archived' then ' moved to Archive' else ' marked discontinued' end,
      'Product status changed by Claude.', jsonb_build_object('from', t.lifecycle_status, 'to', st), auth.uid());
  end loop;
  insert into public.mcp_change_log (user_id, action, template_id, before_state, changes)
  values (auth.uid(), 'template_lifecycle', case when jsonb_array_length(p_items) = 1 then (p_items->0->>'template_id')::uuid else null end, jsonb_build_object('templates', before_rows), after_rows)
  returning id into log_id;
  return jsonb_build_object('change_id', log_id, 'changed', jsonb_array_length(after_rows));
end $$;
revoke all on function public.mcp_set_template_lifecycle(jsonb) from public, anon;
grant execute on function public.mcp_set_template_lifecycle(jsonb) to authenticated;

create or replace function public.mcp_undo_template_lifecycle(p_change_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.mcp_change_log; item jsonb; old jsonb; t public.product_templates; n int := 0;
begin
  if not public.mcp_can_link_products() then
    raise exception 'Only people who can set up products can undo this.' using errcode = '42501'; end if;
  select * into l from public.mcp_change_log where id = p_change_id and action = 'template_lifecycle' for update;
  if l.id is null or (l.user_id <> auth.uid() and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'system_owner')) then
    raise exception 'Change not found.'; end if;
  if l.undone_at is not null then raise exception 'This change was already undone.'; end if;
  -- First check all of them, so nothing is half undone.
  for item in select x from jsonb_array_elements(l.changes) x loop
    select * into t from public.product_templates where id = (item->>'id')::uuid for update;
    if t.id is null or t.updated_at is distinct from (item->>'updated_at')::timestamptz then
      raise exception 'A product was saved again after Claude''s change, so this can''t be undone automatically. Change it in the template list.'; end if;
  end loop;
  for old in select x from jsonb_array_elements(l.before_state->'templates') x loop
    update public.product_templates set is_active = (old->>'is_active')::boolean, lifecycle_status = old->>'lifecycle_status' where id = (old->>'id')::uuid
      returning * into t;
    insert into public.audit_activity_log (entity_type, entity_id, action, title, description, metadata, created_by)
    values ('product_template', t.id, 'updated', t.template_name || ' status put back', 'Claude''s status change was undone.', jsonb_build_object('mcpChangeId', l.id), auth.uid());
    n := n + 1;
  end loop;
  update public.mcp_change_log set undone_at = now(), undone_by = auth.uid() where id = l.id;
  return jsonb_build_object('change_id', l.id, 'put_back', n);
end $$;
revoke all on function public.mcp_undo_template_lifecycle(uuid) from public, anon;
grant execute on function public.mcp_undo_template_lifecycle(uuid) to authenticated;

-- p_items: [{material_id, image_url ('product-images:brand-materials/<brand>/<group>/claude-<draft>-...'), expect_updated_at}]
create or replace function public.mcp_set_material_swatches(p_draft_id uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.mcp_drafts; item jsonb; m public.brand_materials; g uuid; b uuid; prefix text; before_rows jsonb := '[]'::jsonb; after_rows jsonb := '[]'::jsonb;
  allowed jsonb; log_id uuid; closed boolean := false;
begin
  if not public.mcp_can_link_products() then
    raise exception 'Only people who can set up products can let Claude change swatches.' using errcode = '42501'; end if;
  select * into d from public.mcp_drafts where id = p_draft_id for update;
  if d.id is null or d.created_by <> auth.uid() or d.kind <> 'material_batch' then raise exception 'Draft not found.'; end if;
  if d.status <> 'pending' then raise exception 'This draft is no longer pending.' using errcode = '22023'; end if;
  g := (d.payload->>'group_id')::uuid; b := (d.payload->>'brand_id')::uuid;
  if g is null then raise exception 'This draft is not for an existing material group.' using errcode = '22023'; end if;
  allowed := coalesce(d.payload->'swatch_material_ids', '[]'::jsonb);
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'Send 1 to 50 swatches.' using errcode = '22023'; end if;
  if (select count(distinct x->>'material_id') from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) then
    raise exception 'A material is sent twice.' using errcode = '22023'; end if;
  prefix := 'product-images:brand-materials/' || b::text || '/' || g::text || '/claude-' || d.id::text || '-';
  for item in select x from jsonb_array_elements(p_items) x loop
    if not allowed ? (item->>'material_id') then raise exception 'That material is not in this draft''s swatch list.' using errcode = '22023'; end if;
    if left(item->>'image_url', length(prefix)) <> prefix or position('..' in item->>'image_url') > 0 or position('/' in substring(item->>'image_url' from length(prefix) + 1)) > 0 then
      raise exception 'Invalid picture path.' using errcode = '22023'; end if;
    select * into m from public.brand_materials where id = (item->>'material_id')::uuid for update;
    if m.id is null or m.material_group_id <> g or m.brand_id <> b then raise exception 'Material not found in this group.'; end if;
    if m.updated_at is distinct from (item->>'expect_updated_at')::timestamptz then
      raise exception '% was changed after the preview. Show a new preview.', m.material_name using errcode = '40001'; end if;
    before_rows := before_rows || jsonb_build_array(jsonb_build_object('id', m.id, 'image_url', m.image_url));
    update public.brand_materials set image_url = item->>'image_url' where id = m.id returning * into m;
    after_rows := after_rows || jsonb_build_array(jsonb_build_object('id', m.id, 'updated_at', m.updated_at));
  end loop;
  -- A draft that only carried swatches is used up; one with new materials stays pending for Add to library.
  if jsonb_array_length(coalesce(d.payload->'materials', '[]'::jsonb)) = 0 then
    update public.mcp_drafts set status = 'applied', applied_record_id = null, updated_at = now() where id = d.id; closed := true;
  end if;
  insert into public.audit_activity_log (entity_type, entity_id, action, title, description, metadata, created_by)
  values ('brand_material_group', g, 'updated', jsonb_array_length(after_rows) || ' swatch picture(s) replaced', 'Swatch pictures replaced by Claude from a draft.', jsonb_build_object('mcpDraftId', d.id), auth.uid());
  insert into public.mcp_change_log (user_id, action, draft_id, before_state, changes)
  values (auth.uid(), 'material_swatch_replace', d.id, jsonb_build_object('group_id', g, 'materials', before_rows, 'draft_closed', closed), after_rows)
  returning id into log_id;
  return jsonb_build_object('change_id', log_id, 'replaced', jsonb_array_length(after_rows), 'draft_closed', closed);
end $$;
revoke all on function public.mcp_set_material_swatches(uuid, jsonb) from public, anon;
grant execute on function public.mcp_set_material_swatches(uuid, jsonb) to authenticated;

create or replace function public.mcp_undo_material_swatches(p_change_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.mcp_change_log; item jsonb; m public.brand_materials; n int := 0;
begin
  if not public.mcp_can_link_products() then
    raise exception 'Only people who can set up products can undo this.' using errcode = '42501'; end if;
  select * into l from public.mcp_change_log where id = p_change_id and action = 'material_swatch_replace' for update;
  if l.id is null or (l.user_id <> auth.uid() and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'system_owner')) then
    raise exception 'Change not found.'; end if;
  if l.undone_at is not null then raise exception 'This change was already undone.'; end if;
  for item in select x from jsonb_array_elements(l.changes) x loop
    select * into m from public.brand_materials where id = (item->>'id')::uuid for update;
    if m.id is null or m.updated_at is distinct from (item->>'updated_at')::timestamptz then
      raise exception 'A material was changed after Claude''s change, so this can''t be undone automatically. Change it in the Material Library.'; end if;
  end loop;
  for item in select x from jsonb_array_elements(l.before_state->'materials') x loop
    update public.brand_materials set image_url = item->>'image_url' where id = (item->>'id')::uuid;
    n := n + 1;
  end loop;
  if (l.before_state->>'draft_closed')::boolean then
    update public.mcp_drafts set status = 'pending', updated_at = now() where id = l.draft_id and status = 'applied' and kind = 'material_batch';
  end if;
  insert into public.audit_activity_log (entity_type, entity_id, action, title, description, metadata, created_by)
  values ('brand_material_group', (l.before_state->>'group_id')::uuid, 'updated', n || ' swatch picture(s) put back', 'Claude''s swatch change was undone.', jsonb_build_object('mcpChangeId', l.id), auth.uid());
  update public.mcp_change_log set undone_at = now(), undone_by = auth.uid() where id = l.id;
  return jsonb_build_object('change_id', l.id, 'put_back', n);
end $$;
revoke all on function public.mcp_undo_material_swatches(uuid) from public, anon;
grant execute on function public.mcp_undo_material_swatches(uuid) to authenticated;

-- Storage: as before, plus a swatch under brand-materials/<brand>/<group>/ for the caller's own pending material draft of that group.
create or replace function public.mcp_can_add_product_picture(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.mcp_can_link_products() and (
    (
      (storage.foldername(p_name))[1] in ('product-templates', 'product-template-row-references')
      and (storage.foldername(p_name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and storage.filename(p_name) ~ '^claude-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[a-z0-9]{6,40}\.(webp|png|jpg)$'
      and exists (select 1 from public.mcp_drafts d
        where d.id = substring(storage.filename(p_name) from 8 for 36)::uuid and d.created_by = auth.uid() and d.status = 'pending'
          and (d.kind = 'product_template' or (d.kind = 'template_update' and d.target_record_id::text = (storage.foldername(p_name))[2])))
    ) or (
      (storage.foldername(p_name))[1] = 'brand-materials'
      and array_length(storage.foldername(p_name), 1) = 3
      and storage.filename(p_name) ~ '^claude-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[a-z0-9]{6,40}\.(webp|png|jpg)$'
      and exists (select 1 from public.mcp_drafts d
        where d.id = substring(storage.filename(p_name) from 8 for 36)::uuid and d.created_by = auth.uid() and d.status = 'pending'
          and d.kind = 'material_batch' and d.payload->>'brand_id' = (storage.foldername(p_name))[2] and d.payload->>'group_id' = (storage.foldername(p_name))[3])
    ))
$$;
revoke all on function public.mcp_can_add_product_picture(text) from public, anon;
grant execute on function public.mcp_can_add_product_picture(text) to authenticated;

-- Connector lock: the live list plus these four functions.
create or replace function mcp_guard.check_request()
returns void language plpgsql set search_path = '' as $$
begin
  if not mcp_guard.is_connector_token() then return; end if;
  if pg_catalog.current_setting('request.method', true) = 'POST'
     and pg_catalog.ltrim(coalesce(pg_catalog.current_setting('request.path', true), ''), '/')
         in ('rpc/mcp_save_draft', 'rpc/mcp_set_draft_status', 'rpc/mcp_apply_brand_price_check_product',
             'rpc/mcp_undo_price_change', 'rpc/mcp_finish_brand_price_check',
             'rpc/mcp_link_material_group', 'rpc/mcp_undo_material_link', 'rpc/mcp_change_material_link',
             'rpc/mcp_apply_quotation_edit', 'rpc/mcp_undo_quotation_edit',
             'rpc/mcp_save_price_line_mappings', 'rpc/mcp_undo_price_line_mappings',
             'rpc/mcp_mark_template_price_checked', 'rpc/mcp_undo_template_price_check',
             'rpc/mcp_apply_template_links', 'rpc/mcp_undo_template_links',
             'rpc/mcp_apply_template_draft', 'rpc/mcp_undo_template_draft',
             'rpc/mcp_add_supplier_coverage', 'rpc/mcp_undo_supplier_coverage',
             'rpc/mcp_set_template_lifecycle', 'rpc/mcp_undo_template_lifecycle',
             'rpc/mcp_set_material_swatches', 'rpc/mcp_undo_material_swatches') then
    return;
  end if;
  perform pg_catalog.set_config('transaction_read_only', 'on', true);
end $$;
grant execute on function mcp_guard.check_request() to anon, authenticated, service_role, authenticator;

-- UNDO (run only if this is removed): put the guard back without the four names and mcp_can_add_product_picture without the
-- brand-materials part (supabase/proposed/mcp_apply_template_draft.sql), then revoke execute on the four functions from authenticated.
-- Status changes and swatches Claude made stay (undo them first); log rows and uploaded pictures are kept.
