-- APPLIED to live DB on 23 Dec 2026. Wafeq UAE e-invoicing (SANDBOX) for NOA tax invoices.
-- Requires tax_invoices.sql and tax_invoices_fix_finalise.sql (both applied).
-- Adds two tables, five empty columns, two indexes and one function on tax_invoices, and
-- replaces two of its functions (lock guard and cancel). No existing row is changed or removed.
--
-- Already on tax_invoices and reused: wafeq_document_id, wafeq_status, wafeq_tax_status,
-- wafeq_last_error, einvoice_submitted_at.
-- wafeq_status: sending | queued | reporting_only | delivered | failed | refused

begin;

-- 1. The connected taxpayer. No access or refresh tokens are stored. ----------------
create table public.wafeq_connections (
  environment text primary key check (environment = 'sandbox'),
  taxpayer_id text not null,
  grant_id text not null,
  tin text,
  taxpayer_name text,
  scope text,
  connected_at timestamptz not null default now(),
  connected_by uuid references public.profiles(id)
);

alter table public.wafeq_connections enable row level security;
create policy wafeq_connections_select on public.wafeq_connections for select to authenticated
  using ((select public.current_user_can_manage_tax_invoices()));
create policy wafeq_connections_insert on public.wafeq_connections for insert to authenticated
  with check ((select public.current_user_can_manage_tax_invoices()));
create policy wafeq_connections_update on public.wafeq_connections for update to authenticated
  using ((select public.current_user_can_manage_tax_invoices()))
  with check ((select public.current_user_can_manage_tax_invoices()));
revoke all on public.wafeq_connections from anon, authenticated;
grant select, insert, update on public.wafeq_connections to authenticated;

-- 2. Received webhooks (dedupe by webhook id). Server (service role) only. ----------
create table public.wafeq_webhook_events (
  webhook_id text primary key,
  type text not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz  -- null = not handled yet, so a redelivery is processed again
);

alter table public.wafeq_webhook_events enable row level security;
revoke all on public.wafeq_webhook_events from anon, authenticated;

-- 3. Missing invoice columns --------------------------------------------------------
-- The credit note (full cancellation) is numbered 'CN-' || invoice_number, so it has no counter.
alter table public.tax_invoices
  add column if not exists wafeq_idempotency_key text,
  add column if not exists wafeq_credit_note_id text,
  add column if not exists wafeq_credit_note_status text,
  add column if not exists wafeq_credit_note_idempotency_key text,
  add column if not exists wafeq_credit_note_submitted_at timestamptz;

create unique index tax_invoices_wafeq_document_idx on public.tax_invoices (wafeq_document_id)
  where wafeq_document_id is not null;
create unique index tax_invoices_wafeq_credit_note_idx on public.tax_invoices (wafeq_credit_note_id)
  where wafeq_credit_note_id is not null;

-- 4. Lock guard: same rules, the new e-invoice columns may also change --------------
create or replace function public.tax_invoices_guard()
returns trigger language plpgsql set search_path = public as $$
declare
  v_free text[] := array['payment_stage_id','wafeq_document_id','wafeq_status','wafeq_tax_status',
                         'wafeq_last_error','einvoice_submitted_at','updated_at',
                         'wafeq_idempotency_key','wafeq_credit_note_id','wafeq_credit_note_status',
                         'wafeq_credit_note_idempotency_key','wafeq_credit_note_submitted_at'];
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

-- 5. Cancel: also refused while a send has no answer yet ----------------------------
create or replace function public.cancel_tax_invoice(p_invoice_id uuid, p_reason text)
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
  if v_invoice.wafeq_status = 'sending' then
    raise exception 'The e-invoice send has no answer yet. Send again before cancelling.';
  end if;
  update public.tax_invoices set status = 'cancelled', cancel_reason = btrim(p_reason),
    cancelled_at = now(), cancelled_by = auth.uid(), updated_at = now()
  where id = p_invoice_id;
end; $$;

-- 6. Save the idempotency key BEFORE calling Wafeq ----------------------------------
-- Returns the same key while a send is unanswered (safe retry), otherwise a new one.
-- Results (document id, statuses) are written by the server with the service role only.
create function public.begin_wafeq_submission(p_invoice_id uuid, p_credit_note boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_invoice public.tax_invoices%rowtype;
  v_key text;
begin
  if not public.current_user_can_manage_tax_invoices() then raise exception 'Forbidden.'; end if;
  select * into v_invoice from public.tax_invoices where id = p_invoice_id for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v_invoice.status <> 'finalised' then raise exception 'Only a finalised invoice can be sent.'; end if;

  if p_credit_note then
    if v_invoice.wafeq_document_id is null then raise exception 'The invoice has not been sent.'; end if;
    if v_invoice.wafeq_credit_note_id is not null then raise exception 'The credit note was already sent.'; end if;
    v_key := case when v_invoice.wafeq_credit_note_status = 'sending'
                  then v_invoice.wafeq_credit_note_idempotency_key end;
    v_key := coalesce(v_key, gen_random_uuid()::text);
    update public.tax_invoices set wafeq_credit_note_idempotency_key = v_key,
      wafeq_credit_note_status = 'sending', updated_at = now()
    where id = p_invoice_id;
  else
    if v_invoice.wafeq_document_id is not null then raise exception 'This invoice was already sent.'; end if;
    v_key := case when v_invoice.wafeq_status = 'sending' then v_invoice.wafeq_idempotency_key end;
    v_key := coalesce(v_key, gen_random_uuid()::text);
    update public.tax_invoices set wafeq_idempotency_key = v_key, wafeq_status = 'sending',
      wafeq_last_error = null, updated_at = now()
    where id = p_invoice_id;
  end if;
  return v_key;
end; $$;

revoke all on function public.begin_wafeq_submission(uuid, boolean) from public, anon;
grant execute on function public.begin_wafeq_submission(uuid, boolean) to authenticated;

commit;

-- 7. Server (service role) rights. APPLIED to live DB on 23 Dec 2026. -----------------
-- Added after the script above: saving a Wafeq result failed with "permission denied".
grant select, update on public.tax_invoices to service_role;
grant select on public.tax_invoice_lines, public.tax_invoice_settings, public.company_settings, public.clients to service_role;
grant select, insert, update on public.wafeq_connections to service_role;
grant select, insert, update on public.wafeq_webhook_events to service_role;
