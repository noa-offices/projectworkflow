/**
 * Small changes Claude proposes for a product that is already saved, without resending its JSON.
 * A "changes" template update draft stores only these patches (keyed by the saved row, item and
 * group ids). They are applied to a copy of the saved product only on screen, in Edit in Smart
 * Setup, where the person ticks which to use and presses Save Changes. Nothing is ever deleted:
 * a row can only be turned off (isActive false) or on again.
 *
 * Pure: used by the connector (to check patches) and by the browser (to apply ticked patches).
 */
import { isProductChangePatch, productChangeKey, type ProductChangePatch } from "./template-product-changes";
import { isApplicabilityPatch, type ApplicabilityPatch } from "./template-applicability-changes";
import { priceComponentsText, readPriceComponents } from "./price-components";
import { formatCm, readWidthCheck, widthCheckProblems, type WidthCheck } from "./cabinet-width-check";
import { LEGACY_BASE_MODEL_GROUP_ID } from "./base-model-pricing-groups";

/** ". Changed: r056 900 mm, s603 2700 mm, x044 cleared" (first 40 changes), or "" when only the group list changed. */
export function widthCheckChanges(current: WidthCheck | null, next: WidthCheck) {
  const changes: string[] = [];
  const compare = (before: Record<string, number>, after: Record<string, number>) => {
    for (const [id, mm] of Object.entries(after)) if (before[id] !== mm) changes.push(`${id} ${mm} mm${before[id] !== undefined ? ` (was ${before[id]})` : ""}`);
    for (const id of Object.keys(before)) if (!(id in after)) changes.push(`${id} cleared`);
  };
  compare(current?.span_mm ?? {}, next.span_mm);
  compare(current?.required_span_mm ?? {}, next.required_span_mm);
  if (!changes.length) return "";
  return `. Changed: ${changes.slice(0, 40).join(", ")}${changes.length > 40 ? ` and ${changes.length - 40} more` : ""}`;
}

/** "adds lowcab + addlow; 22 cabinet widths; tops 90-270 cm" */
export function widthCheckText(check: WidthCheck) {
  const tops = Object.values(check.required_span_mm);
  const range = tops.length ? `${formatCm(Math.min(...tops))}${tops.length > 1 && Math.max(...tops) !== Math.min(...tops) ? `-${formatCm(Math.max(...tops))}` : ""} cm` : "none";
  return `adds ${check.sum_group_ids.join(" + ")}; ${Object.keys(check.span_mm).length} cabinet widths; ${tops.length} tops ${range}`;
}

/** Row-level patches; product-level ones (sub categories, photos) are in template-product-changes. */
export type TemplateRowChangePatch =
  | { op: "rename_group"; group_id: string; name: string }
  | { op: "set_price"; row_id: string; column_id?: string; price: number | null }
  | { op: "set_row_text"; row_id: string; field: "label" | "displayName" | "specification"; value: string }
  | { op: "set_row_active"; row_id: string; active: boolean }
  /** The supplier lines the row's one price is built from (code + quantity). An empty list removes the parts. */
  | { op: "set_price_components"; row_id: string; parts: Array<{ code: string; quantity: number }> }
  /** The row's own supplier price list code (the starter code for a row with parts). Office use only; never on client documents. */
  | { op: "set_supplier_code"; row_id: string; code: string }
  /** A top group's cabinet width check (lib/products/cabinet-width-check); null removes it. Warning only. */
  | { op: "set_width_check"; group_id: string; width_check: { sum_group_ids: string[]; span_mm: Record<string, number>; required_span_mm: Record<string, number> } | null };
export type TemplateChangePatch = TemplateRowChangePatch | ProductChangePatch | ApplicabilityPatch;

/**
 * Connector input only: change some cabinet widths of a top's width check without resending the rest. It is turned into
 * one set_width_check (the whole check) against the saved product and the draft's pending changes, so the draft keeps
 * one change per top group. mm null clears a value; sum_group_ids, when given, replaces the list.
 */
