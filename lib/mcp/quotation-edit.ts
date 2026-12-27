import { createHash, randomBytes } from "node:crypto";
import { lineImageThumbnails } from "./product-photos";
import type { SupabaseClient } from "@supabase/supabase-js";
import { saveQuotePicksDraft, type PickInput } from "./quote-picks";
import type { QuotePickLayoutChange } from "../products/quote-picks-draft";
import { quotationLinePricing, quotationMoneyValue, readPricingRule, wholeAedTotals, type PricingRule } from "../quotation-pricing";
import { lockedQuotationStatuses, quotationLockReason } from "../quotations/quotation-lock";
import { getClientHistoryItemForAdd } from "../quotations/client-history/client-history-service";
import { historyCustomLine } from "../quotations/client-history/client-history";
import { readClientFacing, resolveClientFacingBrandOrigin, withClientFacing, type ClientFacing } from "../quotations/client-facing-brand";
import { clientBrandTextWarning, eligibleClientBrandRows, sentQuotationWarning, sharedSupplierWarnings } from "../quotations/client-brand-bulk";
import type { LocalQuotationItem } from "../local/quotation-workspace";
import { imageNameFromPath, imageTypeFromPath, quoteImageStoragePath, quoteRowImageRef, QUOTE_IMAGE_BUCKET, validateCopyableStored } from "../products/saved-setups/custom-item-image";

/** Why Claude may not edit this quotation, or null. Every status before client confirmation stays editable. */
export function quotationEditBlockedReason(quotation: { status?: string | null; layout_settings?: unknown }) {
  const locked = quotationLockReason(quotation);
  if (locked) return locked;
  if (quotation.status && lockedQuotationStatuses.has(quotation.status)) {
    return `This quotation is ${quotation.status.replace(/_/g, " ")}. Make a revision to change it.`;
  }
  return null;
}

// ---- Phase 3: preview and apply edits to an existing quotation (qty, specification, dimension, image, remove, move, duplicate, section rename). ----

export type QuotationEditChange =
  | { type: "qty"; line_id: string; qty: number }
  | { type: "specification"; line_id: string; text: string }
  | { type: "dimension"; line_id: string; text: string }
  | { type: "image"; line_id: string; from_line_id: string }
  | { type: "product_image"; line_id: string; image: "default" | number }
  | { type: "image_url"; line_id: string; url: string }
  | { type: "remove"; line_id: string }
  | { type: "move"; line_id: string; section_id: string }
  | { type: "duplicate"; line_id: string; section_id?: string; qty?: number }
  | { type: "rename_section"; section_id: string; title: string }
  | AddCustomChange
  | { type: "add_from_history"; section_id: string; history_id: string; qty?: number }
  | ClientBrandChange
  | ClientBrandSet;

/**
 * What the CLIENT sees as brand and country on lines (the builder's "Client brand" action). Brands come only from the saved
 * list (public.client_brand_names); the country may be the saved name's default, the real one, hidden, or a typed country,
 * as in the app's dialog. Only source_component_data.client_facing changes; the real brand, origin and supplier stay.
 */
export type ClientBrandChange = {
  type: "client_brand"; line_ids: string[];
  brand_mode: "real" | "saved" | "hidden"; brand_name?: string;
  country_mode?: "real" | "saved" | "custom" | "hidden"; country?: string;
};
/** Set by the server from a client_brand change once the saved name is checked. origin undefined = each line keeps its own. */
export type ClientBrandSet = { type: "client_brand_set"; line_ids: string[]; patch: Partial<ClientFacing> };
export type SavedClientBrand = { name: string; default_country: string | null };

/** A manual item (not in the Product Library), added as an ordinary manual row like the builder's "+ Item Row". */
export type AddCustomChange = {
  type: "add_custom"; section_id: string; name: string; brand?: string; code?: string; specification?: string; size?: string; unit?: string;
  qty: number; unit_price: number; discount?: { type: "percent" | "amount"; value: number };
  /** quote-images reference from get_quote_image_upload_link / attach_quote_image. */
  image?: string;
  /** Set by the server for a client-history item: its old picture, copied when the change is applied. */
  copy_picture_from?: string;
  /** Set by the server: why the price went in at 0. */
  price_note?: string;
};

/** Claude's own picture folder in a quotation: quotation-items/<quotation id>/claude-<token>/<file>. */
export const CLAUDE_IMAGE_SEGMENT = /^claude-[a-z0-9]{6,40}$/;
export function isClaudeQuoteImage(ref: unknown, quotationId: string): boolean {
  const path = quoteImageStoragePath(ref);
  if (!path) return false;
  const parts = path.split("/");
  return parts[0] === "quotation-items" && parts[1] === quotationId && CLAUDE_IMAGE_SEGMENT.test(parts[2]);
}

type EditArgs = { quotation_id: string; version: string; changes: QuotationEditChange[] };

/** The line columns the apply function accepts (same list as mcp_quotation_line_columns in the database). */
const LINE_COLUMNS = ["section_id", "sort_order", "parent_item_id", "item_type", "source_template_id", "source_component_data",
  "item_code_snapshot", "item_name_snapshot", "brand_name_snapshot", "category_name_snapshot",
  "specified_image_url_snapshot", "proposed_image_url_snapshot", "specification_snapshot", "finish_selections_snapshot",
  "selected_options_snapshot", "internal_components_snapshot", "model_snapshot", "finish_snapshot", "size_snapshot",
  "qty", "unit_label", "unit_price", "discount_type", "discount_value", "net_price", "net_total", "currency",
  "internal_cost", "margin_type", "margin_value", "is_optional", "include_in_total", "is_rate_only", "line_style", "notes",
  // Origin / supplier / warranty and row layout, so a duplicate keeps them and undo restores them (migration mcp_quotation_line_columns_v2).
  "room_name_snapshot", "origin_snapshot", "warranty_snapshot", "supplier_name_snapshot", "supplier_notes_snapshot",
  "row_height", "cell_layout", "allow_material_continuation_page"] as const;

