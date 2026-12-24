-- PROPOSED - NOT APPLIED. Tax invoices from client payment stages.
-- Requires migrations up to 20261109100000 (client payment schedule) and company_settings (043).
-- Adds only: new tables, functions and policies, plus four empty columns (and one check on
-- them) on public.clients. No existing row, column, table, policy or function is changed or dropped.
-- Numbering is TEST-0001, TEST-0002... until the real TI numbering is set up before go-live.
--
-- Writes go through the SECURITY DEFINER functions below (same pattern as 089):
-- authenticated users get SELECT only on invoices, lines and counters.

begin;

-- 1. Client fields needed later for UAE e-invoicing (all optional) ---------------
alter table public.clients
  add column if not exists emirate_code text,
  add column if not exists legal_registration_type text,
  add column if not exists legal_registration_number text,
  add column if not exists legal_registration_authority text;

alter table public.clients add constraint clients_emirate_code_check
  check (emirate_code is null or emirate_code in ('AUH','DXB','SHJ','AJM','UAQ','RAK','FUJ'));

-- 2. Invoice settings (bank, cheque payee, footer) ---------------
-- Separate from company_settings on purpose: procurement_manager can update
-- company_settings, and must not be able to change the bank account on invoices.
-- NOA's TRN and name stay in company_settings.
create table public.tax_invoice_settings (
  id boolean primary key default true check (id),
  cheque_payee text,
  bank_account_name text,
  bank_account_number text,
  bank_swift text,
  bank_iban text,
  bank_name text,
  bank_branch text,
  footer_text text,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

-- Single test sequence. The real numbering replaces this before go-live.
create table public.tax_invoice_counters (
  id boolean primary key default true check (id),
  next_number integer not null check (next_number > 0)
);
insert into public.tax_invoice_counters (next_number) values (1);

-- 3. Invoices -------------------------------------------------------------------
create table public.tax_invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text unique,
  sequence_no integer,
  status text not null default 'draft' check (status in ('draft','finalised','cancelled')),
  quotation_id uuid not null references public.quotations(id) on delete restrict,
  project_id uuid references public.projects(id) on delete restrict,
  client_id uuid not null references public.clients(id) on delete restrict,
  order_no text not null,
  -- SET NULL keeps today's behaviour: a stage can still be deleted. stage_title keeps the history.
  payment_stage_id uuid references public.client_payment_installments(id) on delete set null,
  stage_title text,
  quotation_no text,
  invoice_date date not null,
  do_number text,
  lpo_number text,
  lpo_date date,
  client_company_name text not null,
  client_trn text,
  client_contact_name text,
  client_address text,
  client_city text,
  client_emirate_code text,
  client_phone text,
  client_legal_registration_type text,
  client_legal_registration_number text,
  client_legal_registration_authority text,
  seller_snapshot jsonb,            -- TRN, name, bank and footer as they were when finalised
  currency text not null default 'AED' check (currency = 'AED'),
  subtotal numeric(14,2) not null default 0,
  vat_amount numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  amount_in_words text,
  finalised_at timestamptz,
  finalised_by uuid references public.profiles(id),
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles(id),
  cancel_reason text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- reserved for the Wafeq phase
  wafeq_document_id text,
  wafeq_status text,
  wafeq_tax_status text,
  wafeq_last_error text,
  einvoice_submitted_at timestamptz,
  constraint tax_invoices_finalised_check check (
    status <> 'finalised'
    or (invoice_number is not null and sequence_no is not null
        and finalised_at is not null and finalised_by is not null and seller_snapshot is not null)
  )
);

create index tax_invoices_order_no_idx on public.tax_invoices (order_no, created_at);
create index tax_invoices_quotation_idx on public.tax_invoices (quotation_id);
create index tax_invoices_client_idx on public.tax_invoices (client_id);
create index tax_invoices_project_idx on public.tax_invoices (project_id);
-- One live invoice per stage; a cancelled one frees the stage.
create unique index tax_invoices_one_live_per_stage_idx on public.tax_invoices (payment_stage_id)
  where payment_stage_id is not null and status <> 'cancelled';

create table public.tax_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.tax_invoices(id) on delete restrict,
  line_no integer not null check (line_no > 0),
  description text not null check (length(btrim(description)) > 0),
  qty numeric(12,3) not null default 1 check (qty > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  amount numeric(14,2) not null check (amount >= 0),
  vat_rate numeric(5,2) not null default 5 check (vat_rate in (0,5)),
  vat_amount numeric(14,2) not null check (vat_amount >= 0),
  net_total numeric(14,2) not null check (net_total >= 0),
  tax_category text not null check (tax_category in ('S','Z')),
  price_includes_vat boolean not null default false,
  constraint tax_invoice_lines_line_unique unique (invoice_id, line_no),
  constraint tax_invoice_lines_category_check check ((tax_category = 'S') = (vat_rate = 5))
);

