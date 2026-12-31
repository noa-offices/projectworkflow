/**
 * Canonical, provider-independent import contract for future Product Template
 * review flows. This module is intentionally in-memory only: it does not map
 * to the current database payload or alter existing save behaviour.
 */

import { readPriceComponents, type PriceComponent } from "./price-components";
import {
  ACCESSORY_APPLICABILITY_TARGET_KINDS,
  ACCESSORY_CONFIGURATION_ROLES,
  ACCESSORY_SELECTION_MODES,
  STRUCTURAL_SUPPORT_COMPATIBLE_TARGET_KINDS,
  accessoryApplicabilityTargetKey,
  structuralSupportCompatibleTargetKey,
  type AccessoryApplicabilityTarget,
  type AccessoryApplicabilityTargetKind,
  type AccessoryConditionalConfiguration,
  type AccessoryItemRole,
  type AccessoryConfigurationRole,
  type AccessoryModelApplicabilityRule,
  type AccessorySelectionMode,
  type StructuralSupportCompatibleTarget,
  type StructuralSupportCompatibleTargetKind,
} from "./accessory-conditional-configuration";
import { LEGACY_BASE_MODEL_GROUP_ID } from "./base-model-pricing-groups";
import { readWidthCheck, widthCheckProblems, type WidthCheck } from "./cabinet-width-check";
import { parseSupportedCurrency, type SupportedCurrency } from "../currencies";

export const PRODUCT_TEMPLATE_DRAFT_VERSION = 1 as const;

export type ProductTemplateDraftPrice = number | null;
export type ProductTemplateDraftCurrency = SupportedCurrency;

export type ProductTemplateDraftDimension = {
  width: number | null;
  depth: number | null;
  height: number | null;
  diameter: number | null;
  unit: string | null;
  rawText: string | null;
};

export type ProductTemplateDraftReferences = {
  supplierCodes: string[];
  referenceCodes: string[];
};

export type ProductTemplateDraftSource = {
  id: string;
  documentName: string | null;
  pageNumber: number | null;
  region: string | null;
  rawText: string | null;
};

export type ProductTemplateDraftIdentity = ProductTemplateDraftReferences & {
  templateName: string | null;
  templateCode: string | null;
  itemCode: string | null;
  internalSelectionName: string | null;
  description: string | null;
  specification: string | null;
  origin: string | null;
  supplierName: string | null;
  dimensions: ProductTemplateDraftDimension | null;
};

export const PRODUCT_TEMPLATE_DRAFT_BASE_MODEL_ROLES = ["system_base"] as const;
export type ProductTemplateDraftBaseModelRole = typeof PRODUCT_TEMPLATE_DRAFT_BASE_MODEL_ROLES[number];

export type ProductTemplateDraftPricedRow = ProductTemplateDraftReferences & {
  id: string;
  label: string | null;
  displayName: string | null;
  dimensions: ProductTemplateDraftDimension | null;
  currency: ProductTemplateDraftCurrency | null;
  price: ProductTemplateDraftPrice;
  specification: string | null;
  importantRequirements?: string[];
  /**
   * The supplier lines this row's one price is built from, with quantities (e.g. a run of desks = starter x 1 + add-on x 2). The supplier
   * price check compares the price with their sum. Only for a row with one price (Base/Model and accessory rows). See price-components.ts.
   */
  priceComponents?: PriceComponent[];
  /** Saved-template round trip only: an explicitly inactive saved row stays inactive. Omitted means active (default). */
  isActive?: boolean;
};

/**
 * Base/Model draft row. Rows with a groupId belong to that native BaseModelPricingGroup;
 * rows without one stay in the legacy flat Base/Model group. Missing role is an ordinary
 * main-product row. Kept off the generic priced row because option items own a different role.
 */
export type ProductTemplateDraftBaseModelRow = ProductTemplateDraftPricedRow & {
  groupId?: string;
  groupLabel?: string;
  /** Saved-template round trip only: an explicitly inactive native group (set on its rows). Never inferred from row activity. */
  groupIsActive?: boolean;
  role?: ProductTemplateDraftBaseModelRole;
};

export type ProductTemplateDraftWorkstationRow = ProductTemplateDraftPricedRow & {
  /** Saved-template round trip only: keeps separate saved Workstation groups separate. Ungrouped rows use the legacy group. */
  groupId?: string;
  groupLabel?: string;
  additionalPrice: ProductTemplateDraftPrice;
  layoutType: "linear" | "cluster" | "both" | null;
};

export type ProductTemplateDraftMatrixColumn = {
  dimensionCode?: string;
  id: string;
  label: string | null;
};

export type ProductTemplateDraftMatrixRow = Omit<ProductTemplateDraftPricedRow, "price"> & {
  prices: Record<string, ProductTemplateDraftPrice>;
  unavailableCategoryIds?: string[];
  /** Same Modular role enum as Direct Modular rows; supports Matrix Modular composition such as a starter Bench plus intermediate Bench Extension rows that also carry finish/category-dependent prices. */
  role?: ProductTemplateDraftModularRole;
};

export type ProductTemplateDraftPriceMatrix = {
  id: string;
  /** Saved-template round trip only (see ProductTemplateDraftPricedRow.isActive). */
  isActive?: boolean;
  label: string | null;
  categoryLabel?: string | null;
  columns: ProductTemplateDraftMatrixColumn[];
  rows: ProductTemplateDraftMatrixRow[];
};

export const PRODUCT_TEMPLATE_DRAFT_MODULAR_ROLES = ["starter", "intermediate", "terminal"] as const;
export type ProductTemplateDraftModularRole = typeof PRODUCT_TEMPLATE_DRAFT_MODULAR_ROLES[number];

/** A modular row priced by one direct scalar price instead of category columns. */
export type ProductTemplateDraftModularDirectRow = ProductTemplateDraftPricedRow & {
  role?: ProductTemplateDraftModularRole;
};

/**
 * Minimal starter/intermediate composition contract for direct-priced modular
 * groups (for example a starter bench plus zero or more intermediate benches).
 * It is deliberately not a general rules DSL: only starter cardinality is
 * constrained, and intermediates are blocked until a starter is selected.
 */
export type ProductTemplateDraftModularComposition = {
  minStarters: number;
  maxStarters: number | null;
};

export type ProductTemplateDraftModularPricingMode = "matrix" | "direct";

