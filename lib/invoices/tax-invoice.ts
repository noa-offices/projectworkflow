// Shared, client-safe tax invoice types and text rules. All money is calculated by the database (supabase/proposed/tax_invoices.sql).

export const EMIRATES: ReadonlyArray<[code: string, name: string]> = [
  ["AUH", "Abu Dhabi"],
  ["DXB", "Dubai"],
  ["SHJ", "Sharjah"],
  ["AJM", "Ajman"],
  ["UAQ", "Umm Al Quwain"],
  ["RAK", "Ras Al Khaimah"],
  ["FUJ", "Fujairah"],
];

export const INVOICE_SETTINGS_FIELDS: ReadonlyArray<[name: string, label: string]> = [
  ["cheque_payee", "Cheque payable to"],
  ["bank_account_name", "Bank account name"],
  ["bank_account_number", "Account number"],
  ["bank_iban", "IBAN"],
  ["bank_swift", "SWIFT code"],
  ["bank_name", "Bank"],
  ["bank_branch", "Branch"],
  ["footer_text", "Footer (office addresses, phones, email, website)"],
];

/** Wafeq's codes for a buyer's legal registration. The first is the default on the client form. */
export const LEGAL_REGISTRATION_TYPES: ReadonlyArray<[code: string, name: string]> = [
  ["TL", "Trade Licence"],
  ["EID", "Emirates ID"],
  ["PAS", "Passport"],
  ["CD", "Cabinet Decision"],
];

export type TaxInvoiceStatus = "draft" | "finalised" | "cancelled";

export type TaxInvoiceSummary = {
  id: string;
  invoice_number: string | null;
  status: TaxInvoiceStatus;
  invoice_date: string;
  payment_stage_id: string | null;
  stage_title: string | null;
  total: number | string;
};

/** NOA's details as printed. Copied onto the invoice when it is finalised. */
export type TaxInvoiceSeller = Partial<Record<
  | "company_name" | "trn" | "cheque_payee" | "bank_account_name" | "bank_account_number"
  | "bank_iban" | "bank_swift" | "bank_name" | "bank_branch" | "footer_text",
  string | null
>>;

export type TaxInvoiceRow = TaxInvoiceSummary & {
  order_no: string;
  quotation_no: string | null;
  do_number: string | null;
  lpo_number: string | null;
  lpo_date: string | null;
  amount_in_words: string | null;
  finalised_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  seller_snapshot: TaxInvoiceSeller | null;
  client_company_name: string;
  client_trn: string | null;
  client_contact_name: string | null;
  client_address: string | null;
  client_city: string | null;
  client_emirate_code: string | null;
  client_phone: string | null;
  client_legal_registration_type: string | null;
  client_legal_registration_number: string | null;
  client_legal_registration_authority: string | null;
  subtotal: number | string;
  vat_amount: number | string;
  wafeq_document_id: string | null;
  wafeq_status: string | null;
  wafeq_last_error: string | null;
  wafeq_tax_status: string | null;
  wafeq_credit_note_id: string | null;
  wafeq_credit_note_status: string | null;
  wafeq_credit_note_submitted_at: string | null;
};

export type TaxInvoiceLineRow = {
  line_no: number;
  description: string;
  qty: number | string;
  unit_price: number | string;
  amount: number | string;
  vat_rate: number | string;
  vat_amount: number | string;
  net_total: number | string;
  price_includes_vat: boolean;
};

/** What the database functions accept: a price before VAT, or a VAT-inclusive amount (quantity 1). */
export type TaxInvoiceLineInput =
  | { description: string; vat_rate: 0 | 5; qty: string; unit_price: string }
  | { description: string; vat_rate: 0 | 5; gross_amount: string };

export function formatInvoiceDate(value: string | null | undefined) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