export type EditLine = Record<(typeof LINE_COLUMNS)[number], unknown> & { id: string; is_active: boolean };
type EditSection = { id: string; section_title: string | null };
type QuotationRow = { id: string; quotation_no: string | null; status: string | null; currency?: string | null; layout_settings: unknown; workspace_version: string; vat_percent: number | null; overall_discount_type: string | null; overall_discount_value: number | null; subtotal: number | null; discount_total: number | null; vat_amount: number | null; grand_total: number | null };
export type RpcOp = Record<string, unknown> & { op: string };

const excludedTotalLineStyles = new Set(["rate_only", "no_quote", "note", "heading"]);
const num = (value: unknown) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };

/** Same rules as recalculateQuotationTotals in app/quotations/actions.ts. */
export function quotationTotals(rule: PricingRule, quotation: Pick<QuotationRow, "overall_discount_type" | "overall_discount_value" | "vat_percent">, lines: EditLine[]) {
  const priced = lines.filter((item) => item.is_active && !item.is_rate_only && (!item.is_optional || item.include_in_total === true)
    && !excludedTotalLineStyles.has(String(item.line_style)) && !["note", "blank", "subtotal"].includes(String(item.item_type)));
  const overallType = quotation.overall_discount_type ?? "none";
  const overallValue = num(quotation.overall_discount_value);
  const vatPercent = num(quotation.vat_percent);
  if (rule === "whole_aed_v1") {
    const totals = wholeAedTotals({ lines: priced.map((item) => ({ qty: item.qty, unitPrice: item.unit_price, netTotal: item.net_total })), overallDiscountType: overallType, overallDiscountValue: overallValue, vatPercent });
    return { subtotal: totals.subtotal, discount_total: totals.discount_total, vat_amount: totals.vat_amount, grand_total: totals.grand_total };
  }
  const subtotal = quotationMoneyValue(priced.reduce((total, item) => total + quotationMoneyValue(num(item.qty) * num(item.unit_price)), 0));
  const netTotal = quotationMoneyValue(priced.reduce((total, item) => total + quotationMoneyValue(item.net_total), 0));
  const discountTotal = quotationMoneyValue(Math.max(subtotal - netTotal, 0));
  const overall = quotationMoneyValue(overallType === "percent" ? (netTotal * overallValue) / 100 : overallValue);
  const taxable = quotationMoneyValue(Math.max(netTotal - overall, 0));
  const vat = quotationMoneyValue((taxable * vatPercent) / 100);
  return { subtotal, discount_total: discountTotal, vat_amount: vat, grand_total: quotationMoneyValue(taxable + vat) };
}

const shown = (line: EditLine | undefined) => line ? {
  line_id: line.id, name: line.item_name_snapshot, code: line.item_code_snapshot, qty: line.qty, net_total: line.net_total,
  specification: typeof line.specification_snapshot === "string" ? line.specification_snapshot.slice(0, 400) : null,
  dimension: line.size_snapshot, image: line.proposed_image_url_snapshot || line.specified_image_url_snapshot || null, section_id: line.section_id, active: line.is_active,
} : null;

