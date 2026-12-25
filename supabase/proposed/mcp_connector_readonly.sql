-- =====================================================================================
-- PROPOSED, NOT APPLIED: make connector sign-ins (Claude) read-only in the database.
-- Review it, then run it yourself in the Supabase SQL editor.
--
-- How a connector sign-in is recognised: its token carries a "client_id". A normal
-- sign-in to the website does not. Everything below does nothing for normal sign-ins.
-- =====================================================================================


-- -------------------------------------------------------------------------------------
-- STEP 0. Look before you run. These only read.
-- -------------------------------------------------------------------------------------
-- 0a. Is a "pre-request" function already configured? If you see pgrst.db_pre_request
--     pointing at something other than mcp_guard.check_request, STOP: this script would
--     replace it. (Part 1 also refuses to run in that case.)
select rolname, rolconfig from pg_roles where rolname = 'authenticator';

-- 0b. Public tables without row level security. Part 2 has no effect on these;
--     Part 1 still covers them. (Do not switch RLS on for them just because of this.)
select tablename from pg_tables where schemaname = 'public' and not rowsecurity order by 1;


begin;

-- -------------------------------------------------------------------------------------
-- PART 1. The main lock: every API request made with a connector token runs in a
-- READ-ONLY database transaction.
--
-- In plain words: before each request to the Supabase data API (tables, views, RPC
-- functions and GraphQL), Postgres calls our function. For a connector token it switches
-- the transaction to read-only. Nothing inside that request can write after that, not
-- even a SECURITY DEFINER function that ignores RLS, and it cannot switch itself back.
-- New tables and functions you add later are covered automatically.
-- -------------------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from pg_roles r, unnest(coalesce(r.rolconfig, '{}')) as setting
    where r.rolname = 'authenticator'
      and setting like 'pgrst.db_pre_request=%'
      and setting <> 'pgrst.db_pre_request=mcp_guard.check_request'
  ) then
    raise exception 'Another pre-request function is already configured. Stop and merge the two by hand.';
  end if;
end $$;

create schema if not exists mcp_guard;

-- "Was this request made with a connector token?"
create or replace function mcp_guard.is_connector_token()
returns boolean
language sql
stable
as $$
  select coalesce(nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'client_id', '') <> ''
$$;

create or replace function mcp_guard.check_request()
returns void
language plpgsql
as $$
begin
  if not mcp_guard.is_connector_token() then
    return;
  end if;

  -- >>> PHASE 2 GOES HERE <<<
  -- To let Claude save product drafts, allow exactly that one table and nothing else:
  --
  --   if pg_catalog.current_setting('request.path', true) = '/product_import_drafts'
  --      and pg_catalog.current_setting('request.method', true) in ('POST', 'PATCH') then
  --     return;
  --   end if;

  perform pg_catalog.set_config('transaction_read_only', 'on', true);
end
$$;

-- The API roles must be allowed to call these, or EVERY request to your database fails.
grant usage on schema mcp_guard to anon, authenticated, service_role, authenticator;
grant execute on all functions in schema mcp_guard to anon, authenticated, service_role, authenticator;

alter role authenticator set pgrst.db_pre_request = 'mcp_guard.check_request';


-- -------------------------------------------------------------------------------------
-- PART 2. Second lock on the tables themselves: RLS rules that refuse writes.
--
-- In plain words: "restrictive" means these are added on top of your existing rules and
-- can only take permission away. A connector token cannot insert, update or delete in any
-- public table. An update or delete is silently matched to zero rows; an insert errors.
-- These do NOT stop SECURITY DEFINER functions (Part 1 does).
-- Run this part again after adding new tables.
-- -------------------------------------------------------------------------------------
do $$
declare
  t record;