export function formatInvoiceMoney(value: number | string) {
  return Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function stageLineDescription(stage: { title: string; percentage: number | string | null; quotationNo: string | null }) {
  const title = stage.title.trim();
  const percentage = stage.percentage === null ? null : Number(stage.percentage);
  // "05% Progress Payment..." - skipped when the stage title already states a percentage.
  const prefix = percentage !== null && !title.includes("%") ? `${percentage < 10 ? "0" : ""}${percentage}% ` : "";
  return `${prefix}${title}${stage.quotationNo ? `, Ref Quote No. ${stage.quotationNo}` : ""}`;
}

export function withLpoReference(description: string, lpoNumber: string, lpoDate: string, previousNumber = "") {
  let base = description.trim();
  // The saved and the new number are matched exactly, so a number with a comma or text typed after it is still found.
  for (const number of [previousNumber.trim(), lpoNumber.trim()]) {
    if (!number) continue;
    const exact = number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    base = base.replace(new RegExp(`, PO#${exact}(, dtd \\d{2}/\\d{2}/\\d{4})?(?=,|$)`, "g"), "");
  }
  base = base.replace(/, PO#[^,]*(, dtd \d{2}\/\d{2}\/\d{4})?$/, "");
  if (!lpoNumber.trim()) return base;
  const date = formatInvoiceDate(lpoDate);
  return `${base}, PO#${lpoNumber.trim()}${date ? `, dtd ${date}` : ""}`;
}

/** Puts the LPO reference on stage lines (VAT-inclusive). Lines the user added are left as typed. */
export function applyLpoToStageLines(lines: TaxInvoiceLineInput[], lpoNumber: string, lpoDate: string, previousNumber = "") {
  if (!lpoNumber.trim() && !previousNumber.trim()) return lines;
  return lines.map((line) =>
    "gross_amount" in line
      ? { ...line, description: withLpoReference(line.description, lpoNumber, lpoDate, previousNumber) }
      : line,
  );
}

type EInvoiceClientFields = Pick<
  TaxInvoiceRow,
  | "client_trn"
  | "client_emirate_code"
  | "client_legal_registration_type"
  | "client_legal_registration_number"
  | "client_legal_registration_authority"
>;

/** Warnings only: nothing is blocked until e-invoicing is connected. */
export function eInvoiceWarnings(invoice: EInvoiceClientFields) {
  const warnings: string[] = [];
  if (!/^\d{15}$/.test(invoice.client_trn?.trim() ?? "")) warnings.push("Client TRN is not 15 digits.");
  if (!invoice.client_emirate_code) warnings.push("Client emirate is missing.");
  const registration = [
    invoice.client_legal_registration_type,
    invoice.client_legal_registration_number,
    invoice.client_legal_registration_authority,
  ];
  if (registration.some((value) => !value?.trim())) warnings.push("Client legal registration (type, number, authority) is incomplete.");
  return warnings;
}

const ONES = ["", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN", "ELEVEN", "TWELVE",
  "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN", "SEVENTEEN", "EIGHTEEN", "NINETEEN"];
const TENS = ["", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"];
const SCALES: Array<[number, string]> = [[1_000_000_000, "BILLION"], [1_000_000, "MILLION"], [1_000, "THOUSAND"], [100, "HUNDRED"]];

// British style: "AND" after hundred, and before a last part under one hundred ("ONE THOUSAND AND FIFTY").
function numberWords(value: number): string {
  for (const [size, name] of SCALES) {
    if (value >= size) {
      const rest = value % size;
      const and = rest > 0 && (size === 100 || rest < 100) ? "AND" : "";
      return [numberWords(Math.floor(value / size)), name, and, numberWords(rest)].filter(Boolean).join(" ");
    }
  }
  return value < 20 ? ONES[value] : [TENS[Math.floor(value / 10)], ONES[value % 10]].filter(Boolean).join(" ");
}

/** "<WORDS> DIRHAMS <fils>/100 ONLY", stored on the invoice when it is finalised. */
export function amountInWords(total: number | string) {
  const fils = Math.round(Number(total) * 100);
  const dirhams = Math.floor(fils / 100);
  return `${dirhams ? numberWords(dirhams) : "ZERO"} DIRHAMS ${String(fils % 100).padStart(2, "0")}/100 ONLY`;
}

/** While the FTA has rejected a report, Wafeq replaces it: a credit note must not be offered for that. */
export function creditNoteOnHold(taxStatus: string | null, creditNoteStatus: string | null) {
  return taxStatus === "rejected" && creditNoteStatus !== "sending";
}