/** Pure: turns Claude's changes into database operations, before/after rows and new totals. Throws on anything unclear. */
export function planQuotationEdit(quotation: QuotationRow, lines: EditLine[], sections: EditSection[], changes: QuotationEditChange[]) {
  if (!changes.length || changes.length > 100) throw new Error("Give 1 to 100 changes.");
  const rule = readPricingRule(quotation.layout_settings);
  const working = new Map(lines.map((line) => [line.id, { ...line }]));
  const sectionIds = new Set(sections.map((section) => section.id));
  const titles = new Map(sections.map((section) => [section.id, section.section_title]));
  const ops: RpcOp[] = [];
  const results: Array<{ change: string; before: unknown; after: unknown; note?: string }> = [];
  const warnings: string[] = [];
  let clientBrandChanged = false;
  const lineOf = (id: string) => {
    const line = working.get(id);
    if (!line || !line.is_active) throw new Error(`Line ${id} is not an active line of this quotation. Read the lines again.`);
    return line;
  };
  const endOf = (sectionId: string) => Math.max(0, ...[...working.values()].filter((line) => line.section_id === sectionId).map((line) => num(line.sort_order))) + 1;
  const children = (id: string) => [...working.values()].filter((line) => line.is_active && line.is_optional && line.parent_item_id === id);
  const repriced = (line: EditLine, qty: number) => {
    const pricing = quotationLinePricing(rule, num(line.unit_price), String(line.discount_type ?? "none"), num(line.discount_value), qty);
    return { qty, net_price: pricing.netPrice, net_total: pricing.netTotal };
  };
  let added = 0;
  for (const change of changes) {
    if (change.type === "rename_section") {
      if (!sectionIds.has(change.section_id)) throw new Error(`Section ${change.section_id} is not in this quotation.`);
      const title = change.title.trim();
      if (!title) throw new Error("A section title is required.");
      results.push({ change: "rename_section", before: { section_id: change.section_id, title: titles.get(change.section_id) }, after: { section_id: change.section_id, title } });
      titles.set(change.section_id, title);
      ops.push({ op: "rename_section", section_id: change.section_id, title });
      continue;
    }
    if (change.type === "add_from_history") throw new Error("History items are looked up before planning.");
    if (change.type === "client_brand") throw new Error("Client brand names are looked up before planning.");
    if (change.type === "client_brand_set") {
      const ids = [...new Set(change.line_ids)];
      if (!ids.length) throw new Error("Give the line_ids to change.");
      const rows = ids.map(lineOf);
      const noCell = rows.filter((row) => !eligibleClientBrandRows([row as unknown as LocalQuotationItem]).length);
      if (noCell.length) throw new Error(`These lines have no brand / origin cell (note, heading or subtotal rows): ${noCell.map((row) => row.item_name_snapshot ?? row.id).join(", ")}.`);
      for (const line of rows) {
        const before = clientBrandShown(line, line.source_component_data);
        const next = withClientFacing(line.source_component_data, change.patch);
        if (JSON.stringify(readClientFacing(next)) === JSON.stringify(readClientFacing(line.source_component_data))) {
          results.push({ change: "client_brand", before, after: before, note: "Already shows this; nothing changes on this line." });
          continue;
        }
        line.source_component_data = next;
        ops.push({ op: "update_line", line_id: line.id, fields: { source_component_data: next } });
        results.push({ change: "client_brand", before, after: clientBrandShown(line, next) });
      }
      if (change.patch.brand && change.patch.brand.mode !== "original") {
        const all = [...working.values()].filter((row) => row.is_active) as unknown as LocalQuotationItem[];
        warnings.push(...sharedSupplierWarnings(all, ids));
        const text = clientBrandTextWarning(rows as unknown as LocalQuotationItem[]);
        if (text) warnings.push(text);
      }
      clientBrandChanged = true;
      continue;
    }
    if (change.type === "add_custom") {
      if (!sectionIds.has(change.section_id)) throw new Error(`Section ${change.section_id} is not in this quotation.`);
      const name = change.name.trim();
      if (!name) throw new Error("A manual item needs a name.");
      if (!(change.qty > 0) || change.qty > 100000) throw new Error("Qty must be above 0.");
      if (!(change.unit_price >= 0)) throw new Error("A manual item needs a unit price (the price the person gave).");
      const discount = change.discount && change.discount.value > 0 ? change.discount : null;
      if (discount && discount.type === "percent" && discount.value > 100) throw new Error("A percent discount can't be above 100.");
      if (change.image && !isClaudeQuoteImage(change.image, quotation.id)) throw new Error("Use the image reference from get_quote_image_upload_link or attach_quote_image for this quotation.");
      const pricing = quotationLinePricing(rule, change.unit_price, discount?.type ?? "amount", discount?.value ?? 0, change.qty);
      const row: EditLine = {
        id: `new-${++added}`, is_active: true, section_id: change.section_id, sort_order: endOf(change.section_id), parent_item_id: null,
        item_type: "custom", source_template_id: null, source_component_data: null,
        item_code_snapshot: change.code?.trim() || null, item_name_snapshot: name.slice(0, 300), brand_name_snapshot: change.brand?.trim() || null, category_name_snapshot: null,
        specified_image_url_snapshot: null, proposed_image_url_snapshot: change.image ?? (change.copy_picture_from ? `copy:${change.copy_picture_from}` : null),
        specification_snapshot: change.specification?.trim().slice(0, 4000) || null, finish_selections_snapshot: [], selected_options_snapshot: null, internal_components_snapshot: null,
        model_snapshot: null, finish_snapshot: null, size_snapshot: change.size?.trim().slice(0, 300) || null,
        qty: change.qty, unit_label: change.unit?.trim().slice(0, 30) || "Pc", unit_price: pricing.unitPrice, discount_type: discount?.type ?? "amount", discount_value: pricing.discountValue,
        net_price: pricing.netPrice, net_total: pricing.netTotal, currency: quotation.currency || "AED",
        internal_cost: 0, margin_type: "amount", margin_value: 0, is_optional: false, include_in_total: true, is_rate_only: false, line_style: "normal", notes: null,
        room_name_snapshot: null, origin_snapshot: null, warranty_snapshot: null, supplier_name_snapshot: null, supplier_notes_snapshot: null,
        row_height: null, cell_layout: {}, allow_material_continuation_page: false,
      };
      working.set(row.id, row);
      ops.push({ op: "add_line", key: row.id, fields: Object.fromEntries(LINE_COLUMNS.map((key) => [key, row[key]])) });
      const after = { ...shown(row), image: change.image ? "the uploaded picture" : change.copy_picture_from ? "the picture from the client's history" : null, unit_price: pricing.unitPrice, discount: discount ?? null, currency: row.currency };
      results.push({ change: change.copy_picture_from !== undefined || change.price_note ? "add_from_history" : "add_custom", before: null, after, ...(change.price_note ? { note: change.price_note } : {}) });
      continue;
    }
    const line = lineOf(change.line_id);
    const before = shown(line);
    if (change.type === "qty") {
      if (!(change.qty > 0) || change.qty > 100000) throw new Error("Qty must be above 0.");
      const fields = repriced(line, change.qty);
      Object.assign(line, fields);
      ops.push({ op: "update_line", line_id: line.id, fields });
    } else if (change.type === "specification" || change.type === "dimension") {
      const text = change.text.trim().slice(0, change.type === "specification" ? 4000 : 300);
      const field = change.type === "specification" ? "specification_snapshot" : "size_snapshot";
      line[field] = text;
      ops.push({ op: "update_line", line_id: line.id, fields: { [field]: text } });
    } else if (change.type === "image") {
      const source = lineOf(change.from_line_id);
      const image = source.proposed_image_url_snapshot || source.specified_image_url_snapshot;
      if (!image) throw new Error("The line to copy the image from has no image.");
      line.proposed_image_url_snapshot = image;
      ops.push({ op: "update_line", line_id: line.id, fields: { proposed_image_url_snapshot: image } });
    } else if (change.type === "image_url") {
      line.proposed_image_url_snapshot = change.url;
      ops.push({ op: "update_line", line_id: line.id, fields: { proposed_image_url_snapshot: change.url } });
    } else if (change.type === "product_image") {
      throw new Error("Product images are looked up before planning.");
    } else if (change.type === "remove") {
      const kids = children(line.id);
      [line, ...kids].forEach((row) => { row.is_active = false; });
      ops.push({ op: "remove_line", line_id: line.id });
      results.push({ change: "remove", before, after: null, note: kids.length ? `Its ${kids.length} option row(s) are removed with it. Nothing is deleted; undo brings them back.` : "Nothing is deleted; undo brings it back." });
      continue;
    } else if (change.type === "move") {
      if (!sectionIds.has(change.section_id)) throw new Error(`Section ${change.section_id} is not in this quotation.`);
      let sort = endOf(change.section_id);
      for (const row of [line, ...children(line.id)]) {
        row.section_id = change.section_id; row.sort_order = sort;
        ops.push({ op: "move_line", line_id: row.id, section_id: change.section_id, sort_order: sort });
        sort += 1;
      }
    } else if (change.type === "duplicate") {
      const sectionId = change.section_id ?? String(line.section_id);
      if (!sectionIds.has(sectionId)) throw new Error(`Section ${sectionId} is not in this quotation.`);
      const copy: EditLine = { ...line, id: `new-${++added}`, section_id: sectionId, sort_order: endOf(sectionId), parent_item_id: null, is_active: true };
      if (change.qty !== undefined) {
        if (!(change.qty > 0) || change.qty > 100000) throw new Error("Qty must be above 0.");
        Object.assign(copy, repriced(copy, change.qty));
      }
      working.set(copy.id, copy);
      const fields = Object.fromEntries(LINE_COLUMNS.map((key) => [key, copy[key]]));
      ops.push({ op: "add_line", key: copy.id, fields });
      results.push({ change: "duplicate", before, after: shown(copy), note: children(line.id).length ? "Option rows under the original line are not copied." : undefined });
      continue;
    }
    results.push({ change: change.type, before, after: shown(line) });
  }
  if (!ops.length) throw new Error("Nothing would change: the lines already show this.");
  if (ops.length > 200) throw new Error("Too many line changes at once (more than 200). Split them into smaller previews.");
  if (clientBrandChanged) {
    const sent = sentQuotationWarning(String(quotation.status ?? "draft"));
    if (sent) warnings.unshift(sent);
  }
  const totalsBefore = { subtotal: quotation.subtotal, discount_total: quotation.discount_total, vat_amount: quotation.vat_amount, grand_total: quotation.grand_total };
  const totalsAfter = quotationTotals(rule, quotation, [...working.values()]);
  const previewId = createHash("sha256").update(JSON.stringify({ v: quotation.workspace_version, ops, totalsAfter })).digest("hex").slice(0, 24);
  return { ops, results, totalsBefore, totalsAfter, previewId, warnings: [...new Set(warnings)] };
}

