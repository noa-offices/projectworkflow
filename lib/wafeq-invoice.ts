// What is sent to Wafeq for a finalised tax invoice, and how its answers are read. Pure: no network, no secrets.
import { LEGAL_REGISTRATION_TYPES, type TaxInvoiceLineRow, type TaxInvoiceRow } from "./invoices/tax-invoice";

const fils = (value: number | string) => Math.round(Number(value) * 100);
const aed = (value: number) => (value / 100).toFixed(2);

/** Reasons Wafeq would not accept this buyer. The details are frozen on the invoice. */
export function wafeqBuyerProblems(invoice: TaxInvoiceRow) {
  const problems: string[] = [];
  if (!/^\d{13}03$/.test(invoice.client_trn?.trim() ?? "")) problems.push("Client TRN must be 15 digits ending in 03.");
  if (!invoice.client_address?.trim()) problems.push("Client address is missing.");
  if (!invoice.client_city?.trim()) problems.push("Client city is missing.");
  if (!invoice.client_emirate_code) problems.push("Client emirate is missing.");
  // Wafeq needs the issuing country for a passport, and it is not stored.
  if (invoice.client_legal_registration_type === "PAS") problems.push("A passport registration needs an issuing country, which is not stored.");
  return problems;
}

/** Invoices made only of VAT-inclusive (payment stage) lines are sent as inclusive, so no fils is lost. */
function isInclusive(lines: TaxInvoiceLineRow[]) {
  return lines.every((line) => line.price_includes_vat);
}

export function buildWafeqInvoice(invoice: TaxInvoiceRow, lines: TaxInvoiceLineRow[]) {
  const inclusive = isInclusive(lines);
  const trn = invoice.client_trn!.trim();
  const type = LEGAL_REGISTRATION_TYPES.find(([code]) => code === invoice.client_legal_registration_type)?.[0];
  const registrationId = invoice.client_legal_registration_number?.trim();
  const authority = invoice.client_legal_registration_authority?.trim();
  return {
    invoice_number: invoice.invoice_number!,
    issue_date: invoice.invoice_date,
    due_date: invoice.invoice_date,
    currency: "AED",
    tax_amount_type: inclusive ? "TAX_INCLUSIVE" : "TAX_EXCLUSIVE",
    source_id: invoice.id,
    customer: {
      id: `0235:${trn.slice(0, 10)}`,
      vat_number: trn,
      name: invoice.client_company_name,
      ...(registrationId
        ? { legal_registration: { id: registrationId, ...(type ? { type } : {}), ...(authority ? { authority } : {}) } }
        : {}),
      address: {
        street: invoice.client_address!.trim(),
        city: invoice.client_city!.trim(),
        country: "AE",
        country_subentity: invoice.client_emirate_code!,
      },
    },
    line_items: lines.map((line) => ({
      description: line.description,
      // A VAT-inclusive line has quantity 1: the whole amount, or the amount before VAT on a mixed invoice.
      quantity: line.price_includes_vat ? 1 : Number(line.qty),
      unit_price: Number(line.price_includes_vat ? (inclusive ? line.net_total : line.amount) : line.unit_price),
      tax_category: Number(line.vat_rate) === 0 ? "Z" : "S",
      tax_percent: Number(line.vat_rate),
    })),
  };
}

/** Wafeq works out VAT once per category, on the category's sum. Null when that gives our figures. */
export function vatMismatchBeforeSend(invoice: TaxInvoiceRow, lines: TaxInvoiceLineRow[]) {
  const inclusive = isInclusive(lines);
  const sum = lines.reduce((total, line) => total + fils(inclusive ? line.net_total : line.amount), 0);
  const standard = lines
    .filter((line) => Number(line.vat_rate) === 5)
    .reduce((total, line) => total + fils(inclusive ? line.net_total : line.amount), 0);
  const vat = Math.round((standard * 5) / (inclusive ? 105 : 100));
  const total = inclusive ? sum : sum + vat;
  if (vat === fils(invoice.vat_amount) && total === fils(invoice.total)) return null;
  return `Not sent. Wafeq would calculate VAT ${aed(vat)} and total ${aed(total)}, but this invoice shows VAT ${aed(fils(invoice.vat_amount))} and total ${aed(fils(invoice.total))}.`;
}

/** Compares the totals Wafeq recorded. Returns undefined when Wafeq gave none. */
export function vatMismatchAfterSend(invoice: TaxInvoiceRow, document: Record<string, unknown>) {
  const vat = document.tax_total_exact ?? document.tax_total;
  const total = document.total_exact ?? document.total;
  if (vat === undefined || vat === null || total === undefined || total === null) return undefined;
  if (fils(vat as string) === fils(invoice.vat_amount) && fils(total as string) === fils(invoice.total)) return null;
  return `VAT differs: Wafeq recorded VAT ${vat} and total ${total}, but this invoice shows VAT ${aed(fils(invoice.vat_amount))} and total ${aed(fils(invoice.total))}. It was sent and needs a credit note.`;
}

/** Turns Wafeq's error shapes into readable lines. */
export function wafeqMessages(body: unknown): string[] {
  const record = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});
  const data = record(body);
  const found: string[] = [];
  const add = (item: unknown) => {
    if (typeof item === "string") found.push(item);
    else {
      const entry = record(item);
      const text = entry.message ?? entry.msg;
      const where = entry.location ?? (Array.isArray(entry.loc) ? entry.loc.join(".") : undefined);
      if (typeof text === "string") found.push(where ? `${text} (${where})` : text);
    }
  };
  for (const key of ["error", "detail", "errors", "validation_errors", "warnings"]) {
    const value = data[key];
    if (Array.isArray(value)) value.forEach(add);
    else if (value) add(value);
  }
  return found;
}

export type WafeqSubmitOutcome =
  /** Wafeq kept the document. Never send it again. */
  | { kind: "accepted"; status: "queued" | "reporting_only" | "delivered" | "failed"; documentId: string; message: string | null }
  /** Nothing was kept. The next send uses a new key. */
  | { kind: "refused"; message: string }
  /** No clear answer. The next send repeats the same key. */
  | { kind: "unknown"; message: string };

export function readWafeqSubmit(httpStatus: number, body: Record<string, unknown>): WafeqSubmitOutcome {
  const reason = wafeqMessages(body).join(" ") || `status ${httpStatus}`;
  const status = body.status;
  const documentId = typeof body.document_id === "string" ? body.document_id : "";
  const code = (body.detail as { code?: unknown } | undefined)?.code;

  if (documentId && (status === "queued" || status === "reporting_only" || status === "delivered" || status === "failed")) {
    return {
      kind: "accepted",
      status,
      documentId,
      message: status === "failed" ? `Reported, but delivery failed. Do not send again. ${reason}` : null,
    };
  }
  if (httpStatus === 409) {
    if (code === "idempotency_key_reused") return { kind: "refused", message: "The invoice data differs from the earlier attempt. Press Send again to use a new key." };
    return { kind: "unknown", message: code === "idempotency_in_progress" ? "Wafeq is still working on it. Wait a minute, then send again." : `Check Wafeq for this invoice number before sending again. ${reason}` };
  }
  if (httpStatus === 429 || httpStatus >= 500) return { kind: "unknown", message: `Wafeq is unavailable. Send again; the same key prevents a duplicate. ${reason}` };
  if (httpStatus >= 400 || body.success === false) return { kind: "refused", message: `Wafeq refused the invoice: ${reason}` };
  return { kind: "unknown", message: `Wafeq gave no document id. Send again. ${reason}` };
}