export type ProductTemplateDraftModularGroup = {
  id: string;
  isActive?: boolean;
  label: string | null;
  defaultDimensions: ProductTemplateDraftDimension | null;
  defaultSpecification: string | null;
  /**
   * Optional generic cross-group exclusivity marker. When two or more Direct
   * Modular groups share the same non-empty selectionFamily, only one of them
   * may carry selected quantities within a single quotation item — they are
   * alternative configuration choices, not composable groups. Absent means no
   * exclusivity constraint (today's fully backward-compatible behavior).
   */
  selectionFamily?: string;
  /**
   * Optional opt-in "one way only" marker. When true the workstation (modular) way and the Base / Model
   * (desk size) way of this template cannot be selected together. Absent or false keeps both allowed.
   */
  excludesBaseModels?: boolean;
  /** Absent means legacy "matrix" mode. */
  pricingMode?: ProductTemplateDraftModularPricingMode;
  /** Present for matrix mode only. */
  matrix?: ProductTemplateDraftPriceMatrix;
  /** Present for direct mode only. */
  directRows?: ProductTemplateDraftModularDirectRow[];
  composition?: ProductTemplateDraftModularComposition;
};

/** True when the group prices rows by one direct scalar price instead of category columns. */
export function isDirectModularGroup(group: ProductTemplateDraftModularGroup) {
  return group.pricingMode === "direct" || (!group.matrix && Array.isArray(group.directRows));
}

/** Category columns for a modular group; always empty for a direct-priced group. */
export function draftModularColumns(group: ProductTemplateDraftModularGroup): ProductTemplateDraftMatrixColumn[] {
  return isDirectModularGroup(group) ? [] : group.matrix?.columns ?? [];
}

/** Every priced row of a modular group, regardless of pricing mode. */
export function draftModularRows(
  group: ProductTemplateDraftModularGroup,
): Array<ProductTemplateDraftMatrixRow | ProductTemplateDraftModularDirectRow> {
  return isDirectModularGroup(group) ? group.directRows ?? [] : group.matrix?.rows ?? [];
}

export type ProductTemplateDraftSelectionMode =
  | "optional"
  | "choose_one"
  | "choose_multiple"
  | "required_choose_one"
  | "required_choose_at_least_one";

export type ProductTemplateDraftSelectionRule = {
  mode: ProductTemplateDraftSelectionMode;
  minSelections: number;
  maxSelections: number | null;
  defaultItemIds: string[];
};

export type ProductTemplateDraftOptionItem = ProductTemplateDraftPricedRow & {
  /** Omitted is the legacy/default normal option item. */
  role?: AccessoryItemRole;
};

export const PRODUCT_TEMPLATE_DRAFT_REVIEW_STATUSES = ["confirmed", "needs_review"] as const;
export type ProductTemplateDraftReviewStatus = typeof PRODUCT_TEMPLATE_DRAFT_REVIEW_STATUSES[number];

export type ProductTemplateDraftOptionPriceCategory = { id: string; label: string };

/**
 * Smart Setup review-boundary metadata only: never affects pricing, applicability,
 * or selection semantics, and is stripped before a draft is mapped to Product
 * Template runtime JSON. Missing reviewStatus behaves as "confirmed"; only
 * "needs_review" is ever persisted onto a normalized item.
 */
export type ProductTemplateDraftCategoryPricedOptionItem = ProductTemplateDraftOptionItem & {
  prices?: Record<string, ProductTemplateDraftPrice>;
  unavailablePriceCategoryIds?: string[];
  reviewStatus?: ProductTemplateDraftReviewStatus;
  reviewReason?: string;
  /** Smart Setup only: fingerprint of the item at the moment "Confirm Applicable" was clicked, so a later edit can be detected. Stripped before Apply. */
  reviewConfirmedFingerprint?: string;
  /**
   * Structural Support -> Compatible Main Product targeting. Only meaningful when
   * role === "structural_support"; normalization preserves it on any item for
   * backward safety, but runtime filtering must only read it from selected
   * structural-support items. Row-level targets may arrive from initial AI
   * extraction (subgroup ids are not known yet); Smart Setup may later collapse
   * a fully-selected subgroup's rows into a single base_model_subgroup target.
   */
  compatibleTargets?: StructuralSupportCompatibleTarget[];
};

/**
 * Optional row-specific enforcement metadata, reusing the exact runtime
 * AccessoryConditionalConfiguration shape (role/selection/applicability, with
 * target.kind of base_model | price_matrix | modular | workstation | option_item,
 * allowed_item_ids, fixed_quantity, scale_with_target_quantity and suggested_quantity) so extraction can legally represent a
 * Required Companion, its exact target rows, and any fixed quantity without
 * inventing new field names. Ordinary option groups may omit this field.
 */
export type ProductTemplateDraftOptionGroup = {
  id: string;
  isActive?: boolean;
  label: string | null;
  selection: ProductTemplateDraftSelectionRule;
  priceCategories?: ProductTemplateDraftOptionPriceCategory[];
  items: ProductTemplateDraftCategoryPricedOptionItem[];
  conditionalConfiguration?: AccessoryConditionalConfiguration;
  /**
   * Optional cabinet width check for a top that spans a run of cabinets (warning only, never blocks), saved as
   * the group's width_check: { sum_group_ids, span_mm, required_span_mm } (lib/products/cabinet-width-check).
   */
  widthCheck?: WidthCheck;
};

export type ProductTemplateDraftMaterialSuggestion = ProductTemplateDraftReferences & {
  id: string;
  label: string | null;
  notes: string | null;
};

export type ProductTemplateDraftLinkedFamilySuggestion = ProductTemplateDraftReferences & {
  id: string;
  templateName: string | null;
  templateCode: string | null;
  defaultQuantity: number | null;
  notes: string | null;
};

export type ProductTemplateDraft = {
  version: typeof PRODUCT_TEMPLATE_DRAFT_VERSION;
  template: ProductTemplateDraftIdentity;
  defaultCurrency: ProductTemplateDraftCurrency | null;
  pricing: {
    workstationRows: ProductTemplateDraftWorkstationRow[];
    baseModelRows: ProductTemplateDraftBaseModelRow[];
    priceMatrices: ProductTemplateDraftPriceMatrix[];
    modularGroups: ProductTemplateDraftModularGroup[];
  };
  optionGroups: ProductTemplateDraftOptionGroup[];
  materialSuggestions: ProductTemplateDraftMaterialSuggestion[];
  linkedFamilySuggestions: ProductTemplateDraftLinkedFamilySuggestion[];
  extractionWarnings: string[];
  confidence: number | null;
  sources: ProductTemplateDraftSource[];
  /** Optional sub category NAMES (under the form's selected main). Matched and applied by the template form. */
  subCategories?: string[];
  /** Optional image per sub category: sub category NAME -> "@product-N" (one of the product's own reference images). Display only. */
  subCategoryImages?: Record<string, string>;
};

export type ProductTemplateDraftIssue = {
  path: string;
  message: string;
};

export type ProductTemplateDraftValidationResult = {
  valid: boolean;
  errors: ProductTemplateDraftIssue[];
  warnings: ProductTemplateDraftIssue[];
  draft: ProductTemplateDraft | null;
};

