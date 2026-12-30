import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppRole } from "../supabase/types";
import { canApproveBrandPrices } from "../products/brand-price-permissions";
import { supplierBindingRows } from "../products/supplier-binding-rows";
import { aliasProposal } from "../products/supplier-link-confirm";
import { summarizePriceLines, type LineMapping, type PriceLine } from "../products/supplier-price-lines";
import { supplierBrandTargets, supplierRows } from "../products/supplier-price-repository";
import { evaluateTemplateCheck } from "../products/supplier-template-check";
import { loadTemplatePriceLines, type PriceLinesResult } from "../products/supplier-template-price-lines";

/**
 * Supplier-code price lists (Supplier Sources imports, e.g. LAS MOBILI, INTERSTUHL) through the connector: the same data, rules and
 * database writers as the Supplier price lines window. Reading is free; saving links and marking a product checked need a preview
 * shown in chat and the person's yes there. No tool here changes a product price, a quotation or a total.
 */
export function canUseSupplierPriceLines(role: AppRole | null): boolean {
  // The connector only signs in active accounts, so the window's own role rule applies as is.
  return canApproveBrandPrices(role, "active");
}

export const ATTENTION_PAGE = 40;
export const MAX_MAPPINGS_PER_CALL = 200;
type Source = PriceLinesResult["sources"][number];

const isOk = (line: PriceLine) => line.state === "same" || line.state === "shared" || line.state === "covered";
const price = (value: number | null, currency: string | null) => (value === null ? null : `${currency ?? ""} ${value.toFixed(2)}`.trim());

/** The one row a link would save for a line: the window's suggestion, or the only row of a single-target "Needs mapping" line. */
export function suggestedMapping(line: PriceLine): { mapping: LineMapping; row: string; why: string } | null {
  if (line.link && !line.link.notInProduct && line.link.suggestion) {
    const row = line.link.rows.find((item) => item.targetKey === line.link!.suggestion!.targetKey && !item.taken);
    if (row) return { mapping: row.mapping, row: [row.code, row.name, row.note].filter((part) => part.trim() !== "").join(" · "), why: line.link.suggestion.reason };
  }
  if (line.mapping && !line.link) return { mapping: line.mapping, row: line.field || line.code, why: "only row" };
  return null;
}

/** One compact line for the AI: what it is, both prices, and the row a link would use when there is one. */
export function attentionLine(line: PriceLine) {
  const suggestion = suggestedMapping(line);
  return {
    line_key: line.key,
    code: line.code,
    ...(line.link?.tierLabel ? { tier: line.link.tierLabel } : line.mapping?.tierLabel ? { tier: line.mapping.tierLabel } : {}),
    name: line.field || null,
    state: line.state,
    our_price: price(line.ourPrice, line.ourCurrency),
    supplier_price: price(line.supplierPrice, line.supplierCurrency),
    ...(suggestion ? { suggested_row: { row_key: suggestion.mapping.targetKey, row: suggestion.row, row_price: price(suggestion.mapping.targetPrice, suggestion.mapping.targetCurrency), why: suggestion.why } } : {}),
    ...(line.link && !line.link.notInProduct ? { rows_to_choose: line.link.rows.filter((row) => !row.taken).slice(0, 8).map((row) => ({ row_key: row.targetKey, row: [row.code, row.name].filter(Boolean).join(" · "), price: price(row.price, row.currency) })) } : {}),
    ...(line.parts ? { parts: line.parts.map((part) => ({ code: part.code, quantity: part.quantity, supplier_price: price(part.price, part.currency), ...(part.found !== "ok" ? { problem: part.found === "missing" ? "not in the price list" : part.found === "invalid" ? "invalid price in the list" : "more than one or no matching line" } : {}) })), supplier_price_is: "sum of part price x quantity" } : {}),
    ...(line.familyHint ? { note: "Choose a family for this product first (in the Supplier price lines window)." } : line.applyHint === "set_by_hand" ? { note: "Empty price: set it in Edit Template." } : line.matchHint ? { note: line.matchHint } : {}),
  };
}

