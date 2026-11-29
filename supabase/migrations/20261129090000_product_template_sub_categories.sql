-- product_template_sub_categories
-- Extra sub categories for a product template. The template keeps ONE main
-- category and a PRIMARY sub category in product_templates.sub_category_id
-- (the first selected sub). This table holds only the OTHER selected subs and
-- is used for category filters/search only. Existing templates have no rows.
-- Quotations, snapshots, totals, reports, sorting, Gallery and NOA stay
-- primary-only.

create table if not exists public.product_template_sub_categories (
  id uuid primary key default gen_random_uuid(),
  product_template_id uuid not null
    references public.product_templates(id) on delete cascade,
  sub_category_id uuid not null
    references public.product_categories(id) on delete cascade,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid(),
  unique (product_template_id, sub_category_id)
);

-- The unique constraint already indexes (product_template_id, ...), so a
-- separate template-only index would be redundant.
create index if not exists pt_sub_categories_sub_idx
on public.product_template_sub_categories (sub_category_id);

-- Integrity rules (safety net; the save action gives the friendly messages).
create or replace function public.pt_sub_categories_validate()
returns trigger
language plpgsql
set search_path = public
as $fn$
declare
  v_template record;
  v_sub record;
begin
  select brand_id, main_category_id, sub_category_id
    into v_template
  from public.product_templates
  where id = new.product_template_id;

  if not found then
    raise exception 'Sub category: template not found.';
  end if;

  if v_template.main_category_id is null then
    raise exception 'Sub category: choose a main category on the template first.';
  end if;

  select brand_id, parent_id into v_sub
  from public.product_categories
  where id = new.sub_category_id;

  if not found or v_sub.parent_id is null then
    raise exception 'Sub category: must be a sub category, not a main category.';
  end if;

  if v_sub.parent_id <> v_template.main_category_id then
    raise exception 'Sub category: must belong to the template main category.';
  end if;

  if v_sub.brand_id <> v_template.brand_id then
    raise exception 'Sub category: must be of the same brand as the template.';
  end if;

  if new.sub_category_id is not distinct from v_template.sub_category_id then
    raise exception 'Sub category: this is already the primary sub category.';
  end if;

  return new;
end;
$fn$;

drop trigger if exists pt_sub_categories_validate_trg
on public.product_template_sub_categories;

create trigger pt_sub_categories_validate_trg
before insert or update on public.product_template_sub_categories
for each row execute function public.pt_sub_categories_validate();

-- Replace the extra subs of one template in a single transaction.
-- Caller rights (NOT security definer): RLS and the trigger still apply.
create or replace function public.replace_product_template_sub_categories(
  p_template_id uuid,
  p_sub_ids uuid[]
)
returns void
language plpgsql
set search_path = public
as $fn$
begin
  delete from public.product_template_sub_categories
  where product_template_id = p_template_id;

  insert into public.product_template_sub_categories
    (product_template_id, sub_category_id, sort_order)
  select p_template_id, sub_id, ord - 1
  from unnest(coalesce(p_sub_ids, '{}'::uuid[])) with ordinality as u(sub_id, ord);
end;
$fn$;

revoke all on function public.replace_product_template_sub_categories(uuid, uuid[]) from public, anon;
grant execute on function public.replace_product_template_sub_categories(uuid, uuid[]) to authenticated;

-- RLS
alter table public.product_template_sub_categories enable row level security;

-- Read: same rule as product_templates. The subquery runs under the caller's
-- own RLS, so a row is visible exactly when its template is visible.
drop policy if exists pt_sub_categories_select on public.product_template_sub_categories;
create policy pt_sub_categories_select
on public.product_template_sub_categories
for select to authenticated
using (
  exists (
    select 1 from public.product_templates t
    where t.id = product_template_sub_categories.product_template_id
  )
);

-- Write: same people who can insert/update templates (record managers and the
-- sales coordinator; both helpers require an active account).
drop policy if exists pt_sub_categories_insert on public.product_template_sub_categories;
create policy pt_sub_categories_insert
on public.product_template_sub_categories
for insert to authenticated
with check (
  public.current_user_can_manage_records()
  or public.current_user_is_sales_coordinator()
);

drop policy if exists pt_sub_categories_update on public.product_template_sub_categories;
create policy pt_sub_categories_update
on public.product_template_sub_categories
for update to authenticated
using (
  public.current_user_can_manage_records()
  or public.current_user_is_sales_coordinator()
)
with check (
  public.current_user_can_manage_records()
  or public.current_user_is_sales_coordinator()
);

-- Delete is needed so a save can replace the rows.
drop policy if exists pt_sub_categories_delete on public.product_template_sub_categories;
create policy pt_sub_categories_delete
on public.product_template_sub_categories
for delete to authenticated
using (
  public.current_user_can_manage_records()
  or public.current_user_is_sales_coordinator()
);

grant select, insert, update, delete
on public.product_template_sub_categories to authenticated;

-- ROLLBACK (run manually; drops only the objects created above):
--   drop function if exists public.replace_product_template_sub_categories(uuid, uuid[]);
--   drop table if exists public.product_template_sub_categories;
--   drop function if exists public.pt_sub_categories_validate();
