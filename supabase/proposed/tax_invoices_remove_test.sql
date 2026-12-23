-- PROPOSED - run by hand only, BEFORE go-live, to remove test invoices.
-- Deletes every TEST- invoice and every unnumbered draft, then restarts the test sequence.
-- Refuses to run once any other (real) invoice number exists.

begin;

do $$
begin
  if exists (select 1 from public.tax_invoices where invoice_number not like 'TEST-%') then
    raise exception 'Real invoices exist. Nothing was removed.';
  end if;
end $$;

alter table public.tax_invoices disable trigger tax_invoices_guard;
alter table public.tax_invoice_lines disable trigger tax_invoice_lines_guard;

delete from public.tax_invoice_lines where id is not null;
delete from public.tax_invoices where id is not null;
update public.tax_invoice_counters set next_number = 1 where id = true;

alter table public.tax_invoices enable trigger tax_invoices_guard;
alter table public.tax_invoice_lines enable trigger tax_invoice_lines_guard;

commit;