export function sourceSummary(source: Source, offset = 0, allLines = false) {
  const counts = summarizePriceLines(source.lines);
  const verdict = evaluateTemplateCheck(source);
  const attention = source.lines.filter((line) => !line.link?.notInProduct && !isOk(line));
  // all_lines: every line of this product (Same ones too) in the same compact shape, paged the same way.
  const listed = allLines ? source.lines.filter((line) => !line.link?.notInProduct) : attention;
  return {
    source_id: source.sourceId,
    price_list: source.definitionName,
    version: source.title,
    effective_from: source.effectiveFrom,
    counts: { same: counts.same, changed: counts.changed, needs_mapping: counts.needsMapping, other: counts.other, total_lines: source.lines.length },
    checked: source.check ? (source.check.valid ? `checked ${source.check.checkedAt.slice(0, 10)}` : "checked before, but prices changed since") : "not checked",
    can_mark_checked: verdict.ok,
    blockers: verdict.blockers,
    suggested_links: source.lines.filter((line) => suggestedMapping(line)).length,
    attention_total: attention.length,
    ...(source.truncated ? { lines_cut_off: true } : {}),
    listed: allLines ? "every line" : "only lines that need attention",
    attention_lines: listed.slice(offset, offset + ATTENTION_PAGE).map(attentionLine),
    next_offset: offset + ATTENTION_PAGE < listed.length ? offset + ATTENTION_PAGE : null,
  };
}

async function sources(client: SupabaseClient, templateId: string) {
  const template = (await supplierRows<{ id: string; template_name: string | null; brand_id: string; pricing_version: number | string }>(client, "product_templates", "id,template_name,brand_id,pricing_version", { id: templateId, is_active: true })).at(0);
  if (!template) throw new Error("Product not found.");
  const result = await loadTemplatePriceLines(client, templateId);
  return { template, result };
}

function pickSource(result: PriceLinesResult, sourceId: string | undefined): Source {
  if (sourceId) {
    const found = result.sources.find((item) => item.sourceId === sourceId);
    if (!found) throw new Error("This is not the current price list for this product. Call get_template_price_lines for its source_id.");
    return found;
  }
  if (result.sources.length === 1) return result.sources[0];
  if (!result.sources.length) throw new Error("This product is not covered by an imported supplier price list.");
  throw new Error("This product is in more than one price list. Give source_id (from get_template_price_lines).");
}

export async function getTemplatePriceLines(client: SupabaseClient, args: { template_id: string; source_id?: string; offset?: number; all_lines?: boolean }) {
  const { template, result } = await sources(client, args.template_id);
  const list = args.source_id ? [pickSource(result, args.source_id)] : result.sources;
  return {
    product: template.template_name,
    template_id: template.id,
    price_lists: list.map((source) => sourceSummary(source, args.offset ?? 0, args.all_lines === true)),
    ...(list.length ? {} : { note: "This product is not covered by an imported supplier price list (Supplier Sources). For a manual price check brand use get_brand_price_lines." }),
    how_to_use: "Same / Changed / Needs mapping / Other are the Supplier price lines window's counts. Lines that already match are left out unless all_lines is true (then attention_lines lists every line, 40 a page; use next_offset). To link Needs mapping lines use preview_price_line_mappings; when blockers is empty use preview_mark_prices_checked. Changed prices are not changed here: they are updated through Price updates.",
  };
}

type LinkRequest = { line_key: string; row_key: string };
type Planned = { line: PriceLine; mapping: LineMapping; row: string };

