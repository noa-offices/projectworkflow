import { LEGACY_BASE_MODEL_GROUP_ID } from "./base-model-pricing-groups";
import { draftBaseModelGroupRows, draftUngroupedBaseModelRows } from "./base-model-draft-groups";
import { draftModularColumns, draftModularRows } from "./product-template-draft";
import type {
  ProductTemplateDraft,
  ProductTemplateDraftCategoryPricedOptionItem,
  ProductTemplateDraftMatrixColumn,
  ProductTemplateDraftMatrixRow,
  ProductTemplateDraftPricedRow,
  ProductTemplateDraftPrice,
  ProductTemplateDraftWorkstationRow,
} from "./product-template-draft";
import { createSmartSetupReviewRouting, type SmartReviewRoute, type SmartSetupReviewRoutingPlan } from "./smart-product-review-routing";
import type { SmartReviewedPricingSubgroups } from "./smart-product-row-images";
import { LEGACY_WORKSTATION_GROUP_ID } from "./workstation-pricing-groups";

export type ManufacturerPricingType = "base_model" | "workstation" | "category_matrix" | "modular" | "accessory";
export type ManufacturerMatchEvidence = "stable_id" | "supplier_code" | "reference_code";
export type ManufacturerPriceField = "price" | "default_price" | "additional_price";
type ManufacturerPriceWarning = { label: string; reason: string; tone: "amber" | "red" };
type ManufacturerNotApplied = { label: string; reason: string; status: "unmatched" | "ignored" };

export type ManufacturerUpdateWorkspace = {
  draft: ProductTemplateDraft;
  plan: SmartSetupReviewRoutingPlan;
  subgroups?: SmartReviewedPricingSubgroups;
};

export type ManufacturerExistingIdentity = {
  pricingType: ManufacturerPricingType;
  groupId: string;
  groupName: string;
  rowId: string;
  subgroupId: string | null;
  subgroupName: string | null;
  displayName: string | null;
  supplierCode: string | null;
};

export type ManufacturerIncomingIdentity = {
  routeKey: string;
  groupId: string;
  rowId: string;
  displayName: string | null;
  supplierCode: string | null;
  referenceCode: string | null;
};

export type ManufacturerPriceDifference = ManufacturerExistingIdentity & {
  columnId?: string;
  columnLabel?: string | null;
  field: ManufacturerPriceField;
  currentValue: ProductTemplateDraftPrice;
  incomingValue: ProductTemplateDraftPrice;
  currentCurrency: string | null;
  incomingCurrency: string | null;
  priceChanged: boolean;
  currencyChanged: boolean;
  warnings?: ManufacturerPriceWarning[];
};

export type ManufacturerNonPriceDifference = ManufacturerExistingIdentity & {
  field: "label" | "displayName" | "specification" | "dimensions" | "currency" | "supplierCodes" | "referenceCodes" | "layoutType";
  currentValue: unknown;
  incomingValue: unknown;
};

export type ManufacturerMatchedItem = {
  status: "MATCHED";
  evidence: ManufacturerMatchEvidence;
  existing: ManufacturerExistingIdentity;
  incoming: ManufacturerIncomingIdentity;
  priceFields: ManufacturerPriceDifference[];
  nonPriceDifferences: ManufacturerNonPriceDifference[];
  context: {
    accessoryRole: NonNullable<SmartReviewRoute["accessory"]>["role"] | null;
    applicabilityRuleCount: number;
  };
};

export type ManufacturerAmbiguousMatch = {
  status: "AMBIGUOUS_MATCH";
  pricingType: ManufacturerPricingType;
  evidence: ManufacturerMatchEvidence;
  matchingValue: string;
  incoming: ManufacturerIncomingIdentity;
  candidates: ManufacturerExistingIdentity[];
};

export type ManufacturerNewCandidate = {
  status: "NEW_CANDIDATE";
  pricingType: ManufacturerPricingType;
  incoming: ManufacturerIncomingIdentity;
  groupName: string;
  proposedDestination: SmartReviewRoute["recommendedDestination"];
  currency: string | null;
  price: ProductTemplateDraftPrice | Record<string, ProductTemplateDraftPrice>;
  row: ReviewRow;
  columns: ProductTemplateDraftMatrixColumn[];
};

