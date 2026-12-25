import type { SupabaseClient } from "@supabase/supabase-js";
import { quotationDisplayReference, quotationStatusDisplayLabel } from "../noa/noa-quotation-capability.server";
import { calculateClientPaymentSummary, deriveClientPaymentStatus, filsToDecimalString, type ClientPaymentInstallmentRow, type ClientPaymentReceiptRow } from "../projects/client-payment-model";
import { clientApprovalDraftFromLayoutSettings } from "../quotations/client-approval-draft";
import { projectFileFromLayoutSettings } from "../quotations/project-file";
import { MAX_ROWS, searchTerm, trim, unwrap } from "./format";

const SELECT = "id,quotation_no,title,legacy_reference,client_id,project_id,status,quotation_date,currency,subtotal,discount_total,vat_percent,vat_amount,grand_total,revision_no,option_no,is_active,salesperson_id,layout_settings";

type Quotation = {
  id: string; quotation_no: string | null; title: string | null; legacy_reference: string | null; client_id: string | null; project_id: string | null;
  status: string | null; quotation_date: string | null; currency: string | null; subtotal: number | null; discount_total: number | null;
  vat_percent: number | null; vat_amount: number | null; grand_total: number | null; revision_no: number | null; option_no: number | null;
  is_active: boolean; salesperson_id: string | null; layout_settings: unknown;
};

async function lookup(client: SupabaseClient, table: string, column: string, ids: Array<string | null>): Promise<Map<string, string | null>> {
  const wanted = [...new Set(ids.filter((value): value is string => Boolean(value)))];
  if (!wanted.length) return new Map();
  const rows = (unwrap(await client.from(table).select(`id,${column}`).in("id", wanted), table) ?? []) as unknown as Array<Record<string, string | null>>;
  return new Map(rows.map((row) => [row.id as string, row[column] ?? null]));
}

const status = (value: string | null) => value ? quotationStatusDisplayLabel(value) : null;

export async function searchQuotations(client: SupabaseClient, args: { text?: string; offset?: number }) {
  const offset = args.offset ?? 0;
  const term = searchTerm(args.text?.replace(/\./g, "%"));
  let query = client.from("quotations").select(SELECT, { count: "exact" });
  if (term) {
    const clients = (unwrap(await client.from("clients").select("id").ilike("company_name", `%${term}%`).limit(100), "clients") ?? []) as Array<{ id: string }>;
    query = query.or([
      `quotation_no.ilike.%${term}%`,
      `title.ilike.%${term}%`,
      `legacy_reference.ilike.%${term}%`,
      ...(clients.length ? [`client_id.in.(${clients.map((row) => row.id).join(",")})`] : []),
    ].join(","));
  }
  const result = await query.order("created_at", { ascending: false }).order("id").range(offset, offset + MAX_ROWS - 1);
  const rows = (unwrap(result, "quotations") ?? []) as unknown as Quotation[];
  const [clientNames, projectNames, owners] = await Promise.all([
    lookup(client, "clients", "company_name", rows.map((row) => row.client_id)),
    lookup(client, "projects", "project_name", rows.map((row) => row.project_id)),
    lookup(client, "profiles", "full_name", rows.map((row) => row.salesperson_id)),
  ]);
  return {
    total: result.count,
    offset,
    quotations: rows.map((row) => ({
      id: row.id,
      number: row.quotation_no,
      reference: quotationDisplayReference(row, projectNames.get(row.project_id ?? "") ?? null),
      client: clientNames.get(row.client_id ?? "") ?? null,
      status: status(row.status),
      total: row.grand_total,
      currency: row.currency,
      date: row.quotation_date,
      owner: owners.get(row.salesperson_id ?? "") ?? null,
    })),
  };
}