/** The links the request asks for, each checked against the live lines (same rules as the window's Map this line and Confirm all suggested). */
export function planMappings(source: Source, request: { all_suggested?: boolean; links?: LinkRequest[] }) {
  const planned: Planned[] = [];
  const problems: string[] = [];
  if (request.all_suggested) {
    for (const line of source.lines) { const suggestion = suggestedMapping(line); if (suggestion) planned.push({ line, mapping: suggestion.mapping, row: suggestion.row }); }
  }
  for (const link of request.links ?? []) {
    const line = source.lines.find((item) => item.key === link.line_key);
    if (!line) { problems.push(`${link.line_key}: line not found (call get_template_price_lines again).`); continue; }
    if (planned.some((item) => item.line.key === line.key)) continue;
    if (line.link && !line.link.notInProduct) {
      const row = line.link.rows.find((item) => item.targetKey === link.row_key);
      if (!row) { problems.push(`${line.code}: that row is not one of this line's rows.`); continue; }
      if (row.taken) { problems.push(`${line.code}: that row is already linked (${row.takenReason ?? "to another supplier line"}).`); continue; }
      planned.push({ line, mapping: row.mapping, row: [row.code, row.name, row.note].filter((part) => part.trim() !== "").join(" · ") });
    } else if (line.mapping && line.mapping.targetKey === link.row_key) {
      planned.push({ line, mapping: line.mapping, row: line.field || line.code });
    } else {
      problems.push(`${line.code}: this line can't be linked here${line.familyHint ? " (choose a family first)" : ""}.`);
    }
  }
  const seenRows = new Map<string, string>();
  for (const item of planned) {
    const other = seenRows.get(item.mapping.targetKey);
    if (other) problems.push(`${item.line.code}: the same row is also chosen for ${other}. Link one of them.`);
    seenRows.set(item.mapping.targetKey, item.line.code);
  }
  if (planned.length > MAX_MAPPINGS_PER_CALL) problems.push(`At most ${MAX_MAPPINGS_PER_CALL} links in one call.`);
  return { planned, problems };
}

