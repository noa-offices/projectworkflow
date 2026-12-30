-- Claude adds products (Families) to a Supplier Source's coverage through the connector, after a preview in chat and the
-- person's yes there. Same people as the Supplier coverage screen: current_user_can_approve_brand_prices().
--
-- What this adds:
--  * public.mcp_add_supplier_coverage: adds one or more active products of the source's brand to ONE active Supplier source
--    (supplier_source_definitions), through the same database writer the coverage screen and the "Add to Supplier source"
--    popup use (supplier_price_review_write 'definition_coverage': current set + the new products). Refused when a product
--    is already covered by this source or by another active source of the brand (no conflict is made), or when the
--    source's coverage changed since the preview. Writes the activity log and mcp_change_log (action
--    'supplier_coverage_add') with the coverage as it was.
--  * public.mcp_undo_supplier_coverage: takes exactly the added products out of that source again and gives the other
--    products their old confirmed by / confirmed at back. Only if nobody changed that source's coverage since.
--    Removing a coverage row Claude itself added is the only delete; nothing else is deleted.
--  * The connector lock lets connector tokens call the two functions.
-- No product price, price line link, quotation or total is written.
-- Undo of this migration: see the end of the file.

alter table public.mcp_change_log drop constraint if exists mcp_change_log_action_check;
alter table public.mcp_change_log add constraint mcp_change_log_action_check
  check (action in ('brand_price_check_apply', 'material_group_link', 'material_link_change', 'quotation_edit',
                    'price_line_mappings', 'template_price_check', 'template_links', 'template_draft_apply',
                    'supplier_coverage_add'));

-- p_expect_template_ids: the source's covered products at preview time (the apply is refused if that set changed).
create or replace function public.mcp_add_supplier_coverage(p_definition_id uuid, p_template_ids uuid[], p_expect_template_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare def public.supplier_source_definitions; before_rows jsonb; before_ids uuid[]; added uuid[]; log_id uuid; after_ids uuid[];
begin
  if auth.uid() is null or not public.current_user_can_approve_brand_prices() then
    raise exception 'Brand price approver permission required.' using errcode = '42501'; end if;
  select * into def from public.supplier_source_definitions where id = p_definition_id and is_active for update;
  if def.id is null then raise exception 'Supplier source unavailable.'; end if;
  added := array(select distinct x from unnest(coalesce(p_template_ids, '{}'::uuid[])) x where x is not null);
  if cardinality(added) not between 1 and 50 then raise exception 'Add 1 to 50 products.' using errcode = '22023'; end if;
  if exists (select 1 from unnest(added) x where not exists (select 1 from public.product_templates t where t.id = x and t.brand_id = def.brand_id and t.is_active)) then
    raise exception 'Select active products of this brand.' using errcode = '22023'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('template_id', f.template_id, 'confirmed_by', f.confirmed_by, 'confirmed_at', f.confirmed_at) order by f.template_id), '[]'::jsonb),
         coalesce(array_agg(f.template_id order by f.template_id), '{}'::uuid[])
    into before_rows, before_ids
    from public.supplier_source_definition_families f where f.definition_id = def.id;
  if (select coalesce(array_agg(x order by x), '{}'::uuid[]) from (select distinct x from unnest(coalesce(p_expect_template_ids, '{}'::uuid[])) x) e) is distinct from before_ids then
    raise exception 'This Supplier source''s coverage changed after the preview. Show a new preview.' using errcode = '40001'; end if;
  if exists (select 1 from unnest(added) x where x = any(before_ids)) then
    raise exception 'A product is already covered by this Supplier source.' using errcode = '22023'; end if;
  if exists (select 1 from public.supplier_source_definition_families f join public.supplier_source_definitions d on d.id = f.definition_id
             where d.brand_id = def.brand_id and d.is_active and d.id <> def.id and f.template_id = any(added)) then
    raise exception 'A product is already covered by another Supplier source of this brand. Choose which source keeps it in Supplier coverage.' using errcode = '22023'; end if;

  -- The coverage screen's own writer (replaces the set with the current products plus the new ones).
  perform public.supplier_price_review_write('definition_coverage', jsonb_build_object('definition_id', def.id, 'template_ids', to_jsonb(before_ids || added)));
  after_ids := array(select f.template_id from public.supplier_source_definition_families f where f.definition_id = def.id order by f.template_id);

  insert into public.audit_activity_log (entity_type, entity_id, action, title, description, metadata, created_by)
  values ('supplier_source_definition', def.id, 'supplier_coverage_added', 'Products added to ' || def.name,
    'Claude added ' || cardinality(added) || ' product(s) to this Supplier source''s coverage.', jsonb_build_object('template_ids', to_jsonb(added)), auth.uid());

  insert into public.mcp_change_log (user_id, action, template_id, before_state, changes)
  values (auth.uid(), 'supplier_coverage_add', case when cardinality(added) = 1 then added[1] else null end,
    jsonb_build_object('definition_id', def.id, 'rows', before_rows),
    jsonb_build_object('definition_id', def.id, 'added', to_jsonb(added), 'after', to_jsonb(after_ids)))
  returning id into log_id;
  return jsonb_build_object('change_id', log_id, 'added', cardinality(added), 'covered_now', cardinality(after_ids));