type IssueCollector = Pick<ProductTemplateDraftValidationResult, "errors" | "warnings">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function error(issues: IssueCollector, path: string, message: string) {
  issues.errors.push({ path, message });
}

function warning(issues: IssueCollector, path: string, message: string) {
  issues.warnings.push({ path, message });
}

function nullableText(value: unknown, path: string, issues: IssueCollector) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    error(issues, path, "Expected text or null.");
    return null;
  }

  return value.trim() || null;
}

function requiredId(value: unknown, path: string, issues: IssueCollector) {
  const id = nullableText(value, path, issues);
  if (!id) error(issues, path, "A stable non-empty id is required.");
  return id ?? "";
}

function nullableFiniteNumber(value: unknown, path: string, issues: IssueCollector) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    error(issues, path, "Expected a finite number or null.");
    return null;
  }

  return value;
}

function price(value: unknown, path: string, issues: IssueCollector): ProductTemplateDraftPrice {
  const normalized = nullableFiniteNumber(value, path, issues);
  if (value === "") {
    warning(issues, path, "Empty price was normalized to unknown (null).");
  }
  return normalized;
}

function currency(value: unknown, path: string, issues: IssueCollector): ProductTemplateDraftCurrency | null {
  const text = nullableText(value, path, issues);
  if (!text) return null;
  const normalized = parseSupportedCurrency(text);
  if (!normalized) {
    error(issues, path, "Unsupported currency code.");
    return null;
  }
  return normalized as ProductTemplateDraftCurrency;
}

/** Optional list of sub category names. Bad entries only warn; this never blocks an import. */
function optionalSubCategoryNames(value: unknown, issues: IssueCollector): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    warning(issues, "draft.subCategories", "subCategories should be a list of names. It was ignored.");
    return [];
  }
  const names: string[] = [];
  value.forEach((entry, index) => {
    const name = typeof entry === "string" ? entry.trim() : "";
    if (!name) { warning(issues, `draft.subCategories[${index}]`, "Expected a sub category name. It was skipped."); return; }
    if (!names.some((existing) => existing.toLowerCase() === name.toLowerCase())) names.push(name);
  });
  return names.slice(0, 30);
}

/** Optional { "<sub category name>": "@product-N" }. Bad entries only warn; this never blocks an import. */
function optionalSubCategoryImages(value: unknown, subCategories: string[], issues: IssueCollector): Record<string, string> {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    warning(issues, "draft.subCategoryImages", "subCategoryImages should be an object of sub category name to \"@product-N\". It was ignored.");
    return {};
  }
  const result: Record<string, string> = {};
  for (const [rawName, rawImage] of Object.entries(value as Record<string, unknown>).slice(0, 30)) {
    const name = rawName.trim();
    const image = typeof rawImage === "string" ? rawImage.trim() : "";
    if (!name || !/^@product-([1-9]|1\d|20)$/.test(image)) { warning(issues, `draft.subCategoryImages.${rawName}`, "Use a sub category name and \"@product-1\" to \"@product-20\". It was skipped."); continue; }
    if (!subCategories.some((sub) => sub.toLowerCase() === name.toLowerCase())) { warning(issues, `draft.subCategoryImages.${rawName}`, `"${name}" is not in subCategories. It was skipped.`); continue; }
    result[name] = image;
  }
  return result;
}

function array(value: unknown, path: string, issues: IssueCollector) {
  if (value === undefined || value === null) return [] as unknown[];
  if (!Array.isArray(value)) {
    error(issues, path, "Expected an array.");
    return [] as unknown[];
  }
  return value;
}

function object(value: unknown, path: string, issues: IssueCollector) {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) {
    error(issues, path, "Expected an object.");
    return {};
  }
  return value;
}

function requiredObject(value: unknown, path: string, issues: IssueCollector) {
  if (!isRecord(value)) {
    error(issues, path, "Expected an object.");
    return {};
  }
  return value;
}

function uniqueIds(ids: string[], path: string, issues: IssueCollector) {
  const seen = new Set<string>();
  ids.forEach((id, index) => {
    if (!id || seen.has(id)) error(issues, `${path}[${index}].id`, "Duplicate stable id.");
    seen.add(id);
  });
}

function codeList(value: unknown, path: string, issues: IssueCollector) {
  const values = array(value, path, issues);
  const codes: string[] = [];
  const seen = new Set<string>();
  values.forEach((item, index) => {
    const code = nullableText(item, `${path}[${index}]`, issues);
    if (!code) return;
    if (!seen.has(code)) {
      seen.add(code);
      codes.push(code);
    }
  });
  return codes;
}

function references(value: Record<string, unknown>, path: string, issues: IssueCollector): ProductTemplateDraftReferences {
  return {
    supplierCodes: codeList(value.supplierCodes, `${path}.supplierCodes`, issues),
    referenceCodes: codeList(value.referenceCodes, `${path}.referenceCodes`, issues),
  };
}

function importantRequirements(value: unknown, path: string, issues: IssueCollector) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) { warning(issues, path, "Expected an array."); return undefined; }
  const requirements: string[] = [];
  value.forEach((item, index) => {
    if (typeof item !== "string") { warning(issues, `${path}[${index}]`, "Expected a string."); return; }
    const trimmed = item.trim();
    if (trimmed && !requirements.includes(trimmed)) requirements.push(trimmed);
  });
  return requirements;
}

function dimensions(value: unknown, path: string, issues: IssueCollector): ProductTemplateDraftDimension | null {
  if (value === undefined || value === null) return null;
  const source = object(value, path, issues);
  const result = {
    width: nullableFiniteNumber(source.width, `${path}.width`, issues),
    depth: nullableFiniteNumber(source.depth, `${path}.depth`, issues),
    height: nullableFiniteNumber(source.height, `${path}.height`, issues),
    diameter: nullableFiniteNumber(source.diameter, `${path}.diameter`, issues),
    unit: nullableText(source.unit, `${path}.unit`, issues),
    rawText: nullableText(source.rawText, `${path}.rawText`, issues),
  };
  (["width", "depth", "height", "diameter"] as const).forEach((field) => {
    if (result[field] !== null && result[field] < 0) {
      error(issues, `${path}.${field}`, "Dimensions cannot be negative.");
    }
  });
  return Object.values(result).some((entry) => entry !== null) ? result : null;
}

