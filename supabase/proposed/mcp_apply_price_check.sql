-- Claude applies a brand price check itself (connector phase 1 of write access).
--
-- What this adds:
--  * public.mcp_change_log: one row for every product Claude changed, with the old prices, so it can be undone.
--    Nobody can insert, update or delete it directly; only the two functions below write it. Nothing is ever deleted.
--  * public.mcp_apply_brand_price_check_product: saves the changed prices of ONE product from a pending brand price check
--    draft through the normal price writer, marks it price checked, and logs the old prices.
--  * public.mcp_undo_price_change: puts the old prices back, only if nobody changed the product since, and refuses unless the
--    result is exactly the old prices.
--  * public.mcp_finish_brand_price_check: closes the draft when every product is done.
--  * The connector lock lets connector tokens call only these three functions in addition to the draft functions.
-- Who: system owner and admin manager only, and only on their own pending drafts. Every other role stays draft-only.
-- Undo of this migration: see the end of the file.

create table if not exists public.mcp_change_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null references auth.users(id),
  action text not null check (action in ('brand_price_check_apply')),
  draft_id uuid references public.mcp_drafts(id),
  template_id uuid not null references public.product_templates(id),
  release_id uuid,
  version_before bigint not null,
  version_after bigint not null,
  before_state jsonb not null,
  changes jsonb not null default '[]'::jsonb,
  undone_at timestamptz,
  undone_by uuid references auth.users(id),
  undo_version bigint
);
create index if not exists mcp_change_log_user_idx on public.mcp_change_log (user_id, created_at desc);
create index if not exists mcp_change_log_template_idx on public.mcp_change_log (template_id, created_at desc);

alter table public.mcp_change_log enable row level security;
revoke all on public.mcp_change_log from anon, authenticated;
grant select on public.mcp_change_log to authenticated;
drop policy if exists mcp_change_log_read on public.mcp_change_log;
create policy mcp_change_log_read on public.mcp_change_log for select to authenticated
  using (user_id = (select auth.uid()) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'system_owner'));
-- Same restrictive connector policies as every other table (no insert/update/delete policy exists anyway).
drop policy if exists mcp_connector_no_insert on public.mcp_change_log;
drop policy if exists mcp_connector_no_update on public.mcp_change_log;
drop policy if exists mcp_connector_no_delete on public.mcp_change_log;
create policy mcp_connector_no_insert on public.mcp_change_log as restrictive for insert to authenticated with check (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_update on public.mcp_change_log as restrictive for update to authenticated using (not (select mcp_guard.is_connector_token())) with check (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_delete on public.mcp_change_log as restrictive for delete to authenticated using (not (select mcp_guard.is_connector_token()));

-- The pricing state of one product: the columns that move pricing_version, plus its component prices.
create or replace function public.mcp_price_state(p_template_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'default_unit_price', t.default_unit_price, 'currency', t.currency,
    'variant_pricing', t.variant_pricing, 'category_pricing', t.category_pricing,
    'desking_size_pricing', t.desking_size_pricing, 'accessory_pricing', t.accessory_pricing,
    'components', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'unit_price', c.unit_price, 'currency', c.currency) order by c.id)
                            from public.product_components c where c.template_id = t.id), '[]'::jsonb))
  from public.product_templates t where t.id = p_template_id
$$;
revoke all on function public.mcp_price_state(uuid) from public, anon, authenticated;

create or replace function public.mcp_can_apply()
returns boolean language sql stable set search_path = '' as $$
  select auth.uid() is not null and public.current_user_is_active()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('system_owner', 'admin_manager'))
$$;
revoke all on function public.mcp_can_apply() from public, anon;
grant execute on function public.mcp_can_apply() to authenticated;

-- Runs the normal price writer in chunks of 50, each chunk at the product's live version. Returns the new version.
create or replace function public.mcp_run_price_operations(p_template_id uuid, p_operations jsonb)
returns bigint language plpgsql set search_path = '' as $$
declare total int := jsonb_array_length(p_operations); start int := 0; live bigint; chunk jsonb;
begin
  while start < total loop
    select pricing_version into live from public.product_templates where id = p_template_id;
    select jsonb_agg(jsonb_set(e.value, '{expected_version}', to_jsonb(live::text)) order by e.idx) into chunk
      from jsonb_array_elements(p_operations) with ordinality e(value, idx) where e.idx > start and e.idx <= start + 50;
    perform public.apply_supplier_shared_price_at_versions(chunk);
    start := start + 50;
  end loop;
  select pricing_version into live from public.product_templates where id = p_template_id;
  return live;
end $$;
revoke all on function public.mcp_run_price_operations(uuid, jsonb) from public, anon, authenticated;

