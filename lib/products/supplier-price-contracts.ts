import type { SupportedCurrency } from "../currencies";

export type PriceBasis = "list" | "net" | "unknown";
export type SourceScope = "complete" | "selected_templates" | "partial";
export type SupplierProfile = {
  full_code_column: string;
  article_code_column?: string;
  article_length?: number;
  finish_length?: number;
  validated_article_fallback?: boolean;
  strategy: "exact" | "article_plus_finish";
  currency: SupportedCurrency;
  basis: PriceBasis;
  category_column?: string;
  /** Optional. A row's Supplier family (and sub-family) becomes part of its identity's dimension; see supplierSeriesDimension. */
  series_column?: string;
  subfamily_column?: string;
  description_column?: string;
  companion_note_column?: string;
  sheet_names?: string[];
  price_columns: Array<{ column: string; price_field: "unit_price" | "default_price" | "additional_price"; dimension?: string }>;
};
export type RawSupplierRow = { unit_key: string; row_number: number; sheet: string; values: Record<string, unknown>; page_reference?: string };
export type SourceCell = {
  unit_key: string; row_key: string; code: string; raw_code: string; raw_article: string;
  finish: string; dimension: string; price_field: string; price: number | null;
  raw_price: unknown; issues: string[];
  companion_note?: string;
};
/** Up to five representative rows that formed a finalised identity, in row-number order. Only stored values; nothing inferred. */
export type SupplierIdentityEvidence = { row_number: number; sheet: string; full_supplier_code: string; article_code?: string; description?: string; finish_code?: string; category_label?: string; family_label?: string; subfamily_label?: string; dimension_label?: string; raw_price?: unknown };
export type SourceIdentity = {
  raw_dimension?: string;
  /** Distinct source rows behind this identity and their compact evidence (set by finalize from Phase F1; absent on older identities). */
  source_row_count?: number; evidence?: SupplierIdentityEvidence[];
  companion_notes?: string[];
  key: string; code: string; price_field: string; dimension: string; finishes: string[];
  price: number | null; currency: SupportedCurrency; row_keys: string[]; issues: string[];
  /**
   * Only on a "parts" source: a product row priced from several supplier lines (see price-components.ts). `price` is then the sum of
   * part price x quantity, and each part names the real supplier identity it was read from. Never stored as a supplier identity.
   */
  components?: SourceComponent[];
};
/** One part of a parts source: the real supplier identity, its price, and how many of it the row needs. */
export type SourceComponent = { key: string; code: string; price_field: string; price: number; currency: SupportedCurrency; quantity: number };
/** One part a product row is priced from, as saved on the row (price_components). `code` is normalized for matching. */
export type TargetComponent = { code: string; raw_code: string; quantity: number };
export type ProductPriceInput = Record<string, unknown> & { id: string; brand_id: string; template_name: string; pricing_version: number | string };
export type PriceTarget = {
  key: string; template_id: string; template_name: string; brand_id: string; architecture: string;
  group_id: string; row_id: string; column_id: string; dimension: string; price_field: string;
  physical_field: string; code: string; raw_code: string; price: number | null; currency: SupportedCurrency;
  pricing_version: string; label: string;
  /** The pricing column's displayed label (e.g. "SG1") when the target is a matrix/category column. Display only; never a stored identity. */
  dimension_label?: string;
  /** The row is priced from several supplier lines (its saved price_components). It never matches one supplier code on its own. */
  components?: TargetComponent[];
  /** The row has price_components that are not valid (or sit on a price that cannot use them). It never matches anything until fixed. */
  components_invalid?: string;
};
export type DimensionRule = { id: string; brand_id: string; template_id?: string | null; group_id?: string | null; raw_labels: string[]; finish_codes: string[]; dimension_code: string };
export type DurableBinding = { id: string; code: string; price_field: string; source_dimension: string; target_keys: string[]; kind: "alias" | "shared" | "disambiguation"; confirmed: boolean };
export type MatchClassification = "increased" | "decreased" | "unchanged" | "changed" | "unmatched" | "referenced_companion" | "ambiguous" | "shared" | "needs_dimension_mapping" | "baseline_drift" | "invalid_source" | "target_not_represented";
export type MatchPart = { code: string; quantity: number; price: number | null; currency: SupportedCurrency | null; found: "ok" | "missing" | "unclear" | "invalid" };
export type PriceMatch = { key: string; source: SourceIdentity | null; targets: PriceTarget[]; classification: MatchClassification; comparison?: "increased" | "decreased" | "changed" | "unchanged" | null; candidate_shared: boolean; /** Several confirmed single-target aliases reaching this same row. */ aliasSources?: Array<{ key: string; tier: string; price: number; currency: SupportedCurrency }>; decision?: "reviewed" | "skip" | "reject" | "mapping_proposed" | "confirmed_unchanged" | "excluded_from_source"; proposed_target_keys?: string[];
  /** Only on a parts match: each part of the row, with the supplier price found for it (null when it is missing or unclear). */
  parts?: MatchPart[];
  /** Only on a parts match that could not be summed: why, in plain words. */
  parts_note?: string;
  /** Supplier price lines window only: the saved link of this supplier line points to other products, named here; this product's rows of the code are listed as unclear instead of left out. */
  linked_elsewhere?: string[];
  /** With linked_elsewhere: the linked rows plus this product's rows of the same price column, when one shared link can cover them all (one price). */
  share_targets?: PriceTarget[];
  provenance?: Array<{ row_number: number; sheet: string; raw_extras: Record<string, unknown> }> };