export type ManufacturerNotFoundItem = {
  status: "NOT_FOUND_IN_IMPORTED_SOURCE";
  meaning: "not represented in this incoming JSON";
  existing: ManufacturerExistingIdentity;
  displayName: string | null;
  supplierCode: string | null;
};

export type ManufacturerStructuralDifference = {
  pricingType: ManufacturerPricingType;
  kind: "new_column" | "ambiguous_column" | "column_set_mismatch";
  currentGroupId: string | null;
  incomingGroupId: string;
  columnId?: string;
  columnLabel?: string | null;
  detail: string;
};

export type ManufacturerUpdateSection = {
  matchedItems: ManufacturerMatchedItem[];
  ambiguousMatches: ManufacturerAmbiguousMatch[];
  newCandidates: ManufacturerNewCandidate[];
  notFoundInImportedSource: ManufacturerNotFoundItem[];
  structuralDifferences: ManufacturerStructuralDifference[];
};

export type ManufacturerUpdateDiff = {
  sections: Record<ManufacturerPricingType, ManufacturerUpdateSection>;
  summary: {
    matchedItems: number;
    changedPriceFields: number;
    unchangedPriceFields: number;
    newCandidates: number;
    notFoundInImportedSource: number;
    ambiguousMatches: number;
    nonPriceDifferences: number;
    structuralDifferences: number;
  };
  deferredSections: Array<{ section: "materials"; count: number; reason: string }>;
};

type ReviewRow = ProductTemplateDraftPricedRow | ProductTemplateDraftMatrixRow | ProductTemplateDraftWorkstationRow;
type RouteGroup = {
  route: SmartReviewRoute;
  pricingType: ManufacturerPricingType;
  groupId: string;
  rows: ReviewRow[];
  columns: ProductTemplateDraftMatrixColumn[];
  scoped: boolean;
};
type RowLocation = { group: RouteGroup; row: ReviewRow; identity: ManufacturerExistingIdentity };

const pricingTypes: ManufacturerPricingType[] = ["base_model", "workstation", "category_matrix", "modular", "accessory"];
const emptySection = (): ManufacturerUpdateSection => ({ matchedItems: [], ambiguousMatches: [], newCandidates: [], notFoundInImportedSource: [], structuralDifferences: [] });
const primary = (values: string[]) => values.find((value) => value.trim())?.trim() ?? null;
const equal = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const rowName = (row: ReviewRow) => row.displayName ?? row.label ?? row.id;
const rowKey = (groupId: string, rowId: string) => `${groupId}\u0000${rowId}`;
const normalizeColumnLabel = (value: string) => {
  const compact = value.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  const category = compact.match(/^cat\s*([a-z0-9]+)$/i);
  return category ? `Cat ${category[1].toUpperCase()}` : compact.split(" ").map((part) => part ? part[0].toUpperCase() + part.slice(1) : part).join(" ");
};
const normalizedColumn = (column: ProductTemplateDraftMatrixColumn) => normalizeColumnLabel(column.label ?? column.id);

function pricingType(route: SmartReviewRoute): ManufacturerPricingType | null {
  return route.destination === "base_model" || route.destination === "workstation" || route.destination === "category_matrix" || route.destination === "modular" || route.destination === "accessory" ? route.destination : null;
}

function groupId(route: SmartReviewRoute) {
  if (route.key === "base_model:rows") return LEGACY_BASE_MODEL_GROUP_ID;
  if (route.key === "workstation:rows") return LEGACY_WORKSTATION_GROUP_ID;
  return route.sourceId;
}