export type CabinetWidthsPatch = {
  op: "set_cabinet_widths";
  group_id: string;
  sum_group_ids?: string[];
  widths?: Array<{ row_id: string; mm: number | null }>;
  top_widths?: Array<{ item_id: string; mm: number | null }>;
};

export function isCabinetWidthsPatch(value: unknown): value is CabinetWidthsPatch {
  return Boolean(value) && typeof value === "object" && (value as Json).op === "set_cabinet_widths" && typeof (value as Json).group_id === "string";
}

/** The set_width_check a set_cabinet_widths makes, from the group's current check (pending change first, else saved). */
export function resolveCabinetWidthsPatch(patch: CabinetWidthsPatch, current: WidthCheck | null): Extract<TemplateRowChangePatch, { op: "set_width_check" }> {
  const spans = { ...(current?.span_mm ?? {}) };
  const tops = { ...(current?.required_span_mm ?? {}) };
  for (const entry of patch.widths ?? []) { if (entry.mm === null) delete spans[entry.row_id]; else spans[entry.row_id] = entry.mm; }
  for (const entry of patch.top_widths ?? []) { if (entry.mm === null) delete tops[entry.item_id]; else tops[entry.item_id] = entry.mm; }
  const sumGroupIds = patch.sum_group_ids ?? current?.sum_group_ids ?? [];
  const empty = !sumGroupIds.length && !Object.keys(spans).length && !Object.keys(tops).length;
  return { op: "set_width_check", group_id: patch.group_id, width_check: empty ? null : { sum_group_ids: sumGroupIds, span_mm: spans, required_span_mm: tops } };
}

export function isRowChangePatch(patch: TemplateChangePatch): patch is TemplateRowChangePatch {
  return !isProductChangePatch(patch) && !isApplicabilityPatch(patch);
}

export const TEMPLATE_CHANGES_MODE = "changes";
/** additions: "Add More JSON" parts (rows, option groups, rules for the saved product); only apply_draft saves them. */
export type TemplateChangesPayload = { mode: typeof TEMPLATE_CHANGES_MODE; patches: TemplateChangePatch[]; additions?: Array<{ json: Record<string, unknown>; groups?: unknown[] }> };

type Json = Record<string, unknown>;
const arr = (value: unknown): Json[] => Array.isArray(value) ? value.filter((item): item is Json => Boolean(item) && typeof item === "object") : [];

/** A changes draft's payload, or null when the draft holds a whole product JSON instead. */
export function templateChangesPayload(payload: unknown): TemplateChangesPayload | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const root = payload as Json;
  if (root.mode !== TEMPLATE_CHANGES_MODE) return null;
  const additions = Array.isArray(root.additions) ? root.additions.filter((item): item is { json: Record<string, unknown>; groups?: unknown[] } => Boolean(item) && typeof item === "object" && Boolean((item as Json).json) && typeof (item as Json).json === "object" && !Array.isArray((item as Json).json)) : [];
  return { mode: TEMPLATE_CHANGES_MODE, patches: Array.isArray(root.patches) ? root.patches.filter(isPatch) : [], ...(additions.length ? { additions } : {}) };
}

function isPatch(value: unknown): value is TemplateChangePatch {
  if (!value || typeof value !== "object") return false;
  if (isProductChangePatch(value) || isApplicabilityPatch(value)) return true;
  const patch = value as Json;
  if (patch.op === "rename_group") return typeof patch.group_id === "string" && typeof patch.name === "string";
  if (patch.op === "set_price") return typeof patch.row_id === "string" && (patch.price === null || typeof patch.price === "number") && (patch.column_id === undefined || typeof patch.column_id === "string");
  if (patch.op === "set_row_text") return typeof patch.row_id === "string" && (patch.field === "label" || patch.field === "displayName" || patch.field === "specification") && typeof patch.value === "string";
  if (patch.op === "set_row_active") return typeof patch.row_id === "string" && typeof patch.active === "boolean";
  if (patch.op === "set_price_components") return typeof patch.row_id === "string" && Array.isArray(patch.parts);
  if (patch.op === "set_supplier_code") return typeof patch.row_id === "string" && typeof patch.code === "string";
  if (patch.op === "set_width_check") return typeof patch.group_id === "string" && (patch.width_check === null || (Boolean(patch.width_check) && typeof patch.width_check === "object" && !Array.isArray(patch.width_check)));
  return false;
}