end $$;
revoke all on function public.mcp_add_supplier_coverage(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.mcp_add_supplier_coverage(uuid, uuid[], uuid[]) to authenticated;

create or replace function public.mcp_undo_supplier_coverage(p_change_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.mcp_change_log; def public.supplier_source_definitions; cur_ids uuid[]; added uuid[];
begin
  if auth.uid() is null or not public.current_user_can_approve_brand_prices() then
    raise exception 'Brand price approver permission required.' using errcode = '42501'; end if;
  select * into l from public.mcp_change_log where id = p_change_id and action = 'supplier_coverage_add' for update;
  if l.id is null or (l.user_id <> auth.uid() and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'system_owner')) then
    raise exception 'Change not found.'; end if;
  if l.undone_at is not null then raise exception 'This change was already undone.'; end if;
  select * into def from public.supplier_source_definitions where id = (l.changes->>'definition_id')::uuid for update;
  if def.id is null then raise exception 'Supplier source unavailable.'; end if;
  cur_ids := array(select f.template_id from public.supplier_source_definition_families f where f.definition_id = def.id order by f.template_id);
  if to_jsonb(cur_ids) is distinct from l.changes->'after' then
    raise exception 'This Supplier source''s coverage was changed after Claude''s change, so it can''t be undone automatically. Change it in Supplier coverage.'; end if;
  added := array(select x::uuid from jsonb_array_elements_text(l.changes->'added') x);
  -- Only the coverage rows Claude added go; the rest get their old confirmed by / at back.
  delete from public.supplier_source_definition_families where definition_id = def.id and template_id = any(added);
  update public.supplier_source_definition_families f set confirmed_by = (r->>'confirmed_by')::uuid, confirmed_at = (r->>'confirmed_at')::timestamptz
    from jsonb_array_elements(l.before_state->'rows') r where f.definition_id = def.id and f.template_id = (r->>'template_id')::uuid;
  insert into public.audit_activity_log (entity_type, entity_id, action, title, description, metadata, created_by)
  values ('supplier_source_definition', def.id, 'supplier_coverage_add_undone', 'Coverage put back for ' || def.name,
    'Claude''s coverage change was undone.', jsonb_build_object('template_ids', l.changes->'added', 'change_id', l.id), auth.uid());
  update public.mcp_change_log set undone_at = now(), undone_by = auth.uid() where id = l.id;
  return jsonb_build_object('change_id', l.id, 'removed', cardinality(added));
end $$;
revoke all on function public.mcp_undo_supplier_coverage(uuid) from public, anon;
grant execute on function public.mcp_undo_supplier_coverage(uuid) to authenticated;

-- Connector lock: the live list plus these two functions.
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
             'rpc/mcp_add_supplier_coverage', 'rpc/mcp_undo_supplier_coverage') then
    return;
  end if;
  perform pg_catalog.set_config('transaction_read_only', 'on', true);
end $$;
grant execute on function mcp_guard.check_request() to anon, authenticated, service_role, authenticator;

-- UNDO (run only if this is removed): put the guard back without the two names, then
--   revoke execute on function public.mcp_add_supplier_coverage(uuid, uuid[], uuid[]), public.mcp_undo_supplier_coverage(uuid) from authenticated;
-- Coverage Claude added stays (undo it first with mcp_undo_supplier_coverage); log rows are kept.