function rowsAndColumns(draft: ProductTemplateDraft, route: SmartReviewRoute) {
  if (route.sourceKind === "workstation") return { rows: draft.pricing.workstationRows, columns: [] };
  if (route.sourceKind === "base_model") return { rows: draftUngroupedBaseModelRows(draft.pricing), columns: [] };
  if (route.sourceKind === "base_model_group") return { rows: draftBaseModelGroupRows(draft.pricing, route.sourceId), columns: [], scoped: true };
  if (route.sourceKind === "matrix") { const matrix = draft.pricing.priceMatrices.find((item) => item.id === route.sourceId); return { rows: matrix?.rows ?? [], columns: matrix?.columns ?? [] }; }
  if (route.sourceKind === "modular") {
    const group = draft.pricing.modularGroups.find((item) => item.id === route.sourceId);
    const columns = group ? draftModularColumns(group) : [];
    return { rows: group ? draftModularRows(group) : [], columns, scoped: !columns.length };
  }
  const group = draft.optionGroups.find((item) => item.id === route.sourceId);
  const columns = group?.priceCategories ?? [];
  return { rows: group?.items ?? [], columns, scoped: columns.length > 0 };
}

function routeGroups(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan): RouteGroup[] {
  return plan.routes.flatMap((route) => {
    const type = pricingType(route);
    if (!type) return [];
    const content = rowsAndColumns(draft, route);
    return [{ route, pricingType: type, groupId: groupId(route), ...content, scoped: content.scoped ?? false }];
  });
}

function primaryCodes(group: RouteGroup) {
  return new Set(group.rows.flatMap((row) => [primary(row.supplierCodes), primary(row.referenceCodes)]).filter((value): value is string => Boolean(value)));
}

function incomingComparisonGroups(currentGroups: RouteGroup[], incomingGroups: RouteGroup[]) {
  return incomingGroups.map((incomingGroup) => {
    if (incomingGroup.scoped) return incomingGroup;
    const eligible = currentGroups.filter((group) => !group.scoped);
    const exact = eligible.filter((group) => group.groupId === incomingGroup.groupId);
    const incomingCodes = primaryCodes(incomingGroup);
    const overlapping = eligible.filter((group) => {
      const currentCodes = primaryCodes(group);
      return [...incomingCodes].some((code) => currentCodes.has(code));
    });
    const candidates = exact.length === 1 ? exact : overlapping.length === 1 ? overlapping : [];
    if (candidates.length !== 1) return incomingGroup;
    return { ...incomingGroup, pricingType: candidates[0].pricingType, groupId: candidates[0].groupId };
  });
}

function subgroup(subgroups: SmartReviewedPricingSubgroups | undefined, routeKey: string, rowId: string) {
  return subgroups?.[routeKey]?.find((item) => item.row_ids.includes(rowId)) ?? null;
}

function incomingIdentity(group: RouteGroup, row: ReviewRow): ManufacturerIncomingIdentity {
  return { routeKey: group.route.key, groupId: group.groupId, rowId: row.id, displayName: rowName(row), supplierCode: primary(row.supplierCodes), referenceCode: primary(row.referenceCodes) };
}

function existingIdentity(group: RouteGroup, row: ReviewRow, subgroups?: SmartReviewedPricingSubgroups): ManufacturerExistingIdentity {
  const currentSubgroup = subgroup(subgroups, group.route.key, row.id);
  return { pricingType: group.pricingType, groupId: group.groupId, groupName: group.route.groupName, rowId: row.id, subgroupId: currentSubgroup?.id ?? null, subgroupName: currentSubgroup?.subgroup_name?.trim() || null, displayName: rowName(row), supplierCode: primary(row.supplierCodes) };
}

function evidenceCandidates(locations: RowLocation[], incoming: ReviewRow): { evidence: ManufacturerMatchEvidence; value: string; candidates: RowLocation[] } | null {
  const evidence: Array<[ManufacturerMatchEvidence, string | null, (row: ReviewRow) => string | null]> = [
    ["stable_id", incoming.id || null, (row) => row.id || null],
    ["supplier_code", primary(incoming.supplierCodes), (row) => primary(row.supplierCodes)],
    ["reference_code", primary(incoming.referenceCodes), (row) => primary(row.referenceCodes)],
  ];
  for (const [kind, value, read] of evidence) {
    if (!value) continue;
    const candidates = locations.filter(({ row }) => read(row) === value);
    if (candidates.length) return { evidence: kind, value, candidates };
  }
  return null;
}