begin
  for t in
    select tablename from pg_tables
    where schemaname = 'public'
      and tablename <> 'product_import_drafts'   -- PHASE 2: this table gets its own rules
  loop
    execute format('drop policy if exists mcp_connector_no_insert on public.%I', t.tablename);
    execute format('drop policy if exists mcp_connector_no_update on public.%I', t.tablename);
    execute format('drop policy if exists mcp_connector_no_delete on public.%I', t.tablename);
    execute format('create policy mcp_connector_no_insert on public.%I as restrictive for insert to authenticated with check (not (select mcp_guard.is_connector_token()))', t.tablename);
    execute format('create policy mcp_connector_no_update on public.%I as restrictive for update to authenticated using (not (select mcp_guard.is_connector_token())) with check (not (select mcp_guard.is_connector_token()))', t.tablename);
    execute format('create policy mcp_connector_no_delete on public.%I as restrictive for delete to authenticated using (not (select mcp_guard.is_connector_token()))', t.tablename);
  end loop;
end $$;


-- -------------------------------------------------------------------------------------
-- PART 3. Files (Storage).
--
-- In plain words: file uploads do not go through the data API, so Part 1 never sees
-- them. These rules stop a connector token from uploading, replacing, moving or deleting
-- files, and from creating or changing buckets. Reading files stays as it is today.
-- -------------------------------------------------------------------------------------
drop policy if exists mcp_connector_no_insert on storage.objects;
drop policy if exists mcp_connector_no_update on storage.objects;
drop policy if exists mcp_connector_no_delete on storage.objects;
create policy mcp_connector_no_insert on storage.objects as restrictive for insert to authenticated
  with check (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_update on storage.objects as restrictive for update to authenticated
  using (not (select mcp_guard.is_connector_token())) with check (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_delete on storage.objects as restrictive for delete to authenticated
  using (not (select mcp_guard.is_connector_token()));

drop policy if exists mcp_connector_no_insert on storage.buckets;
drop policy if exists mcp_connector_no_update on storage.buckets;
drop policy if exists mcp_connector_no_delete on storage.buckets;
create policy mcp_connector_no_insert on storage.buckets as restrictive for insert to authenticated
  with check (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_update on storage.buckets as restrictive for update to authenticated
  using (not (select mcp_guard.is_connector_token())) with check (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_delete on storage.buckets as restrictive for delete to authenticated
  using (not (select mcp_guard.is_connector_token()));

commit;

-- Tell the API to pick up the new setting.
notify pgrst, 'reload config';


-- -------------------------------------------------------------------------------------
-- CHECK IT (straight after running). Open the website and confirm it still loads data.
-- Then run this block by itself: it must show "on", and it changes nothing.
-- -------------------------------------------------------------------------------------
-- begin;
--   set local role authenticated;
--   set local request.jwt.claims = '{"role":"authenticated","client_id":"test"}';
--   select mcp_guard.check_request();
--   show transaction_read_only;          -- expected: on
-- rollback;
-- Repeat without "client_id" in the claims: expected: off.


-- -------------------------------------------------------------------------------------
-- UNDO. If the website stops loading data, run the first two lines immediately.
-- -------------------------------------------------------------------------------------
-- alter role authenticator reset pgrst.db_pre_request;
-- notify pgrst, 'reload config';
--
-- Removing the rules as well:
-- do $$
-- declare p record;
-- begin
--   for p in select schemaname, tablename, policyname from pg_policies where policyname like 'mcp\_connector\_no\_%' loop
--     execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
--   end loop;
-- end $$;
-- drop schema mcp_guard cascade;


-- -------------------------------------------------------------------------------------
-- WHAT THIS DOES NOT COVER (database rules cannot reach these)
--   * Supabase Auth itself: a connector token may still call the account endpoints for
--     its own user, for example to change that user's metadata or ask for an email or
--     password change.
--   * The website's own server code that writes with the service-role key. If someone
--     turned a connector token into a browser session, those writes would not be stopped
--     here. This needs a check in the app.
--   * Edge Functions, if any are added later.
-- -------------------------------------------------------------------------------------