/** Fingerprint of exactly what the preview showed: apply refuses if the live lines no longer give the same links. */
export function mappingToken(templateId: string, sourceId: string, planned: Planned[]) {
  const parts = planned.map((item) => [item.line.key, item.mapping.code, item.mapping.priceField, item.mapping.sourceDimension, item.mapping.targetKey, item.mapping.pricingVersion, item.mapping.targetPrice, item.mapping.targetCurrency]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return createHash("sha256").update(JSON.stringify([templateId, sourceId, parts])).digest("hex").slice(0, 16);
}

const mappingLine = (item: Planned) => ({
  line_key: item.line.key,
  supplier_line: [item.line.code, item.mapping.tierLabel].filter(Boolean).join(" · "),
  supplier_price: price(item.line.supplierPrice, item.line.supplierCurrency),
  our_row: item.row,
  our_price: price(item.mapping.targetPrice, item.mapping.targetCurrency),
  after_link: item.mapping.preview,
});

export async function previewPriceLineMappings(client: SupabaseClient, args: { template_id: string; source_id?: string; all_suggested?: boolean; links?: LinkRequest[]; offset?: number }) {
  if (!args.all_suggested && !args.links?.length) throw new Error("Set all_suggested true, or give links (line_key + row_key).");
  const { template, result } = await sources(client, args.template_id);
  const source = pickSource(result, args.source_id);
  const { planned, problems } = planMappings(source, args);
  const offset = args.offset ?? 0;
  return {
    product: template.template_name,
    source_id: source.sourceId,
    price_list: source.definitionName,
    links_total: planned.length,
    links: planned.slice(offset, offset + ATTENTION_PAGE).map(mappingLine),
    next_offset: offset + ATTENTION_PAGE < planned.length ? offset + ATTENTION_PAGE : null,
    problems,
    preview_token: problems.length || !planned.length ? null : mappingToken(template.id, source.sourceId, planned),
    warning: "Each link is saved for the whole brand and is used for future price lists too. Product prices and saved quotations do not change. Each link can be undone.",
    next_step: problems.length || !planned.length
      ? "Fix the problems (or leave those lines out) and preview again. Nothing was saved."
      : "Show the person every link with both prices (supplier price and our price) and the warning, and ask for a clear yes in the chat. Only then call apply_price_line_mappings with the same arguments, this preview_token and confirmed true.",
  };
}

export async function applyPriceLineMappings(client: SupabaseClient, args: { template_id: string; source_id?: string; all_suggested?: boolean; links?: LinkRequest[]; preview_token: string; confirmed: boolean }) {
  if (args.confirmed !== true) throw new Error("Show the person the preview first (preview_price_line_mappings) and call again with confirmed true only after their clear yes in the chat.");
  const { template, result } = await sources(client, args.template_id);
  const source = pickSource(result, args.source_id);
  const { planned, problems } = planMappings(source, args);
  if (problems.length || !planned.length) throw new Error("These links can't be saved now. Preview again. Nothing was saved.");
  if (mappingToken(template.id, source.sourceId, planned) !== args.preview_token) throw new Error("The price lines changed after the preview. Preview again and show the person the new list. Nothing was saved.");
  const { targets } = await supplierBrandTargets(client, template.brand_id);
  const bindings = supplierBindingRows(targets, template.brand_id, planned.map((item) => aliasProposal(item.mapping)));
  const { data, error } = await client.rpc("mcp_save_price_line_mappings", { p_template_id: template.id, p_source_id: source.sourceId, p_bindings: bindings });
  if (error || !data) throw new Error(error?.message ? `Not saved. ${error.message}` : "Could not save the links. Nothing was saved.");
  const saved = data as { change_id: string; saved: number };
  const after = pickSource(await loadTemplatePriceLines(client, template.id), source.sourceId);
  return {
    saved: saved.saved,
    change_id: saved.change_id,
    now: sourceSummary(after),
    next_step: "Tell the person how many links were saved, and that undo_claude_change with this change_id puts them back. If blockers is now empty, offer preview_mark_prices_checked.",
  };
}

export async function previewMarkPricesChecked(client: SupabaseClient, args: { template_id: string; source_id?: string }) {
  const { template, result } = await sources(client, args.template_id);
  const source = pickSource(result, args.source_id);
  const verdict = evaluateTemplateCheck(source);
  return {
    product: template.template_name,
    source_id: source.sourceId,
    price_list: source.definitionName,
    version: source.title,
    can_mark_checked: verdict.ok,
    lines: verdict.lineCount,
    same: verdict.summary.same,
    shared: verdict.summary.shared,
    blockers: verdict.blockers,
    next_step: verdict.ok
      ? `Tell the person: all ${verdict.lineCount} lines match this supplier price list, so the product can be marked as checked (prices do not change). Only after their clear yes in the chat, call apply_mark_prices_checked with confirmed true.`
      : "Not ready. Tell the person the blockers. Nothing was saved.",
  };
}

export async function applyMarkPricesChecked(client: SupabaseClient, args: { template_id: string; source_id?: string; confirmed: boolean }) {
  if (args.confirmed !== true) throw new Error("Show the person preview_mark_prices_checked first and call again with confirmed true only after their clear yes in the chat.");
  // As the window: the version is read BEFORE the comparison is rebuilt, so an edit meanwhile makes the database refuse.
  const template = (await supplierRows<{ id: string; pricing_version: number | string }>(client, "product_templates", "id,pricing_version", { id: args.template_id, is_active: true })).at(0);
  if (!template) throw new Error("Product not found.");
  const source = pickSource(await loadTemplatePriceLines(client, template.id), args.source_id);
  const verdict = evaluateTemplateCheck(source);
  if (!verdict.ok) return { marked: false as const, blockers: verdict.blockers, next_step: "Not marked as checked. Tell the person the blockers. Nothing was saved." };
  const { data, error } = await client.rpc("mcp_mark_template_price_checked", {
    p_payload: { definition_id: source.definitionId, source_id: source.sourceId, template_id: template.id, expected_pricing_version: String(template.pricing_version), line_count: verdict.lineCount, summary: verdict.summary },
  });
  if (error || !data) throw new Error(error?.message ? `Not marked. ${error.message}` : "Could not mark the product as checked.");
  return {
    marked: true as const,
    lines: verdict.lineCount,
    change_id: (data as { change_id: string }).change_id,
    next_step: `Tell the person all ${verdict.lineCount} lines match and the product is marked as checked. undo_claude_change with this change_id takes the mark off again.`,
  };
}