function nonPriceDifferences(existing: RowLocation, incoming: ReviewRow): ManufacturerNonPriceDifference[] {
  const fields: Array<[ManufacturerNonPriceDifference["field"], unknown, unknown]> = [
    ["label", existing.row.label, incoming.label], ["displayName", existing.row.displayName, incoming.displayName],
    ["specification", existing.row.specification, incoming.specification], ["dimensions", existing.row.dimensions, incoming.dimensions],
    ["currency", existing.row.currency, incoming.currency], ["supplierCodes", existing.row.supplierCodes, incoming.supplierCodes],
    ["referenceCodes", existing.row.referenceCodes, incoming.referenceCodes],
  ];
  if ("layoutType" in existing.row && "layoutType" in incoming) fields.push(["layoutType", existing.row.layoutType, incoming.layoutType]);
  return fields.flatMap(([field, currentValue, incomingValue]) => equal(currentValue, incomingValue) ? [] : [{ ...existing.identity, field, currentValue, incomingValue }]);
}

function priceDifference(existing: RowLocation, incoming: ReviewRow, field: ManufacturerPriceField, currentValue: ProductTemplateDraftPrice, incomingValue: ProductTemplateDraftPrice, column?: ProductTemplateDraftMatrixColumn): ManufacturerPriceDifference {
  const warnings: ManufacturerPriceWarning[] = [];
  const priceChanged = currentValue !== incomingValue;
  if (priceChanged) {
    if (currentValue !== null && incomingValue !== null && incomingValue < currentValue) {
      warnings.push({ label: "Price decrease", reason: "The new price is lower than the saved price.", tone: "amber" });
    }
    if (currentValue !== null && currentValue !== 0 && incomingValue !== null &&
      Math.abs((incomingValue - currentValue) / currentValue) > 0.25 + Number.EPSILON) {
      warnings.push({ label: "Large change", reason: "The price changes by more than 25%.", tone: "red" });
    }
    if (incomingValue === 0 || incomingValue === null) {
      warnings.push({ label: "Zero/empty price", reason: "The new price is zero or empty.", tone: "red" });
    }
    if (currentValue === null && incomingValue !== null) {
      warnings.push({ label: "Was empty", reason: "The saved price is empty and the new price has a value.", tone: "amber" });
    }
  }
  return { ...existing.identity, field, ...(column ? { columnId: column.id, columnLabel: column.label } : {}), currentValue, incomingValue, currentCurrency: existing.row.currency, incomingCurrency: incoming.currency, priceChanged, currencyChanged: existing.row.currency !== incoming.currency, ...(warnings.length ? { warnings } : {}) };
}

function scalarPrice(row: ReviewRow, group: RouteGroup) {
  if ((group.route.sourceKind === "matrix" || group.route.sourceKind === "modular") && "prices" in row && group.columns.length === 1) return row.prices[group.columns[0].id] ?? null;
  if ("price" in row) return row.price;
  return null;
}

type ReportNotApplied = (notice: ManufacturerNotApplied, identity: unknown[]) => void;

