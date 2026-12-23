import { notFound } from "next/navigation";
import { TaxInvoiceDocument } from "@/components/projects/tax-invoice-document";
import { canViewClientPayments, requireActiveUser } from "@/lib/auth";
import { getCompanyProfile } from "@/lib/company-profile";
import type { TaxInvoiceLineRow, TaxInvoiceRow, TaxInvoiceSeller } from "@/lib/invoices/tax-invoice";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** The page the PDF is printed from. */
export default async function TaxInvoicePrintPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ profile }, { id }] = await Promise.all([requireActiveUser(), params]);
  if (!canViewClientPayments(profile?.role)) notFound();
  const supabase = await createSupabaseClient();
  const [invoiceResult, linesResult, companyProfile] = await Promise.all([
    supabase.from("tax_invoices").select("*").eq("id", id).maybeSingle<TaxInvoiceRow>(),
    supabase.from("tax_invoice_lines").select("*").eq("invoice_id", id).order("line_no").returns<TaxInvoiceLineRow[]>(),
    getCompanyProfile(),
  ]);
  // Never print a partial invoice.
  if (invoiceResult.error || linesResult.error) throw new Error("Could not load the invoice.");
  const invoice = invoiceResult.data;
  if (!invoice) notFound();

  // A finalised invoice (also once cancelled) prints only what was stored on it.
  // A draft has nothing stored yet, so it previews the current settings.
  let seller: TaxInvoiceSeller | null = invoice.seller_snapshot;
  if (!seller) {
    const [company, settings] = await Promise.all([
      supabase.from("company_settings").select("company_name,trn").order("updated_at", { ascending: false }).limit(1).maybeSingle<TaxInvoiceSeller>(),
      supabase.from("tax_invoice_settings").select("*").maybeSingle<TaxInvoiceSeller>(),
    ]);
    if (company.error || settings.error) throw new Error("Could not load the invoice settings.");
    seller = { ...settings.data, company_name: company.data?.company_name, trn: company.data?.trn };
  }

  return <TaxInvoiceDocument invoice={invoice} lines={linesResult.data ?? []} seller={seller} logoUrl={companyProfile.logoPath} />;
}