create or replace function public.mcp_apply_brand_price_check_product(
  p_draft_id uuid, p_template_id uuid, p_expected_version bigint, p_release_id uuid, p_operations jsonb, p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.mcp_drafts; live bigint; before jsonb; new_version bigint; log_id uuid;
begin
  if not public.mcp_can_apply() then raise exception 'Only the system owner and admin managers can let Claude apply prices.' using errcode = '42501'; end if;
  select * into d from public.mcp_drafts where id = p_draft_id;
  if d.id is null or d.kind <> 'brand_price_check' or d.created_by <> auth.uid() then raise exception 'Price check not found.'; end if;
  if d.status <> 'pending' then raise exception 'This price check was already finished or discarded.'; end if;
  if d.payload->>'releaseId' is distinct from p_release_id::text then raise exception 'This price check is for another price list.'; end if;
  if not exists (select 1 from jsonb_array_elements(d.payload->'products') x where x->>'templateId' = p_template_id::text) then
    raise exception 'This product is not part of the price check.'; end if;
  if jsonb_typeof(p_operations) is distinct from 'array' or jsonb_array_length(p_operations) > 200
     or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) > 200
     or jsonb_array_length(p_changes) <> jsonb_array_length(p_operations) then
    raise exception 'Invalid price changes.' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_operations) x where x->>'template_id' is distinct from p_template_id::text) then
    raise exception 'Every change must be for this product.' using errcode = '22023'; end if;
  select pricing_version into live from public.product_templates where id = p_template_id and is_active for update;
  if live is null then raise exception 'This product is unavailable.'; end if;
  if live <> p_expected_version then raise exception 'This Product Template changed. Reload before saving.'; end if;
  before := public.mcp_price_state(p_template_id);
  new_version := live;
  if jsonb_array_length(p_operations) > 0 then new_version := public.mcp_run_price_operations(p_template_id, p_operations); end if;
  perform public.brand_price_release_check_set(p_template_id, p_release_id, new_version);
  insert into public.mcp_change_log(user_id, action, draft_id, template_id, release_id, version_before, version_after, before_state, changes)
    values (auth.uid(), 'brand_price_check_apply', p_draft_id, p_template_id, p_release_id, live, new_version, before, p_changes)
    returning id into log_id;
  return jsonb_build_object('change_id', log_id, 'pricing_version', new_version::text, 'saved_count', jsonb_array_length(p_operations));
end $$;
revoke all on function public.mcp_apply_brand_price_check_product(uuid, uuid, bigint, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.mcp_apply_brand_price_check_product(uuid, uuid, bigint, uuid, jsonb, jsonb) to authenticated;

create or replace function public.mcp_undo_price_change(p_change_id uuid, p_operations jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.mcp_change_log; live bigint; new_version bigint;
begin
  if not public.mcp_can_apply() then raise exception 'Only the system owner and admin managers can undo Claude''s changes.' using errcode = '42501'; end if;
  select * into l from public.mcp_change_log where id = p_change_id for update;
  if l.id is null or (l.user_id <> auth.uid() and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'system_owner')) then
    raise exception 'Change not found.'; end if;
  if l.undone_at is not null then raise exception 'This change was already undone.'; end if;
  if jsonb_array_length(l.changes) = 0 then raise exception 'No prices changed here; only the checked mark was set, so there is nothing to put back.'; end if;
  if jsonb_typeof(p_operations) is distinct from 'array' or jsonb_array_length(p_operations) = 0 or jsonb_array_length(p_operations) > 200
     or exists (select 1 from jsonb_array_elements(p_operations) x where x->>'template_id' is distinct from l.template_id::text) then
    raise exception 'Invalid undo.' using errcode = '22023'; end if;
  select pricing_version into live from public.product_templates where id = l.template_id and is_active for update;
  if live is distinct from l.version_after then
    raise exception 'This product changed after Claude''s change, so it can''t be undone automatically. Open Update prices for it.'; end if;
  new_version := public.mcp_run_price_operations(l.template_id, p_operations);
  if public.mcp_price_state(l.template_id) is distinct from l.before_state then
    raise exception 'Undo would not give back exactly the old prices, so nothing was changed.'; end if;
  update public.mcp_change_log set undone_at = now(), undone_by = auth.uid(), undo_version = new_version where id = l.id;
  return jsonb_build_object('change_id', l.id, 'pricing_version', new_version::text);
end $$;
revoke all on function public.mcp_undo_price_change(uuid, jsonb) from public, anon;
grant execute on function public.mcp_undo_price_change(uuid, jsonb) to authenticated;

-- Closes the draft once Claude has done every product it could (same as the app's finish step).
create or replace function public.mcp_finish_brand_price_check(p_draft_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.mcp_can_apply() then raise exception 'Only the system owner and admin managers can let Claude apply prices.' using errcode = '42501'; end if;
  update public.mcp_drafts set status = 'applied'
   where id = p_draft_id and kind = 'brand_price_check' and status = 'pending' and created_by = auth.uid()
   returning id into v_id;
  if v_id is null then raise exception 'Draft not found, not yours, or no longer pending.'; end if;
  return v_id;
end $$;
revoke all on function public.mcp_finish_brand_price_check(uuid) from public, anon;
grant execute on function public.mcp_finish_brand_price_check(uuid) to authenticated;

-- Connector lock: also allow these three functions.
create or replace function mcp_guard.check_request()
returns void language plpgsql set search_path = '' as $$
begin
  if not mcp_guard.is_connector_token() then
    return;
  end if;

  if pg_catalog.current_setting('request.method', true) = 'POST'
     and pg_catalog.ltrim(coalesce(pg_catalog.current_setting('request.path', true), ''), '/')
         in ('rpc/mcp_save_draft', 'rpc/mcp_set_draft_status', 'rpc/mcp_apply_brand_price_check_product',
             'rpc/mcp_undo_price_change', 'rpc/mcp_finish_brand_price_check') then
    return;
  end if;

  perform pg_catalog.set_config('transaction_read_only', 'on', true);
end
$$;
grant execute on function mcp_guard.check_request() to anon, authenticated, service_role, authenticator;

-- UNDO (run only if this phase is removed): put the guard back to the two draft functions, then
--   revoke execute on function public.mcp_apply_brand_price_check_product(uuid, uuid, bigint, uuid, jsonb, jsonb), public.mcp_undo_price_change(uuid, jsonb), public.mcp_finish_brand_price_check(uuid) from authenticated;
-- The change log table is kept as the record of what Claude changed.