function matchColumns(current: RouteGroup, incoming: RouteGroup, structural: ManufacturerStructuralDifference[], report: ReportNotApplied, accessory: boolean) {
  const noun = accessory ? "category" : "column";
  const matchLabel = (column: ProductTemplateDraftMatrixColumn) =>
    accessory ? normalizedColumn(column).toLowerCase() : normalizedColumn(column);
  const currentByLabel = new Map<string, ProductTemplateDraftMatrixColumn[]>();
  current.columns.forEach((column) => {
    const label = matchLabel(column);
    currentByLabel.set(label, [...(currentByLabel.get(label) ?? []), column]);
  });
  const incomingLabels = incoming.columns.map(matchLabel);
  if (!equal([...currentByLabel.keys()], incomingLabels)) {
    structural.push({ pricingType: current.pricingType, kind: "column_set_mismatch", currentGroupId: current.groupId, incomingGroupId: incoming.groupId, detail: "Existing and incoming normalized column sets or order differ." });
  }
  const candidates = incoming.columns.map((column) => {
    const byLabel = currentByLabel.get(matchLabel(column)) ?? [];
    const matches = accessory && byLabel.length !== 1 ? current.columns.filter(({ id }) => id === column.id) : byLabel;
    return { incomingColumn: column, savedColumn: matches.length === 1 ? matches[0] : undefined, ambiguous: matches.length > 1 || byLabel.length > 1 };
  });
  const useCount = new Map<string, number>();
  for (const { savedColumn } of candidates) {
    if (savedColumn) useCount.set(savedColumn.id, (useCount.get(savedColumn.id) ?? 0) + 1);
  }
  const matched = new Set<string>();
  const pairs = candidates.flatMap(({ incomingColumn, savedColumn, ambiguous }) => {
    const duplicate = savedColumn && useCount.get(savedColumn.id) !== 1;
    if (!savedColumn || duplicate) {
      const detail = ambiguous || duplicate ? "matches ambiguously." : "has no saved match.";
      const reason = `Incoming ${noun} ${detail}`;
      report({ label: `${incoming.route.groupName} · ${incomingColumn.label ?? incomingColumn.id}`, status: "unmatched", reason }, ["incoming column", incoming.route.key, incomingColumn.id]);
      structural.push({ pricingType: current.pricingType, kind: ambiguous || duplicate ? "ambiguous_column" : "new_column", currentGroupId: current.groupId, incomingGroupId: incoming.groupId, columnId: incomingColumn.id, columnLabel: incomingColumn.label, detail: reason });
      return [];
    }
    matched.add(savedColumn.id);
    return [{ incomingColumn, savedColumn }];
  });
  for (const column of current.columns) {
    if (!matched.has(column.id)) {
      report({ label: `${current.route.groupName} · ${column.label ?? column.id}`, status: "unmatched", reason: `Saved ${noun} has no incoming match.` }, ["saved column", current.route.key, column.id]);
    }
  }
  return pairs;
}

function unavailableAccessoryCategories(row: ReviewRow) {
  const accessory = row as ProductTemplateDraftCategoryPricedOptionItem;
  if (accessory.unavailablePriceCategoryIds) return accessory.unavailablePriceCategoryIds;
  if ("unavailableCategoryIds" in row) return row.unavailableCategoryIds ?? [];
  return [];
}

function comparePrices(existing: RowLocation, incomingGroup: RouteGroup, incoming: ReviewRow, structural: ManufacturerStructuralDifference[], report: ReportNotApplied) {
  if (existing.group.pricingType === "workstation" && "additionalPrice" in existing.row && "additionalPrice" in incoming && "price" in existing.row && "price" in incoming) {
    return [priceDifference(existing, incoming, "default_price", existing.row.price, incoming.price), priceDifference(existing, incoming, "additional_price", existing.row.additionalPrice, incoming.additionalPrice)];
  }
  const accessory = existing.group.pricingType === "accessory" && (existing.group.columns.length > 0 || incomingGroup.route.sourceKind === "option" && incomingGroup.columns.length > 0);
  const matrix = (existing.group.pricingType === "category_matrix" || existing.group.pricingType === "modular") && "prices" in existing.row && "prices" in incoming;
  if (accessory || matrix) {
    const savedPrices = "prices" in existing.row ? existing.row.prices : undefined;
    const incomingPrices = "prices" in incoming ? incoming.prices : undefined;
    const pairs = matchColumns(existing.group, incomingGroup, structural, report, accessory);
    return pairs.flatMap(({ incomingColumn, savedColumn }) => {
      if (accessory) {
        const label = `${existing.identity.groupName} · ${existing.identity.displayName ?? existing.row.id} · ${savedColumn.label ?? savedColumn.id}`;
        if (unavailableAccessoryCategories(existing.row).includes(savedColumn.id) || unavailableAccessoryCategories(incoming).includes(incomingColumn.id)) {
          report({ label, status: "ignored", reason: "Skipped: category unavailable." }, [existing.group.route.key, existing.row.id, savedColumn.id]);
          return [];
        }
        if (!incomingPrices || !Object.hasOwn(incomingPrices, incomingColumn.id)) {
          report({ label, status: "unmatched", reason: "Incoming category price is missing." }, [existing.group.route.key, existing.row.id, savedColumn.id]);
          return [];
        }
      }
      return [priceDifference(existing, incoming, "price", savedPrices?.[savedColumn.id] ?? null, incomingPrices?.[incomingColumn.id] ?? null, savedColumn)];
    });
  }
  return [priceDifference(existing, incoming, "price", scalarPrice(existing.row, existing.group), scalarPrice(incoming, incomingGroup))];
}