/** One quotation by id or number. A partial number that matches several is refused rather than guessed. */
async function findQuotation(client: SupabaseClient, args: { quotation_id?: string; quotation_no?: string }): Promise<Quotation> {
  if (args.quotation_id) {
    const row = unwrap(await client.from("quotations").select(SELECT).eq("id", args.quotation_id).maybeSingle(), "the quotation") as unknown as Quotation | null;
    if (row) return row;
  } else {
    const term = searchTerm(args.quotation_no);
    if (!term) throw new Error("Give quotation_id or quotation_no.");
    const rows = (unwrap(await client.from("quotations").select(SELECT)
      .or(`quotation_no.ilike.%${term}%,legacy_reference.ilike.%${term}%`).limit(6), "quotations") ?? []) as unknown as Quotation[];
    const exact = rows.filter((row) => [row.quotation_no, row.legacy_reference].some((value) => value?.toLowerCase() === term.toLowerCase()));
    const matches = exact.length ? exact : rows;
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) throw new Error(`Several quotations match: ${matches.map((row) => `${row.quotation_no} (id ${row.id})`).join(", ")}. Use quotation_id.`);
  }
  throw new Error("No matching quotation is visible to you.");
}

export async function getQuotationSummary(client: SupabaseClient, args: { quotation_id?: string; quotation_no?: string }) {
  const quotation = await findQuotation(client, args);
  const [sectionResult, itemResult, variationResult, siblingResult, clientNames, projectNames, owners] = await Promise.all([
    client.from("quotation_sections").select("id,section_title,parent_section_id,sort_order").eq("quotation_id", quotation.id).eq("is_active", true).order("sort_order").limit(200),
    client.from("quotation_items").select("section_id,qty,net_total", { count: "exact" }).eq("quotation_id", quotation.id).eq("is_active", true).limit(1000),
    client.from("project_variations").select("variation_no,contract_delta,new_contract_total,project_snapshots!inner(quotation_id)").eq("project_snapshots.quotation_id", quotation.id).order("variation_no").limit(MAX_ROWS),
    quotation.project_id
      ? client.from("quotations").select("id,quotation_no,revision_no,option_no,status,grand_total").eq("project_id", quotation.project_id).order("created_at", { ascending: false }).limit(MAX_ROWS)
      : Promise.resolve({ data: [], error: null }),
    lookup(client, "clients", "company_name", [quotation.client_id]),
    lookup(client, "projects", "project_name", [quotation.project_id]),
    lookup(client, "profiles", "full_name", [quotation.salesperson_id]),
  ]);
  const sections = (unwrap(sectionResult, "sections") ?? []) as Array<{ id: string; section_title: string; parent_section_id: string | null }>;
  const items = (unwrap(itemResult, "items") ?? []) as Array<{ section_id: string | null; net_total: number | null }>;
  const count = itemResult.count ?? items.length;
  const inSection = (sectionId: string) => items.filter((item) => item.section_id === sectionId);
  // No variations table yet (older database) simply means no variations.
  const variations = variationResult.error ? [] : (variationResult.data ?? []) as Array<{ variation_no: number; contract_delta: number; new_contract_total: number }>;
  const siblings = (unwrap(siblingResult, "related quotations") ?? []) as Array<{ id: string; quotation_no: string | null; revision_no: number | null; option_no: number | null; status: string | null; grand_total: number | null }>;
  const projectName = projectNames.get(quotation.project_id ?? "") ?? null;

  return {
    id: quotation.id,
    number: quotation.quotation_no,
    reference: quotationDisplayReference(quotation, projectName),
    title: trim(quotation.title),
    client: clientNames.get(quotation.client_id ?? "") ?? null,
    project: projectName,
    owner: owners.get(quotation.salesperson_id ?? "") ?? null,
    status: status(quotation.status),
    date: quotation.quotation_date,
    revision: quotation.revision_no,
    option: quotation.option_no,
    item_count: count,
    sections: sections.slice(0, MAX_ROWS).map((section) => ({
      title: trim(section.section_title, 120),
      sub_section: Boolean(section.parent_section_id),
      items: inSection(section.id).length,
      net_value: Math.round(inSection(section.id).reduce((sum, item) => sum + Number(item.net_total ?? 0), 0) * 100) / 100,
    })),
    section_count: sections.length,
    section_values_complete: count <= items.length,
    totals: {
      currency: quotation.currency, subtotal: quotation.subtotal, discount: quotation.discount_total,
      vat_percent: quotation.vat_percent, vat: quotation.vat_amount, total_including_vat: quotation.grand_total,
    },
    variations: variations.map((row) => ({ number: row.variation_no, change: row.contract_delta, new_contract_total: row.new_contract_total })),
    other_quotations_in_project: siblings.filter((row) => row.id !== quotation.id)
      .map((row) => ({ id: row.id, number: row.quotation_no, revision: row.revision_no, option: row.option_no, status: status(row.status), total: row.grand_total })),
  };
}