/** What a patch changes: a later patch with the same key replaces the earlier one. */
export function templateChangeKey(patch: TemplateChangePatch): string {
  if (isProductChangePatch(patch)) return productChangeKey(patch);
  if (isApplicabilityPatch(patch)) return `rules:${patch.group_id}`;
  if (patch.op === "rename_group") return `group:${patch.group_id}`;
  if (patch.op === "set_price") return `price:${patch.row_id}:${patch.column_id ?? ""}`;
  if (patch.op === "set_row_text") return `text:${patch.row_id}:${patch.field}`;
  if (patch.op === "set_price_components") return `parts:${patch.row_id}`;
  if (patch.op === "set_supplier_code") return `code:${patch.row_id}`;
  if (patch.op === "set_width_check") return `width:${patch.group_id}`;
  return `active:${patch.row_id}`;
}

export function mergeTemplateChangePatches(current: readonly TemplateChangePatch[], incoming: readonly TemplateChangePatch[]): TemplateChangePatch[] {
  const byKey = new Map<string, TemplateChangePatch>();
  for (const patch of [...current, ...incoming]) { const key = templateChangeKey(patch); byKey.delete(key); byKey.set(key, patch); }
  return [...byKey.values()];
}

export const MAX_SUPPLIER_CODE_LENGTH = 100;

type Located = { row: Json; where: string; groupId: string | null };

/** Every priced row and accessory item of a product draft body, with where it sits. */
export function templateDraftRows(body: Json): Located[] {
  const pricing = (body.pricing ?? {}) as Json;
  return [
    ...arr(pricing.workstationRows).map((row) => ({ row, where: "Workstation", groupId: null })),
    ...arr(pricing.baseModelRows).map((row) => ({ row, where: `Base / Model: ${String(row.groupLabel ?? row.groupId ?? "rows")}`, groupId: typeof row.groupId === "string" ? row.groupId : null })),
    ...arr(pricing.priceMatrices).flatMap((matrix) => arr(matrix.rows).map((row) => ({ row, where: `Matrix: ${String(matrix.label ?? matrix.id)}`, groupId: String(matrix.id) }))),
    ...arr(pricing.modularGroups).flatMap((group) => [...arr((group.matrix as Json | undefined)?.rows), ...arr(group.directRows)].map((row) => ({ row, where: `Modular: ${String(group.label ?? group.id)}`, groupId: String(group.id) }))),
    ...arr(body.optionGroups).flatMap((group) => arr(group.items).map((row) => ({ row, where: `Accessory: ${String(group.label ?? group.id)}`, groupId: String(group.id) }))),
  ];
}

/** Ids of every row and accessory item; an id that appears twice can't be targeted safely. */
export function templateDraftRowIds(body: Json): { ids: Set<string>; duplicated: Set<string> } {
  const ids = new Set<string>(); const duplicated = new Set<string>();
  for (const { row } of templateDraftRows(body)) { const id = String(row.id ?? ""); if (!id) continue; if (ids.has(id)) duplicated.add(id); ids.add(id); }
  return { ids, duplicated };
}

function findRows(body: Json, rowId: string): Located[] {
  return templateDraftRows(body).filter((entry) => entry.row.id === rowId);
}

const shown = (value: unknown): string | null => value === null || value === undefined || value === "" ? null : typeof value === "object" ? JSON.stringify(value) : String(value);
const rowName = (row: Json) => String(row.displayName ?? row.label ?? row.id);

export type TemplateChangeLine = { key: string; what: string; where: string; current: string | null; new: string | null };

/**
 * Applies patches to the given body (mutates it; pass a copy). Returns one line per patch that
 * applied, with the value before and after, and the patches it refused with the reason.
 */
