"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canViewClientPayments, requireActiveUser } from "@/lib/auth";
import { formatSafeActionError, logServerActionError } from "@/lib/action-errors";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";
import {
  amountInWords,
  applyLpoToStageLines,
  INVOICE_SETTINGS_FIELDS,
  stageLineDescription,
  type TaxInvoiceLineInput,
  type TaxInvoiceLineRow,
  type TaxInvoiceRow,
} from "@/lib/invoices/tax-invoice";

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
  // The saved LPO number, so its old reference can be replaced or removed.
  const { data: saved, error: readError } = await supabase
    .from("tax_invoices")
    .select("lpo_number")
    .eq("id", input.invoiceId)
    .maybeSingle<{ lpo_number: string | null }>();
  if (readError || !saved) return { ok: false, error: "Could not load the invoice. Reload and try again." };
  const { error } = await supabase.rpc("update_tax_invoice_draft", {
    p_invoice_id: input.invoiceId,
    p_invoice_date: input.invoiceDate || null,
    p_do_number: input.doNumber,
    p_lpo_number: input.lpoNumber,
    p_lpo_date: input.lpoDate || null,
    p_lines: applyLpoToStageLines(input.lines, input.lpoNumber, input.lpoDate, saved.lpo_number ?? ""),
  });
  if (error) {
    logServerActionError("UPDATE TAX INVOICE DRAFT ERROR", error, { action: "update_tax_invoice_draft", recordId: input.invoiceId });
    return { ok: false, error: formatSafeActionError("Could not save invoice", error) };
  }
  revalidatePath(`/projects/invoices/${input.invoiceId}`);
  revalidatePath(`/projects/orders/${encodeURIComponent(input.orderNo)}`);
  return { ok: true };
}

function revalidateInvoice(invoiceId: string, orderNo: string) {
  revalidatePath(`/projects/invoices/${invoiceId}`);
  revalidatePath(`/projects/orders/${encodeURIComponent(orderNo)}`);
}

// A draft saved before the LPO reference was automatic may not have it yet.
async function addMissingLpoReference(supabase: Awaited<ReturnType<typeof createSupabaseClient>>, invoiceId: string) {
  const [invoiceResult, linesResult] = await Promise.all([
    supabase.from("tax_invoices").select("*").eq("id", invoiceId).maybeSingle<TaxInvoiceRow>(),
    supabase.from("tax_invoice_lines").select("*").eq("invoice_id", invoiceId).order("line_no").returns<TaxInvoiceLineRow[]>(),
  ]);
  if (invoiceResult.error || linesResult.error) return invoiceResult.error ?? linesResult.error;
  const invoice = invoiceResult.data;
  const lines = linesResult.data ?? [];
  if (invoice?.status !== "draft" || !invoice.lpo_number) return null;

  const current = lines.map((line): TaxInvoiceLineInput => {
    const base = { description: line.description, vat_rate: Number(line.vat_rate) === 0 ? (0 as const) : (5 as const) };
    return line.price_includes_vat
      ? { ...base, gross_amount: String(line.net_total) }
      : { ...base, qty: String(line.qty), unit_price: String(line.unit_price) };
  });
  const updated = applyLpoToStageLines(current, invoice.lpo_number, invoice.lpo_date ?? "");
  if (updated.every((line, index) => line.description === current[index].description)) return null;

  const { error } = await supabase.rpc("update_tax_invoice_draft", {
    p_invoice_id: invoiceId,
    p_invoice_date: invoice.invoice_date,
    p_do_number: invoice.do_number,
    p_lpo_number: invoice.lpo_number,
    p_lpo_date: invoice.lpo_date,
    p_lines: updated,
  });
  return error;
}

// shownTotal is the total on the user's screen; the database refuses if the invoice has changed since.
export async function finaliseTaxInvoice(input: { invoiceId: string; orderNo: string; shownTotal: string }): Promise<SaveResult> {
  const supabase = await invoiceClient();
  if (!supabase) return { ok: false, error: "Forbidden." };
  const lpoError = await addMissingLpoReference(supabase, input.invoiceId);
  if (lpoError) {
    logServerActionError("FINALISE TAX INVOICE LPO ERROR", lpoError, { action: "finalise_tax_invoice", recordId: input.invoiceId });
    return { ok: false, error: formatSafeActionError("Could not finalise invoice", lpoError) };
  }
  const { error } = await supabase.rpc("finalise_tax_invoice", {
    p_invoice_id: input.invoiceId,
    p_expected_total: input.shownTotal,
    p_amount_in_words: amountInWords(input.shownTotal),
  });
  if (error) {
    logServerActionError("FINALISE TAX INVOICE ERROR", error, { action: "finalise_tax_invoice", recordId: input.invoiceId });
    return { ok: false, error: formatSafeActionError("Could not finalise invoice", error) };
  }
  revalidateInvoice(input.invoiceId, input.orderNo);
  return { ok: true };
}

export async function cancelTaxInvoice(input: { invoiceId: string; orderNo: string; reason: string }): Promise<SaveResult> {
  const supabase = await invoiceClient();
  if (!supabase) return { ok: false, error: "Forbidden." };
  const { error } = await supabase.rpc("cancel_tax_invoice", { p_invoice_id: input.invoiceId, p_reason: input.reason });
  if (error) {
    logServerActionError("CANCEL TAX INVOICE ERROR", error, { action: "cancel_tax_invoice", recordId: input.invoiceId });
    return { ok: false, error: formatSafeActionError("Could not cancel invoice", error) };
  }
  revalidateInvoice(input.invoiceId, input.orderNo);
  return { ok: true };
}

export async function saveTaxInvoiceSettings(formData: FormData) {
  const { user, profile } = await requireActiveUser();
  if (!canViewClientPayments(profile?.role)) redirect("/dashboard");
  const back = (type: "success" | "error", message: string): never =>
    redirect(`/settings/company?${new URLSearchParams({ messageScope: "settings", messageType: type, message })}`);

  const values = Object.fromEntries(
    INVOICE_SETTINGS_FIELDS.map(([name]) => [name, String(formData.get(name) ?? "").trim()]),
  );
  // A finalised invoice keeps a copy of these for good, so none may be left blank.
  if (Object.values(values).some((value) => !value)) back("error", "Fill in every tax invoice field.");

  const supabase = await createSupabaseClient();
  const { error } = await supabase
    .from("tax_invoice_settings")
    .upsert({ id: true, ...values, updated_by: user.id, updated_at: new Date().toISOString() });
  if (error) {
    logServerActionError("SAVE TAX INVOICE SETTINGS ERROR", error, { action: "save_tax_invoice_settings", recordId: "singleton" });
    back("error", formatSafeActionError("Could not save invoice settings", error));
  }
  revalidatePath("/settings/company");
  back("success", "Tax invoice settings saved.");
}
