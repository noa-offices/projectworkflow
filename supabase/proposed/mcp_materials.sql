-- Claude and the Brand Material Library (connector write access, materials).
--
-- What this adds:
--  * Draft kind 'material_batch': Claude saves new materials (code, name, grade, colour) for ONE brand group, with swatches it
--    cropped, as a draft. The person opens it in the app and presses "Add to library"; the app adds them as that person,
--    marked Needs review. No table write for the connector beyond its own draft, as before.
--  * public.mcp_link_material_group: Claude links a material group to a product after showing a preview in chat and the
--    person's yes there. System owner and admin manager only. The group and every material must be the product's OWN brand.
--    Logged in mcp_change_log.
--  * public.mcp_undo_material_link: switches that link off again (nothing is deleted), only if nobody changed it since.
--  * The connector lock lets connector tokens call these two functions as well.
-- Undo of this migration: see the end of the file.

alter table public.mcp_drafts drop constraint if exists mcp_drafts_kind_check;
alter table public.mcp_drafts add constraint mcp_drafts_kind_check
  check (kind in ('product_template', 'template_price_update', 'brand_price_check', 'quote_picks', 'material_batch'));

alter table public.mcp_change_log drop constraint if exists mcp_change_log_action_check;
alter table public.mcp_change_log add constraint mcp_change_log_action_check
  check (action in ('brand_price_check_apply', 'material_group_link'));
-- A link has no pricing version.
alter table public.mcp_change_log alter column version_before drop not null;
alter table public.mcp_change_log alter column version_after drop not null;