/** The real brand / country of a line and what the client sees with the given source_component_data. */
function clientBrandShown(line: EditLine, sourceComponentData: unknown) {
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  const real = { brandName: text(line.brand_name_snapshot), origin: text(line.origin_snapshot), supplier: text(line.supplier_name_snapshot) };
  const shown = resolveClientFacingBrandOrigin({ ...real, sourceComponentData });
  const join = (...parts: Array<string | null | undefined>) => parts.map((part) => part?.trim()).filter(Boolean).join(" - ") || "nothing";
  return { line_id: line.id, name: line.item_name_snapshot, real: join(real.brandName, real.origin), client_sees: join(shown.brand, shown.origin), changed_for_client: shown.overridden };
}

/** Turns a client_brand change into a checked client_brand_set. Brand names must be on the saved list. Pure. */
export function resolveClientBrandChange(change: ClientBrandChange, saved: readonly SavedClientBrand[]): ClientBrandSet {
  const savedNames = saved.map((row) => row.name).join(", ") || "none yet";
  let brand: ClientFacing["brand"];
  let savedRow: SavedClientBrand | undefined;
  if (change.brand_mode === "real") brand = { mode: "original" };
  else if (change.brand_mode === "hidden") brand = { mode: "hidden" };
  else {
    const name = change.brand_name?.trim().toLowerCase();
    if (!name) throw new Error(`brand_mode saved needs brand_name. Saved names: ${savedNames}.`);
    savedRow = saved.find((row) => row.name.trim().toLowerCase() === name);
    if (!savedRow) throw new Error(`"${change.brand_name}" is not on the saved client brand list (saved names: ${savedNames}). A manager can add it in Settings > Client brands, or anyone from the builder's Client brand dialog.`);
    brand = { mode: "custom", value: savedRow.name.trim() };
  }
  const savedCountry = savedRow?.default_country?.trim() || null;
  let origin: ClientFacing["origin"] | undefined;
  switch (change.country_mode) {
    case "real": origin = { mode: "original" }; break;
    case "hidden": origin = { mode: "hidden" }; break;
    case "custom": {
      const text = change.country?.trim();
      if (!text || text.length > 80) throw new Error("country_mode custom needs a country of 1 to 80 characters.");
      origin = { mode: "custom", value: text };
      break;
    }
    case "saved":
      if (!savedCountry) throw new Error(savedRow ? `"${savedRow.name}" has no default country on the saved list. Use country_mode real, custom or hidden.` : "country_mode saved needs brand_mode saved.");
      origin = { mode: "custom", value: savedCountry };
      break;
    default:
      // Same as the app's dialog: picking a saved name fills in its country; otherwise each line keeps its own country setting.
      origin = savedCountry ? { mode: "custom", value: savedCountry } : undefined;
  }
  return { type: "client_brand_set", line_ids: change.line_ids, patch: origin ? { brand, origin } : { brand } };
}

/** The active saved client brand names. Empty when the person may not read the list or it is missing. */
export async function loadSavedClientBrands(client: SupabaseClient): Promise<SavedClientBrand[]> {
  const { data, error } = await client.from("client_brand_names").select("name,default_country").eq("is_active", true).order("name").limit(200);
  return error ? [] : ((data ?? []) as SavedClientBrand[]);
}

async function resolveClientBrands(client: SupabaseClient, changes: QuotationEditChange[]): Promise<QuotationEditChange[]> {
  if (changes.some((change) => change.type === "client_brand_set")) throw new Error("Use type client_brand.");
  if (!changes.some((change) => change.type === "client_brand")) return changes;
  const saved = changes.some((change) => change.type === "client_brand" && change.brand_mode === "saved") ? await loadSavedClientBrands(client) : [];
  return changes.map((change) => change.type === "client_brand" ? resolveClientBrandChange(change, saved) : change);
}

async function loadForEdit(client: SupabaseClient, args: EditArgs) {
  const { data: quotation, error } = await client.from("quotations")
    .select("id,quotation_no,status,currency,layout_settings,workspace_version,vat_percent,overall_discount_type,overall_discount_value,subtotal,discount_total,vat_amount,grand_total")
    .eq("id", args.quotation_id).maybeSingle<QuotationRow>();
  if (error || !quotation) throw new Error("No matching quotation is visible to you.");
  const blocked = quotationEditBlockedReason(quotation);
  if (blocked) throw new Error(blocked);
  if (quotation.workspace_version !== args.version) throw new Error("The quotation was saved after you read it. Call get_quotation_lines again and make a new preview.");
  const [lineResult, sectionResult] = await Promise.all([
    client.from("quotation_items").select(`id,is_active,${LINE_COLUMNS.join(",")}`).eq("quotation_id", quotation.id).eq("is_active", true).order("sort_order").order("id").range(0, 1999),
    client.from("quotation_sections").select("id,section_title").eq("quotation_id", quotation.id).eq("is_active", true).limit(500),
  ]);
  if (lineResult.error || sectionResult.error) throw new Error("Could not read the quotation lines.");
  return { quotation, lines: (lineResult.data ?? []) as unknown as EditLine[], sections: (sectionResult.data ?? []) as EditSection[] };
}

