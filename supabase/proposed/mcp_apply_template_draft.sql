-- Claude saves a product draft into the Product Library through the connector (apply_draft), after a preview in chat and
-- the person's yes there. Same people as Product Setup (mcp_can_link_products: manage records roles + sales coordinator).
--
-- What this adds:
--  * public.mcp_apply_template_draft: saves one pending draft of the caller:
--      - a new product draft  -> creates the product template (as Add template does);
--      - a template update "changes" draft -> updates the saved template (as Save Changes does), only if nobody saved it
--        since the preview (updated_at).
--    The template columns, extra sub categories, sub category images and row pictures come ready from the app's own
--    save code (lib/mcp/apply-draft.ts runs the form's save without a browser); this function checks who may save,
--    keeps a copy of everything it changes, marks the draft applied, writes the activity log and mcp_change_log
--    (action 'template_draft_apply'). Nothing is deleted: rows of a saved template are never removed by Claude, and
--    a replaced row picture keeps its old file.
--  * public.mcp_undo_template_draft: puts it back, only if nobody saved the product since: a new product is archived
--    (is_active false, lifecycle 'archived'; never deleted); a changed product gets its old columns, sub categories,
--    sub category images and row pictures back, and its changes draft is pending again.
--  * Storage: a connector token may ADD (never change or delete) pictures in product-images, only under the two
--    folders the app uses for a template's photos and row pictures, only with a file name that starts with
--    claude-<draft id>- of one of its own pending drafts, and only for people who can set up products.
--  * The connector lock lets connector tokens call the two functions.
-- Undo of this migration: see the end of the file.

alter table public.mcp_change_log drop constraint if exists mcp_change_log_action_check;
alter table public.mcp_change_log add constraint mcp_change_log_action_check
  check (action in ('brand_price_check_apply', 'material_group_link', 'material_link_change', 'quotation_edit',
                    'price_line_mappings', 'template_price_check', 'template_links', 'template_draft_apply'));

-- The template columns Claude may write (the Product Template form's fields).
create or replace function public.mcp_template_draft_columns(p_row public.product_templates)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'brand_id', p_row.brand_id, 'main_category_id', p_row.main_category_id, 'sub_category_id', p_row.sub_category_id,
    'template_code', p_row.template_code, 'template_name', p_row.template_name, 'internal_selection_name', p_row.internal_selection_name,
    'item_code', p_row.item_code, 'description', p_row.description, 'default_specification', p_row.default_specification,
    'material_suggestions', p_row.material_suggestions, 'origin', p_row.origin, 'supplier_name', p_row.supplier_name,
    'default_image_url', p_row.default_image_url, 'reference_image_url', p_row.reference_image_url, 'image_settings', p_row.image_settings,
    'proposed_image_url_1', p_row.proposed_image_url_1, 'proposed_image_url_2', p_row.proposed_image_url_2, 'proposed_image_url_3', p_row.proposed_image_url_3,
    'proposed_image_url_4', p_row.proposed_image_url_4, 'proposed_image_url_5', p_row.proposed_image_url_5, 'proposed_image_url_6', p_row.proposed_image_url_6,
    'proposed_image_url_7', p_row.proposed_image_url_7, 'proposed_image_url_8', p_row.proposed_image_url_8, 'proposed_image_url_9', p_row.proposed_image_url_9,
    'proposed_image_url_10', p_row.proposed_image_url_10, 'proposed_image_url_11', p_row.proposed_image_url_11, 'proposed_image_url_12', p_row.proposed_image_url_12,
    'proposed_image_url_13', p_row.proposed_image_url_13, 'proposed_image_url_14', p_row.proposed_image_url_14, 'proposed_image_url_15', p_row.proposed_image_url_15,
    'proposed_image_url_16', p_row.proposed_image_url_16, 'proposed_image_url_17', p_row.proposed_image_url_17, 'proposed_image_url_18', p_row.proposed_image_url_18,
    'proposed_image_url_19', p_row.proposed_image_url_19, 'proposed_image_url_20', p_row.proposed_image_url_20,
    'desking_size_pricing', p_row.desking_size_pricing, 'variant_pricing', p_row.variant_pricing, 'category_pricing', p_row.category_pricing,
    'accessory_pricing', p_row.accessory_pricing, 'unit_label', p_row.unit_label, 'currency', p_row.currency,
    'default_unit_price', p_row.default_unit_price, 'price_notes', p_row.price_notes)
$$;
revoke all on function public.mcp_template_draft_columns(public.product_templates) from public, anon;

-- Writes the given columns (only those present in p_cols) onto template p_id.
create or replace function public.mcp_write_template_columns(p_id uuid, p_cols jsonb)
returns public.product_templates language plpgsql security definer set search_path = '' as $$
declare r public.product_templates; c jsonb := p_cols;
begin
  update public.product_templates t set
    brand_id = case when c ? 'brand_id' then (c->>'brand_id')::uuid else t.brand_id end,
    main_category_id = case when c ? 'main_category_id' then (c->>'main_category_id')::uuid else t.main_category_id end,
    sub_category_id = case when c ? 'sub_category_id' then (c->>'sub_category_id')::uuid else t.sub_category_id end,
    template_code = case when c ? 'template_code' then c->>'template_code' else t.template_code end,
    template_name = case when c ? 'template_name' then c->>'template_name' else t.template_name end,
    internal_selection_name = case when c ? 'internal_selection_name' then c->>'internal_selection_name' else t.internal_selection_name end,
    item_code = case when c ? 'item_code' then c->>'item_code' else t.item_code end,
    description = case when c ? 'description' then c->>'description' else t.description end,
    default_specification = case when c ? 'default_specification' then c->>'default_specification' else t.default_specification end,
    material_suggestions = case when c ? 'material_suggestions' then nullif(c->'material_suggestions', 'null'::jsonb) else t.material_suggestions end,
    origin = case when c ? 'origin' then c->>'origin' else t.origin end,
    supplier_name = case when c ? 'supplier_name' then c->>'supplier_name' else t.supplier_name end,
    default_image_url = case when c ? 'default_image_url' then c->>'default_image_url' else t.default_image_url end,
    reference_image_url = case when c ? 'reference_image_url' then c->>'reference_image_url' else t.reference_image_url end,
    image_settings = case when c ? 'image_settings' then nullif(c->'image_settings', 'null'::jsonb) else t.image_settings end,
    proposed_image_url_1 = case when c ? 'proposed_image_url_1' then c->>'proposed_image_url_1' else t.proposed_image_url_1 end,
    proposed_image_url_2 = case when c ? 'proposed_image_url_2' then c->>'proposed_image_url_2' else t.proposed_image_url_2 end,
    proposed_image_url_3 = case when c ? 'proposed_image_url_3' then c->>'proposed_image_url_3' else t.proposed_image_url_3 end,
    proposed_image_url_4 = case when c ? 'proposed_image_url_4' then c->>'proposed_image_url_4' else t.proposed_image_url_4 end,
    proposed_image_url_5 = case when c ? 'proposed_image_url_5' then c->>'proposed_image_url_5' else t.proposed_image_url_5 end,
    proposed_image_url_6 = case when c ? 'proposed_image_url_6' then c->>'proposed_image_url_6' else t.proposed_image_url_6 end,
    proposed_image_url_7 = case when c ? 'proposed_image_url_7' then c->>'proposed_image_url_7' else t.proposed_image_url_7 end,
    proposed_image_url_8 = case when c ? 'proposed_image_url_8' then c->>'proposed_image_url_8' else t.proposed_image_url_8 end,
    proposed_image_url_9 = case when c ? 'proposed_image_url_9' then c->>'proposed_image_url_9' else t.proposed_image_url_9 end,
    proposed_image_url_10 = case when c ? 'proposed_image_url_10' then c->>'proposed_image_url_10' else t.proposed_image_url_10 end,
    proposed_image_url_11 = case when c ? 'proposed_image_url_11' then c->>'proposed_image_url_11' else t.proposed_image_url_11 end,
    proposed_image_url_12 = case when c ? 'proposed_image_url_12' then c->>'proposed_image_url_12' else t.proposed_image_url_12 end,
    proposed_image_url_13 = case when c ? 'proposed_image_url_13' then c->>'proposed_image_url_13' else t.proposed_image_url_13 end,
    proposed_image_url_14 = case when c ? 'proposed_image_url_14' then c->>'proposed_image_url_14' else t.proposed_image_url_14 end,
    proposed_image_url_15 = case when c ? 'proposed_image_url_15' then c->>'proposed_image_url_15' else t.proposed_image_url_15 end,
    proposed_image_url_16 = case when c ? 'proposed_image_url_16' then c->>'proposed_image_url_16' else t.proposed_image_url_16 end,
    proposed_image_url_17 = case when c ? 'proposed_image_url_17' then c->>'proposed_image_url_17' else t.proposed_image_url_17 end,
    proposed_image_url_18 = case when c ? 'proposed_image_url_18' then c->>'proposed_image_url_18' else t.proposed_image_url_18 end,
    proposed_image_url_19 = case when c ? 'proposed_image_url_19' then c->>'proposed_image_url_19' else t.proposed_image_url_19 end,
    proposed_image_url_20 = case when c ? 'proposed_image_url_20' then c->>'proposed_image_url_20' else t.proposed_image_url_20 end,
    desking_size_pricing = case when c ? 'desking_size_pricing' then c->'desking_size_pricing' else t.desking_size_pricing end,
    variant_pricing = case when c ? 'variant_pricing' then c->'variant_pricing' else t.variant_pricing end,
    category_pricing = case when c ? 'category_pricing' then c->'category_pricing' else t.category_pricing end,
    accessory_pricing = case when c ? 'accessory_pricing' then c->'accessory_pricing' else t.accessory_pricing end,
    unit_label = case when c ? 'unit_label' then c->>'unit_label' else t.unit_label end,
    currency = case when c ? 'currency' then c->>'currency' else t.currency end,
    default_unit_price = case when c ? 'default_unit_price' then (c->>'default_unit_price')::numeric else t.default_unit_price end,
    price_notes = case when c ? 'price_notes' then c->>'price_notes' else t.price_notes end
  where t.id = p_id
  returning * into r;
  return r;
end $$;
revoke all on function public.mcp_write_template_columns(uuid, jsonb) from public, anon, authenticated;

create or replace function public.mcp_template_side_state(p_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'extra_sub_ids', coalesce((select jsonb_agg(s.sub_category_id order by s.sort_order) from public.product_template_sub_categories s where s.product_template_id = p_id), '[]'::jsonb),
    'category_images', coalesce((select jsonb_agg(jsonb_build_object('sub_category_id', i.sub_category_id, 'image_slot', i.image_slot) order by i.sub_category_id) from public.product_template_category_images i where i.product_template_id = p_id), '[]'::jsonb))
$$;
revoke all on function public.mcp_template_side_state(uuid) from public, anon;

-- p_template_id: null = new product (p_cols must hold an id). p_expect_updated_at: the saved template's updated_at at preview time.
-- p_side: { extra_sub_ids: uuid[] | absent (untouched), category_images: [{sub_category_id, image_slot}] | absent,
--           row_pictures: [{pricing_type, group_id, row_id, storage_path}], audit_title, audit_description }
create or replace function public.mcp_apply_template_draft(p_draft_id uuid, p_template_id uuid, p_expect_updated_at timestamptz, p_cols jsonb, p_side jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d public.mcp_drafts; cur public.product_templates; saved public.product_templates; tid uuid; is_new boolean := p_template_id is null;
  before_side jsonb; pic jsonb; ref public.product_template_row_references; ref_before jsonb := '[]'::jsonb; log_id uuid;
  prefix text;
begin
  if not public.mcp_can_link_products() then
    raise exception 'Only people who can set up products can let Claude save products.' using errcode = '42501'; end if;
  if jsonb_typeof(p_cols) is distinct from 'object' then raise exception 'Invalid template.' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_object_keys(p_cols) k where k not in (select jsonb_object_keys(public.mcp_template_draft_columns(null::public.product_templates))) and k <> 'id') then
    raise exception 'Invalid template field.' using errcode = '22023'; end if;

  select * into d from public.mcp_drafts where id = p_draft_id for update;
  if d.id is null or d.created_by <> auth.uid() then raise exception 'Draft not found.'; end if;
  if d.status <> 'pending' then raise exception 'This draft is no longer pending.' using errcode = '22023'; end if;

  if is_new then
    if d.kind <> 'product_template' then raise exception 'Only a new product draft creates a product.' using errcode = '22023'; end if;
    tid := (p_cols->>'id')::uuid;
    if tid is null or exists (select 1 from public.product_templates where id = tid) then raise exception 'Invalid new product id.' using errcode = '22023'; end if;
    if coalesce(p_cols->>'brand_id', '') = '' or coalesce(btrim(p_cols->>'template_name'), '') = '' or coalesce(p_cols->>'main_category_id', '') = '' then
      raise exception 'Brand, main category and name are required.' using errcode = '22023'; end if;
    -- One insert, like Add template (column defaults where the draft gives nothing).
    insert into public.product_templates (id, brand_id, main_category_id, sub_category_id, template_code, template_name, internal_selection_name,
      item_code, description, default_specification, material_suggestions, origin, supplier_name, default_image_url, reference_image_url,
      image_settings, proposed_image_url_1, proposed_image_url_2, proposed_image_url_3, proposed_image_url_4, proposed_image_url_5, proposed_image_url_6, proposed_image_url_7, proposed_image_url_8, proposed_image_url_9, proposed_image_url_10, proposed_image_url_11, proposed_image_url_12, proposed_image_url_13, proposed_image_url_14, proposed_image_url_15, proposed_image_url_16, proposed_image_url_17, proposed_image_url_18, proposed_image_url_19, proposed_image_url_20,
      desking_size_pricing, variant_pricing, category_pricing, accessory_pricing, unit_label, currency, default_unit_price, price_notes, created_by)
    select tid, r.brand_id, r.main_category_id, r.sub_category_id, r.template_code, r.template_name, r.internal_selection_name,
      r.item_code, r.description, r.default_specification, r.material_suggestions, r.origin, r.supplier_name, r.default_image_url, r.reference_image_url,
      coalesce(r.image_settings, '{}'::jsonb), r.proposed_image_url_1, r.proposed_image_url_2, r.proposed_image_url_3, r.proposed_image_url_4, r.proposed_image_url_5, r.proposed_image_url_6, r.proposed_image_url_7, r.proposed_image_url_8, r.proposed_image_url_9, r.proposed_image_url_10, r.proposed_image_url_11, r.proposed_image_url_12, r.proposed_image_url_13, r.proposed_image_url_14, r.proposed_image_url_15, r.proposed_image_url_16, r.proposed_image_url_17, r.proposed_image_url_18, r.proposed_image_url_19, r.proposed_image_url_20,
      coalesce(r.desking_size_pricing, '[]'::jsonb), coalesce(r.variant_pricing, '[]'::jsonb), coalesce(r.category_pricing, '[]'::jsonb),
      coalesce(r.accessory_pricing, '[]'::jsonb), coalesce(r.unit_label, 'Pc'), coalesce(r.currency, 'AED'), coalesce(r.default_unit_price, 0), r.price_notes, auth.uid()
    from jsonb_populate_record(null::public.product_templates, p_cols) r
    returning * into saved;
    before_side := null;
  else
    if d.kind <> 'template_update' or d.target_record_id is distinct from p_template_id then raise exception 'This draft is not for that product.' using errcode = '22023'; end if;
    if p_cols ? 'id' then raise exception 'Invalid template field.' using errcode = '22023'; end if;
    tid := p_template_id;
    select * into cur from public.product_templates where id = tid for update;
    if cur.id is null then raise exception 'Product not found.'; end if;
    if cur.updated_at is distinct from p_expect_updated_at then
      raise exception 'The product changed after the preview. Show a new preview.' using errcode = '40001'; end if;
    before_side := public.mcp_template_side_state(tid);
    saved := public.mcp_write_template_columns(tid, p_cols);
  end if;

  -- Same category checks as the form's save (main under the brand, primary sub under the main).
  if (is_new and saved.main_category_id is null) or (saved.main_category_id is not null and not exists (select 1 from public.product_categories c where c.id = saved.main_category_id and c.brand_id = saved.brand_id and c.parent_id is null)) then
    raise exception 'Selected category does not belong to this brand.' using errcode = '22023'; end if;
  if saved.sub_category_id is not null and not exists (select 1 from public.product_categories c where c.id = saved.sub_category_id and c.brand_id = saved.brand_id and c.parent_id = saved.main_category_id) then
    raise exception 'Selected category does not belong to this brand.' using errcode = '22023'; end if;

  -- Sub categories and their images, as the form's save does (replace when given).
  if p_side ? 'extra_sub_ids' then
    delete from public.product_template_sub_categories where product_template_id = tid;
    insert into public.product_template_sub_categories (product_template_id, sub_category_id, sort_order)
    select tid, x::uuid, ord - 1 from jsonb_array_elements_text(p_side->'extra_sub_ids') with ordinality as u(x, ord);
  end if;
  if p_side ? 'category_images' then
    delete from public.product_template_category_images where product_template_id = tid;
    insert into public.product_template_category_images (product_template_id, sub_category_id, image_slot)
    select tid, item.sub_category_id, item.image_slot from jsonb_to_recordset(p_side->'category_images') as item(sub_category_id uuid, image_slot text);
  end if;

  -- Row pictures: files are already uploaded under this template's folder; an existing picture keeps its old file.
  prefix := 'product-template-row-references/' || tid::text || '/';
  for pic in select x from jsonb_array_elements(coalesce(p_side->'row_pictures', '[]'::jsonb)) x loop
    if left(pic->>'storage_path', length(prefix)) <> prefix or position('..' in pic->>'storage_path') > 0 then
      raise exception 'Invalid picture path.' using errcode = '22023'; end if;
    select * into ref from public.product_template_row_references
      where template_id = tid and pricing_type = pic->>'pricing_type' and group_id = pic->>'group_id' and row_id = pic->>'row_id' for update;
    if ref.id is null then
      insert into public.product_template_row_references (template_id, pricing_type, group_id, row_id, storage_path, created_by)
      values (tid, pic->>'pricing_type', pic->>'group_id', pic->>'row_id', pic->>'storage_path', auth.uid()) returning * into ref;
      ref_before := ref_before || jsonb_build_array(jsonb_build_object('id', ref.id, 'storage_path', null));
    else
      ref_before := ref_before || jsonb_build_array(jsonb_build_object('id', ref.id, 'storage_path', ref.storage_path));
      update public.product_template_row_references set storage_path = pic->>'storage_path' where id = ref.id;
    end if;
  end loop;

  update public.mcp_drafts set status = 'applied', applied_record_id = tid, updated_at = now() where id = d.id;

  insert into public.audit_activity_log (entity_type, entity_id, action, title, description, metadata, created_by)
  values ('product_template', tid, case when is_new then 'created' else 'updated' end,
    coalesce(nullif(p_side->>'audit_title', ''), saved.template_name || case when is_new then ' created' else ' updated' end),
    case when is_new then 'Product template created by Claude from a draft.' else 'Product template updated by Claude from a draft.' end,
    jsonb_build_object('brandId', saved.brand_id, 'templateName', saved.template_name, 'mcpDraftId', d.id), auth.uid());

  insert into public.mcp_change_log (user_id, action, draft_id, template_id, version_before, version_after, before_state, changes)
  values (auth.uid(), 'template_draft_apply', d.id, tid, cur.pricing_version, saved.pricing_version,
    jsonb_build_object('new_product', is_new, 'template', case when is_new then null else public.mcp_template_draft_columns(cur) end,
      'side', before_side, 'row_pictures', ref_before, 'touched_side', jsonb_build_object('extra_sub_ids', p_side ? 'extra_sub_ids', 'category_images', p_side ? 'category_images')),
    jsonb_build_object('updated_at', saved.updated_at, 'columns', (select jsonb_agg(k) from jsonb_object_keys(p_cols) k)))
  returning id into log_id;
  return jsonb_build_object('change_id', log_id, 'template_id', tid, 'pricing_version', saved.pricing_version::text, 'new_product', is_new);
end $$;
revoke all on function public.mcp_apply_template_draft(uuid, uuid, timestamptz, jsonb, jsonb) from public, anon;
grant execute on function public.mcp_apply_template_draft(uuid, uuid, timestamptz, jsonb, jsonb) to authenticated;

create or replace function public.mcp_undo_template_draft(p_change_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.mcp_change_log; cur public.product_templates; item jsonb; b jsonb;
begin
  if not public.mcp_can_link_products() then
    raise exception 'Only people who can set up products can undo Claude''s product saves.' using errcode = '42501'; end if;
  select * into l from public.mcp_change_log where id = p_change_id and action = 'template_draft_apply' for update;
  if l.id is null or (l.user_id <> auth.uid() and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'system_owner')) then
    raise exception 'Change not found.'; end if;
  if l.undone_at is not null then raise exception 'This change was already undone.'; end if;
  select * into cur from public.product_templates where id = l.template_id for update;
  if cur.id is null or cur.updated_at is distinct from (l.changes->>'updated_at')::timestamptz then
    raise exception 'The product was saved again after Claude''s change, so it can''t be undone automatically. Change it in Product Setup.'; end if;
  b := l.before_state;

  if (b->>'new_product')::boolean then
    -- Claude made this product: archive it (never delete).
    update public.product_templates set is_active = false, lifecycle_status = 'archived' where id = cur.id;
  else
    perform public.mcp_write_template_columns(cur.id, b->'template');
    if (b->'touched_side'->>'extra_sub_ids')::boolean then
      delete from public.product_template_sub_categories where product_template_id = cur.id;
      insert into public.product_template_sub_categories (product_template_id, sub_category_id, sort_order)
      select cur.id, x::uuid, ord - 1 from jsonb_array_elements_text(b->'side'->'extra_sub_ids') with ordinality as u(x, ord);
    end if;
    if (b->'touched_side'->>'category_images')::boolean then
      delete from public.product_template_category_images where product_template_id = cur.id;
      insert into public.product_template_category_images (product_template_id, sub_category_id, image_slot)
      select cur.id, item2.sub_category_id, item2.image_slot from jsonb_to_recordset(b->'side'->'category_images') as item2(sub_category_id uuid, image_slot text);
    end if;
    for item in select x from jsonb_array_elements(coalesce(b->'row_pictures', '[]'::jsonb)) x loop
      if item->>'storage_path' is null then
        -- A row picture Claude added: the row goes back to having none (the file stays in storage).
        delete from public.product_template_row_references where id = (item->>'id')::uuid and template_id = cur.id;
      else
        update public.product_template_row_references set storage_path = item->>'storage_path' where id = (item->>'id')::uuid and template_id = cur.id;
      end if;
    end loop;
    -- The changes draft can be used again.
    update public.mcp_drafts set status = 'pending', applied_record_id = null, updated_at = now() where id = l.draft_id and status = 'applied' and kind = 'template_update';
  end if;

  insert into public.audit_activity_log (entity_type, entity_id, action, title, description, metadata, created_by)
  values ('product_template', cur.id, 'updated', cur.template_name || ' put back', 'Claude''s product save was undone.', jsonb_build_object('mcpChangeId', l.id), auth.uid());
  update public.mcp_change_log set undone_at = now(), undone_by = auth.uid(),
    undo_version = (select pricing_version from public.product_templates where id = cur.id) where id = l.id;
  return jsonb_build_object('change_id', l.id, 'template_id', cur.id, 'archived', (b->>'new_product')::boolean);
end $$;
revoke all on function public.mcp_undo_template_draft(uuid) from public, anon;
grant execute on function public.mcp_undo_template_draft(uuid) to authenticated;

-- Storage: connector tokens may add a template photo or row picture, nothing else, for their own pending draft.
create or replace function public.mcp_can_add_product_picture(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.mcp_can_link_products()
    and (storage.foldername(p_name))[1] in ('product-templates', 'product-template-row-references')
    and (storage.foldername(p_name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and storage.filename(p_name) ~ '^claude-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[a-z0-9]{6,40}\.(webp|png|jpg)$'
    and exists (select 1 from public.mcp_drafts d
      where d.id = substring(storage.filename(p_name) from 8 for 36)::uuid and d.created_by = auth.uid() and d.status = 'pending'
        and (d.kind = 'product_template' or (d.kind = 'template_update' and d.target_record_id::text = (storage.foldername(p_name))[2])))
$$;
revoke all on function public.mcp_can_add_product_picture(text) from public, anon;
grant execute on function public.mcp_can_add_product_picture(text) to authenticated;

drop policy if exists mcp_connector_no_insert on storage.objects;
create policy mcp_connector_no_insert on storage.objects as restrictive for insert to authenticated
with check ((NOT (SELECT mcp_guard.is_connector_token() AS is_connector_token)) OR (bucket_id = 'mcp-draft-images'::text)
  OR ((bucket_id = 'quote-images'::text) AND ((storage.foldername(name))[1] = 'quotation-items'::text)
      AND ((storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text)
      AND ((storage.foldername(name))[3] ~ '^claude-[a-z0-9]{6,40}$'::text)
      AND (public.mcp_can_edit_quotation(((storage.foldername(name))[2])::uuid) IS NULL))
  OR ((bucket_id = 'product-images'::text) AND public.mcp_can_add_product_picture(name)));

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
             'rpc/mcp_apply_template_draft', 'rpc/mcp_undo_template_draft') then
    return;
  end if;
  perform pg_catalog.set_config('transaction_read_only', 'on', true);
end $$;
grant execute on function mcp_guard.check_request() to anon, authenticated, service_role, authenticator;

-- UNDO (run only if this is removed): put the guard and the storage policy back without the product-images part, then
--   revoke execute on function public.mcp_apply_template_draft(uuid, uuid, timestamptz, jsonb, jsonb), public.mcp_undo_template_draft(uuid) from authenticated;
-- Products Claude saved stay as they are (undo them first with mcp_undo_template_draft); log rows and uploaded pictures are kept.
