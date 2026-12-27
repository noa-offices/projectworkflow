import type { SupabaseClient } from "@supabase/supabase-js";
import { quotationDisplayReference, quotationStatusDisplayLabel } from "../noa/noa-quotation-capability.server";
import { calculateClientPaymentSummary, deriveClientPaymentStatus, filsToDecimalString, type ClientPaymentInstallmentRow, type ClientPaymentReceiptRow } from "../projects/client-payment-model";
import { clientApprovalDraftFromLayoutSettings } from "../quotations/client-approval-draft";
import { projectFileFromLayoutSettings } from "../quotations/project-file";
import { MAX_ROWS, searchTerm, trim, unwrap } from "./format";
import { loadSavedClientBrands, quotationEditBlockedReason } from "./quotation-edit";
import { resolveClientFacingBrandOrigin } from "../quotations/client-facing-brand";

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
    client_brand_options: {
      saved_names: await loadSavedClientBrands(client),
      note: "Lines show brand, origin and supplier as they really are; client_sees is set when the client is shown another brand or country. To change it, use preview_quotation_edit with type client_brand and a saved name only.",
    },
    totals: {
      currency: quotation.currency, subtotal: quotation.subtotal, discount: quotation.discount_total,
      vat_percent: quotation.vat_percent, vat: quotation.vat_amount, total_including_vat: quotation.grand_total,
    },
    variations: variations.map((row) => ({ number: row.variation_no, change: row.contract_delta, new_contract_total: row.new_contract_total })),
    other_quotations_in_project: siblings.filter((row) => row.id !== quotation.id)
      .map((row) => ({ id: row.id, number: row.quotation_no, revision: row.revision_no, option: row.option_no, status: status(row.status), total: row.grand_total })),
  };
}

const LINE_SELECT = "id,section_id,item_type,source_template_id,manual_serial,item_code_snapshot,item_name_snapshot,brand_name_snapshot,specified_image_url_snapshot,proposed_image_url_snapshot,specification_snapshot,finish_selections_snapshot,model_snapshot,finish_snapshot,size_snapshot,qty,unit_label,unit_price,discount_type,discount_value,net_price,net_total,sort_order,is_optional,parent_item_id,include_in_total,is_rate_only,line_style,notes,origin_snapshot,supplier_name_snapshot,client_facing:source_component_data->client_facing";
const MAX_LINES = 1000;

type QuotationLine = {
  id: string; section_id: string | null; item_type: string | null; source_template_id: string | null; manual_serial: string | null;
  item_code_snapshot: string | null; item_name_snapshot: string | null; brand_name_snapshot: string | null;
  specified_image_url_snapshot: string | null; proposed_image_url_snapshot: string | null; specification_snapshot: string | null;
  finish_selections_snapshot: unknown; model_snapshot: string | null; finish_snapshot: string | null; size_snapshot: string | null;
  qty: number | null; unit_label: string | null; unit_price: number | null; discount_type: string | null; discount_value: number | null;
  net_price: number | null; net_total: number | null; sort_order: number | null; is_optional: boolean | null; parent_item_id: string | null;
  include_in_total: boolean | null; is_rate_only: boolean | null; line_style: string | null; notes: string | null;
  origin_snapshot: string | null; supplier_name_snapshot: string | null; client_facing: unknown;
};

/** The ORIGIN / SUPPLIER cell: real values, and what the client sees when a client brand is set. */
function originCell(row: QuotationLine) {
  const shown = resolveClientFacingBrandOrigin({ brandName: row.brand_name_snapshot, origin: row.origin_snapshot, supplier: row.supplier_name_snapshot, sourceComponentData: { client_facing: row.client_facing } });
  const join = (...parts: Array<string | null | undefined>) => parts.map((part) => part?.trim()).filter(Boolean).join(" - ") || "nothing";
  return { origin: row.origin_snapshot, supplier: row.supplier_name_snapshot, client_sees: shown.overridden ? join(shown.brand, shown.origin) : null };
}