export async function getProjectPaymentStatus(client: SupabaseClient, args: { order_no?: string; quotation_no?: string }) {
  let quotation: Quotation | undefined;
  let orderNo = args.order_no?.trim();
  if (orderNo) {
    // Same source as the Project page: confirmed quotations, order number inside layout_settings.
    const rows = (unwrap(await client.from("quotations").select(SELECT).eq("status", "client_confirmed").limit(200), "projects") ?? []) as unknown as Quotation[];
    quotation = rows.find((row) => (projectFileFromLayoutSettings(row.layout_settings)?.orderNo
      ?? clientApprovalDraftFromLayoutSettings(row.layout_settings)?.confirmedOrder?.orderNo) === orderNo);
    if (!quotation) throw new Error("No confirmed project with that order number is visible to you.");
  } else {
    quotation = await findQuotation(client, { quotation_no: args.quotation_no });
  }
  const order = projectFileFromLayoutSettings(quotation.layout_settings) ?? clientApprovalDraftFromLayoutSettings(quotation.layout_settings)?.confirmedOrder;
  orderNo ??= order?.orderNo;
  if (!orderNo) throw new Error("That quotation is not a confirmed project yet.");

  const [scheduleResult, variationResult, invoiceResult] = await Promise.all([
    client.from("client_payment_schedules").select("id").eq("quotation_id", quotation.id).eq("order_no", orderNo).maybeSingle(),
    client.from("project_variations").select("variation_no,new_contract_total,project_snapshots!inner(quotation_id)").eq("project_snapshots.quotation_id", quotation.id).order("variation_no", { ascending: false }).limit(1),
    client.from("tax_invoices").select("invoice_number,status,invoice_date,stage_title,total").eq("order_no", orderNo).order("created_at").limit(MAX_ROWS),
  ]);
  const schedule = unwrap(scheduleResult, "the payment schedule") as { id: string } | null;
  const variation = variationResult.error ? undefined : (variationResult.data?.[0] as { new_contract_total?: number } | undefined);
  const contractTotal = variation?.new_contract_total ?? order?.total ?? quotation.grand_total ?? 0;

  let installments: ClientPaymentInstallmentRow[] = [];
  let receipts: ClientPaymentReceiptRow[] = [];
  if (schedule) {
    const [installmentResult, receiptResult] = await Promise.all([
      client.from("client_payment_installments").select("id,sequence_no,title,calculation_type,percentage,expected_amount,due_type,due_date,due_triggered_at,status_override").eq("schedule_id", schedule.id).order("sequence_no").limit(200),
      client.from("client_payment_receipts").select("installment_id,amount_received,voided_at").eq("schedule_id", schedule.id).limit(500),
    ]);
    installments = (unwrap(installmentResult, "payment stages") ?? []) as unknown as ClientPaymentInstallmentRow[];
    receipts = (unwrap(receiptResult, "receipts") ?? []) as unknown as ClientPaymentReceiptRow[];
  }
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());
  const summary = calculateClientPaymentSummary(contractTotal, installments, receipts, today);
  const money = filsToDecimalString;
  return {
    order_no: orderNo,
    quotation: quotation.quotation_no,
    currency: quotation.currency,
    contract_total: money(summary.contract),
    scheduled: money(summary.scheduled),
    received: money(summary.received),
    outstanding: money(summary.outstanding),
    overdue: money(summary.overdue),
    stages: installments.slice(0, MAX_ROWS).map((stage) => {
      const received = summary.receivedByInstallment.get(stage.id) ?? BigInt(0);
      return {
        number: stage.sequence_no, title: trim(stage.title, 120), expected: String(stage.expected_amount), received: money(received),
        due_date: stage.due_date, status: deriveClientPaymentStatus(stage, received, today),
      };
    }),
    tax_invoices: unwrap(invoiceResult, "tax invoices"),
  };
}