export function applyTemplateChangePatches(body: Json, patches: readonly TemplateChangePatch[]): { lines: TemplateChangeLine[]; refused: string[] } {
  const lines: TemplateChangeLine[] = [];
  const refused: string[] = [];
  const pricing = (body.pricing ?? {}) as Json;
  for (const patch of patches) {
    if (!isRowChangePatch(patch)) continue; // product-level and rules: planned by planProductChanges / planApplicabilityChanges
    const key = templateChangeKey(patch);
    if (patch.op === "rename_group") {
      const group = [...arr(pricing.priceMatrices), ...arr(pricing.modularGroups), ...arr(body.optionGroups)].find((item) => item.id === patch.group_id);
      const baseRows = arr(pricing.baseModelRows).filter((row) => row.groupId === patch.group_id);
      if (group) { lines.push({ key, what: "Group name", where: String(group.label ?? group.id), current: shown(group.label), new: patch.name }); group.label = patch.name; }
      else if (baseRows.length) { lines.push({ key, what: "Group name", where: `Base / Model (${baseRows.length} rows)`, current: shown(baseRows[0].groupLabel), new: patch.name }); baseRows.forEach((row) => { row.groupLabel = patch.name; }); }
      else refused.push(`rename_group: no group "${patch.group_id}".`);
      continue;
    }
    if (patch.op === "set_width_check") {
      const group = arr(body.optionGroups).find((item) => item.id === patch.group_id);
      if (!group) { refused.push(`set_width_check: no option group "${patch.group_id}".`); continue; }
      const current = readWidthCheck(group.widthCheck);
      if (patch.width_check === null) {
        if (!current) { refused.push(`set_width_check: "${patch.group_id}" has no width check to remove.`); continue; }
        lines.push({ key, what: "Width check", where: `Accessory: ${String(group.label ?? group.id)}`, current: widthCheckText(current), new: null });
        delete group.widthCheck;
        continue;
      }
      const rowsByGroup = new Map<string, Set<string>>();
      for (const { row, groupId } of templateDraftRows(body)) {
        const id = String(row.id ?? "");
        const owner = groupId ?? (arr(pricing.baseModelRows).includes(row) ? LEGACY_BASE_MODEL_GROUP_ID : arr(pricing.workstationRows).includes(row) ? "workstation" : null);
        if (!id || !owner) continue;
        const set = rowsByGroup.get(owner) ?? new Set<string>(); set.add(id); rowsByGroup.set(owner, set);
      }
      const problems = widthCheckProblems(patch.width_check, rowsByGroup, patch.group_id, new Set(arr(group.items).map((item) => String(item.id ?? ""))));
      const next = readWidthCheck(patch.width_check);
      if (problems.length || !next) { refused.push(`set_width_check "${patch.group_id}": ${(problems.length ? problems : ["nothing to set"]).slice(0, 6).join(" ")}`); continue; }
      lines.push({ key, what: "Width check", where: `Accessory: ${String(group.label ?? group.id)}`, current: current ? widthCheckText(current) : null, new: `${widthCheckText(next)}${widthCheckChanges(current, next)}` });
      group.widthCheck = next;
      continue;
    }
    const found = findRows(body, patch.row_id);
    if (!found.length) { refused.push(`${patch.op}: no row or item "${patch.row_id}".`); continue; }
    if (found.length > 1) { refused.push(`${patch.op}: the id "${patch.row_id}" is used by ${found.length} rows, so it can't be changed safely here.`); continue; }
    const { row, where } = found[0];
    const label = `${where} / ${rowName(row)}`;
    if (patch.op === "set_price") {
      if (patch.price !== null && (!Number.isFinite(patch.price) || patch.price < 0)) { refused.push(`set_price: "${patch.row_id}" needs a price of 0 or more.`); continue; }
      const prices = row.prices && typeof row.prices === "object" && !Array.isArray(row.prices) ? row.prices as Json : null;
      if (patch.column_id) {
        if (!prices || !(patch.column_id in prices)) { refused.push(`set_price: "${patch.row_id}" has no price column "${patch.column_id}".`); continue; }
        lines.push({ key, what: `Price (${patch.column_id})`, where: label, current: shown(prices[patch.column_id]), new: shown(patch.price) });
        prices[patch.column_id] = patch.price;
      } else if (prices && !("price" in row)) {
        refused.push(`set_price: "${patch.row_id}" is priced by column; give column_id (${Object.keys(prices).join(", ")}).`);
      } else {
        lines.push({ key, what: "Price", where: label, current: shown(row.price), new: shown(patch.price) });
        row.price = patch.price;
      }
    } else if (patch.op === "set_price_components") {
      const parts = readPriceComponents(patch.parts);
      if (parts.kind === "invalid") { refused.push(`set_price_components: "${patch.row_id}": ${parts.reason}`); continue; }
      // A row priced per category (Price Matrix) takes parts too: each category price is then the sum of the parts' prices in that category.
      if (where === "Workstation") { refused.push(`set_price_components: "${patch.row_id}" is a workstation size; parts can only be set on a row with one price or a Price Matrix row.`); continue; }
      const current = readPriceComponents(row.priceComponents);
      const next = parts.kind === "parts" ? parts.parts : [];
      if (!next.length && current.kind === "none") { refused.push(`set_price_components: "${patch.row_id}" has no parts to remove.`); continue; }
      lines.push({ key, what: "Price parts", where: label, current: current.kind === "parts" ? priceComponentsText(current.parts) : current.kind === "invalid" ? shown(row.priceComponents) : null, new: next.length ? priceComponentsText(next) : null });
      if (next.length) row.priceComponents = next; else delete row.priceComponents;
    } else if (patch.op === "set_supplier_code") {
      const code = patch.code.trim();
      if (!code || code.length > MAX_SUPPLIER_CODE_LENGTH) { refused.push(`set_supplier_code: "${patch.row_id}" needs a supplier code of 1 to ${MAX_SUPPLIER_CODE_LENGTH} characters.`); continue; }
      const supplierCodes = Array.isArray(row.supplierCodes) ? row.supplierCodes.filter((value): value is string => typeof value === "string" && value.trim() !== "") : [];
      const referenceCodes = Array.isArray(row.referenceCodes) ? row.referenceCodes.filter((value): value is string => typeof value === "string" && value.trim() !== "") : [];
      // The saved code is the first of supplierCodes then referenceCodes (see the draft adapters), so that is the current value.
      const current = supplierCodes[0] ?? referenceCodes[0] ?? null;
      if (current === code) { refused.push(`set_supplier_code: "${patch.row_id}" already has the code ${code}.`); continue; }
      lines.push({ key, what: "Supplier code", where: label, current, new: code });
      row.supplierCodes = [code, ...supplierCodes.slice(1)];
    } else if (patch.op === "set_row_text") {
      const what = patch.field === "label" ? "Label" : patch.field === "displayName" ? "Display name" : "Specification";
      lines.push({ key, what, where: label, current: shown(row[patch.field]), new: patch.value || null });
      // An accessory item is saved under its display name first, so a display name that only repeated the label follows the new label.
      if (patch.field === "label" && (row.displayName === row.label || row.displayName === undefined) && "displayName" in row) row.displayName = patch.value || null;
      row[patch.field] = patch.value || null;
    } else {
      if (where === "Workstation") { refused.push(`set_row_active: workstation sizes can't be turned off here ("${patch.row_id}").`); continue; }
      const active = row.isActive !== false;
      if (active === patch.active) { refused.push(`set_row_active: "${patch.row_id}" is already ${active ? "active" : "inactive"}.`); continue; }
      lines.push({ key, what: "Active", where: label, current: active ? "Active" : "Inactive", new: patch.active ? "Active" : "Inactive" });
      if (patch.active) delete row.isActive; else row.isActive = false;
    }
  }
  return { lines, refused };
}

/** The reviewed routes carry each group's saved name, which the save prefers: a rename must reach them too (mutates; pass a copy). */
export function renameReviewRoutes(routes: Array<{ sourceId?: string; groupName?: string }>, patches: readonly TemplateChangePatch[]) {
  for (const patch of patches) if (patch.op === "rename_group") for (const route of routes) if (route.sourceId === patch.group_id) route.groupName = patch.name;
}
