-- Labelled material links (Structure / Fronts / Top), change a link, limit to variants or accessories. Applied as migration mcp_material_link_labels.
-- Shown to Junais first; apply only after his yes. Deletes no data. Undo of the whole migration at the bottom.

-- 1. One brand group may be linked more than once to a product (each link has its own label, finishes and "shows only for").
--    Today a unique rule allows one link per group per product. Only that rule goes; no rows change.
alter table public.product_template_material_groups drop constraint if exists product_template_material_groups_unique;
create index if not exists product_template_material_groups_template_group_idx
  on public.product_template_material_groups (product_template_id, material_group_id);

-- 2. Two "shows only for" lists overlap when either is empty (= every variant) or they share a group/row.
create or replace function public.mcp_material_targets_overlap(a jsonb, b jsonb)
returns boolean language sql immutable set search_path to '' as $$
  select coalesce(jsonb_array_length(a), 0) = 0 or coalesce(jsonb_array_length(b), 0) = 0 or exists (
    select 1 from jsonb_array_elements(a) x, jsonb_array_elements(b) y
     where x->>'kind' = y->>'kind' and x->>'group_id' = y->>'group_id'
       and (x->>'row_id' is null or y->>'row_id' is null or x->>'row_id' = y->>'row_id'));
$$;

-- Same group + same label is refused unless the two links show for different variants (e.g. Structure for D35 rows only).
create or replace function public.mcp_material_link_clash(p_template_id uuid, p_group_id uuid, p_label text, p_targets jsonb, p_skip_link uuid)
returns text language sql stable set search_path to '' as $$
  select case
    when exists (select 1 from public.product_template_material_groups l
                  where l.product_template_id = p_template_id and l.material_group_id = p_group_id and l.is_active
                    and l.id is distinct from p_skip_link and nullif(btrim(coalesce(p_label, '')), '') is null)
      then 'This group is already linked to this product. Give this link its own label, like Structure or Fronts.'
    when exists (select 1 from public.product_template_material_groups l
                  where l.product_template_id = p_template_id and l.material_group_id = p_group_id and l.is_active
                    and l.id is distinct from p_skip_link
                    and lower(coalesce(nullif(btrim(l.label_override), ''), '')) = lower(btrim(coalesce(p_label, '')))
                    and public.mcp_material_targets_overlap(l.visible_for_targets, coalesce(p_targets, '[]'::jsonb)))
      then 'A link of this group with the same label already shows for these variants. Use another label or other variants.'
  end;
$$;

alter table public.mcp_change_log drop constraint if exists mcp_change_log_action_check;
alter table public.mcp_change_log add constraint mcp_change_log_action_check check (action = any (array[
  'brand_price_check_apply', 'material_group_link', 'material_link_change', 'quotation_edit', 'price_line_mappings',
  'template_price_check', 'template_links']));

