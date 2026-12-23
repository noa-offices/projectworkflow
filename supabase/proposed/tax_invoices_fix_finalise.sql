-- APPLIED to live DB on 23 Dec 2026. Fixes "21000 - UPDATE requires a WHERE clause" on Finalise.
-- Replaces one function only: the counter update now has "where id = true".
-- Existing grants on the function are kept. No table or row is changed.

-- p_expected_total is the total the words were written for; it stops a stale screen finalising.
create or replace function public.finalise_tax_invoice(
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