function pricedRow(value: unknown, path: string, issues: IssueCollector): ProductTemplateDraftPricedRow {
  const source = object(value, path, issues);
  const requirements = importantRequirements(source.importantRequirements, `${path}.importantRequirements`, issues);
  const parts = readPriceComponents(source.priceComponents);
  if (parts.kind === "invalid") error(issues, `${path}.priceComponents`, parts.reason);
  return {
    id: requiredId(source.id, `${path}.id`, issues),
    label: nullableText(source.label, `${path}.label`, issues),
    displayName: nullableText(source.displayName, `${path}.displayName`, issues),
    dimensions: dimensions(source.dimensions, `${path}.dimensions`, issues),
    currency: currency(source.currency, `${path}.currency`, issues),
    price: price(source.price, `${path}.price`, issues),
    specification: nullableText(source.specification, `${path}.specification`, issues),
    ...(requirements?.length ? { importantRequirements: requirements } : {}),
    ...(parts.kind === "parts" ? { priceComponents: parts.parts } : {}),
    ...references(source, path, issues),
  };
}

/**
 * Normalizes the optional Smart Setup review-boundary fields on an
 * optionGroups[].items entry only. "confirmed" (or absent) normalizes to
 * omitted, since that is the default; only "needs_review" is ever persisted.
 * An unsupported status is reported and dropped, matching the existing
 * convention for other optional enum-like fields (for example Modular role).
 */
function reviewMetadata(source: Record<string, unknown>, path: string, issues: IssueCollector): { reviewStatus?: ProductTemplateDraftReviewStatus; reviewReason?: string } {
  const rawStatus = source.reviewStatus;
  let reviewStatus: ProductTemplateDraftReviewStatus | undefined;
  if (rawStatus !== undefined && rawStatus !== null) {
    const text = nullableText(rawStatus, `${path}.reviewStatus`, issues);
    if (text && (PRODUCT_TEMPLATE_DRAFT_REVIEW_STATUSES as readonly string[]).includes(text)) {
      if (text === "needs_review") reviewStatus = "needs_review";
    } else if (text) {
      error(issues, `${path}.reviewStatus`, 'Review status must be "confirmed" or "needs_review".');
    }
  }
  const reviewReason = nullableText(source.reviewReason, `${path}.reviewReason`, issues);
  return {
    ...(reviewStatus ? { reviewStatus } : {}),
    ...(reviewReason ? { reviewReason } : {}),
  };
}

function matrix(value: unknown, path: string, issues: IssueCollector): ProductTemplateDraftPriceMatrix {
  const source = requiredObject(value, path, issues);
  const columns = array(source.columns, `${path}.columns`, issues).map((column, index) => {
    const item = object(column, `${path}.columns[${index}]`, issues);
    return {
      id: requiredId(item.id, `${path}.columns[${index}].id`, issues),
      label: nullableText(item.label, `${path}.columns[${index}].label`, issues),
      ...(typeof item.dimensionCode === "string" ? { dimensionCode: item.dimensionCode } : {}),
    };
  });
  uniqueIds(columns.map((column) => column.id), `${path}.columns`, issues);
  if (!columns.length) error(issues, `${path}.columns`, "A price matrix needs at least one column.");
  const columnIds = new Set(columns.map((column) => column.id));

  const rows = array(source.rows, `${path}.rows`, issues).map((row, index) => {
    const item = object(row, `${path}.rows[${index}]`, issues);
    const values = object(item.prices, `${path}.rows[${index}].prices`, issues);
    const prices: Record<string, ProductTemplateDraftPrice> = {};
    Object.entries(values).forEach(([columnId, value]) => {
      if (!columnIds.has(columnId)) error(issues, `${path}.rows[${index}].prices.${columnId}`, "Unknown matrix column id.");
      prices[columnId] = price(value, `${path}.rows[${index}].prices.${columnId}`, issues);
    });
    columns.forEach((column) => {
      if (!(column.id in prices)) error(issues, `${path}.rows[${index}].prices.${column.id}`, "Missing matrix price cell.");
    });
    const unavailableCategoryIds = codeList(item.unavailableCategoryIds, `${path}.rows[${index}].unavailableCategoryIds`, issues).filter((columnId) => {
      if (columnIds.has(columnId)) return true;
      error(issues, `${path}.rows[${index}].unavailableCategoryIds`, `Unknown matrix column id '${columnId}'.`);
      return false;
    });
    const base = pricedRow({ ...item, price: null }, `${path}.rows[${index}]`, issues);
    const role = nullableText(item.role, `${path}.rows[${index}].role`, issues);
    if (role && !PRODUCT_TEMPLATE_DRAFT_MODULAR_ROLES.includes(role as ProductTemplateDraftModularRole)) {
      error(issues, `${path}.rows[${index}].role`, 'Modular row role must be "starter", "intermediate", or "terminal".');
    }
    return {
      ...base,
      prices,
      unavailableCategoryIds,
      ...(role && PRODUCT_TEMPLATE_DRAFT_MODULAR_ROLES.includes(role as ProductTemplateDraftModularRole) ? { role: role as ProductTemplateDraftModularRole } : {}),
    };
  });
  uniqueIds(rows.map((row) => row.id), `${path}.rows`, issues);

  return {
    id: requiredId(source.id, `${path}.id`, issues),
    label: nullableText(source.label, `${path}.label`, issues),
    ...(source.categoryLabel !== undefined ? { categoryLabel: nullableText(source.categoryLabel, `${path}.categoryLabel`, issues) } : {}),
    columns,
    rows,
  };
}

function selection(value: unknown, itemIds: Set<string>, path: string, issues: IssueCollector): ProductTemplateDraftSelectionRule {
  const source = requiredObject(value, path, issues);
  const mode = nullableText(source.mode, `${path}.mode`, issues) as ProductTemplateDraftSelectionMode | null;
  const allowedModes: ProductTemplateDraftSelectionMode[] = [
    "optional", "choose_one", "choose_multiple", "required_choose_one", "required_choose_at_least_one",
  ];
  if (!mode || !allowedModes.includes(mode)) error(issues, `${path}.mode`, "Unsupported selection mode.");
  const minSelections = nullableFiniteNumber(source.minSelections, `${path}.minSelections`, issues);
  const maxSelections = nullableFiniteNumber(source.maxSelections, `${path}.maxSelections`, issues);
  const min = minSelections ?? 0;
  const max = maxSelections;
  if (!Number.isInteger(min) || min < 0) error(issues, `${path}.minSelections`, "Must be a non-negative integer.");
  if (max !== null && (!Number.isInteger(max) || max < 0)) error(issues, `${path}.maxSelections`, "Must be a non-negative integer or null.");
  if (max !== null && min > max) error(issues, path, "Minimum selections cannot exceed maximum selections.");
  if (mode === "optional" && min !== 0) error(issues, path, "Optional groups must have a minimum of zero.");
  if (mode === "choose_one" && (min !== 0 || max !== 1)) error(issues, path, "Choose one requires min 0 and max 1.");
  if (mode === "required_choose_one" && (min !== 1 || max !== 1)) error(issues, path, "Required choose one requires min and max of 1.");
  if (mode === "required_choose_at_least_one" && min < 1) error(issues, path, "Required choose at least one requires min of 1.");
  const defaultItemIds = array(source.defaultItemIds, `${path}.defaultItemIds`, issues)
    .map((item, index) => nullableText(item, `${path}.defaultItemIds[${index}]`, issues))
    .filter((id): id is string => Boolean(id));
  defaultItemIds.forEach((id, index) => {
    if (!itemIds.has(id)) error(issues, `${path}.defaultItemIds[${index}]`, "Default item id does not exist in this group.");
  });
  if (new Set(defaultItemIds).size !== defaultItemIds.length) error(issues, `${path}.defaultItemIds`, "Default item ids must be unique.");
  if (max !== null && defaultItemIds.length > max) error(issues, `${path}.defaultItemIds`, "Default item count exceeds the maximum selection.");
  return { mode: mode && allowedModes.includes(mode) ? mode : "optional", minSelections: min, maxSelections: max, defaultItemIds };
}