-- 4. Locking --------------------------------------------------------------------
-- Once an invoice leaves draft, only the Wafeq fields, the stage link and
-- (finalised -> cancelled) the cancellation fields may change. Nothing is deleted.
create function public.tax_invoices_guard()
returns trigger language plpgsql set search_path = public as $$
declare
  v_free text[] := array['payment_stage_id','wafeq_document_id','wafeq_status','wafeq_tax_status',
                         'wafeq_last_error','einvoice_submitted_at','updated_at'];
begin
  if tg_op = 'DELETE' then raise exception 'Invoices cannot be deleted. Cancel instead.'; end if;
  if old.status = 'draft' then return new; end if;
  if old.status = 'finalised' and new.status = 'cancelled' then
    v_free := v_free || array['status','cancelled_at','cancelled_by','cancel_reason'];
  end if;
  if (to_jsonb(new) - v_free) is distinct from (to_jsonb(old) - v_free) then
    raise exception 'A % invoice cannot be edited.', old.status;
  end if;
  return new;
end; $$;

create trigger tax_invoices_guard before update or delete on public.tax_invoices
for each row execute function public.tax_invoices_guard();

create function public.tax_invoice_lines_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if exists (select 1 from public.tax_invoices
             where id in (case when tg_op <> 'INSERT' then old.invoice_id end,
                          case when tg_op <> 'DELETE' then new.invoice_id end)
               and status <> 'draft') then
    raise exception 'Lines of a finalised or cancelled invoice cannot be changed.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end; $$;

create trigger tax_invoice_lines_guard before insert or update or delete on public.tax_invoice_lines
for each row execute function public.tax_invoice_lines_guard();

-- 5. Permissions ----------------------------------------------------------------
-- Same people who can see client payments today (system_owner, admin_manager).
create function public.current_user_can_manage_tax_invoices()
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_user_can_view_client_payments();
$$;

alter table public.tax_invoices enable row level security;
alter table public.tax_invoice_lines enable row level security;
alter table public.tax_invoice_counters enable row level security;
alter table public.tax_invoice_settings enable row level security;

create policy tax_invoices_select on public.tax_invoices for select to authenticated
  using ((select public.current_user_can_manage_tax_invoices()));
create policy tax_invoice_lines_select on public.tax_invoice_lines for select to authenticated
  using ((select public.current_user_can_manage_tax_invoices()));
create policy tax_invoice_counters_select on public.tax_invoice_counters for select to authenticated
  using ((select public.current_user_can_manage_tax_invoices()));
create policy tax_invoice_settings_select on public.tax_invoice_settings for select to authenticated
  using ((select public.current_user_can_manage_tax_invoices()));
create policy tax_invoice_settings_insert on public.tax_invoice_settings for insert to authenticated
  with check ((select public.current_user_can_manage_tax_invoices()));
create policy tax_invoice_settings_update on public.tax_invoice_settings for update to authenticated
  using ((select public.current_user_can_manage_tax_invoices()))
  with check ((select public.current_user_can_manage_tax_invoices()));

revoke all on public.tax_invoices, public.tax_invoice_lines, public.tax_invoice_counters,
  public.tax_invoice_settings from anon, authenticated;
grant select on public.tax_invoices, public.tax_invoice_lines, public.tax_invoice_counters to authenticated;
grant select, insert, update on public.tax_invoice_settings to authenticated;