export type SourceVersion = { id: string; brand_id: string; title: string; filename: string; file_hash: string; source_type: string; currency: SupportedCurrency; basis: PriceBasis; status: string; expected_rows: number; expected_cells: number; expected_chunks: number; stored_rows: number; stored_cells: number; identity_count: number; profile: SupplierProfile; original_reference: string | null; working_reference: string | null; effective_from: string | null; received_at: string | null; definition_id?: string | null; rows_compacted_at?: string | null };
export type ReviewBatch = { id: string; brand_id: string; source_id: string; scope: SourceScope; selected_template_ids: string[]; status: string; basis_warning: string; title: string; coverage_template_ids?: string[] | null };

export function assertSupplierProfile(value: unknown): asserts value is SupplierProfile {
  const p = value as Partial<SupplierProfile> | null;
  if (!p || typeof p.full_code_column !== "string" || !p.full_code_column.trim() || !["exact", "article_plus_finish"].includes(p.strategy ?? "") || !["AED", "EUR", "USD"].includes(p.currency ?? "") || !["list", "net", "unknown"].includes(p.basis ?? "") || !Array.isArray(p.price_columns) || !p.price_columns.length || p.price_columns.length > 100) throw Error("Invalid import profile. Configure code columns, prices, currency and explicit basis.");
  if (p.price_columns.some((c) => !c || typeof c.column !== "string" || !c.column || !["unit_price", "default_price", "additional_price"].includes(c.price_field) || (c.dimension !== undefined && typeof c.dimension !== "string"))) throw Error("Invalid profile price columns.");
  if (new Set(p.price_columns.map((c) => c.column)).size !== p.price_columns.length) throw Error("Duplicate profile price column.");
  for (const field of ["article_code_column", "category_column", "description_column", "companion_note_column", "series_column", "subfamily_column"] as const) if (p[field] !== undefined && typeof p[field] !== "string") throw Error(`Invalid ${field}.`);
  if (p.subfamily_column && !p.series_column) throw Error("A sub-family column needs a family column.");
  if (p.series_column && p.series_column === p.subfamily_column) throw Error("Family and sub-family must be different columns.");
  if (p.series_column && p.strategy === "article_plus_finish") throw Error("A family column cannot be combined with article + finish codes yet.");
  if (p.sheet_names !== undefined && (!Array.isArray(p.sheet_names) || !p.sheet_names.length || p.sheet_names.some((name) => typeof name !== "string" || !name.trim()) || new Set(p.sheet_names).size !== p.sheet_names.length)) throw Error("Sheet names must be unique non-empty text.");
  if (p.validated_article_fallback !== undefined && typeof p.validated_article_fallback !== "boolean") throw Error("Validated article fallback must be an explicit boolean.");
  if (p.strategy === "article_plus_finish" && (!Number.isInteger(p.article_length) || !Number.isInteger(p.finish_length) || p.article_length! < 1 || p.finish_length! < 1 || p.article_length! + p.finish_length! > 100)) throw Error("Article and finish lengths must be explicit positive integers.");
}

export type SupplierSourceDefinitionSummary = { id: string; name: string; profileId: string | null; isActive: boolean; confirmedFamilyCount: number; latestSource: { id: string; title: string; receivedAt: string | null } | null };
export type SupplierCoverageSuggestionRow = { templateId: string; templateName: string; totalTargetCodes: number; foundTargetCodes: number; foundRatio: number; previouslyCovered: boolean; isNewFamily: boolean; suggested: boolean };
export type SupplierCoverageConflict = { templateId: string; templateName: string; definitions: Array<{ definitionId: string; definitionName: string }> };