export function compareManufacturerUpdate(current: ManufacturerUpdateWorkspace, incomingDraft: ProductTemplateDraft, incomingPlan: SmartSetupReviewRoutingPlan = createSmartSetupReviewRouting(incomingDraft)): ManufacturerUpdateDiff & {
  notApplied: ManufacturerNotApplied[];
  coverage: { changed: number; unchanged: number; unmatched: number; ignored: number; total: number };
} {
  const sections = Object.fromEntries(pricingTypes.map((type) => [type, emptySection()])) as Record<ManufacturerPricingType, ManufacturerUpdateSection>;
  const currentGroups = routeGroups(current.draft, current.plan);
  const incomingGroups = incomingComparisonGroups(currentGroups, routeGroups(incomingDraft, incomingPlan));
  const matchedCurrent = new Set<string>();
  const scopedCurrentGroups = new Set<string>();
  const notices = new Map<string, ManufacturerNotApplied>();
  const report: ReportNotApplied = (notice, identity) => notices.set(JSON.stringify(identity), notice);

  incomingGroups.forEach((incomingGroup) => {
    const section = sections[incomingGroup.pricingType];
    const compatibleGroups = currentGroups.filter((group) => group.pricingType === incomingGroup.pricingType);
    const exactGroups = compatibleGroups.filter((group) => group.groupId === incomingGroup.groupId &&
      (group.pricingType !== "modular" || group.scoped === incomingGroup.scoped));
    const candidateGroups = exactGroups.length || incomingGroup.scoped ? exactGroups : compatibleGroups.filter((group) => !group.scoped);
    exactGroups.forEach((group) => scopedCurrentGroups.add(`${group.pricingType}\u0000${group.groupId}`));
    const locations = candidateGroups.flatMap((group) => group.rows.map((row) => ({ group, row, identity: existingIdentity(group, row, current.subgroups) })));

    let comparedRows = 0;
    incomingGroup.rows.forEach((incoming) => {
      const identity = incomingIdentity(incomingGroup, incoming);
      const exactRowOnly = incomingGroup.scoped && (incomingGroup.pricingType === "accessory" || incomingGroup.pricingType === "modular");
      const evidence = evidenceCandidates(exactRowOnly ? locations.filter(({ row }) => row.id === incoming.id) : locations, incoming);
      if (!evidence) {
        report({ label: `${incomingGroup.route.groupName} · ${identity.displayName ?? identity.rowId}`, status: "unmatched", reason: "Incoming item has no saved match. Use Import / Add Data to add it." }, ["incoming row", incomingGroup.route.key, incoming.id]);
        section.newCandidates.push({ status: "NEW_CANDIDATE", pricingType: incomingGroup.pricingType, incoming: identity, groupName: incomingGroup.route.groupName, proposedDestination: incomingGroup.route.recommendedDestination, currency: incoming.currency, price: "prices" in incoming ? { ...incoming.prices } : incoming.price, row: structuredClone(incoming), columns: structuredClone(incomingGroup.columns) });
        return;
      }
      if (evidence.candidates.length !== 1) {
        report({ label: `${incomingGroup.route.groupName} · ${identity.displayName ?? identity.rowId}`, status: "unmatched", reason: "Incoming item matches more than one saved row." }, ["incoming row", incomingGroup.route.key, incoming.id]);
        evidence.candidates.forEach((candidate) => matchedCurrent.add(rowKey(candidate.group.groupId, candidate.row.id)));
        section.ambiguousMatches.push({ status: "AMBIGUOUS_MATCH", pricingType: incomingGroup.pricingType, evidence: evidence.evidence, matchingValue: evidence.value, incoming: identity, candidates: evidence.candidates.map((candidate) => candidate.identity) });
        return;
      }
      const existing = evidence.candidates[0];
      comparedRows++;
      matchedCurrent.add(rowKey(existing.group.groupId, existing.row.id));
      scopedCurrentGroups.add(`${existing.group.pricingType}\u0000${existing.group.groupId}`);
      const differences = nonPriceDifferences(existing, incoming);
      section.matchedItems.push({ status: "MATCHED", evidence: evidence.evidence, existing: existing.identity, incoming: identity, priceFields: comparePrices(existing, incomingGroup, incoming, section.structuralDifferences, report), nonPriceDifferences: differences, context: { accessoryRole: existing.group.route.accessory?.role ?? null, applicabilityRuleCount: existing.group.route.accessory?.rules.length ?? 0 } });
    });
    if (!comparedRows && exactGroups.length === 1 && (incomingGroup.columns.length || exactGroups[0].columns.length)) {
      matchColumns(exactGroups[0], incomingGroup, section.structuralDifferences, report, incomingGroup.pricingType === "accessory");
    } else if (!comparedRows && !exactGroups.length) {
      const noun = incomingGroup.pricingType === "accessory" ? "category" : "column";
      incomingGroup.columns.forEach((column) => report({
        label: `${incomingGroup.route.groupName} · ${column.label ?? column.id}`, status: "unmatched",
        reason: `Incoming ${noun} has no saved match.`,
      }, ["incoming column", incomingGroup.route.key, column.id]));
    }
  });

  currentGroups.forEach((group) => {
    if (!scopedCurrentGroups.has(`${group.pricingType}\u0000${group.groupId}`)) return;
    group.rows.forEach((row) => {
      if (matchedCurrent.has(rowKey(group.groupId, row.id))) return;
      report({ label: `${group.route.groupName} · ${rowName(row)}`, status: "unmatched", reason: "Saved item is missing from the incoming JSON." }, ["saved row", group.route.key, row.id]);
      sections[group.pricingType].notFoundInImportedSource.push({ status: "NOT_FOUND_IN_IMPORTED_SOURCE", meaning: "not represented in this incoming JSON", existing: existingIdentity(group, row, current.subgroups), displayName: rowName(row), supplierCode: primary(row.supplierCodes) });
    });
  });

  const allSections = pricingTypes.map((type) => sections[type]);
  const matched = allSections.flatMap((section) => section.matchedItems);
  const priceFields = matched.flatMap((item) => item.priceFields);
  priceFields.filter((field) => field.currencyChanged).forEach((field) => report({
    label: [field.groupName, field.displayName ?? field.rowId, field.columnLabel].filter(Boolean).join(" · "),
    reason: "Skipped: currency differs.", status: "ignored",
  }, ["currency", field.pricingType, field.groupId, field.rowId, field.columnId, field.field]));
  const notApplied = [...notices.values()];
  const changed = priceFields.filter((field) => !field.currencyChanged && field.priceChanged).length;
  const unchanged = priceFields.filter((field) => !field.currencyChanged && !field.priceChanged).length;
  const unmatched = notApplied.filter(({ status }) => status === "unmatched").length;
  const ignored = notApplied.length - unmatched;
  return {
    sections,
    notApplied,
    coverage: { changed, unchanged, unmatched, ignored, total: changed + unchanged + unmatched + ignored },
    summary: {
      matchedItems: matched.length,
      changedPriceFields: priceFields.filter((field) => field.priceChanged).length,
      unchangedPriceFields: priceFields.filter((field) => !field.priceChanged).length,
      newCandidates: allSections.reduce((count, section) => count + section.newCandidates.length, 0),
      notFoundInImportedSource: allSections.reduce((count, section) => count + section.notFoundInImportedSource.length, 0),
      ambiguousMatches: allSections.reduce((count, section) => count + section.ambiguousMatches.length, 0),
      nonPriceDifferences: matched.reduce((count, item) => count + item.nonPriceDifferences.length, 0),
      structuralDifferences: allSections.reduce((count, section) => count + section.structuralDifferences.length, 0),
    },
    deferredSections: incomingDraft.materialSuggestions.length ? [{ section: "materials", count: incomingDraft.materialSuggestions.length, reason: "Persisted Materials / Finishes are outside the U1 form-workspace comparison." }] : [],
  };
}
