import { accessoryApplicabilityTargetKey, type AccessoryApplicabilityTarget } from "./accessory-conditional-configuration";

/**
 * Width check for a top that spans a run of cabinets (for example LAS Mobili Elite "Top and Final Side
 * Panels"). It is set on the top's option group as `width_check`:
 *
 *   sum_group_ids     the pricing groups whose widths are added up: the main product's group(s) (Base /
 *                     Model, Price Matrix or Modular group id) and the additional-cabinet option groups.
 *   span_mm           width in mm of each cabinet row / additional cabinet item, by row or item id.
 *   required_span_mm  width of cabinets in mm each top item of this group is made for, by item id.
 *
 * Every value is explicit; nothing is read from labels or dimension text. The check only WARNS: it never
 * blocks Add to Local Workspace, Save to My Collection or the quotation, and the warning is for NOA users
 * only (never written into a specification or a client document). A group without width_check behaves
 * exactly as before. Pure; shared by the configurator, simulate_configuration and the quotation price check.
 */
export type WidthCheck = {
  sum_group_ids: string[];
  span_mm: Record<string, number>;
  required_span_mm: Record<string, number>;
};

export const MAX_WIDTH_MM = 100000;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const positiveMm = (value: unknown) => {
  const number = Number(value);
  return typeof value !== "boolean" && value !== null && value !== "" && Number.isFinite(number) && number > 0 && number <= MAX_WIDTH_MM ? Math.round(number * 10) / 10 : null;
};
function mmMap(value: unknown): Record<string, number> {
  if (!isObject(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([id, mm]) => {
    const key = id.trim();
    const width = positiveMm(mm);
    return key && width !== null ? [[key, width]] : [];
  }));
}

/** The saved / imported width_check of a group, or null when it has none (or nothing usable). */
export function readWidthCheck(value: unknown): WidthCheck | null {
  if (!isObject(value)) return null;
  const sumGroupIds = Array.isArray(value.sum_group_ids)
    ? [...new Set(value.sum_group_ids.flatMap((id) => typeof id === "string" && id.trim() ? [id.trim()] : []))]
    : [];
  const check = { sum_group_ids: sumGroupIds, span_mm: mmMap(value.span_mm), required_span_mm: mmMap(value.required_span_mm) };
  return check.sum_group_ids.length || Object.keys(check.span_mm).length || Object.keys(check.required_span_mm).length ? check : null;
}

/**
 * Problems in a width_check as written (product JSON import, connector changes, the editor). rowsByGroup holds
 * every pricing group and option group of the product with its row / item ids; ownItemIds the top group's items.
 */
export function widthCheckProblems(value: unknown, rowsByGroup: ReadonlyMap<string, ReadonlySet<string>>, ownGroupId: string, ownItemIds: ReadonlySet<string>): string[] {
  if (value === undefined || value === null) return [];
  if (!isObject(value)) return ["width check must be an object with sum_group_ids, span_mm and required_span_mm."];
  const problems: string[] = [];
  const groups = value.sum_group_ids;
  if (!Array.isArray(groups) || !groups.length) problems.push("sum_group_ids needs at least one group id (the main product group and the additional cabinet groups).");
  const sumGroups = Array.isArray(groups) ? groups.map(String) : [];
  sumGroups.forEach((id) => {
    if (id === ownGroupId) problems.push(`sum_group_ids can't name the top group itself ("${id}").`);
    else if (!rowsByGroup.has(id)) problems.push(`sum_group_ids: no group "${id}" in this product.`);
  });
  const summed = new Set(sumGroups.flatMap((id) => [...(rowsByGroup.get(id) ?? [])]));
  const checkMap = (field: "span_mm" | "required_span_mm", allowed: ReadonlySet<string>, where: string) => {
    const map = value[field];
    if (map === undefined) return;
    if (!isObject(map)) { problems.push(`${field} must be an object of id: width in mm.`); return; }
    Object.entries(map).forEach(([id, mm]) => {
      if (positiveMm(mm) === null) problems.push(`${field}.${id} must be a width in mm above 0 (at most ${MAX_WIDTH_MM}).`);
      if (!allowed.has(id)) problems.push(`${field}.${id} is not ${where}.`);
    });
  };
  checkMap("span_mm", summed, "a row or item of the sum_group_ids groups");
  checkMap("required_span_mm", ownItemIds, "an item of this top group");
  if (!isObject(value.required_span_mm) || !Object.keys(value.required_span_mm).length) problems.push("required_span_mm needs the width each top is made for.");
  return problems;
}

