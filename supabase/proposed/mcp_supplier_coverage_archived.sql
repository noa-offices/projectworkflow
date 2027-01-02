-- Jan 2 2027 (bug 12): an archived product still in a Supplier source's coverage made adding others fail (the writer only takes active products).
-- Keep only active covered products when adding (as Edit coverage + Save does). Undo: run mcp_supplier_coverage.sql's version of this function again.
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
  perform public.supplier_price_review_write('definition_coverage', jsonb_build_object('definition_id', def.id, 'template_ids', to_jsonb(array(select x from unnest(before_ids) x where exists (select 1 from public.product_templates t where t.id = x and t.is_active)) || added)));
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