/**
 * Turns "add this manual item from the client's history" into an add_custom change with the old price, discount, qty and
 * picture (the picture is copied when the change is applied). The history row must belong to this quotation's client.
 */
async function resolveHistoryItems(client: SupabaseClient, quotation: QuotationRow, changes: QuotationEditChange[]): Promise<QuotationEditChange[]> {
  if (!changes.some((change) => change.type === "add_from_history")) return changes;
  const { data } = await client.from("quotations").select("client_id").eq("id", quotation.id).maybeSingle<{ client_id: string | null }>();
  if (!data?.client_id) throw new Error("This quotation has no client, so its client history can't be used.");
  const resolved: QuotationEditChange[] = [];
  for (const change of changes) {
    if (change.type !== "add_from_history") { resolved.push(change); continue; }
    const loaded = await getClientHistoryItemForAdd(client, { id: change.history_id, clientId: data.client_id });
    if (!loaded.ok) throw new Error(loaded.kind === "wrong_client" ? "That history item belongs to another client." : "That history item was not found. Read get_client_history again.");
    if (loaded.item.kind !== "custom") throw new Error(`${loaded.item.itemName} is a library product. Add it with its pick from get_client_history through save_quote_picks_draft (draft quotations), or ask the person to add it from the builder's client history.`);
    const item = loaded.item;
    const line = historyCustomLine(item, quotation.currency || "AED");
    resolved.push({
      type: "add_custom", section_id: change.section_id, name: item.itemName, brand: item.brand || undefined, code: item.itemCode ?? undefined,
      specification: item.specification ?? undefined, unit: item.unitLabel, qty: change.qty ?? line.qty,
      unit_price: line.sameCurrency ? line.sellingPrice : 0,
      ...(line.sameCurrency && line.discountValue > 0 ? { discount: { type: line.discountType, value: line.discountValue } } : {}),
      copy_picture_from: item.pictureRef ?? "",
      ...(line.sameCurrency ? {} : { price_note: `The old price was in ${item.currency}, so it goes in at 0. Enter the price in ${quotation.currency || "AED"}.` }),
    });
  }
  return resolved;
}

/** Each uploaded picture must exist in Claude's folder of this quotation. */
async function checkUploadedImages(client: SupabaseClient, quotationId: string, changes: QuotationEditChange[]) {
  for (const change of changes) {
    if (change.type !== "add_custom" || !change.image) continue;
    if (!isClaudeQuoteImage(change.image, quotationId)) throw new Error("Use the image reference from get_quote_image_upload_link or attach_quote_image for this quotation.");
    const path = quoteImageStoragePath(change.image)!;
    const folder = path.slice(0, path.lastIndexOf("/"));
    const { data } = await client.storage.from(QUOTE_IMAGE_BUCKET).list(folder, { limit: 10 });
    if (!(data ?? []).some((file) => `${folder}/${file.name}` === path)) throw new Error("The picture was not uploaded yet. PUT the file to the upload link first, then preview again.");
  }
}

/** Copies a client-history picture into Claude's folder of this quotation. Returns the new reference, or null (row stays without it). */
async function copyHistoryPicture(client: SupabaseClient, quotationId: string, source: string): Promise<string | null> {
  const path = quoteImageStoragePath(source);
  if (!path) return null;
  try {
    const { data, error } = await client.storage.from(QUOTE_IMAGE_BUCKET).download(path);
    const type = imageTypeFromPath(path);
    if (error || !data || !type || !validateCopyableStored(type, data.size)) return null;
    const target = `quotation-items/${quotationId}/claude-${randomBytes(6).toString("hex")}/${Date.now()}-${imageNameFromPath(path)}`;
    const { data: uploaded, error: uploadError } = await client.storage.from(QUOTE_IMAGE_BUCKET).upload(target, new Uint8Array(await data.arrayBuffer()), { contentType: type, upsert: false });
    return uploadError || !uploaded?.path ? null : quoteRowImageRef(uploaded.path);
  } catch {
    return null;
  }
}

/** Turns "use the product's image N" into the image address from the line's own product template. */
async function resolveProductImages(client: SupabaseClient, lines: EditLine[], changes: QuotationEditChange[]): Promise<QuotationEditChange[]> {
  if (!changes.some((change) => change.type === "product_image" || change.type === "image_url")) return changes;
  const templateIds = [...new Set(changes.flatMap((change) => change.type === "product_image" ? [String(lines.find((line) => line.id === change.line_id)?.source_template_id ?? "")] : []).filter(Boolean))];
  const columns = ["default_image_url", ...Array.from({ length: 20 }, (_, index) => `proposed_image_url_${index + 1}`)];
  const { data } = templateIds.length ? await client.from("product_templates").select(`id,${columns.join(",")}`).in("id", templateIds) : { data: [] };
  const templates = new Map(((data ?? []) as unknown as Array<Record<string, string | null>>).map((row) => [row.id as string, row]));
  return changes.map((change) => {
    if (change.type === "image_url") throw new Error("Use product_image with the image number, or image with another line of this quotation.");
    if (change.type !== "product_image") return change;
    const line = lines.find((row) => row.id === change.line_id);
    if (!line) throw new Error(`Line ${change.line_id} is not an active line of this quotation. Read the lines again.`);
    const template = templates.get(String(line.source_template_id ?? ""));
    const url = template?.[change.image === "default" ? "default_image_url" : `proposed_image_url_${change.image}`];
    if (!url) throw new Error(`The product of line ${change.line_id} has no image ${change.image}. Use get_product_images to see its images.`);
    return { type: "image_url", line_id: change.line_id, url };
  });
}

