-- =====================================================================================
-- PROPOSED, NOT APPLIED: store PDF Extractor price list JSON so Claude can read it through the connector.
--
-- In plain words:
--  * price_list_json_files: one row per uploaded price list (brand, title, list date, file name, item count).
--  * price_list_json_records: one row per item of that file (code, name, section, price, currency, page,
--    and the item exactly as the file had it). Deleting a file deletes its items.
--  * Only brand price reviewers can upload or delete. Product library staff can read.
--  * The connector (Claude) can only READ these tables, never add, change or delete.
--  * PDFs are never stored here.
-- Undo is at the bottom.
-- =====================================================================================
begin;

create table public.price_list_json_files (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  list_date date,
  source_filename text check (source_filename is null or char_length(source_filename) <= 255),
  record_count integer not null default 0 check (record_count between 0 and 60000),
  status text not null default 'uploading' check (status in ('uploading', 'ready')),
  uploaded_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create index price_list_json_files_brand_idx on public.price_list_json_files (brand_id, created_at desc);

create table public.price_list_json_records (
  id bigint generated always as identity primary key,
  file_id uuid not null references public.price_list_json_files(id) on delete cascade,
  position integer not null check (position >= 0),
  code text check (code is null or char_length(code) <= 200),
  name text check (name is null or char_length(name) <= 500),
  section text check (section is null or char_length(section) <= 500),
  price numeric,
  currency text check (currency is null or char_length(currency) <= 10),
  page integer,
  data jsonb not null check (pg_column_size(data) <= 16384),
  search text generated always as (lower(coalesce(code, '') || ' ' || coalesce(name, '') || ' ' || coalesce(section, ''))) stored,
  unique (file_id, position)
);
create index price_list_json_records_code_idx on public.price_list_json_records (file_id, lower(code));

alter table public.price_list_json_files enable row level security;
alter table public.price_list_json_records enable row level security;

create policy price_list_json_files_select on public.price_list_json_files for select to authenticated
  using ((select public.current_user_can_manage_records()) or (select public.current_user_is_sales_coordinator()));
create policy price_list_json_files_insert on public.price_list_json_files for insert to authenticated
  with check ((select public.current_user_can_review_brand_prices()) and uploaded_by = (select auth.uid()));
create policy price_list_json_files_update on public.price_list_json_files for update to authenticated
  using ((select public.current_user_can_review_brand_prices())) with check ((select public.current_user_can_review_brand_prices()));
create policy price_list_json_files_delete on public.price_list_json_files for delete to authenticated
  using ((select public.current_user_can_review_brand_prices()));

create policy price_list_json_records_select on public.price_list_json_records for select to authenticated
  using ((select public.current_user_can_manage_records()) or (select public.current_user_is_sales_coordinator()));
create policy price_list_json_records_insert on public.price_list_json_records for insert to authenticated
  with check ((select public.current_user_can_review_brand_prices())
    and exists (select 1 from public.price_list_json_files f where f.id = file_id and f.status = 'uploading'));
create policy price_list_json_records_delete on public.price_list_json_records for delete to authenticated
  using ((select public.current_user_can_review_brand_prices()));

-- Same lock as every other table: a connector token can never write here.
create policy mcp_connector_no_insert on public.price_list_json_files as restrictive for insert to authenticated with check (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_update on public.price_list_json_files as restrictive for update to authenticated using (not (select mcp_guard.is_connector_token())) with check (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_delete on public.price_list_json_files as restrictive for delete to authenticated using (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_insert on public.price_list_json_records as restrictive for insert to authenticated with check (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_update on public.price_list_json_records as restrictive for update to authenticated using (not (select mcp_guard.is_connector_token())) with check (not (select mcp_guard.is_connector_token()));
create policy mcp_connector_no_delete on public.price_list_json_records as restrictive for delete to authenticated using (not (select mcp_guard.is_connector_token()));

grant select, insert, update, delete on public.price_list_json_files to authenticated;
grant select, insert, delete on public.price_list_json_records to authenticated;

commit;

-- UNDO (deletes every uploaded price list JSON):
-- begin; drop table if exists public.price_list_json_records; drop table if exists public.price_list_json_files; commit;