function modularComposition(
  value: unknown,
  path: string,
  issues: IssueCollector,
  rows: Array<{ role?: ProductTemplateDraftModularRole }>,
): ProductTemplateDraftModularComposition {
  const source = requiredObject(value, path, issues);
  const minStarters = nullableFiniteNumber(source.minStarters, `${path}.minStarters`, issues) ?? 0;
  const maxStarters = nullableFiniteNumber(source.maxStarters, `${path}.maxStarters`, issues);
  if (!Number.isInteger(minStarters) || minStarters < 0) error(issues, `${path}.minStarters`, "Minimum starters must be a non-negative integer.");
  if (maxStarters !== null && (!Number.isInteger(maxStarters) || maxStarters < 1)) error(issues, `${path}.maxStarters`, "Maximum starters must be a positive integer or null.");
  if (maxStarters !== null && minStarters > maxStarters) error(issues, path, "Minimum starters cannot exceed maximum starters.");
  if (minStarters > 0 && !rows.some((row) => row.role === "starter")) {
    error(issues, path, "A composition requiring a starter needs at least one row with role 'starter'.");
  }
  return { minStarters, maxStarters };
}

function applicabilityTarget(value: unknown, path: string, issues: IssueCollector): AccessoryApplicabilityTarget | null {
  const source = requiredObject(value, path, issues);
  const kind = nullableText(source.kind, `${path}.kind`, issues);
  if (!kind || !ACCESSORY_APPLICABILITY_TARGET_KINDS.includes(kind as AccessoryApplicabilityTargetKind)) {
    error(issues, `${path}.kind`, "Applicability target kind must be base_model, price_matrix, modular, workstation, or option_item.");
    return null;
  }
  const groupId = requiredId(source.group_id, `${path}.group_id`, issues);
  const rowId = requiredId(source.row_id, `${path}.row_id`, issues);
  if (!groupId || !rowId) return null;
  return { kind: kind as AccessoryApplicabilityTargetKind, group_id: groupId, row_id: rowId };
}

/**
 * Drops (with a reported error) any individual target with an unsupported kind
 * or missing group_id/row_id, rather than rejecting the whole item; duplicate
 * identical targets are deduplicated. Resolution against actual Base/Model
 * data happens later (Smart Setup / Product Library), not here.
 */
function structuralSupportCompatibleTargets(value: unknown, path: string, issues: IssueCollector): StructuralSupportCompatibleTarget[] | undefined {
  if (value === undefined) return undefined;
  const seen = new Set<string>();
  const targets = array(value, path, issues).flatMap((raw, index): StructuralSupportCompatibleTarget[] => {
    const itemPath = `${path}[${index}]`;
    const source = requiredObject(raw, itemPath, issues);
    const kind = nullableText(source.kind, `${itemPath}.kind`, issues);
    if (!kind || !STRUCTURAL_SUPPORT_COMPATIBLE_TARGET_KINDS.includes(kind as StructuralSupportCompatibleTargetKind)) {
      error(issues, `${itemPath}.kind`, "Compatibility target kind must be base_model or base_model_subgroup.");
      return [];
    }
    const groupId = requiredId(source.group_id, `${itemPath}.group_id`, issues);
    const rowId = requiredId(source.row_id, `${itemPath}.row_id`, issues);
    if (!groupId || !rowId) return [];
    const target: StructuralSupportCompatibleTarget = { kind: kind as StructuralSupportCompatibleTargetKind, group_id: groupId, row_id: rowId };
    const key = structuralSupportCompatibleTargetKey(target);
    if (seen.has(key)) return [];
    seen.add(key);
    return [target];
  });
  return targets.length ? targets : undefined;
}

function applicabilityRule(value: unknown, path: string, issues: IssueCollector, itemIds: Set<string>, seenTargetKeys: Set<string>, selectionMode: string | null): AccessoryModelApplicabilityRule | null {
  const source = requiredObject(value, path, issues);
  const target = applicabilityTarget(source.target, `${path}.target`, issues);
  if (!target) {
    error(issues, `${path}.target`, "Applicability rule requires a target with kind, group_id, and row_id identifying the exact applicable row.");
    return null;
  }
  const targetKey = accessoryApplicabilityTargetKey(target);
  if (seenTargetKeys.has(targetKey)) error(issues, path, "Only one applicability rule is allowed for the same target row.");
  seenTargetKeys.add(targetKey);
  if (typeof source.required !== "boolean") error(issues, `${path}.required`, "Required must be true or false.");
  if (source.visible !== undefined && typeof source.visible !== "boolean") error(issues, `${path}.visible`, "Visible must be true or false.");
  const allowedItemIds = source.allowed_item_ids === undefined ? undefined : codeList(source.allowed_item_ids, `${path}.allowed_item_ids`, issues).filter((id) => {
    if (itemIds.has(id)) return true;
    error(issues, `${path}.allowed_item_ids`, `Allowed item id '${id}' does not exist in this option group.`);
    return false;
  });
  const fixedQuantity = source.fixed_quantity === undefined ? undefined : nullableFiniteNumber(source.fixed_quantity, `${path}.fixed_quantity`, issues);
  if (fixedQuantity !== undefined && fixedQuantity !== null && (!Number.isInteger(fixedQuantity) || fixedQuantity <= 0)) {
    error(issues, `${path}.fixed_quantity`, "Fixed quantity must be a positive integer.");
  }
  const scaleWithTargetQuantity = source.scale_with_target_quantity;
  if (scaleWithTargetQuantity !== undefined && typeof scaleWithTargetQuantity !== "boolean") {
    error(issues, `${path}.scale_with_target_quantity`, "Quantity scaling must be boolean.");
  }
  if (scaleWithTargetQuantity === true && (fixedQuantity === undefined || fixedQuantity === null)) {
    error(issues, `${path}.scale_with_target_quantity`, "Quantity scaling requires a fixed quantity.");
  }
  if (scaleWithTargetQuantity === true && target.kind !== "modular" && target.kind !== "option_item" && target.kind !== "base_model") {
    error(issues, `${path}.scale_with_target_quantity`, "Quantity scaling is only supported for modular, option item or Base/Model targets.");
  }
  if (scaleWithTargetQuantity === true && selectionMode === "exactly_one") {
    error(issues, `${path}.scale_with_target_quantity`, "Quantity scaling cannot be combined with exactly-one selection.");
  }
  const suggestedQuantity = source.suggested_quantity === undefined ? undefined : nullableFiniteNumber(source.suggested_quantity, `${path}.suggested_quantity`, issues);
  if (suggestedQuantity !== undefined && suggestedQuantity !== null && (!Number.isInteger(suggestedQuantity) || suggestedQuantity <= 0)) {
    error(issues, `${path}.suggested_quantity`, "Suggested quantity must be a positive integer.");
  }
  if (suggestedQuantity && fixedQuantity) {
    error(issues, `${path}.suggested_quantity`, "Use either a fixed quantity or a suggested quantity, not both.");
  }
  return {
    target,
    required: source.required === true,
    visible: source.visible !== false,
    ...(allowedItemIds?.length ? { allowed_item_ids: allowedItemIds } : {}),
    ...(fixedQuantity ? { fixed_quantity: fixedQuantity } : {}),
    ...(suggestedQuantity ? { suggested_quantity: suggestedQuantity } : {}),
    ...(scaleWithTargetQuantity === true ? { scale_with_target_quantity: true } : {}),
  };
}