export type WidthCheckGroup = { id: string; group_name?: string; width_check?: unknown; items?: ReadonlyArray<{ id?: string; item_name?: string }> };
export type WidthCheckStatus = "ok" | "short" | "over" | "no_top" | "missing_width";
export type WidthCheckResult = {
  groupId: string;
  groupName: string;
  status: WidthCheckStatus;
  /** Width of the chosen cabinets in mm (rows / items with no width set count 0, see missing). */
  cabinetsMm: number;
  /** Width the chosen top(s) are made for in mm, null when no top with a width is chosen. */
  requiredMm: number | null;
  /** Chosen rows / items in the summed groups that have no width set. */
  missing: string[];
  /** "Cabinets 180 / 270 cm" (no target: "Cabinets 180 cm"). */
  counter: string;
  /** The warning shown to NOA users; null when the widths match or no top is chosen. */
  warning: string | null;
};

/** 900 mm -> "90", 1838 mm -> "183.8". */
export function formatCm(mm: number) {
  const cm = Math.round(mm) / 10;
  return Number.isInteger(cm) ? String(cm) : cm.toFixed(1);
}

/**
 * The width check of every group that has one, for the chosen main rows (targets, with their quantity in
 * targetQuantities by target key; 1 when absent) and the active accessory quantities. A group is only checked
 * when one of its sources is chosen or a top of it is chosen.
 */
export function evaluateWidthChecks(input: {
  groups: ReadonlyArray<WidthCheckGroup>;
  targets: ReadonlyArray<AccessoryApplicabilityTarget>;
  targetQuantities?: Readonly<Record<string, number>>;
  activeQuantities: Readonly<Record<string, number>>;
  /** Display name of a main row by id (for missing widths); the row id is used otherwise. */
  rowName?: (rowId: string) => string | undefined;
}): WidthCheckResult[] {
  const results: WidthCheckResult[] = [];
  for (const group of input.groups) {
    const check = readWidthCheck(group.width_check);
    if (!check || !check.sum_group_ids.length) continue;
    const sumGroups = new Set(check.sum_group_ids);
    const missing: string[] = [];
    let cabinetsMm = 0;
    let anySource = false;
    for (const target of input.targets) {
      // Option items (structural supports) are counted with their group's items below.
      if (target.kind === "option_item" || !sumGroups.has(target.group_id)) continue;
      const quantity = Math.max(0, Number(input.targetQuantities?.[accessoryApplicabilityTargetKey(target)] ?? 1) || 0);
      if (!quantity) continue;
      anySource = true;
      const span = check.span_mm[target.row_id];
      if (span === undefined) missing.push(input.rowName?.(target.row_id) ?? target.row_id);
      else cabinetsMm += span * quantity;
    }
    for (const source of input.groups) {
      if (!sumGroups.has(source.id)) continue;
      for (const item of source.items ?? []) {
        const id = item.id ?? "";
        const quantity = Number(input.activeQuantities[id] ?? 0);
        if (!id || !(quantity > 0)) continue;
        anySource = true;
        const span = check.span_mm[id];
        if (span === undefined) missing.push(item.item_name?.trim() || id);
        else cabinetsMm += span * quantity;
      }
    }
    let requiredMm: number | null = null;
    let anyTop = false;
    for (const item of group.items ?? []) {
      const id = item.id ?? "";
      const quantity = Number(input.activeQuantities[id] ?? 0);
      if (!id || !(quantity > 0)) continue;
      anyTop = true;
      const required = check.required_span_mm[id];
      if (required !== undefined) requiredMm = (requiredMm ?? 0) + required * quantity;
      else missing.push(item.item_name?.trim() || id);
    }
    if (!anySource && !anyTop) continue;
    cabinetsMm = Math.round(cabinetsMm * 10) / 10;
    const groupName = group.group_name?.trim() || "top";
    const counter = requiredMm === null ? `Cabinets ${formatCm(cabinetsMm)} cm` : `Cabinets ${formatCm(cabinetsMm)} / ${formatCm(requiredMm)} cm`;
    let status: WidthCheckStatus;
    let warning: string | null = null;
    if (missing.length) {
      status = "missing_width";
      warning = `Width check not possible: no width is set for ${missing.join(", ")}.`;
    } else if (requiredMm === null) {
      status = "no_top";
    } else if (Math.abs(cabinetsMm - requiredMm) < 0.5) {
      status = "ok";
    } else if (cabinetsMm < requiredMm) {
      status = "short";
      warning = `This top needs ${formatCm(requiredMm - cabinetsMm)} cm more cabinets.`;
    } else {
      status = "over";
      warning = `Cabinets are ${formatCm(cabinetsMm - requiredMm)} cm wider than this top.`;
    }
    results.push({ groupId: group.id, groupName, status, cabinetsMm, requiredMm, missing, counter, warning });
  }
  return results;
}

/** One line per width warning, for price checks and the connector ("Top and Final Side Panels: Cabinets 90 / 270 cm. This top needs 180 cm more cabinets."). */
export function widthCheckWarnings(results: readonly WidthCheckResult[]): string[] {
  return results.flatMap((result) => result.warning ? [`${result.groupName}: ${result.counter}. ${result.warning}`] : []);
}
