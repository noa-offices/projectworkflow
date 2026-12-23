"use server";

import { revalidatePath } from "next/cache";
import { canViewClientPayments, requireActiveUser } from "@/lib/auth";
import { formatSafeActionError, logServerActionError } from "@/lib/action-errors";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";
import { stageLineDescription, type TaxInvoiceLineInput } from "@/lib/invoices/tax-invoice";

type CreateResult = { ok: true; invoiceId: string } | { ok: false; error: string };
type SaveResult = { ok: true } | { ok: false; error: string };

// The database functions check the same people (system owner, admin manager) again.
async function invoiceClient() {
  const { profile } = await requireActiveUser();
  return canViewClientPayments(profile?.role) ? createSupabaseClient() : null;
}

export async function createTaxInvoiceDraft(stageId: string, orderNo: string): Promise<CreateResult> {
  const supabase = await invoiceClient();
  if (!supabase) return { ok: false, error: "Forbidden." };

  const { data: stage } = await supabase
    .from("client_payment_installments")
    .select("title, percentage, expected_amount, client_payment_schedules!inner(quotation_id)")
    .eq("id", stageId)
    .maybeSingle<{ title: string; percentage: string | number | null; expected_amount: string | number; client_payment_schedules: { quotation_id: string } }>();
  if (!stage) return { ok: false, error: "Payment stage not found." };

  const { data: quotation } = await supabase
    .from("quotations")
    .select("quotation_no, vat_percent")
    .eq("id", stage.client_payment_schedules.quotation_id)
    .maybeSingle<{ quotation_no: string | null; vat_percent: number | string }>();
  if (!quotation) return { ok: false, error: "Quotation not found." };

  // Stage amounts already include VAT, so VAT is taken out of the stage amount.
  const line: TaxInvoiceLineInput = {
    description: stageLineDescription({ title: stage.title, percentage: stage.percentage, quotationNo: quotation.quotation_no }),
    gross_amount: String(stage.expected_amount),
    vat_rate: Number(quotation.vat_percent) === 0 ? 0 : 5,
  };
  const { data: invoiceId, error } = await supabase.rpc("create_tax_invoice_draft", {
    p_payment_stage_id: stageId,
    p_invoice_date: null,
    p_lines: [line],
  });
  if (error) {
    logServerActionError("CREATE TAX INVOICE DRAFT ERROR", error, { action: "create_tax_invoice_draft", recordId: stageId });
    return { ok: false, error: formatSafeActionError("Could not create invoice", error) };
  }
  revalidatePath(`/projects/orders/${encodeURIComponent(orderNo)}`);
  return { ok: true, invoiceId: String(invoiceId) };
}

export async function updateTaxInvoiceDraft(input: {
  invoiceId: string;
  orderNo: string;
  invoiceDate: string;
  doNumber: string;
  lpoNumber: string;
  lpoDate: string;
  lines: TaxInvoiceLineInput[];
}): Promise<SaveResult> {
  const supabase = await invoiceClient();
  if (!supabase) return { ok: false, error: "Forbidden." };
  const { error } = await supabase.rpc("update_tax_invoice_draft", {
    p_invoice_id: input.invoiceId,
    p_invoice_date: input.invoiceDate || null,
    p_do_number: input.doNumber,
    p_lpo_number: input.lpoNumber,
    p_lpo_date: input.lpoDate || null,
    p_lines: input.lines,
  });
  if (error) {
    logServerActionError("UPDATE TAX INVOICE DRAFT ERROR", error, { action: "update_tax_invoice_draft", recordId: input.invoiceId });
    return { ok: false, error: formatSafeActionError("Could not save invoice", error) };
  }
  revalidatePath(`/projects/invoices/${input.invoiceId}`);
  revalidatePath(`/projects/orders/${encodeURIComponent(input.orderNo)}`);
  return { ok: true };
}