function conditionalConfiguration(value: unknown, path: string, issues: IssueCollector, itemIds: Set<string>): AccessoryConditionalConfiguration | undefined {
  if (value === undefined) return undefined;
  const source = requiredObject(value, path, issues);
  const role = nullableText(source.role, `${path}.role`, issues);
  if (!role || !ACCESSORY_CONFIGURATION_ROLES.includes(role as AccessoryConfigurationRole)) {
    error(issues, `${path}.role`, "Unknown accessory configuration role.");
  }
  const selectionMode = nullableText(source.selection, `${path}.selection`, issues);
  if (!selectionMode || !ACCESSORY_SELECTION_MODES.includes(selectionMode as AccessorySelectionMode)) {
    error(issues, `${path}.selection`, "Unknown accessory selection mode.");
  }
  const seenTargetKeys = new Set<string>();
  const applicability = array(source.applicability, `${path}.applicability`, issues)
    .map((rule, index) => applicabilityRule(rule, `${path}.applicability[${index}]`, issues, itemIds, seenTargetKeys, selectionMode))
    .filter((rule): rule is AccessoryModelApplicabilityRule => rule !== null);
  return {
    role: (role && ACCESSORY_CONFIGURATION_ROLES.includes(role as AccessoryConfigurationRole) ? role : "accessory") as AccessoryConfigurationRole,
    selection: (selectionMode && ACCESSORY_SELECTION_MODES.includes(selectionMode as AccessorySelectionMode) ? selectionMode : "unrestricted") as AccessorySelectionMode,
    applicability,
  };
}

function source(value: unknown, path: string, issues: IssueCollector): ProductTemplateDraftSource {
  const item = object(value, path, issues);
  const pageNumber = nullableFiniteNumber(item.pageNumber, `${path}.pageNumber`, issues);
  if (pageNumber !== null && (!Number.isInteger(pageNumber) || pageNumber < 1)) error(issues, `${path}.pageNumber`, "Page number must be a positive integer.");
  return {
    id: requiredId(item.id, `${path}.id`, issues),
    documentName: nullableText(item.documentName, `${path}.documentName`, issues),
    pageNumber,
    region: nullableText(item.region, `${path}.region`, issues),
    rawText: nullableText(item.rawText, `${path}.rawText`, issues),
  };
}