-- 3. New link: always a new row (never reuses or deletes an old one). Adds p_visible_for_targets (checked by the app code
--    against the product's real variant / accessory ids before the call).
drop function if exists public.mcp_link_material_group(uuid, uuid, text, uuid[], text, boolean, boolean, boolean);
create function public.mcp_link_material_group(p_template_id uuid, p_group_id uuid, p_selection_mode text, p_material_ids uuid[],
  p_label text default null, p_required boolean default false, p_show_in_specification boolean default true,
  p_show_in_quotation boolean default false, p_visible_for_targets jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare t_brand uuid; g_brand uuid; link_id uuid; n_items int := 0; wanted uuid[] := coalesce(p_material_ids, '{}');
  log_id uuid; next_sort int; stamp timestamptz; clash text; targets jsonb := coalesce(p_visible_for_targets, '[]'::jsonb);
begin
  if not public.mcp_can_apply() then raise exception 'Only the system owner and admin managers can let Claude link materials.' using errcode = '42501'; end if;
  if p_selection_mode not in ('full_group', 'selected_categories', 'selected_items') then raise exception 'Invalid selection mode.' using errcode = '22023'; end if;
  if jsonb_typeof(targets) <> 'array' then raise exception 'Invalid variant list.' using errcode = '22023'; end if;
  select brand_id into t_brand from public.product_templates where id = p_template_id and is_active;
  if t_brand is null then raise exception 'This product is unavailable or has no brand.'; end if;
  select brand_id into g_brand from public.brand_material_groups where id = p_group_id and is_active;
  if g_brand is null then raise exception 'This material group is unavailable.'; end if;
  if g_brand <> t_brand then raise exception 'This material group belongs to another brand. A product can only use materials of its own brand.'; end if;
  if p_selection_mode = 'full_group' then wanted := '{}';
  else
    if cardinality(wanted) = 0 or cardinality(wanted) > 1000 then raise exception 'Choose the finishes to link.' using errcode = '22023'; end if;
    if exists (select 1 from unnest(wanted) w(id) where not exists (select 1 from public.brand_materials m
      where m.id = w.id and m.material_group_id = p_group_id and m.brand_id = t_brand and m.is_active)) then
      raise exception 'Every finish must be an active material of this group and brand.' using errcode = '22023'; end if;
  end if;
  perform 1 from public.product_templates where id = p_template_id for update; -- one link change at a time per product
  clash := public.mcp_material_link_clash(p_template_id, p_group_id, p_label, targets, null);
  if clash is not null then raise exception '%', clash using errcode = '23505'; end if;
  select coalesce(max(sort_order) + 1, 0) into next_sort from public.product_template_material_groups where product_template_id = p_template_id and is_active;
  insert into public.product_template_material_groups (product_template_id, material_group_id, label_override, is_required, allow_multiple,
    show_in_specification, show_in_quotation, sort_order, is_active, selection_mode, visible_for_targets)
  values (p_template_id, p_group_id, nullif(btrim(coalesce(p_label, '')), ''), coalesce(p_required, false), true,
    coalesce(p_show_in_specification, true), coalesce(p_show_in_quotation, false), next_sort, true, p_selection_mode, targets)
  returning id, updated_at into link_id, stamp;
  if cardinality(wanted) > 0 then
    insert into public.product_template_material_group_items (product_template_material_group_id, brand_material_id, sort_order, is_active)
    select link_id, w.id, w.ord - 1, true from unnest(wanted) with ordinality w(id, ord);
    get diagnostics n_items = row_count;
  end if;
  insert into public.mcp_change_log (user_id, action, template_id, before_state, changes)
  values (auth.uid(), 'material_group_link', p_template_id, '{}'::jsonb,
    jsonb_build_array(jsonb_build_object('link_id', link_id, 'group_id', p_group_id, 'selection_mode', p_selection_mode, 'items', n_items, 'link_updated_at', stamp)))
  returning id into log_id;
  return jsonb_build_object('change_id', log_id, 'link_id', link_id, 'items', n_items);
end $$;

-- 4. Change one existing link in place (label, finishes, shows only for, required, show flags, or switch it off).
--    Null = keep. Refused if the link changed since the preview (p_expected_updated_at). Logs the full before state.
create function public.mcp_change_material_link(p_link_id uuid, p_expected_updated_at timestamptz,
  p_label text default null, p_selection_mode text default null, p_material_ids uuid[] default null,
  p_visible_for_targets jsonb default null, p_required boolean default null, p_show_in_specification boolean default null,
  p_show_in_quotation boolean default null, p_active boolean default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare old public.product_template_material_groups; t_brand uuid; old_items jsonb; wanted uuid[] := coalesce(p_material_ids, '{}');
  new_label text; new_targets jsonb; new_mode text; stamp timestamptz; log_id uuid; clash text; n_items int := 0;
begin
  if not public.mcp_can_apply() then raise exception 'Only the system owner and admin managers can let Claude change material links.' using errcode = '42501'; end if;
  select * into old from public.product_template_material_groups where id = p_link_id for update;
  if old.id is null or not old.is_active then raise exception 'This link is unavailable or already off.'; end if;
  if old.updated_at is distinct from p_expected_updated_at then raise exception 'This link changed after the preview. Preview again.'; end if;
  select brand_id into t_brand from public.product_templates where id = old.product_template_id and is_active;
  if t_brand is null then raise exception 'This product is unavailable.'; end if;
  new_label := case when p_label is null then old.label_override else nullif(btrim(p_label), '') end;
  new_targets := coalesce(p_visible_for_targets, old.visible_for_targets);
  new_mode := coalesce(p_selection_mode, old.selection_mode);
  if new_mode not in ('full_group', 'selected_categories', 'selected_items') or jsonb_typeof(new_targets) <> 'array' then
    raise exception 'Invalid change.' using errcode = '22023'; end if;
  if p_selection_mode is not null and p_selection_mode <> 'full_group' then
    if cardinality(wanted) = 0 or cardinality(wanted) > 1000 then raise exception 'Choose the finishes to link.' using errcode = '22023'; end if;
    if exists (select 1 from unnest(wanted) w(id) where not exists (select 1 from public.brand_materials m
      where m.id = w.id and m.material_group_id = old.material_group_id and m.brand_id = t_brand and m.is_active)) then
      raise exception 'Every finish must be an active material of this group and brand.' using errcode = '22023'; end if;
  end if;
  if coalesce(p_active, true) then
    clash := public.mcp_material_link_clash(old.product_template_id, old.material_group_id, coalesce(new_label, ''), new_targets, old.id);
    if clash is not null then raise exception '%', clash using errcode = '23505'; end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('brand_material_id', brand_material_id, 'sort_order', sort_order) order by sort_order), '[]'::jsonb)
    into old_items from public.product_template_material_group_items where product_template_material_group_id = old.id and is_active;

  update public.product_template_material_groups set label_override = new_label, selection_mode = new_mode, visible_for_targets = new_targets,
    is_required = coalesce(p_required, is_required), show_in_specification = coalesce(p_show_in_specification, show_in_specification),
    show_in_quotation = coalesce(p_show_in_quotation, show_in_quotation), is_active = coalesce(p_active, true)
   where id = old.id returning updated_at into stamp;
  if p_selection_mode is not null then
    update public.product_template_material_group_items set is_active = false where product_template_material_group_id = old.id and is_active;
    if new_mode <> 'full_group' then
      insert into public.product_template_material_group_items (product_template_material_group_id, brand_material_id, sort_order, is_active)
      select old.id, w.id, w.ord - 1, true from unnest(wanted) with ordinality w(id, ord)
      on conflict (product_template_material_group_id, brand_material_id) do update set is_active = true, sort_order = excluded.sort_order;
      get diagnostics n_items = row_count;
    end if;
  end if;
  insert into public.mcp_change_log (user_id, action, template_id, before_state, changes)
  values (auth.uid(), 'material_link_change', old.product_template_id, to_jsonb(old) || jsonb_build_object('items', old_items),
    jsonb_build_array(jsonb_build_object('link_id', old.id, 'finishes_changed', p_selection_mode is not null, 'link_updated_at', stamp)))
  returning id into log_id;
  return jsonb_build_object('change_id', log_id, 'link_id', old.id, 'items', n_items, 'active', coalesce(p_active, true));
end $$;

-- 5. Undo covers both: a new link is switched off; a change puts the old label, finishes, variants and flags back.
create or replace function public.mcp_undo_material_link(p_change_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare l public.mcp_change_log; link public.product_template_material_groups; b jsonb;
begin
  if not public.mcp_can_apply() then raise exception 'Only the system owner and admin managers can undo Claude''s changes.' using errcode = '42501'; end if;
  select * into l from public.mcp_change_log where id = p_change_id and action in ('material_group_link', 'material_link_change') for update;
  if l.id is null or (l.user_id <> auth.uid() and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'system_owner')) then
    raise exception 'Change not found.'; end if;
  if l.undone_at is not null then raise exception 'This change was already undone.'; end if;
  select * into link from public.product_template_material_groups where id = (l.changes->0->>'link_id')::uuid for update;
  if link.id is null then raise exception 'This link is unavailable.'; end if;
  if link.updated_at is distinct from (l.changes->0->>'link_updated_at')::timestamptz then
    raise exception 'This link was changed after Claude''s change, so it can''t be undone automatically. Change it in Product Setup.'; end if;
  if l.action = 'material_group_link' then
    if not link.is_active then raise exception 'This link is already off.'; end if;
    update public.product_template_material_groups set is_active = false where id = link.id;
    update public.product_template_material_group_items set is_active = false where product_template_material_group_id = link.id;
  else
    b := l.before_state;
    update public.product_template_material_groups set label_override = b->>'label_override', selection_mode = b->>'selection_mode',
      visible_for_targets = coalesce(b->'visible_for_targets', '[]'::jsonb), is_required = (b->>'is_required')::boolean,
      show_in_specification = (b->>'show_in_specification')::boolean, show_in_quotation = (b->>'show_in_quotation')::boolean, is_active = true
     where id = link.id;
    if (l.changes->0->>'finishes_changed')::boolean then
      update public.product_template_material_group_items set is_active = false where product_template_material_group_id = link.id and is_active;
      insert into public.product_template_material_group_items (product_template_material_group_id, brand_material_id, sort_order, is_active)
      select link.id, (x->>'brand_material_id')::uuid, (x->>'sort_order')::int, true from jsonb_array_elements(b->'items') x
      on conflict (product_template_material_group_id, brand_material_id) do update set is_active = true, sort_order = excluded.sort_order;
    end if;
  end if;
  update public.mcp_change_log set undone_at = now(), undone_by = auth.uid() where id = l.id;
  return jsonb_build_object('change_id', l.id, 'link_id', link.id);
end $$;

revoke all on function public.mcp_link_material_group(uuid, uuid, text, uuid[], text, boolean, boolean, boolean, jsonb) from public, anon;
grant execute on function public.mcp_link_material_group(uuid, uuid, text, uuid[], text, boolean, boolean, boolean, jsonb) to authenticated;
revoke all on function public.mcp_change_material_link(uuid, timestamptz, text, text, uuid[], jsonb, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.mcp_change_material_link(uuid, timestamptz, text, text, uuid[], jsonb, boolean, boolean, boolean, boolean) to authenticated;
revoke all on function public.mcp_material_link_clash(uuid, uuid, text, jsonb, uuid) from public, anon;

-- 6. Connector lock: allow the new change function (same list as live today, plus one).
create or replace function mcp_guard.check_request() returns void language plpgsql set search_path to '' as $$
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
             'rpc/mcp_apply_template_links', 'rpc/mcp_undo_template_links') then
    return;
  end if;
  perform pg_catalog.set_config('transaction_read_only', 'on', true);
end $$;

-- UNDO (only while no product has two links of the same group; otherwise switch extra links off first):
--   revoke execute on function public.mcp_change_material_link(uuid, timestamptz, text, text, uuid[], jsonb, boolean, boolean, boolean, boolean) from authenticated;
--   alter table public.product_template_material_groups add constraint product_template_material_groups_unique unique (product_template_id, material_group_id);
--   (fails safely, changing nothing, if any product has the same group twice)
