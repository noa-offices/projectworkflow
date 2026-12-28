import type { ProductTemplateDraft } from "./product-template-draft";
import { draftModularRows } from "./product-template-draft";
import { baseModelGroupRouteKey } from "./base-model-draft-groups";
import type { SmartSetupReviewRoutingPlan } from "./smart-product-review-routing";
import type { mapSmartDraftForApply } from "./smart-setup-apply-preview";

/**
 * Counts every priced row of the reviewed draft against what Apply's mapping would actually put
 * in the template. A row whose destination is not Skip but which is missing from the mapped
 * result was dropped silently, so Apply must not go ahead.
 */

export type SmartSetupRowSection = "workstation" | "base_model" | "matrix" | "modular" | "option";
export type SmartSetupRowGroupCount = { section: SmartSetupRowSection; groupId: string; groupName: string; destination: string; rowsIn: number; rowsToTemplate: number; missingRowIds: string[] };
export type SmartSetupRowAccounting = {
  rowsIn: number;
  rowsToTemplate: number;
  rowsSkipped: number;
  groups: SmartSetupRowGroupCount[];
  /** Groups that lose rows although they are not set to Skip. */
  lost: SmartSetupRowGroupCount[];
};

type Mapped = ReturnType<typeof mapSmartDraftForApply>;
type Row = { id: string };

function mappedRowIds(mapped: Mapped): Set<string> {
  const ids = new Set<string>();
  const add = (rows: ReadonlyArray<{ id?: unknown }> | undefined) => rows?.forEach((row) => { if (typeof row?.id === "string") ids.add(row.id); });
  add(mapped.workstation.rows as Array<{ id?: unknown }>);
  add(mapped.baseModel.rows as Array<{ id?: unknown }>);
  mapped.baseModel.groups.forEach((group) => add(group.items as Array<{ id?: unknown }>));
  mapped.categoryResult.groups.forEach((group) => add(group.items));
  mapped.modularResult.groups.forEach((group) => add((group as { items?: Array<{ id?: unknown }> }).items));
  mapped.accessoryResult.groups.forEach((group) => add(group.items as Array<{ id?: unknown }>));
  return ids;
}

/** `draft` is the reviewed draft (before routing); `mapped` is mapSmartDraftForApply's result for it. */
export function smartSetupRowAccounting(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan, mapped: Mapped): SmartSetupRowAccounting {
  const reached = mappedRowIds(mapped);
  const route = (key: string) => plan.routes.find((item) => item.key === key);
  const groups: SmartSetupRowGroupCount[] = [];
  const count = (section: SmartSetupRowSection, groupId: string, fallbackName: string, key: string, rows: readonly Row[]) => {
    if (!rows.length) return;
    const routeEntry = route(key);
    const destination = routeEntry?.destination ?? "skip";
    const missing = destination === "skip" ? [] : rows.filter((row) => !reached.has(row.id)).map((row) => row.id);
    groups.push({ section, groupId, groupName: routeEntry?.groupName?.trim() || routeEntry?.sourceName || fallbackName, destination, rowsIn: rows.length, rowsToTemplate: destination === "skip" ? 0 : rows.length - missing.length, missingRowIds: missing });
  };
  const { pricing } = draft;
  count("workstation", "rows", "Workstation rows", "workstation:rows", pricing.workstationRows);
  count("base_model", "rows", "Base / Model rows", "base_model:rows", pricing.baseModelRows.filter((row) => !row.groupId));
  [...new Set(pricing.baseModelRows.flatMap((row) => row.groupId ? [row.groupId] : []))].forEach((groupId) => {
    const rows = pricing.baseModelRows.filter((row) => row.groupId === groupId);
    count("base_model", groupId, rows[0]?.groupLabel ?? groupId, baseModelGroupRouteKey(groupId), rows);
  });
  pricing.priceMatrices.forEach((matrix) => count("matrix", matrix.id, matrix.label ?? matrix.id, `matrix:${matrix.id}`, matrix.rows));
  pricing.modularGroups.forEach((group) => count("modular", group.id, group.label ?? group.id, `modular:${group.id}`, draftModularRows(group)));
  draft.optionGroups.forEach((group) => count("option", group.id, group.label ?? group.id, `option:${group.id}`, group.items));
  return {
    rowsIn: groups.reduce((total, group) => total + group.rowsIn, 0),
    rowsToTemplate: groups.reduce((total, group) => total + group.rowsToTemplate, 0),
    rowsSkipped: groups.filter((group) => group.destination === "skip").reduce((total, group) => total + group.rowsIn, 0),
    groups,
    lost: groups.filter((group) => group.missingRowIds.length),
  };
}

/** One blocking line per group that would lose rows. */
export function smartSetupLostRowMessages(accounting: SmartSetupRowAccounting): string[] {
  return accounting.lost.map((group) => `"${group.groupName}" would lose ${group.missingRowIds.length} of ${group.rowsIn} rows on Apply (${group.missingRowIds.slice(0, 5).join(", ")}${group.missingRowIds.length > 5 ? ", ..." : ""}). Nothing was applied.`);
}

/** Thrown by Apply itself when rows would be lost, so the message reaches the screen unchanged. */
export class SmartSetupLostRowsError extends Error {
  constructor(messages: string[]) { super(messages.join(" ")); this.name = "SmartSetupLostRowsError"; }
}
