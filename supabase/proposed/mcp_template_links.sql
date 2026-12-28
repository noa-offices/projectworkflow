-- Claude links products to products (Linked Product Families: pedestals, screens, desk accessories) through the connector.
--
-- What this adds:
--  * public.mcp_apply_template_links: adds, changes or switches off links on one or more products in one batch, after a
--    preview in chat and the person's yes there. Same people as the app's Product Setup (manage records roles + sales coordinator).
--    Each existing link must be exactly as it was at preview time (updated_at), otherwise nothing changes.
--    Never deletes: "remove" sets is_active = false. Logged in mcp_change_log (action 'template_links').
--  * public.mcp_undo_template_links: puts every link of that batch back as it was (new links switched off, nothing deleted),
--    only if nobody changed any of them since.
--  * The connector lock lets connector tokens call these two functions as well.
-- Prices, product data and saved quotations are not touched.
-- Undo of this migration: see the end of the file.

alter table public.mcp_change_log drop constraint if exists mcp_change_log_action_check;
alter table public.mcp_change_log add constraint mcp_change_log_action_check
  check (action in ('brand_price_check_apply', 'material_group_link', 'quotation_edit', 'price_line_mappings',
                    'template_price_check', 'template_links'));

-- Same people who can save Linked Product Families in Product Setup (RLS: manage records or sales coordinator).
create or replace function public.mcp_can_link_products()
returns boolean language sql stable set search_path = '' as $$
  select auth.uid() is not null and coalesce(public.current_user_is_active(), false)
    and (coalesce(public.current_user_can_manage_records(), false) or coalesce(public.current_user_is_sales_coordinator(), false))
$$;
revoke all on function public.mcp_can_link_products() from public, anon;
grant execute on function public.mcp_can_link_products() to authenticated;

