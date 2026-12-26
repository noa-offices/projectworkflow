import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { saveQuotePicksDraft, type PickInput } from "./quote-picks";
import { quotationLinePricing, quotationMoneyValue, readPricingRule, wholeAedTotals, type PricingRule } from "../quotation-pricing";
import { lockedQuotationStatuses, quotationLockReason } from "../quotations/quotation-lock";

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
  | { type: "rename_section"; section_id: string; title: string };

type EditArgs = { quotation_id: string; version: string; changes: QuotationEditChange[] };

/** The line columns the apply function accepts (same list as mcp_quotation_line_columns in the database). */
const LINE_COLUMNS = ["section_id", "sort_order", "parent_item_id", "item_type", "source_template_id", "source_component_data",
  "item_code_snapshot", "item_name_snapshot", "brand_name_snapshot", "category_name_snapshot",
  "specified_image_url_snapshot", "proposed_image_url_snapshot", "specification_snapshot", "finish_selections_snapshot",
  "selected_options_snapshot", "internal_components_snapshot", "model_snapshot", "finish_snapshot", "size_snapshot",
  "qty", "unit_label", "unit_price", "discount_type", "discount_value", "net_price", "net_total", "currency",
  "internal_cost", "margin_type", "margin_value", "is_optional", "include_in_total", "is_rate_only", "line_style", "notes"] as const;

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
  const totalsBefore = { subtotal: quotation.subtotal, discount_total: quotation.discount_total, vat_amount: quotation.vat_amount, grand_total: quotation.grand_total };
  const totalsAfter = quotationTotals(rule, quotation, [...working.values()]);
  const previewId = createHash("sha256").update(JSON.stringify({ v: quotation.workspace_version, ops, totalsAfter })).digest("hex").slice(0, 24);
  return { ops, results, totalsBefore, totalsAfter, previewId };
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
  return { product: row.template_name ?? null, current_image: line.proposed_image_url_snapshot, images, note: "Look at the images, describe them to the person, then use preview_quotation_edit with type product_image and the image number." };
}

export async function previewQuotationEdit(client: SupabaseClient, args: EditArgs) {
  const { quotation, lines, sections } = await loadForEdit(client, args);
  args = { ...args, changes: await resolveProductImages(client, lines, args.changes) };
  const plan = planQuotationEdit(quotation, lines, sections, args.changes);
  return {
    quotation: quotation.quotation_no, version: quotation.workspace_version, preview_id: plan.previewId,
    changes: plan.results, totals_before: plan.totalsBefore, totals_after: plan.totalsAfter,
    next_step: "Show this to the person. Before they say yes, ask them to press Save to Software (or close the builder) if this quotation is open in the builder with unsaved changes. Then call apply_quotation_edit with the same changes, version and preview_id, and confirmed true.",
  };
}

export async function applyQuotationEdit(client: SupabaseClient, args: EditArgs & { preview_id: string; confirmed: boolean }) {
  if (args.confirmed !== true) throw new Error("Show the preview, get the person's yes in the chat, then call again with confirmed true.");
  const { quotation, lines, sections } = await loadForEdit(client, args);
  const plan = planQuotationEdit(quotation, lines, sections, await resolveProductImages(client, lines, args.changes));
  if (plan.previewId !== args.preview_id) throw new Error("These changes are not the ones previewed. Make a new preview and ask again.");
  const summary = plan.results.map((result) => result.change).join(", ");
  const { data, error } = await client.rpc("mcp_apply_quotation_edit", {
    p_quotation_id: quotation.id, p_base_version: quotation.workspace_version, p_changes: plan.ops, p_totals: plan.totalsAfter,
    p_summary: `Claude: ${summary}`.slice(0, 500),
  });
  if (error) throw new Error(error.message);
  const result = data as { change_id: string; version: string };
  return {
    applied: true, quotation: quotation.quotation_no, change_id: result.change_id, version: result.version, totals: plan.totalsAfter,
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

function repricedLine(rule: PricingRule, line: EditLine, qty: number) {
  const pricing = quotationLinePricing(rule, num(line.unit_price), String(line.discount_type ?? "none"), num(line.discount_value), qty);
  return { net_price: pricing.netPrice, net_total: pricing.netTotal };
}