/** Normalizes safe presentation details and reports ordinary validation failures as data. */
export function normalizeProductTemplateDraft(input: unknown, { pricesOnly = false } = {}): ProductTemplateDraftValidationResult {
  const issues: IssueCollector = { errors: [], warnings: [] };
  const root = object(input, "draft", issues);
  const rawVersion = root.version;
  if (rawVersion !== PRODUCT_TEMPLATE_DRAFT_VERSION) {
    error(issues, "draft.version", rawVersion === undefined ? "Draft version is required." : "Unsupported draft version.");
  }
  const templateInput = requiredObject(root.template, "draft.template", issues);
  const template: ProductTemplateDraftIdentity = {
    templateName: nullableText(templateInput.templateName, "draft.template.templateName", issues),
    templateCode: nullableText(templateInput.templateCode, "draft.template.templateCode", issues),
    itemCode: nullableText(templateInput.itemCode, "draft.template.itemCode", issues),
    internalSelectionName: nullableText(templateInput.internalSelectionName, "draft.template.internalSelectionName", issues),
    description: nullableText(templateInput.description, "draft.template.description", issues),
    specification: nullableText(templateInput.specification, "draft.template.specification", issues),
    origin: nullableText(templateInput.origin, "draft.template.origin", issues),
    supplierName: nullableText(templateInput.supplierName, "draft.template.supplierName", issues),
    dimensions: dimensions(templateInput.dimensions, "draft.template.dimensions", issues),
    ...references(templateInput, "draft.template", issues),
  };
  const pricingInput = requiredObject(root.pricing, "draft.pricing", issues);
  const workstationRows = array(pricingInput.workstationRows, "draft.pricing.workstationRows", issues).map((row, index) => {
    const item = object(row, `draft.pricing.workstationRows[${index}]`, issues);
    const base = pricedRow(item, `draft.pricing.workstationRows[${index}]`, issues);
    const layout = nullableText(item.layoutType, `draft.pricing.workstationRows[${index}].layoutType`, issues);
    if (layout && !["linear", "cluster", "both"].includes(layout)) error(issues, `draft.pricing.workstationRows[${index}].layoutType`, "Unsupported layout type.");
    return { ...base, additionalPrice: price(item.additionalPrice, `draft.pricing.workstationRows[${index}].additionalPrice`, issues), layoutType: layout as ProductTemplateDraftWorkstationRow["layoutType"] };
  });
  uniqueIds(workstationRows.map((row) => row.id), "draft.pricing.workstationRows", issues);
  const canonicalGroupLabels = new Map<string, string>();
  const baseModelRows = array(pricingInput.baseModelRows, "draft.pricing.baseModelRows", issues)
    .map((row, index): ProductTemplateDraftBaseModelRow => {
      const path = `draft.pricing.baseModelRows[${index}]`;
      const item = object(row, path, issues);
      const base = pricedRow(item, path, issues);
      let groupId = nullableText(item.groupId, `${path}.groupId`, issues) ?? undefined;
      if (groupId === LEGACY_BASE_MODEL_GROUP_ID) {
        error(issues, `${path}.groupId`, "groupId cannot use the reserved legacy Base/Model group id; omit groupId for ungrouped rows.");
        groupId = undefined;
      }
      let groupLabel = groupId ? nullableText(item.groupLabel, `${path}.groupLabel`, issues) ?? undefined : undefined;
      if (groupId && groupLabel) {
        const canonical = canonicalGroupLabels.get(groupId);
        if (canonical === undefined) canonicalGroupLabels.set(groupId, groupLabel);
        else if (canonical !== groupLabel) {
          error(issues, `${path}.groupLabel`, `Base/Model group '${groupId}' has conflicting labels ('${canonical}' and '${groupLabel}').`);
          groupLabel = undefined;
        }
      }
      const role = nullableText(item.role, `${path}.role`, issues);
      const validRole = role && PRODUCT_TEMPLATE_DRAFT_BASE_MODEL_ROLES.includes(role as ProductTemplateDraftBaseModelRole) ? role as ProductTemplateDraftBaseModelRole : undefined;
      if (role && !validRole) error(issues, `${path}.role`, 'Base/Model row role must be "system_base" or omitted.');
      return { ...base, ...(groupId ? { groupId } : {}), ...(groupLabel ? { groupLabel } : {}), ...(validRole ? { role: validRole } : {}) };
    });
  uniqueIds(baseModelRows.map((row) => pricesOnly ? JSON.stringify([row.groupId ?? null, row.id]) : row.id), "draft.pricing.baseModelRows", issues);
  const priceMatrices = array(pricingInput.priceMatrices, "draft.pricing.priceMatrices", issues)
    .map((value, index) => matrix(value, `draft.pricing.priceMatrices[${index}]`, issues));
  uniqueIds(priceMatrices.map((item) => item.id), "draft.pricing.priceMatrices", issues);
  const modularGroups = array(pricingInput.modularGroups, "draft.pricing.modularGroups", issues).map((value, index) => {
    const path = `draft.pricing.modularGroups[${index}]`;
    const item = object(value, path, issues);
    const selectionFamily = nullableText(item.selectionFamily, `${path}.selectionFamily`, issues);
    if (item.excludesBaseModels !== undefined && item.excludesBaseModels !== null && typeof item.excludesBaseModels !== "boolean") {
      error(issues, `${path}.excludesBaseModels`, "excludesBaseModels must be a boolean.");
    }
    const excludesBaseModels = item.excludesBaseModels === true;
    const base = {
      id: requiredId(item.id, `${path}.id`, issues),
      label: nullableText(item.label, `${path}.label`, issues),
      defaultDimensions: dimensions(item.defaultDimensions, `${path}.defaultDimensions`, issues),
      defaultSpecification: nullableText(item.defaultSpecification, `${path}.defaultSpecification`, issues),
    };
    const declaredMode = nullableText(item.pricingMode, `${path}.pricingMode`, issues);
    if (declaredMode && declaredMode !== "matrix" && declaredMode !== "direct") {
      error(issues, `${path}.pricingMode`, 'Modular pricing mode must be "matrix" or "direct".');
    }
    const hasDirectRows = item.directRows !== undefined;
    const hasMatrix = item.matrix !== undefined;
    const direct = declaredMode === "direct" || (!declaredMode && hasDirectRows && !hasMatrix);
    if (direct && hasMatrix) {
      error(issues, path, "A direct-priced modular group cannot also declare a category matrix.");
    }
    if (!direct && hasDirectRows) {
      error(issues, path, "A matrix modular group cannot also declare directRows.");
    }
    if (!direct) {
      const matrixResult = matrix(item.matrix, `${path}.matrix`, issues);
      return {
        ...base,
        ...(excludesBaseModels ? { excludesBaseModels: true as const } : {}),
        ...(declaredMode ? { pricingMode: "matrix" as const } : {}),
        matrix: matrixResult,
        ...(item.composition === undefined ? {} : { composition: modularComposition(item.composition, `${path}.composition`, issues, matrixResult.rows) }),
      };
    }
    const directRows = array(item.directRows, `${path}.directRows`, issues).map((row, rowIndex) => {
      const rowPath = `${path}.directRows[${rowIndex}]`;
      const source = object(row, rowPath, issues);
      const role = nullableText(source.role, `${rowPath}.role`, issues);
      if (role && !PRODUCT_TEMPLATE_DRAFT_MODULAR_ROLES.includes(role as ProductTemplateDraftModularRole)) {
        error(issues, `${rowPath}.role`, 'Modular row role must be "starter", "intermediate", or "terminal".');
      }
      return {
        ...pricedRow(source, rowPath, issues),
        ...(role && PRODUCT_TEMPLATE_DRAFT_MODULAR_ROLES.includes(role as ProductTemplateDraftModularRole) ? { role: role as ProductTemplateDraftModularRole } : {}),
      };
    });
    uniqueIds(directRows.map((row) => row.id), `${path}.directRows`, issues);
    if (!directRows.length) error(issues, `${path}.directRows`, "A direct-priced modular group needs at least one row.");
    return {
      ...base,
      ...(selectionFamily ? { selectionFamily } : {}),
      ...(excludesBaseModels ? { excludesBaseModels: true as const } : {}),
      pricingMode: "direct" as const,
      directRows,
      ...(item.composition === undefined ? {} : { composition: modularComposition(item.composition, `${path}.composition`, issues, directRows) }),
    };
  });
  uniqueIds(modularGroups.map((item) => item.id), "draft.pricing.modularGroups", issues);
  const optionGroups = array(root.optionGroups, "draft.optionGroups", issues).map((value, index) => {
    const item = object(value, `draft.optionGroups[${index}]`, issues);
    const priceCategories = array(item.priceCategories, `draft.optionGroups[${index}].priceCategories`, issues).map((value, categoryIndex) => { const category = object(value, `draft.optionGroups[${index}].priceCategories[${categoryIndex}]`, issues); return { id: requiredId(category.id, `draft.optionGroups[${index}].priceCategories[${categoryIndex}].id`, issues), label: requiredId(category.label, `draft.optionGroups[${index}].priceCategories[${categoryIndex}].label`, issues) }; });
    uniqueIds(priceCategories.map((category) => category.id), `draft.optionGroups[${index}].priceCategories`, issues);
    const categoryIds = new Set(priceCategories.map((category) => category.id));
    const items = array(item.items, `draft.optionGroups[${index}].items`, issues)
      .map((row, rowIndex) => { const path = `draft.optionGroups[${index}].items[${rowIndex}]`; const source = object(row, path, issues); const base = pricedRow(source, path, issues); const values = object(source.prices, `${path}.prices`, issues); const prices = Object.fromEntries(Object.entries(values).map(([id, value]) => [id, price(value, `${path}.prices.${id}`, issues)])); Object.keys(prices).forEach((id) => { if (!categoryIds.has(id)) error(issues, `${path}.prices.${id}`, "Unknown accessory price category."); }); const role = nullableText(source.role, `${path}.role`, issues); if (role && !["normal", "companion", "structural_support"].includes(role)) error(issues, `${path}.role`, 'Option item role must be "normal", "companion", or "structural_support".'); const compatibleTargets = structuralSupportCompatibleTargets(source.compatibleTargets, `${path}.compatibleTargets`, issues); return { ...base, ...(priceCategories.length ? { prices } : {}), ...(pricesOnly && priceCategories.length ? { unavailablePriceCategoryIds: codeList(source.unavailablePriceCategoryIds ?? source.unavailableCategoryIds ?? source.unavailable_price_categories, `${path}.unavailablePriceCategoryIds`, issues).filter((id) => categoryIds.has(id)) } : {}), ...(role && role !== "normal" && ["companion", "structural_support"].includes(role) ? { role: role as AccessoryItemRole } : {}), ...(compatibleTargets ? { compatibleTargets } : {}), ...reviewMetadata(source, path, issues) }; });
    uniqueIds(items.map((option) => option.id), `draft.optionGroups[${index}].items`, issues);
    const itemIds = new Set(items.map((option) => option.id));
    const configuration = conditionalConfiguration(item.conditionalConfiguration, `draft.optionGroups[${index}].conditionalConfiguration`, issues, itemIds);
    return {
      id: requiredId(item.id, `draft.optionGroups[${index}].id`, issues),
      label: nullableText(item.label, `draft.optionGroups[${index}].label`, issues),
      selection: selection(item.selection, itemIds, `draft.optionGroups[${index}].selection`, issues),
      ...(priceCategories.length ? { priceCategories } : {}),
      items,
      ...(configuration ? { conditionalConfiguration: configuration } : {}),
    };
  });
  uniqueIds(optionGroups.map((group) => group.id), "draft.optionGroups", issues);
  // Cabinet width check on a top group: its groups, rows and items must exist in this product.
  const rowsByGroup = new Map<string, Set<string>>();
  const addRow = (groupId: string | null | undefined, rowId: string) => { if (!groupId) return; const set = rowsByGroup.get(groupId) ?? new Set<string>(); set.add(rowId); rowsByGroup.set(groupId, set); };
  baseModelRows.forEach((row) => addRow(row.groupId ?? LEGACY_BASE_MODEL_GROUP_ID, row.id));
  workstationRows.forEach((row) => addRow("workstation", row.id));
  priceMatrices.forEach((matrix) => matrix.rows.forEach((row) => addRow(matrix.id, row.id)));
  modularGroups.forEach((group) => draftModularRows(group).forEach((row) => addRow(group.id, row.id)));
  optionGroups.forEach((group) => group.items.forEach((item) => addRow(group.id, item.id)));
  (Array.isArray(root.optionGroups) ? root.optionGroups as unknown[] : []).forEach((value, index) => {
    const raw = value && typeof value === "object" ? (value as Record<string, unknown>).widthCheck : undefined;
    const group = optionGroups[index];
    if (raw === undefined || raw === null || !group) return;
    const problems = widthCheckProblems(raw, rowsByGroup, group.id, new Set(group.items.map((item) => item.id)));
    problems.forEach((problem) => error(issues, `draft.optionGroups[${index}].widthCheck`, problem));
    const check = readWidthCheck(raw);
    if (!problems.length && check) (group as ProductTemplateDraftOptionGroup).widthCheck = check;
  });
  const materialSuggestions = array(root.materialSuggestions, "draft.materialSuggestions", issues).map((value, index) => {
    const item = object(value, `draft.materialSuggestions[${index}]`, issues);
    return { id: requiredId(item.id, `draft.materialSuggestions[${index}].id`, issues), label: nullableText(item.label, `draft.materialSuggestions[${index}].label`, issues), notes: nullableText(item.notes, `draft.materialSuggestions[${index}].notes`, issues), ...references(item, `draft.materialSuggestions[${index}]`, issues) };
  });
  uniqueIds(materialSuggestions.map((item) => item.id), "draft.materialSuggestions", issues);
  const linkedFamilySuggestions = array(root.linkedFamilySuggestions, "draft.linkedFamilySuggestions", issues).map((value, index) => {
    const item = object(value, `draft.linkedFamilySuggestions[${index}]`, issues);
    const defaultQuantity = nullableFiniteNumber(item.defaultQuantity, `draft.linkedFamilySuggestions[${index}].defaultQuantity`, issues);
    return { id: requiredId(item.id, `draft.linkedFamilySuggestions[${index}].id`, issues), templateName: nullableText(item.templateName, `draft.linkedFamilySuggestions[${index}].templateName`, issues), templateCode: nullableText(item.templateCode, `draft.linkedFamilySuggestions[${index}].templateCode`, issues), defaultQuantity, notes: nullableText(item.notes, `draft.linkedFamilySuggestions[${index}].notes`, issues), ...references(item, `draft.linkedFamilySuggestions[${index}]`, issues) };
  });
  uniqueIds(linkedFamilySuggestions.map((item) => item.id), "draft.linkedFamilySuggestions", issues);
  const extractionWarnings = codeList(root.extractionWarnings, "draft.extractionWarnings", issues);
  const confidence = nullableFiniteNumber(root.confidence, "draft.confidence", issues);
  if (confidence !== null && (confidence < 0 || confidence > 1)) error(issues, "draft.confidence", "Confidence must be between 0 and 1.");
  const sources = array(root.sources, "draft.sources", issues).map((value, index) => source(value, `draft.sources[${index}]`, issues));
  uniqueIds(sources.map((item) => item.id), "draft.sources", issues);

  const subCategories = optionalSubCategoryNames(root.subCategories, issues);
  const subCategoryImages = optionalSubCategoryImages(root.subCategoryImages, subCategories, issues);
  const draft: ProductTemplateDraft = {
    version: PRODUCT_TEMPLATE_DRAFT_VERSION,
    template,
    defaultCurrency: currency(root.defaultCurrency, "draft.defaultCurrency", issues),
    pricing: { workstationRows, baseModelRows, priceMatrices, modularGroups },
    optionGroups,
    materialSuggestions,
    linkedFamilySuggestions,
    extractionWarnings,
    confidence,
    sources,
    ...(subCategories.length ? { subCategories } : {}),
    ...(Object.keys(subCategoryImages).length ? { subCategoryImages } : {}),
  };
  const valid = issues.errors.length === 0;
  return { valid, errors: issues.errors, warnings: issues.warnings, draft: valid ? draft : null };
}

/** Alias retained for callers that only need validation plus the normalized result. */
export const validateProductTemplateDraft = normalizeProductTemplateDraft;
