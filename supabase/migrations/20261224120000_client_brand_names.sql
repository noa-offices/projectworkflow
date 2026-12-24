-- client_brand_names: names staff can pick as the CLIENT-FACING brand, each with an optional default country.
--
-- NOT applied automatically. Convenience list only; quotations store the text, never the id.
-- Procurement, RFQ, PO, reports, PDFs read nothing from this table.
--
-- Safe to run twice. Renaming or switching off a name changes no quotation or document.

create table if not exists public.client_brand_names (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  default_country text check (default_country is null or char_length(btrim(default_country)) between 1 and 80),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

-- One entry per name, ignoring case and surrounding spaces.
create unique index if not exists client_brand_names_name_key on public.client_brand_names (lower(btrim(name)));

-- Trim what is stored and record who last changed it.
create or replace function public.client_brand_names_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.name := btrim(new.name);
  new.default_country := nullif(btrim(new.default_country), '');
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists client_brand_names_touch on public.client_brand_names;
create trigger client_brand_names_touch before insert or update on public.client_brand_names
  for each row execute function public.client_brand_names_touch();

create or replace function public.client_brand_names_can_use()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_user_is_active()
    and public.current_user_role() in ('system_owner','admin_manager','procurement_manager','sales_designer','sales_coordinator','designer'), false);
$$;

create or replace function public.client_brand_names_can_manage()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_user_is_active()
    and public.current_user_role() in ('system_owner','admin_manager','procurement_manager'), false);
$$;

alter table public.client_brand_names enable row level security;

drop policy if exists client_brand_names_select on public.client_brand_names;
create policy client_brand_names_select on public.client_brand_names for select to authenticated
  using ((select public.client_brand_names_can_use()));

drop policy if exists client_brand_names_insert on public.client_brand_names;
create policy client_brand_names_insert on public.client_brand_names for insert to authenticated
  with check ((select public.client_brand_names_can_use()) and is_active = true);

drop policy if exists client_brand_names_update on public.client_brand_names;
create policy client_brand_names_update on public.client_brand_names for update to authenticated
  using ((select public.client_brand_names_can_manage()))
  with check ((select public.client_brand_names_can_manage()));

-- No policy for removing rows: a name is switched off instead.
revoke all on public.client_brand_names from public, anon, authenticated;
grant select, insert, update on public.client_brand_names to authenticated;

revoke all on function public.client_brand_names_can_use(), public.client_brand_names_can_manage(), public.client_brand_names_touch()
  from public, anon, authenticated;
grant execute on function public.client_brand_names_can_use(), public.client_brand_names_can_manage() to authenticated;   -- needed by the policies