async function workspaceVersion(client: SupabaseClient, id: string) {
  const row = unwrap(await client.from("quotations").select("workspace_version").eq("id", id).maybeSingle(), "the quotation version") as { workspace_version?: string } | null;
  return row?.workspace_version ?? null;
}

/** Read only. Every section and line with ids and the workspace version they belong to; line ids change whenever the quotation is saved again. */
export async function getQuotationLines(client: SupabaseClient, args: { quotation_id?: string; quotation_no?: string }) {
  const quotation = await findQuotation(client, args);
  const versionBefore = await workspaceVersion(client, quotation.id);
  const [sectionResult, itemResult] = await Promise.all([
    client.from("quotation_sections").select("id,section_title,section_kind,parent_section_id,section_notes,sort_order").eq("quotation_id", quotation.id).eq("is_active", true).order("sort_order").order("id").limit(300),
    client.from("quotation_items").select(LINE_SELECT, { count: "exact" }).eq("quotation_id", quotation.id).eq("is_active", true).order("sort_order").order("id").range(0, MAX_LINES - 1),
  ]);
  const sections = (unwrap(sectionResult, "sections") ?? []) as Array<{ id: string; section_title: string | null; section_kind: string | null; parent_section_id: string | null; section_notes: string | null }>;
  const lines = (unwrap(itemResult, "lines") ?? []) as unknown as QuotationLine[];
  const versionAfter = await workspaceVersion(client, quotation.id);
  if (!versionBefore || versionBefore !== versionAfter) throw new Error("The quotation was saved while it was being read. Read it again.");
  const blocked = quotationEditBlockedReason(quotation);
  const line = (row: QuotationLine) => ({
    line_id: row.id,
    serial: row.manual_serial,
    type: row.item_type,
    parent_line_id: row.parent_item_id,
    product_template_id: row.source_template_id,
    code: row.item_code_snapshot,
    name: row.item_name_snapshot,
    brand: row.brand_name_snapshot,
    specification: trim(row.specification_snapshot, 2000),
    dimension: row.size_snapshot,
    model: row.model_snapshot,
    finish: row.finish_snapshot,
    finishes: row.finish_selections_snapshot ?? null,
    qty: row.qty,
    unit: row.unit_label,
    unit_price: row.unit_price,
    discount: row.discount_value ? { type: row.discount_type, value: row.discount_value } : null,
    net_price: row.net_price,
    net_total: row.net_total,
    image: row.proposed_image_url_snapshot || row.specified_image_url_snapshot || null,
    optional: Boolean(row.is_optional),
    rate_only: Boolean(row.is_rate_only),
    in_total: row.include_in_total !== false,
    style: row.line_style,
    notes: trim(row.notes, 500),
    ...originCell(row),
  });
  const placed = new Set<string>();
  const result = {
    id: quotation.id,
    number: quotation.quotation_no,
    status: status(quotation.status),
    version: versionBefore,
    editable: !blocked,
    edit_blocked_reason: blocked,
    note: "Line ids belong to this version only. Read the lines again after anyone saves the quotation.",
    sections: sections.map((section) => {
      const rows = lines.filter((row) => row.section_id === section.id);
      rows.forEach((row) => placed.add(row.id));
      return {
        section_id: section.id,
        title: section.section_title,
        kind: section.section_kind,
        parent_section_id: section.parent_section_id,
        notes: trim(section.section_notes, 500),
        lines: rows.map(line),
      };
    }),
    lines_without_section: lines.filter((row) => !placed.has(row.id)).map(line),
    line_count: itemResult.count ?? lines.length,
    all_lines_listed: (itemResult.count ?? lines.length) <= lines.length,
    totals: {
      currency: quotation.currency, subtotal: quotation.subtotal, discount: quotation.discount_total,
      vat_percent: quotation.vat_percent, vat: quotation.vat_amount, total_including_vat: quotation.grand_total,
    },
  };
  return result;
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