-- p_changes: array of { op: add|change|remove, parent_template_id, linked_template_id, expect_updated_at (null = no row yet),
--   label, is_required, allow_multiple, add_to_parent_price, append_to_specification, default_qty, sort_order }
create or replace function public.mcp_apply_template_links(p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c jsonb; op text; p_id uuid; l_id uuid; cur public.product_template_linked_families; new_row public.product_template_linked_families;
  before_rows jsonb := '[]'::jsonb; after_rows jsonb := '[]'::jsonb; log_id uuid; n int := 0;
begin
  if not public.mcp_can_link_products() then
    raise exception 'Only people who can set up products can let Claude link products.' using errcode = '42501'; end if;
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 60 then
    raise exception 'Send 1 to 60 link changes.' using errcode = '22023'; end if;
  if (select count(distinct jsonb_build_array(x->>'parent_template_id', x->>'linked_template_id')) from jsonb_array_elements(p_changes) x)
     <> jsonb_array_length(p_changes) then
    raise exception 'The same link is sent twice.' using errcode = '22023'; end if;

  -- Lock in a fixed order so two batches can't block each other.
  for c in select x from jsonb_array_elements(p_changes) x order by x->>'parent_template_id', x->>'linked_template_id' loop
    op := c->>'op';
    p_id := (c->>'parent_template_id')::uuid;
    l_id := (c->>'linked_template_id')::uuid;
    if op not in ('add', 'change', 'remove') then raise exception 'Unknown link change.' using errcode = '22023'; end if;
    if p_id is null or l_id is null or p_id = l_id then raise exception 'A product can''t be linked to itself.' using errcode = '22023'; end if;
    if op <> 'remove' and (select count(*) from public.product_templates t where t.id in (p_id, l_id) and t.is_active) <> 2 then
      raise exception 'Both products must be active.' using errcode = '22023'; end if;

    select * into cur from public.product_template_linked_families where parent_template_id = p_id and linked_template_id = l_id for update;
    -- Version check: the link must be exactly as the preview showed it.
    if (cur.id is null) <> (c->>'expect_updated_at' is null)
       or (cur.id is not null and cur.updated_at is distinct from (c->>'expect_updated_at')::timestamptz) then
      raise exception 'A link changed after the preview. Show a new preview.' using errcode = '40001'; end if;

    if op = 'add' then
      if cur.id is not null and cur.is_active then raise exception 'This product is already linked.' using errcode = '22023'; end if;
      if cur.id is null then
        insert into public.product_template_linked_families (parent_template_id, linked_template_id, label, is_required, allow_multiple,
          add_to_parent_price, append_to_specification, default_qty, sort_order, is_active)
        values (p_id, l_id, nullif(btrim(coalesce(c->>'label', '')), ''), coalesce((c->>'is_required')::boolean, false),
          coalesce((c->>'allow_multiple')::boolean, true), coalesce((c->>'add_to_parent_price')::boolean, true),
          coalesce((c->>'append_to_specification')::boolean, true), coalesce((c->>'default_qty')::numeric, 0),
          coalesce((c->>'sort_order')::int, 0), true)
        returning * into new_row;
      else
        update public.product_template_linked_families set
          label = nullif(btrim(coalesce(c->>'label', '')), ''), is_required = coalesce((c->>'is_required')::boolean, false),
          allow_multiple = coalesce((c->>'allow_multiple')::boolean, true), add_to_parent_price = coalesce((c->>'add_to_parent_price')::boolean, true),
          append_to_specification = coalesce((c->>'append_to_specification')::boolean, true), default_qty = coalesce((c->>'default_qty')::numeric, 0),
          sort_order = coalesce((c->>'sort_order')::int, 0), is_active = true
        where id = cur.id returning * into new_row;
      end if;
    elsif op = 'change' then
      if cur.id is null or not cur.is_active then raise exception 'This link is not on, so it can''t be changed.' using errcode = '22023'; end if;
      update public.product_template_linked_families set
        label = case when c ? 'label' then nullif(btrim(coalesce(c->>'label', '')), '') else label end,
        is_required = coalesce((c->>'is_required')::boolean, is_required),
        allow_multiple = coalesce((c->>'allow_multiple')::boolean, allow_multiple),
        add_to_parent_price = coalesce((c->>'add_to_parent_price')::boolean, add_to_parent_price),
        append_to_specification = coalesce((c->>'append_to_specification')::boolean, append_to_specification),
        default_qty = coalesce((c->>'default_qty')::numeric, default_qty),
        sort_order = coalesce((c->>'sort_order')::int, sort_order)
      where id = cur.id returning * into new_row;
    else
      if cur.id is null or not cur.is_active then raise exception 'This link is already off.' using errcode = '22023'; end if;
      update public.product_template_linked_families set is_active = false where id = cur.id returning * into new_row;
    end if;

    before_rows := before_rows || jsonb_build_array(jsonb_build_object('id', new_row.id, 'row', case when cur.id is null then null else to_jsonb(cur) end));
    after_rows := after_rows || jsonb_build_array(jsonb_build_object('id', new_row.id, 'op', op, 'parent_template_id', p_id,
      'linked_template_id', l_id, 'updated_at', new_row.updated_at));
    n := n + 1;
  end loop;

  insert into public.mcp_change_log (user_id, action, template_id, before_state, changes)
  values (auth.uid(), 'template_links',
    case when (select count(distinct x->>'parent_template_id') from jsonb_array_elements(p_changes) x) = 1
         then (p_changes->0->>'parent_template_id')::uuid end,
    jsonb_build_object('links', before_rows), after_rows)
  returning id into log_id;
  return jsonb_build_object('change_id', log_id, 'links_changed', n);
end $$;
revoke all on function public.mcp_apply_template_links(jsonb) from public, anon;
grant execute on function public.mcp_apply_template_links(jsonb) to authenticated;

create or replace function public.mcp_undo_template_links(p_change_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.mcp_change_log; item jsonb; old jsonb; cur public.product_template_linked_families; n int := 0;
begin
  if not public.mcp_can_link_products() then
    raise exception 'Only people who can set up products can undo Claude''s link changes.' using errcode = '42501'; end if;
  select * into l from public.mcp_change_log where id = p_change_id and action = 'template_links' for update;
  if l.id is null or (l.user_id <> auth.uid() and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'system_owner')) then
    raise exception 'Change not found.'; end if;
  if l.undone_at is not null then raise exception 'This change was already undone.'; end if;
  -- First check all of them, so nothing is half undone.
  for item in select x from jsonb_array_elements(l.changes) x order by x->>'parent_template_id', x->>'linked_template_id' loop
    select * into cur from public.product_template_linked_families where id = (item->>'id')::uuid for update;
    if cur.id is null or cur.updated_at is distinct from (item->>'updated_at')::timestamptz then
      raise exception 'A link was changed after Claude saved it, so this can''t be undone automatically. Change it in Product Setup.'; end if;
  end loop;
  for item in select x from jsonb_array_elements(l.changes) x loop
    select x->'row' into old from jsonb_array_elements(l.before_state->'links') x where x->>'id' = item->>'id';
    if old is null or jsonb_typeof(old) = 'null' then
      -- Claude made this link: switch it off (never delete).
      update public.product_template_linked_families set is_active = false where id = (item->>'id')::uuid;
    else
      update public.product_template_linked_families set
        label = old->>'label', is_required = (old->>'is_required')::boolean, allow_multiple = (old->>'allow_multiple')::boolean,
        add_to_parent_price = (old->>'add_to_parent_price')::boolean, append_to_specification = (old->>'append_to_specification')::boolean,
        default_qty = (old->>'default_qty')::numeric, sort_order = (old->>'sort_order')::int, is_active = (old->>'is_active')::boolean
      where id = (item->>'id')::uuid;
    end if;
    n := n + 1;
  end loop;
  update public.mcp_change_log set undone_at = now(), undone_by = auth.uid() where id = l.id;
  return jsonb_build_object('change_id', l.id, 'links_put_back', n);
end $$;
revoke all on function public.mcp_undo_template_links(uuid) from public, anon;
grant execute on function public.mcp_undo_template_links(uuid) to authenticated;

-- Connector lock: the live list plus these two functions.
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
             'rpc/mcp_mark_template_price_checked', 'rpc/mcp_undo_template_price_check',
             'rpc/mcp_apply_template_links', 'rpc/mcp_undo_template_links') then
    return;
  end if;

  perform pg_catalog.set_config('transaction_read_only', 'on', true);
end
$$;
grant execute on function mcp_guard.check_request() to anon, authenticated, service_role, authenticator;

-- UNDO (run only if this is removed): put the guard back without the last two names, then
--   revoke execute on function public.mcp_apply_template_links(jsonb), public.mcp_undo_template_links(uuid) from authenticated;
-- Links Claude made stay as they are (switch them off in Product Setup or with mcp_undo_template_links first); log rows are kept.