-- 6. Private helpers (not callable by clients) ----------------------------------
create function public.tax_invoice_copy_client(p_invoice_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.tax_invoices i set
    client_company_name = c.company_name, client_trn = c.trn, client_contact_name = c.contact_person,
    client_address = c.address, client_city = c.city, client_emirate_code = c.emirate_code,
    client_phone = c.phone, client_legal_registration_type = c.legal_registration_type,
    client_legal_registration_number = c.legal_registration_number,
    client_legal_registration_authority = c.legal_registration_authority, updated_at = now()
  from public.clients c
  where i.id = p_invoice_id and c.id = i.client_id and i.status = 'draft';
$$;

-- p_lines: [{description, qty, unit_price, vat_rate}] (price before VAT), or
--          [{description, gross_amount, vat_rate}]   (amount already includes VAT, qty 1).
create function public.tax_invoice_replace_lines(p_invoice_id uuid, p_lines jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_line jsonb;
  v_no bigint;
  v_rate numeric;
  v_qty numeric(12,3);
  v_price numeric(14,2);
  v_amount numeric(14,2);
  v_vat numeric(14,2);
  v_net numeric(14,2);
  v_incl boolean;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'At least one line is required.';
  end if;
  delete from public.tax_invoice_lines where invoice_id = p_invoice_id;
  for v_line, v_no in select value, ordinality from jsonb_array_elements(p_lines) with ordinality loop
    v_rate := coalesce((v_line ->> 'vat_rate')::numeric, 5);
    v_qty := coalesce((v_line ->> 'qty')::numeric, 1);
    v_incl := v_line ->> 'gross_amount' is not null;
    if v_incl then
      if v_qty <> 1 then raise exception 'A VAT-inclusive line must have quantity 1.'; end if;
      v_net := round((v_line ->> 'gross_amount')::numeric, 2);
      v_vat := round(v_net * v_rate / (100 + v_rate), 2);
      v_amount := v_net - v_vat;
      v_price := v_amount;
    else
      v_price := round((v_line ->> 'unit_price')::numeric, 2);
      v_amount := round(v_qty * v_price, 2);
      v_vat := round(v_qty * v_price * v_rate / 100, 2);
      v_net := v_amount + v_vat;
    end if;
    insert into public.tax_invoice_lines (invoice_id, line_no, description, qty, unit_price, amount,
      vat_rate, vat_amount, net_total, tax_category, price_includes_vat)
    values (p_invoice_id, v_no, btrim(v_line ->> 'description'), v_qty, v_price, v_amount,
      v_rate, v_vat, v_net, case when v_rate = 0 then 'Z' else 'S' end, v_incl);
  end loop;
  update public.tax_invoices i set subtotal = s.amount, vat_amount = s.vat, total = s.net, updated_at = now()
  from (select sum(amount) as amount, sum(vat_amount) as vat, sum(net_total) as net
        from public.tax_invoice_lines where invoice_id = p_invoice_id) s
  where i.id = p_invoice_id;
end; $$;

-- 7. Public operations ----------------------------------------------------------
create function public.create_tax_invoice_draft(
  p_payment_stage_id uuid,
  p_invoice_date date,
  p_lines jsonb
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_stage public.client_payment_installments%rowtype;
  v_order_no text;
  v_quotation public.quotations%rowtype;
  v_id uuid;
begin
  if not public.current_user_can_manage_tax_invoices() then raise exception 'Forbidden.'; end if;

  select * into v_stage from public.client_payment_installments where id = p_payment_stage_id for update;
  if not found then raise exception 'Payment stage not found.'; end if;
  if v_stage.status_override is not null then
    raise exception 'A waived or cancelled stage cannot be invoiced.';
  end if;

  select s.order_no into v_order_no from public.client_payment_schedules s where s.id = v_stage.schedule_id;
  select q.* into v_quotation
  from public.quotations q
  join public.client_payment_schedules s on s.quotation_id = q.id
  where s.id = v_stage.schedule_id and q.status = 'client_confirmed' and q.is_active = true;
  if not found then raise exception 'Confirmed quotation not found.'; end if;
  if v_quotation.layout_settings ->> 'projectCancelledAt' is not null then
    raise exception 'This Project File is cancelled.';
  end if;
  if coalesce(nullif(btrim(v_quotation.currency), ''), 'AED') <> 'AED' then
    raise exception 'Tax invoices are AED only.';
  end if;

  insert into public.tax_invoices (quotation_id, project_id, client_id, order_no, payment_stage_id,
    stage_title, quotation_no, invoice_date, client_company_name, created_by)
  values (v_quotation.id, v_quotation.project_id, v_quotation.client_id, v_order_no, v_stage.id,
    v_stage.title, v_quotation.quotation_no,
    coalesce(p_invoice_date, (now() at time zone 'Asia/Dubai')::date), '', auth.uid())
  returning id into v_id;

  perform public.tax_invoice_copy_client(v_id);
  perform public.tax_invoice_replace_lines(v_id, p_lines);
  return v_id;
end; $$;

create function public.update_tax_invoice_draft(
  p_invoice_id uuid,
  p_invoice_date date,
  p_do_number text,
  p_lpo_number text,
  p_lpo_date date,
  p_lines jsonb
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_status text;
begin
  if not public.current_user_can_manage_tax_invoices() then raise exception 'Forbidden.'; end if;
  select status into v_status from public.tax_invoices where id = p_invoice_id for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v_status <> 'draft' then raise exception 'Only a draft invoice can be edited.'; end if;
  if p_invoice_date is null then raise exception 'Invoice date is required.'; end if;

  update public.tax_invoices set invoice_date = p_invoice_date,
    do_number = nullif(btrim(p_do_number), ''), lpo_number = nullif(btrim(p_lpo_number), ''),
    lpo_date = p_lpo_date, updated_at = now()
  where id = p_invoice_id;
  perform public.tax_invoice_copy_client(p_invoice_id);  -- picks up corrected client details
  perform public.tax_invoice_replace_lines(p_invoice_id, p_lines);
end; $$;

-- p_expected_total is the total the words were written for; it stops a stale screen finalising.
create function public.finalise_tax_invoice(
  p_invoice_id uuid,
  p_expected_total numeric,
  p_amount_in_words text
)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_invoice public.tax_invoices%rowtype;
  v_settings public.tax_invoice_settings%rowtype;
  v_company public.company_settings%rowtype;
  v_sequence integer;
  v_number text;
begin
  if not public.current_user_can_manage_tax_invoices() then raise exception 'Forbidden.'; end if;
  select * into v_invoice from public.tax_invoices where id = p_invoice_id for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v_invoice.status <> 'draft' then raise exception 'Only a draft invoice can be finalised.'; end if;
  if v_invoice.total <= 0 then raise exception 'Invoice total must be greater than zero.'; end if;
  if p_expected_total is null or round(p_expected_total, 2) <> v_invoice.total then
    raise exception 'The invoice has changed. Reload before finalising.';
  end if;
  if nullif(btrim(p_amount_in_words), '') is null then raise exception 'Amount in words is required.'; end if;

  select * into v_company from public.company_settings limit 1;
  if nullif(btrim(v_company.trn), '') is null then
    raise exception 'Save the company TRN in Company settings first.';
  end if;
  select * into v_settings from public.tax_invoice_settings;
  if not found then raise exception 'Save the invoice settings first.'; end if;

  -- The row lock serialises concurrent finalises; a rollback also returns the number.
  update public.tax_invoice_counters set next_number = next_number + 1
  where id = true
  returning next_number - 1 into v_sequence;
  if v_sequence is null then raise exception 'Invoice numbering is not set up.'; end if;
  v_number := 'TEST-' || case when v_sequence < 10000 then lpad(v_sequence::text, 4, '0') else v_sequence::text end;

  perform public.tax_invoice_copy_client(p_invoice_id);
  update public.tax_invoices set status = 'finalised', invoice_number = v_number,
    sequence_no = v_sequence, amount_in_words = btrim(p_amount_in_words),
    seller_snapshot = to_jsonb(v_settings) - array['id','updated_by','updated_at']
      || jsonb_build_object('company_name', v_company.company_name, 'trn', btrim(v_company.trn)),
    finalised_at = now(), finalised_by = auth.uid(), updated_at = now()
  where id = p_invoice_id;
  return v_number;
end; $$;

-- Cancels a draft or a finalised invoice. The number stays on the row and is never reused.
create function public.cancel_tax_invoice(p_invoice_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_invoice public.tax_invoices%rowtype;
begin
  if not public.current_user_can_manage_tax_invoices() then raise exception 'Forbidden.'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'A reason is required.'; end if;
  select * into v_invoice from public.tax_invoices where id = p_invoice_id for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v_invoice.status = 'cancelled' then raise exception 'Invoice is already cancelled.'; end if;
  if v_invoice.wafeq_document_id is not null then
    raise exception 'This invoice was sent as an e-invoice. It needs a credit note.';
  end if;
  update public.tax_invoices set status = 'cancelled', cancel_reason = btrim(p_reason),
    cancelled_at = now(), cancelled_by = auth.uid(), updated_at = now()
  where id = p_invoice_id;
end; $$;

-- 8. Function grants ------------------------------------------------------------
revoke all on function
  public.tax_invoices_guard(),
  public.tax_invoice_lines_guard(),
  public.tax_invoice_copy_client(uuid),
  public.tax_invoice_replace_lines(uuid, jsonb)
from public, anon, authenticated;

revoke all on function
  public.current_user_can_manage_tax_invoices(),
  public.create_tax_invoice_draft(uuid, date, jsonb),
  public.update_tax_invoice_draft(uuid, date, text, text, date, jsonb),
  public.finalise_tax_invoice(uuid, numeric, text),
  public.cancel_tax_invoice(uuid, text)
from public, anon;

grant execute on function
  public.current_user_can_manage_tax_invoices(),
  public.create_tax_invoice_draft(uuid, date, jsonb),
  public.update_tax_invoice_draft(uuid, date, text, text, date, jsonb),
  public.finalise_tax_invoice(uuid, numeric, text),
  public.cancel_tax_invoice(uuid, text)
to authenticated;

commit;