/** Read only: the images of the product a line comes from, by number, for a product_image change. */
export async function getLineProductImages(client: SupabaseClient, args: { quotation_id: string; line_id: string }) {
  const { data: line } = await client.from("quotation_items").select("id,source_template_id,proposed_image_url_snapshot").eq("id", args.line_id).eq("quotation_id", args.quotation_id).maybeSingle<{ id: string; source_template_id: string | null; proposed_image_url_snapshot: string | null }>();
  if (!line?.source_template_id) throw new Error("That line has no library product.");
  const columns = ["template_name", "default_image_url", ...Array.from({ length: 20 }, (_, index) => `proposed_image_url_${index + 1}`)];
  const { data } = await client.from("product_templates").select(columns.join(",")).eq("id", line.source_template_id).maybeSingle();
  const row = (data ?? {}) as unknown as Record<string, string | null>;
  const images = [
    ...(row.default_image_url ? [{ image: "default" as const, url: row.default_image_url }] : []),
    ...Array.from({ length: 20 }, (_, index) => ({ image: index + 1, url: row[`proposed_image_url_${index + 1}`] })).filter((item) => item.url),
  ];
  const summary = { product: row.template_name ?? null, current_image: line.proposed_image_url_snapshot, images, note: "The first images follow as pictures with their numbers. Look at them, describe them to the person, then use preview_quotation_edit with type product_image and the image number." };
  const thumbs = await lineImageThumbnails(client, row.template_name ?? null, images);
  return { mcpContent: [{ type: "text" as const, text: JSON.stringify(summary, null, 1) }, ...thumbs] };
}

export async function previewQuotationEdit(client: SupabaseClient, args: EditArgs) {
  const { quotation, lines, sections } = await loadForEdit(client, args);
  args = { ...args, changes: await resolveClientBrands(client, await resolveHistoryItems(client, quotation, await resolveProductImages(client, lines, args.changes))) };
  await checkUploadedImages(client, quotation.id, args.changes);
  const plan = planQuotationEdit(quotation, lines, sections, args.changes);
  return {
    quotation: quotation.quotation_no, version: quotation.workspace_version, preview_id: plan.previewId,
    changes: plan.results, totals_before: plan.totalsBefore, totals_after: plan.totalsAfter,
    ...(plan.warnings.length ? { warnings: plan.warnings } : {}),
    next_step: "Show this to the person. Before they say yes, ask them to press Save to Software (or close the builder) if this quotation is open in the builder with unsaved changes. Then call apply_quotation_edit with the same changes, version and preview_id, and confirmed true.",
  };
}

export async function applyQuotationEdit(client: SupabaseClient, args: EditArgs & { preview_id: string; confirmed: boolean }) {
  if (args.confirmed !== true) throw new Error("Show the preview, get the person's yes in the chat, then call again with confirmed true.");
  const { quotation, lines, sections } = await loadForEdit(client, args);
  const changes = await resolveClientBrands(client, await resolveHistoryItems(client, quotation, await resolveProductImages(client, lines, args.changes)));
  await checkUploadedImages(client, quotation.id, changes);
  const plan = planQuotationEdit(quotation, lines, sections, changes);
  if (plan.previewId !== args.preview_id) throw new Error("These changes are not the ones previewed. Make a new preview and ask again.");
  // Client-history pictures are copied only now, after the yes; a picture that can't be copied leaves the row without one.
  const pictureNotes: string[] = [];
  for (const op of plan.ops) {
    const fields = op.fields as Record<string, unknown> | undefined;
    const ref = typeof fields?.proposed_image_url_snapshot === "string" ? fields.proposed_image_url_snapshot : "";
    if (op.op !== "add_line" || !ref.startsWith("copy:")) continue;
    const copied = ref.length > 5 ? await copyHistoryPicture(client, quotation.id, ref.slice(5)) : null;
    if (ref.length > 5 && !copied) pictureNotes.push(`${String(fields?.item_name_snapshot ?? "A history item")} was added without its old picture (it could not be copied).`);
    fields!.proposed_image_url_snapshot = copied;
  }
  const counts = new Map<string, number>();
  for (const result of plan.results) counts.set(result.change, (counts.get(result.change) ?? 0) + 1);
  const summary = [...counts].map(([change, count]) => count > 1 ? `${change} x${count}` : change).join(", ");
  const { data, error } = await client.rpc("mcp_apply_quotation_edit", {
    p_quotation_id: quotation.id, p_base_version: quotation.workspace_version, p_changes: plan.ops, p_totals: plan.totalsAfter,
    p_summary: `Claude: ${summary}`.slice(0, 500),
  });
  if (error) throw new Error(error.message);
  const result = data as { change_id: string; version: string };
  return {
    applied: true, quotation: quotation.quotation_no, change_id: result.change_id, version: result.version, totals: plan.totalsAfter,
    ...(pictureNotes.length ? { picture_notes: pictureNotes } : {}),
    note: "Saved. Anyone with this quotation open in the builder should reload it before editing. Undo with undo_quotation_edit while nobody has saved after this.",
  };
}

export async function undoQuotationEdit(client: SupabaseClient, args: { change_id: string; confirmed: boolean }) {
  if (args.confirmed !== true) throw new Error("Tell the person what goes back, and call again with confirmed true only after their yes in the chat.");
  const { data, error } = await client.rpc("mcp_undo_quotation_edit", { p_change_id: args.change_id });
  if (error) throw new Error(error.message);
  return { undone: true, change_id: args.change_id, quotation_id: (data as { quotation_id?: string })?.quotation_id ?? null, note: "The lines, section titles and totals are back as they were before Claude's edit." };
}

/**
 * Variant, size or finish change of one line. The app builds lines only through its add action, so the new choice is saved as a
 * one-product picks draft that replaces the line: when the person opens the link, the app adds the new product with its own code
 * (same pricing, snapshots, finishes and configuration) where the old line was, carries the old qty and discount, and switches the
 * old line off (never deletes). Nothing changes before the person opens the link.
 */
