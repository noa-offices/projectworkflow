-- =====================================================================================
-- PROPOSED, NOT APPLIED: let Claude (the connector) save DRAFTS that a person reviews.
--
-- In plain words:
--  * A new table, mcp_drafts, holds drafts Claude prepares: today a product template JSON,
--    later quotation drafts (the "kind" column is ready for that; only 'product_template'
--    is allowed until a later phase adds 'quotation').
--  * Claude can write ONLY through two functions, mcp_save_draft and mcp_set_draft_status.
--    Every other connector request stays read-only, exactly as today.
--  * A draft changes nothing in the Product Library. A person opens it in Smart Setup,
--    reviews it and saves the template themselves.
--  * Each person sees and changes only their own drafts. Nobody can delete a draft
--    (a discarded draft keeps its row as a record).
--
-- Needs mcp_connector_readonly.sql to be applied first (it is, since 2026-12-25).
-- Undo is at the bottom.
-- =====================================================================================

begin;

-- -------------------------------------------------------------------------------------
-- PART 1. The table.
-- -------------------------------------------------------------------------------------
create table if not exists public.mcp_drafts (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'product_template' check (kind in ('product_template')),
  created_by uuid not null default auth.uid() references public.profiles(id),
  brand_id uuid references public.brands(id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  focus text check (focus is null or char_length(focus) <= 60),
  payload jsonb not null check (pg_column_size(payload) <= 1572864),
  check_report jsonb,
  status text not null default 'pending' check (status in ('pending', 'applied', 'discarded')),
  applied_record_id uuid,
  source text not null default 'claude_mcp' check (source in ('claude_mcp')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mcp_drafts_owner_idx on public.mcp_drafts (created_by, status, created_at desc);

drop trigger if exists set_mcp_drafts_updated_at on public.mcp_drafts;
create trigger set_mcp_drafts_updated_at before update on public.mcp_drafts
  for each row execute function public.set_updated_at();

alter table public.mcp_drafts enable row level security;

-- Who may hold drafts: the roles that can work in the Product Library.
drop policy if exists mcp_drafts_select_own on public.mcp_drafts;
create policy mcp_drafts_select_own on public.mcp_drafts for select to authenticated
  using (created_by = (select auth.uid()));

drop policy if exists mcp_drafts_insert_own on public.mcp_drafts;
create policy mcp_drafts_insert_own on public.mcp_drafts for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and status = 'pending'
    and ((select public.current_user_can_manage_records()) or (select public.current_user_is_sales_coordinator()))
  );

drop policy if exists mcp_drafts_update_own on public.mcp_drafts;
create policy mcp_drafts_update_own on public.mcp_drafts for update to authenticated
  using (created_by = (select auth.uid()) and status = 'pending')
  with check (
    created_by = (select auth.uid())
    and ((select public.current_user_can_manage_records()) or (select public.current_user_is_sales_coordinator()))
  );
-- No delete policy on purpose.

revoke all on public.mcp_drafts from anon;
grant select, insert, update on public.mcp_drafts to authenticated;


-- -------------------------------------------------------------------------------------
-- PART 2. The only two ways Claude can write. SECURITY INVOKER: RLS above still applies,
-- and the restrictive "no write" rules on every other table still block anything else.
-- -------------------------------------------------------------------------------------

-- Save a new draft, or replace the payload of one of your own pending drafts.
create or replace function public.mcp_save_draft(
  p_kind text,
  p_title text,
  p_payload jsonb,
  p_check_report jsonb default null,
  p_brand_id uuid default null,
  p_focus text default null,
  p_draft_id uuid default null
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_draft_id is null then
    insert into public.mcp_drafts (kind, title, payload, check_report, brand_id, focus)
    values (p_kind, p_title, p_payload, p_check_report, p_brand_id, p_focus)
    returning id into v_id;
  else
    update public.mcp_drafts
       set title = p_title, payload = p_payload, check_report = p_check_report,
           brand_id = p_brand_id, focus = p_focus
     where id = p_draft_id and kind = p_kind and status = 'pending'
     returning id into v_id;
    if v_id is null then
      raise exception 'Draft not found, not yours, or no longer pending.';
    end if;
  end if;
  return v_id;
end
$$;

-- Claude may only discard. Marking a draft applied happens in the app, after a person saves.
create or replace function public.mcp_set_draft_status(p_draft_id uuid, p_status text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_status <> 'discarded' then
    raise exception 'Only discarded is allowed here.';
  end if;
  update public.mcp_drafts set status = 'discarded'
   where id = p_draft_id and status = 'pending'
   returning id into v_id;
  if v_id is null then
    raise exception 'Draft not found, not yours, or no longer pending.';
  end if;
  return v_id;
end
$$;

revoke all on function public.mcp_save_draft(text, text, jsonb, jsonb, uuid, text, uuid) from public, anon;
revoke all on function public.mcp_set_draft_status(uuid, text) from public, anon;
grant execute on function public.mcp_save_draft(text, text, jsonb, jsonb, uuid, text, uuid) to authenticated;
grant execute on function public.mcp_set_draft_status(uuid, text) to authenticated;


-- -------------------------------------------------------------------------------------
-- PART 3. Open the read-only lock for exactly those two function calls (POST only).
-- Everything else a connector token sends stays in a read-only transaction.
-- request.path is accepted with or without the leading slash.
-- -------------------------------------------------------------------------------------
create or replace function mcp_guard.check_request()
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not mcp_guard.is_connector_token() then
    return;
  end if;

  if pg_catalog.current_setting('request.method', true) = 'POST'
     and pg_catalog.ltrim(coalesce(pg_catalog.current_setting('request.path', true), ''), '/')
         in ('rpc/mcp_save_draft', 'rpc/mcp_set_draft_status') then
    return;
  end if;

  perform pg_catalog.set_config('transaction_read_only', 'on', true);
end
$$;

grant execute on function mcp_guard.check_request() to anon, authenticated, service_role, authenticator;

notify pgrst, 'reload schema';
notify pgrst, 'reload config';

commit;


-- -------------------------------------------------------------------------------------
-- CHECKS after running (read only):
-- -------------------------------------------------------------------------------------
-- select relrowsecurity from pg_class where oid = 'public.mcp_drafts'::regclass;          -- true
-- select polname from pg_policy where polrelid = 'public.mcp_drafts'::regclass order by 1; -- 3 policies, none mcp_connector_no_*
-- select pg_get_functiondef('mcp_guard.check_request'::regprocedure);


-- -------------------------------------------------------------------------------------
-- UNDO (only if needed). Puts the lock back to fully read-only, then removes the rest.
-- -------------------------------------------------------------------------------------
-- begin;
-- create or replace function mcp_guard.check_request() returns void language plpgsql set search_path = '' as $u$
-- begin
--   if not mcp_guard.is_connector_token() then return; end if;
--   perform pg_catalog.set_config('transaction_read_only', 'on', true);
-- end $u$;
-- drop function if exists public.mcp_set_draft_status(uuid, text);
-- drop function if exists public.mcp_save_draft(text, text, jsonb, jsonb, uuid, text, uuid);
-- drop table if exists public.mcp_drafts;
-- notify pgrst, 'reload schema';
-- notify pgrst, 'reload config';
-- commit;