create or replace function public.mcp_link_material_group(
  p_template_id uuid, p_group_id uuid, p_selection_mode text, p_material_ids uuid[],
  p_label text default null, p_required boolean default false,
  p_show_in_specification boolean default true, p_show_in_quotation boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t_brand uuid; g_brand uuid; old public.product_template_material_groups; link_id uuid; n_items int := 0;
  wanted uuid[] := coalesce(p_material_ids, '{}'); log_id uuid; next_sort int; stamp timestamptz;
begin
  if not public.mcp_can_apply() then raise exception 'Only the system owner and admin managers can let Claude link materials.' using errcode = '42501'; end if;
  if p_selection_mode not in ('full_group', 'selected_categories', 'selected_items') then raise exception 'Invalid selection mode.' using errcode = '22023'; end if;
  select brand_id into t_brand from public.product_templates where id = p_template_id and is_active;
  if t_brand is null then raise exception 'This product is unavailable or has no brand.'; end if;
  select brand_id into g_brand from public.brand_material_groups where id = p_group_id and is_active;
  if g_brand is null then raise exception 'This material group is unavailable.'; end if;
  if g_brand <> t_brand then raise exception 'This material group belongs to another brand. A product can only use materials of its own brand.'; end if;
  if p_selection_mode = 'full_group' then
    wanted := '{}';
  else
    if cardinality(wanted) = 0 or cardinality(wanted) > 1000 then raise exception 'Choose the finishes to link.' using errcode = '22023'; end if;
    if exists (select 1 from unnest(wanted) w(id) where not exists (
      select 1 from public.brand_materials m where m.id = w.id and m.material_group_id = p_group_id and m.brand_id = t_brand and m.is_active)) then
      raise exception 'Every finish must be an active material of this group and brand.' using errcode = '22023'; end if;
  end if;

  select * into old from public.product_template_material_groups where product_template_id = p_template_id and material_group_id = p_group_id for update;
  if old.id is not null and old.is_active then raise exception 'This material group is already linked to this product.'; end if;
  select coalesce(max(sort_order) + 1, 0) into next_sort from public.product_template_material_groups where product_template_id = p_template_id and is_active;

  if old.id is null then
    insert into public.product_template_material_groups (product_template_id, material_group_id, label_override, is_required, allow_multiple,
      show_in_specification, show_in_quotation, sort_order, is_active, selection_mode)
    values (p_template_id, p_group_id, nullif(btrim(coalesce(p_label, '')), ''), coalesce(p_required, false), true,
      coalesce(p_show_in_specification, true), coalesce(p_show_in_quotation, false), next_sort, true, p_selection_mode)
    returning id into link_id;
  else
    update public.product_template_material_groups
       set label_override = nullif(btrim(coalesce(p_label, '')), ''), is_required = coalesce(p_required, false), allow_multiple = true,
           show_in_specification = coalesce(p_show_in_specification, true), show_in_quotation = coalesce(p_show_in_quotation, false),
           sort_order = next_sort, is_active = true, selection_mode = p_selection_mode
     where id = old.id returning id into link_id;
    -- Items of the old, switched-off link are switched off too (never deleted); the chosen ones come back below.
    update public.product_template_material_group_items set is_active = false where product_template_material_group_id = link_id;
  end if;

  if cardinality(wanted) > 0 then
    insert into public.product_template_material_group_items (product_template_material_group_id, brand_material_id, sort_order, is_active)
    select link_id, w.id, w.ord - 1, true from unnest(wanted) with ordinality w(id, ord)
    on conflict (product_template_material_group_id, brand_material_id) do update set is_active = true, sort_order = excluded.sort_order;
    get diagnostics n_items = row_count;
  end if;

  select updated_at into stamp from public.product_template_material_groups where id = link_id;
  insert into public.mcp_change_log (user_id, action, template_id, before_state, changes)
  values (auth.uid(), 'material_group_link', p_template_id,
    case when old.id is null then '{}'::jsonb else to_jsonb(old) end,
    jsonb_build_array(jsonb_build_object('link_id', link_id, 'group_id', p_group_id, 'selection_mode', p_selection_mode, 'items', n_items, 'link_updated_at', stamp)))
  returning id into log_id;
  return jsonb_build_object('change_id', log_id, 'link_id', link_id, 'items', n_items);
end $$;
revoke all on function public.mcp_link_material_group(uuid, uuid, text, uuid[], text, boolean, boolean, boolean) from public, anon;
grant execute on function public.mcp_link_material_group(uuid, uuid, text, uuid[], text, boolean, boolean, boolean) to authenticated;

create or replace function public.mcp_undo_material_link(p_change_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.mcp_change_log; link public.product_template_material_groups;
begin
  if not public.mcp_can_apply() then raise exception 'Only the system owner and admin managers can undo Claude''s changes.' using errcode = '42501'; end if;
  select * into l from public.mcp_change_log where id = p_change_id and action = 'material_group_link' for update;
  if l.id is null or (l.user_id <> auth.uid() and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'system_owner')) then
    raise exception 'Change not found.'; end if;
  if l.undone_at is not null then raise exception 'This change was already undone.'; end if;
  select * into link from public.product_template_material_groups where id = (l.changes->0->>'link_id')::uuid for update;
  if link.id is null or not link.is_active then raise exception 'This link is already off.'; end if;
  if link.updated_at is distinct from (l.changes->0->>'link_updated_at')::timestamptz then
    raise exception 'This link was changed after Claude made it, so it can''t be undone automatically. Change it in Product Setup.'; end if;
  update public.product_template_material_groups set is_active = false where id = link.id;
  update public.product_template_material_group_items set is_active = false where product_template_material_group_id = link.id;
  update public.mcp_change_log set undone_at = now(), undone_by = auth.uid() where id = l.id;
  return jsonb_build_object('change_id', l.id, 'link_id', link.id);
end $$;
revoke all on function public.mcp_undo_material_link(uuid) from public, anon;
grant execute on function public.mcp_undo_material_link(uuid) to authenticated;

-- Connector lock: also allow these two functions.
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
             'rpc/mcp_link_material_group', 'rpc/mcp_undo_material_link') then
    return;
  end if;

  perform pg_catalog.set_config('transaction_read_only', 'on', true);
end
$$;
grant execute on function mcp_guard.check_request() to anon, authenticated, service_role, authenticator;

-- UNDO (run only if this is removed): put the guard back to the five functions of mcp_apply_price_check.sql, then
--   revoke execute on function public.mcp_link_material_group(uuid, uuid, text, uuid[], text, boolean, boolean, boolean), public.mcp_undo_material_link(uuid) from authenticated;
-- Links Claude made stay as they are (switch them off in Product Setup or with mcp_undo_material_link first); the log rows are kept.