export async function saveLineReplacement(client: SupabaseClient, args: { quotation_id: string; version: string; line_id: string; item: Omit<PickInput, "qty"> & { qty?: number }; title?: string }) {
  const { quotation, lines, sections } = await loadForEdit(client, { quotation_id: args.quotation_id, version: args.version, changes: [] });
  const old = lines.find((line) => line.id === args.line_id);
  if (!old) throw new Error("That line is not an active line of this quotation. Read the lines again.");
  if (old.item_type !== "product" || !old.source_template_id) throw new Error("Only product lines from the library can get another variant, size or finish.");
  const qty = args.item.qty ?? num(old.qty);
  const sectionTitle = sections.find((section) => section.id === old.section_id)?.section_title ?? "Section";
  const oldName = typeof old.item_name_snapshot === "string" ? old.item_name_snapshot : null;
  const saved = await saveQuotePicksDraft(client, {
    title: (args.title ?? `Change ${oldName ?? "line"}`).slice(0, 200),
    sections: [{ title: sectionTitle, kind: "sub", items: [{ ...args.item, qty }] }],
    replace: { quotation_id: quotation.id, line_id: old.id, version: quotation.workspace_version, old_name: oldName, old_qty: num(old.qty) },
  });
  if (!saved.saved) return saved;
  if ("add_by_hand" in saved && saved.add_by_hand) return { ...saved, saved: false as const, reason: "The new choice could not be priced, so nothing will change. Check the choice ids with price_quote_item." };
  const rule = readPricingRule(quotation.layout_settings);
  const unitAed = qty > 0 ? saved.approx_total_aed / qty : 0;
  const after = { ...old, qty, unit_price: unitAed, ...repricedLine(rule, { ...old, unit_price: unitAed }, qty) };
  const aed = !quotation.currency || quotation.currency.toUpperCase() === "AED";
  return {
    saved: true as const,
    draft_id: saved.draft_id,
    before: shown(old),
    after: { name: oldName, new_choice_unit_price_aed: Math.round(unitAed), qty, approx_net_total_aed: aed ? after.net_total : null },
    totals_before: { subtotal: quotation.subtotal, discount_total: quotation.discount_total, vat_amount: quotation.vat_amount, grand_total: quotation.grand_total },
    approx_totals_after: aed ? quotationTotals(rule, quotation, lines.map((line) => line.id === old.id ? after : line)) : null,
    open_link: saved.open_link,
    next_step: "Show before, after and the approximate totals. Nothing has changed yet. When the person agrees, give them open_link: the app adds the new choice where the old line was with its own pricing, keeps the qty and discount, and switches the old line off. If they saved the builder after this, ask Claude again.",
  };
}

export type LayoutChangeInput =
  | { type: "replace"; line_id: string; item: Omit<PickInput, "qty"> & { qty?: number } }
  | { type: "add"; section_id: string; item: PickInput }
  | { type: "remove"; line_id: string };

export const MAX_LAYOUT_CHANGES = 40;

/**
 * Pure check of a layout change list against the quotation's lines and sections. Returns the picks sections (one pick each) and
 * the stored change list, or throws on anything unclear.
 */
export function planLayoutChanges(lines: EditLine[], sections: EditSection[], changes: LayoutChangeInput[]) {
  if (!changes.length || changes.length > MAX_LAYOUT_CHANGES) throw new Error(`Give 1 to ${MAX_LAYOUT_CHANGES} changes.`);
  if (!changes.some((change) => change.type !== "remove")) throw new Error("Only removals: use preview_quotation_edit with type remove instead.");
  const titles = new Map(sections.map((section) => [section.id, section.section_title ?? "Section"]));
  const seen = new Set<string>();
  const picks: Array<{ title: string; kind: "sub"; items: PickInput[] }> = [];
  const list: QuotePickLayoutChange[] = [];
  for (const change of changes) {
    if (change.type === "add") {
      const title = titles.get(change.section_id);
      if (!title) throw new Error(`Section ${change.section_id} is not in this quotation. Use the section ids from get_quotation_lines.`);
      list.push({ type: "add", section_id: change.section_id, section: picks.length });
      picks.push({ title, kind: "sub", items: [change.item] });
      continue;
    }
    const old = lines.find((line) => line.id === change.line_id);
    if (!old || !old.is_active) throw new Error(`Line ${change.line_id} is not an active line of this quotation. Read the lines again.`);
    if (old.parent_item_id) throw new Error(`Line ${change.line_id} is an option row of another line; change its main line instead.`);
    if (seen.has(old.id)) throw new Error(`Line ${change.line_id} is in the list twice.`);
    seen.add(old.id);
    const oldName = typeof old.item_name_snapshot === "string" ? old.item_name_snapshot : null;
    if (change.type === "remove") {
      list.push({ type: "remove", line_id: old.id, old_name: oldName, old_qty: num(old.qty) });
      continue;
    }
    if (!old.section_id) throw new Error(`Line ${change.line_id} has no section.`);
    list.push({ type: "replace", line_id: old.id, old_name: oldName, old_qty: num(old.qty), section: picks.length });
    picks.push({ title: titles.get(String(old.section_id)) ?? "Section", kind: "sub", items: [{ ...change.item, qty: change.item.qty ?? num(old.qty) }] });
  }
  return { picks, list };
}

/**
 * Changes products already in a quotation from ONE link, in the same layout: swap lines for other products or choices (qty may
 * change), add products into existing sections, switch lines off. Prices every new pick; nothing changes before the link.
 */
export async function saveLayoutChanges(client: SupabaseClient, args: { quotation_id: string; version: string; changes: LayoutChangeInput[]; title?: string }) {
  const { quotation, lines, sections } = await loadForEdit(client, { quotation_id: args.quotation_id, version: args.version, changes: [] });
  const { picks, list } = planLayoutChanges(lines, sections, args.changes);
  const saved = await saveQuotePicksDraft(client, {
    title: (args.title ?? "Layout changes").slice(0, 200),
    sections: picks,
    changes: { quotation_id: quotation.id, version: quotation.workspace_version, list },
  });
  if (!saved.saved) return saved;
  const rule = readPricingRule(quotation.layout_settings);
  const priced = saved.priced_sections;
  const byId = new Map(lines.map((line) => [line.id, line]));
  const after: EditLine[] = lines.map((line) => ({ ...line }));
  const rows = list.map((change) => {
    if (change.type === "remove") {
      const line = after.find((row) => row.id === change.line_id);
      if (line) line.is_active = false;
      return { change: "remove", before: shown(byId.get(change.line_id)), after: null };
    }
    const pick = priced[change.section]?.[0];
    const unit = pick?.unit_price_aed ?? 0;
    const qty = pick?.qty ?? 1;
    const base = change.type === "replace" ? byId.get(change.line_id)! : ({ discount_type: "none", discount_value: 0, is_optional: false, include_in_total: true, is_rate_only: false, line_style: null, item_type: "product" } as unknown as EditLine);
    const next = { ...base, id: `new-${change.section}`, is_active: true, qty, unit_price: unit, ...repricedLine(rule, { ...base, unit_price: unit } as EditLine, qty) } as EditLine;
    if (change.type === "replace") {
      const line = after.find((row) => row.id === change.line_id);
      if (line) line.is_active = false;
    }
    after.push(next);
    return {
      change: change.type,
      ...(change.type === "add" ? { section: picks[change.section]?.title } : {}),
      before: change.type === "replace" ? shown(byId.get(change.line_id)) : null,
      after: { name: pick?.name ?? null, qty, unit_price_aed: Math.round(unit), approx_net_total_aed: Math.round(num(next.net_total)) },
    };
  });
  const aed = !quotation.currency || quotation.currency.toUpperCase() === "AED";
  return {
    saved: true as const,
    draft_id: saved.draft_id,
    changes: rows,
    totals_before: { subtotal: quotation.subtotal, discount_total: quotation.discount_total, vat_amount: quotation.vat_amount, grand_total: quotation.grand_total },
    approx_totals_after: aed ? quotationTotals(rule, quotation, after) : null,
    ...(saved.finish_notes ? { finish_notes: saved.finish_notes } : {}),
    open_link: saved.open_link,
    next_step: "Show each change (old line and new product, qty, price) and the approximate totals. Nothing has changed yet. When the person agrees, give them open_link: the app puts each new product where its old line was (or at the end of the chosen section) with its own pricing, keeps the old line's discount, and switches the old lines off (never deletes). If they saved the builder after this, read the lines again and prepare it again.",
  };
}

function repricedLine(rule: PricingRule, line: EditLine, qty: number) {
  const pricing = quotationLinePricing(rule, num(line.unit_price), String(line.discount_type ?? "none"), num(line.discount_value), qty);
  return { net_price: pricing.netPrice, net_total: pricing.netTotal };
}

/** The quotation must exist and be editable by Claude before a picture is uploaded into it. */
async function editableQuotation(client: SupabaseClient, quotationId: string) {
  const { data } = await client.from("quotations").select("id,quotation_no,status,layout_settings").eq("id", quotationId).maybeSingle<{ id: string; quotation_no: string | null; status: string | null; layout_settings: unknown }>();
  if (!data) throw new Error("No matching quotation is visible to you.");
  const blocked = quotationEditBlockedReason(data);
  if (blocked) throw new Error(blocked);
  return data;
}

const QUOTE_IMAGE_EXTENSIONS: Record<string, string> = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg" };
function claudeImagePath(quotationId: string, contentType: string) {
  return `quotation-items/${quotationId}/claude-${randomBytes(6).toString("hex")}/${Date.now()}-image.${QUOTE_IMAGE_EXTENSIONS[contentType]}`;
}

/**
 * One upload link for a manual item's picture in an existing quotation. The file goes into Claude's own folder of that
 * quotation; it shows on a row only after an add_custom change with this image is previewed and applied.
 */
export async function getQuoteImageUploadLink(client: SupabaseClient, args: { quotation_id: string; content_type: "image/webp" | "image/png" | "image/jpeg" }) {
  const quotation = await editableQuotation(client, args.quotation_id);
  const path = claudeImagePath(quotation.id, args.content_type);
  const { data, error } = await client.storage.from(QUOTE_IMAGE_BUCKET).createSignedUploadUrl(path);
  if (error || !data?.signedUrl) {
    console.error("[mcp] quote image link failed", { message: error?.message });
    throw new Error("Could not create an upload link for this quotation's picture.");
  }
  return {
    upload_url: data.signedUrl,
    content_type: args.content_type,
    image: quoteRowImageRef(path),
    how_to_upload: `PUT the image file to upload_url with the header Content-Type: ${args.content_type} and the raw bytes as the body (curl -X PUT -H "Content-Type: ${args.content_type}" --data-binary @item.${QUOTE_IMAGE_EXTENSIONS[args.content_type]} "<upload_url>"). Max 5 MB; about 1200-1600 px on the long side is plenty. The link works once. If your code environment can't reach it, use attach_quote_image.`,
    next_step: "After the upload, pass image in an add_custom change of preview_quotation_edit.",
  };
}

/** Fallback: the picture as base64, stored the same way as getQuoteImageUploadLink. */
export async function attachQuoteImage(client: SupabaseClient, args: { quotation_id: string; image_base64: string }) {
  const quotation = await editableQuotation(client, args.quotation_id);
  const cleaned = args.image_base64.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  const bytes = new Uint8Array(Buffer.from(cleaned, "base64"));
  if (!bytes.length) return { attached: false as const, reason: "The image data is empty or not base64." };
  if (bytes.length > 5 * 1024 * 1024) return { attached: false as const, reason: "The image is larger than 5 MB." };
  const type = bytes[0] === 0x89 && bytes[1] === 0x50 ? "image/png" : bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : bytes.length >= 12 && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP" ? "image/webp" : null;
  if (!type) return { attached: false as const, reason: "Only WebP, PNG or JPEG images can be added." };
  const path = claudeImagePath(quotation.id, type);
  const { error } = await client.storage.from(QUOTE_IMAGE_BUCKET).upload(path, bytes, { contentType: type, upsert: false });
  if (error) {
    console.error("[mcp] quote image upload failed", { message: error.message });
    throw new Error("Could not store the picture for this quotation.");
  }
  return { attached: true as const, image: quoteRowImageRef(path), bytes: bytes.length, next_step: "Pass image in an add_custom change of preview_quotation_edit." };
}
