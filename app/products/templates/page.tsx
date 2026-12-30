import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { ErpAppShell } from "@/components/layout/erp-app-shell";
import { ListPageSkeleton } from "@/components/layout/list-page-skeleton";
import { type DeskingSizePricingRow } from "@/components/products/desking-size-pricing-table";
import {
  DeactivateGroupForm,
  DeactivateOptionForm,
} from "@/components/products/option-deactivate-controls";
import {
  type AccessoryPricingRow,
  type CategoryPricingRow,
  type VariantPricingRow,
} from "@/components/products/variant-pricing-tables";
import { ProductLibraryPreviewImage } from "@/components/products/product-library-preview-image";
import { formatPriceHistoryAmounts } from "@/lib/products/prices-only-history";
import { attachCategoryImageSlots, chosenCategoryImage, type CategoryImageRow } from "@/lib/products/template-category-images";
import { CategoryHeroBanner } from "@/components/products/category-hero-banner";
import { pickCategoryHero, type HeroLink, type HeroTemplate } from "@/lib/products/category-hero";
import { ProductManagementFilterBar } from "@/components/products/product-management-filter-bar";
import {
  ProductManagementFilterProvider,
  ProductManagementTemplateResults,
  type ProductManagementTemplateResult,
  type ProductManagementTemplateRow,
} from "@/components/products/product-management-template-results";
import {
  ProductManagementArchiveResults,
  type ArchivedTemplateResult,
} from "@/components/products/product-management-archive-results";
import { canRemoveArchiveLinks } from "@/lib/products/archive-family-links";
import {
  TemplateDetailImageGallery,
} from "@/components/products/template-image-galleries";
import {
  type QuotationRowImportDraft as ClientQuotationRowImportDraft,
} from "@/components/products/template-import-controls";
import {
  QuickCategoryForm,
} from "@/components/products/template-category-fields";
import { ProductLibraryBrowseControls } from "@/components/products/product-library-browse-controls";
import { ProductCompactCard, productCardGridClass } from "@/components/products/product-compact-card";
import { loadBrandPriceAnnouncements, type AnnouncementView } from "@/lib/products/price-announcements";
import { brandAndCategoryLine, oneLineText, templateCodeLine } from "@/lib/products/product-card-text";
import { TemplateMaterialGroupSelectionPanel } from "@/components/products/template-material-group-selection-panel";
import { MaterialGroupVariantVisibilityField } from "@/components/products/material-group-variant-visibility-field";
import { materialGroupVisibilityChoices, materialGroupVisibilityGroupsByKind } from "@/lib/products/material-group-visibility-choices";
import { materialGroupVisibilityLabels } from "@/lib/products/material-group-visibility";
import { LinkedFamilyTemplatePicker } from "@/components/products/linked-family-template-picker";
import { ProductTemplateForm } from "@/components/products/product-template-form";
import { SupplierPriceLinesAction } from "@/components/quotations/supplier-price-lines-popup";
import { parseSourceImageHints } from "@/lib/products/source-image-hints";
import { templateChangesPayload } from "@/lib/products/template-change-patches";
import { MCP_DRAFT_IMAGE_BUCKET, isMcpDraftPageImage, isMcpDraftProductImage, latestMcpDraftImages, mcpDraftImageFolder, mcpDraftProductImageOrder } from "@/lib/products/mcp-draft-images";
import { requireProductLibraryManager } from "@/lib/auth";
import { canReviewBrandPrices } from "@/lib/products/brand-price-permissions";
import {
  defaultCurrency,
  formatMoney,
  normalizeCurrency,
} from "@/lib/currencies";
import {
  brandPriceBaselineDate,
  latestBrandPriceListUpdate,
  scheduledBrandPriceListUpdate,
  productTemplatePriceCheckState,
} from "@/lib/product-price-check";
import { ensureDefaultProductCategoryTree } from "@/lib/product-default-category-tree";
import { materialDisplayCategoryLabel } from "@/lib/products/material-classification";
import { flattenBaseModelPricingRows } from "@/lib/products/base-model-pricing-groups";
import { flattenWorkstationPricingRows } from "@/lib/products/workstation-pricing-groups";
import { buildLinkedFamilyOptions, type LinkedFamilyPickerOptions } from "@/lib/products/linked-family-options";
import { loadSupplierFamilyPriceStatusMap } from "@/lib/products/supplier-family-price-status-loader";
import { readProductPages } from "@/lib/products/supplier-price-repository";
import {
  groupExtraSubIds,
  templateHasMain,
  templateHasSub,
  templateMainIds,
  templateSubIds,
  withExtraCategories,
  type ExtraSubRow,
} from "@/lib/products/template-sub-categories";
import { supplierFamilyStatusPresentation } from "@/lib/products/supplier-family-status";
import { createClient } from "@/lib/supabase/server";
import { profileDisplayName } from "@/lib/user-display";
import {
  createProductComponent,
  createLinkedProductFamily,
  archiveBrandPriceListUpdate,
  archiveProductTemplate,
  createBrandPriceListUpdate,
  createProductTemplateMaterialGroup,
  deactivateLinkedProductFamily,
  deactivateProductTemplateMaterialGroup,
  markProductTemplateDiscontinued,
  markComponentPriceChecked,
  markBrandPriceListCheckedAction,
  markBrandTemplatesPriceChecked,
  markTemplatePriceChecked,
  markVisibleProductTemplatesPriceChecked,
  permanentlyDeleteLinkedProductFamily,
  restoreLinkedProductFamily,
  updateLinkedProductFamily,
  updateBrandPriceListUpdate,
  updateProductComponent,
  updateProductTemplateDefaultPrice,
  updateProductTemplateDetailPrice,
  updateProductTemplateMaterialGroup,
} from "./actions";

export const dynamic = "force-dynamic";

type TemplatesSearchParams = {
  message?: string | string[];
  manage?: string | string[];
  q?: string | string[];
  brand?: string | string[];
  main?: string | string[];
  sub?: string | string[];
  panelBrand?: string | string[];
  panelMain?: string | string[];
  panelSub?: string | string[];
  priceStatus?: string | string[];
  template?: string | string[];
  addTemplate?: string | string[];
  mcpDraft?: string | string[];
  editTemplate?: string | string[];
  returnTo?: string | string[];
  quoteImportMode?: string | string[];
  quoteImportDraft?: string | string[];
  quoteImportAction?: string | string[];
};

export type TemplatesPageProps = {
  searchParams?: Promise<TemplatesSearchParams>;
};

type Brand = {
  id: string;
  name: string;
  default_currency: string;
  last_price_list_checked_at: string | null;
  last_price_list_checked_by: string | null;
  price_list_check_interval_days: number | null;
  price_list_check_note: string | null;
  price_check_mode?: string | null;
};

type PriceSummaryKey = "current" | "needs_check" | "due" | "no_price_list_date" | "scheduled" | "checked";

type BrandPriceListUpdate = {
  coverage_mode: string;
  id: string;
  brand_id: string;
  title: string;
  reference_no: string | null;
  currency: string | null;
  effective_from: string | null;
  received_at: string | null;
  status: "draft" | "active" | "archived";
  notes: string | null;
  attachment_url: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

type ProductTemplatePriceHistory = {
  id: string;
  product_template_id: string;
  brand_price_list_update_id: string | null;
  old_default_unit_price: number | null;
  new_default_unit_price: number | null;
  currency: string | null;
  effective_from: string | null;
  note: string | null;
  changed_by: string | null;
  changed_at: string;
};

type ProductTemplateDetailPriceHistory = {
  id: string;
  product_template_id: string;
  brand_price_list_update_id: string | null;
  source_table: string;
  source_record_id: string;
  price_field: string;
  old_price: number | null;
  new_price: number | null;
  currency: string | null;
  effective_from: string | null;
  note: string | null;
  changed_by: string | null;
  changed_at: string;
};

type AuditActivityEntry = {
  id: string;
  entity_type: string;
  entity_id: string | null;
  parent_entity_type: string | null;
  parent_entity_id: string | null;
  action: string;
  title: string;
  description: string | null;
  metadata: Record<string, unknown> | null;
  created_by: string | null;
  created_at: string;
};

type Category = {
  id: string;
  brand_id: string;
  parent_id: string | null;
  name: string;
  code: string | null;
  description: string | null;
  is_active: boolean;
};

type ProductTemplateImageField =
  | "proposed_image_url_1"
  | "proposed_image_url_2"
  | "proposed_image_url_3"
  | "proposed_image_url_4"
  | "proposed_image_url_5"
  | "proposed_image_url_6"
  | "proposed_image_url_7"
  | "proposed_image_url_8"
  | "proposed_image_url_9"
  | "proposed_image_url_10"
  | "proposed_image_url_11"
  | "proposed_image_url_12"
  | "proposed_image_url_13"
  | "proposed_image_url_14"
  | "proposed_image_url_15"
  | "proposed_image_url_16"
  | "proposed_image_url_17"
  | "proposed_image_url_18"
  | "proposed_image_url_19"
  | "proposed_image_url_20";
type ExtraProductTemplateImageField = Exclude<
  ProductTemplateImageField,
  "proposed_image_url_1" | "proposed_image_url_2" | "proposed_image_url_3"
>;

type ProductTemplateImageDisplaySettings = {
  fit?: "contain" | "cover";
  zoom?: number;
  positionX?: number;
  positionY?: number;
};

type ProductTemplateImageSettings = {
  default_image_url?: ProductTemplateImageDisplaySettings;
  proposed_image_url_1?: ProductTemplateImageDisplaySettings;
  proposed_image_url_2?: ProductTemplateImageDisplaySettings;
  proposed_image_url_3?: ProductTemplateImageDisplaySettings;
  proposed_image_url_4?: ProductTemplateImageDisplaySettings;
  proposed_image_url_5?: ProductTemplateImageDisplaySettings;
  proposed_image_url_6?: ProductTemplateImageDisplaySettings;
  proposed_image_url_7?: ProductTemplateImageDisplaySettings;
  proposed_image_url_8?: ProductTemplateImageDisplaySettings;
  proposed_image_url_9?: ProductTemplateImageDisplaySettings;
  proposed_image_url_10?: ProductTemplateImageDisplaySettings;
  proposed_image_url_11?: ProductTemplateImageDisplaySettings;
  proposed_image_url_12?: ProductTemplateImageDisplaySettings;
  proposed_image_url_13?: ProductTemplateImageDisplaySettings;
  proposed_image_url_14?: ProductTemplateImageDisplaySettings;
  proposed_image_url_15?: ProductTemplateImageDisplaySettings;
  proposed_image_url_16?: ProductTemplateImageDisplaySettings;
  proposed_image_url_17?: ProductTemplateImageDisplaySettings;
  proposed_image_url_18?: ProductTemplateImageDisplaySettings;
  proposed_image_url_19?: ProductTemplateImageDisplaySettings;
  proposed_image_url_20?: ProductTemplateImageDisplaySettings;
  proposed_image_url_4_path?: string | null;
  proposed_image_url_5_path?: string | null;
  proposed_image_url_6_path?: string | null;
  proposed_image_url_7_path?: string | null;
  proposed_image_url_8_path?: string | null;
  proposed_image_url_9_path?: string | null;
  proposed_image_url_10_path?: string | null;
  proposed_image_url_11_path?: string | null;
  proposed_image_url_12_path?: string | null;
  proposed_image_url_13_path?: string | null;
  proposed_image_url_14_path?: string | null;
  proposed_image_url_15_path?: string | null;
  proposed_image_url_16_path?: string | null;
  proposed_image_url_17_path?: string | null;
  proposed_image_url_18_path?: string | null;
  proposed_image_url_19_path?: string | null;
  proposed_image_url_20_path?: string | null;
};

type ProductTemplate = {
  creation_legacy?: boolean;
  brand_price_check_interval_days?: number | null;
  scheduled_brand_price_list_update?: BrandPriceListUpdate | null;
  pricing_version: number | string;
  id: string;
  brand_id: string;
  main_category_id: string | null;
  sub_category_id: string | null;
  /** Extra subs (filters/search only). Added by the loader; the primary sub is sub_category_id. */
  extra_sub_category_ids?: string[];
  extra_main_category_ids?: string[];
  category_image_slots?: Record<string, string>;
  template_code: string | null;
  template_name: string;
  internal_selection_name: string | null;
  item_code: string | null;
  description: string | null;
  default_specification: string | null;
  material_suggestions?: unknown;
  origin: string | null;
  supplier_name: string | null;
  default_image_url: string | null;
  reference_image_url: string | null;
  proposed_image_url_1: string | null;
  proposed_image_url_2: string | null;
  proposed_image_url_3: string | null;
  proposed_image_url_4: string | null;
  proposed_image_url_5: string | null;
  proposed_image_url_6: string | null;
  proposed_image_url_7: string | null;
  proposed_image_url_8: string | null;
  proposed_image_url_9: string | null;
  proposed_image_url_10: string | null;
  proposed_image_url_11: string | null;
  proposed_image_url_12: string | null;
  proposed_image_url_13: string | null;
  proposed_image_url_14: string | null;
  proposed_image_url_15: string | null;
  proposed_image_url_16: string | null;
  proposed_image_url_17: string | null;
  proposed_image_url_18: string | null;
  proposed_image_url_19: string | null;
  proposed_image_url_20: string | null;
  desking_size_pricing: unknown;
  variant_pricing: unknown;
  category_pricing: CategoryPricingRow[] | null;
  accessory_pricing: AccessoryPricingRow[] | null;
  image_settings: ProductTemplateImageSettings | null;
  unit_label: string;
  currency: string;
  default_unit_price: number;
  is_active: boolean;
  lifecycle_status: "active" | "archived" | "discontinued";
  last_price_checked_at: string | null;
  last_price_checked_by: string | null;
  price_check_interval_days: number | null;
  price_check_note: string | null;
  price_notes: string | null;
  created_at: string | null;
};

type QuotationRowImportDraft = {
  item_name_snapshot: string | null;
  item_code_snapshot: string | null;
  model_snapshot: string | null;
  origin_snapshot: string | null;
  supplier_name_snapshot: string | null;
  specification_snapshot: string | null;
  size_snapshot: string | null;
  unit_label: string | null;
  currency: string | null;
  unit_price: number;
  proposed_image_url_snapshot: string | null;
  specified_image_url_snapshot: string | null;
  notes: string | null;
};

type ProductComponent = {
  id: string;
  template_id: string;
  option_type: string;
  component_group: string;
  component_code: string | null;
  component_name: string;
  description: string | null;
  qty: number;
  unit_label: string;
  unit_price: number;
  currency: string;
  is_optional: boolean;
  is_default_selected: boolean;
  sort_order: number;
  is_active: boolean;
  calculation_data: {
    desking_role?: string;
    base_cluster_seats?: number;
    module_length?: number;
    depth?: number;
    height?: number;
    dimension_unit?: string;
    price_role?: string;
    seats_per_cluster?: number;
    modules_per_cluster?: number;
    label?: string;
    allow_manual_quantity?: boolean;
  } | null;
  last_price_checked_at: string | null;
  price_notes: string | null;
};

type LinkedProductFamily = {
  id: string;
  parent_template_id: string;
  linked_template_id: string;
  label: string | null;
  is_required: boolean;
  allow_multiple: boolean;
  add_to_parent_price: boolean;
  append_to_specification: boolean;
  default_qty: number;
  sort_order: number;
  is_active: boolean;
};

type BrandMaterialGroup = {
  id: string;
  brand_id: string;
  group_name: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
};

type BrandMaterial = {
  id: string;
  brand_id: string;
  material_group_id: string;
  material_category: string | null;
  material_collection: string | null;
  material_code: string | null;
  material_name: string;
  sort_order: number;
  is_active: boolean;
};

type ProductTemplateMaterialGroup = {
  id: string;
  product_template_id: string;
  material_group_id: string;
  selection_mode: "full_group" | "selected_categories" | "selected_items";
  label_override: string | null;
  is_required: boolean;
  allow_multiple: boolean;
  show_in_specification: boolean;
  show_in_quotation: boolean;
  sort_order: number;
  is_active: boolean;
  visible_for_targets?: unknown;
};

type ProductTemplateMaterialGroupItem = {
  id: string;
  product_template_material_group_id: string;
  brand_material_id: string;
  sort_order: number;
  is_active: boolean;
};

const advancedOptionTypes = [
  { value: "material_finish", label: "Material / Finish" },
  { value: "fabric_category", label: "Fabric Category" },
  { value: "linked_addon", label: "Advanced Add-on" },
  { value: "other", label: "Other" },
];

const legacyOptionTypes = [
  { value: "size_variant", label: "Size Variant" },
  { value: "cluster_preset", label: "Cluster Preset" },
];

const optionTypeLabels = new Map(
  [...advancedOptionTypes, ...legacyOptionTypes].map((optionType) => [
    optionType.value,
    optionType.label,
  ]),
);

const proposedImageSlots = [
  { field: "proposed_image_url_1", label: "Image 1" },
  { field: "proposed_image_url_2", label: "Image 2" },
  { field: "proposed_image_url_3", label: "Image 3" },
  { field: "proposed_image_url_4", label: "Image 4" },
  { field: "proposed_image_url_5", label: "Image 5" },
  { field: "proposed_image_url_6", label: "Image 6" },
  { field: "proposed_image_url_7", label: "Image 7" },
  { field: "proposed_image_url_8", label: "Image 8" },
  { field: "proposed_image_url_9", label: "Image 9" },
  { field: "proposed_image_url_10", label: "Image 10" },
  { field: "proposed_image_url_11", label: "Image 11" },
  { field: "proposed_image_url_12", label: "Image 12" },
  { field: "proposed_image_url_13", label: "Image 13" },
  { field: "proposed_image_url_14", label: "Image 14" },
  { field: "proposed_image_url_15", label: "Image 15" },
  { field: "proposed_image_url_16", label: "Image 16" },
  { field: "proposed_image_url_17", label: "Image 17" },
  { field: "proposed_image_url_18", label: "Image 18" },
  { field: "proposed_image_url_19", label: "Image 19" },
  { field: "proposed_image_url_20", label: "Image 20" },
] as const;

function extraTemplateImagePathKey(field: ExtraProductTemplateImageField) {
  return `${field}_path` as const;
}

function templateImageValue(
  template: Pick<ProductTemplate, "default_image_url" | "image_settings" | ProductTemplateImageField> | null | undefined,
  field: ProductTemplateImageField,
) {
  if (!template) return null;
  const directValue = template[field];

  if (field === "proposed_image_url_1") {
    return directValue ?? template.default_image_url;
  }

  if (directValue) {
    return directValue;
  }

  const imagePath = template.image_settings?.[
    extraTemplateImagePathKey(field as ExtraProductTemplateImageField)
  ];
  return typeof imagePath === "string" && imagePath ? imagePath : null;
}

function templateImageDisplaySettings(
  template: Pick<ProductTemplate, "image_settings"> | null | undefined,
  field: ProductTemplateImageField,
) {
  if (!template?.image_settings) return undefined;

  const settings = template.image_settings[field];
  if (settings && typeof settings === "object") {
    return settings;
  }

  return field === "proposed_image_url_1"
    ? template.image_settings.default_image_url
    : undefined;
}

const MCP_DRAFT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A pending product draft that the signed-in person saved through the Claude connector (RLS: own rows only). */
async function loadPendingMcpDraft(supabase: Awaited<ReturnType<typeof createClient>>, draftId: string) {
  if (!MCP_DRAFT_ID.test(draftId)) return null;
  const { data, error } = await supabase
    .from("mcp_drafts")
    .select("*")
    .eq("id", draftId)
    .maybeSingle<{ id: string; title: string; brand_id: string | null; payload: unknown; status: string; kind: string; target_record_id?: string | null; created_by: string }>();
  if (error || !data || data.status !== "pending") return null;
  if (data.kind !== "product_template" && data.kind !== "template_price_update" && data.kind !== "template_update") return null;
  // Image hints travel beside the product JSON, never inside what Smart Setup validates.
  const { imageHints, ...productJson } = (data.payload && typeof data.payload === "object" && !Array.isArray(data.payload) ? data.payload : {}) as Record<string, unknown>;
  // A template update "changes" draft: small changes by id and row images for the saved product (no product JSON).
  const changes = data.kind === "template_update" ? templateChangesPayload(data.payload) : null;
  // A changes draft with added JSON (Add More JSON parts) is saved only by Claude's apply_draft, so the form never marks it used without them.
  if (changes?.additions?.length) return null;
  const allImages = data.kind === "product_template" || changes ? await loadMcpDraftImages(supabase, data.created_by, data.id) : [];
  const images = allImages.filter((image) => !isMcpDraftProductImage(image.rowId));
  const sortedProductImages = allImages.filter((image) => isMcpDraftProductImage(image.rowId)).sort((a, b) => mcpDraftProductImageOrder(a.rowId) - mcpDraftProductImageOrder(b.rowId));
  const productImages = sortedProductImages.map((image) => image.url);
  if (changes) return { images, productImages: [], productImageRows: [], productPhotos: allImages.filter((image) => isMcpDraftProductImage(image.rowId)), id: data.id, title: data.title, brandId: data.brand_id, kind: data.kind, targetId: data.target_record_id ?? null, json: "", imageHints: [], changes: changes.patches };
  return { images, productImages, productImageRows: sortedProductImages.map((image) => image.rowId), id: data.id, title: data.title, brandId: data.brand_id, kind: data.kind, targetId: data.target_record_id ?? null, json: JSON.stringify(data.kind === "product_template" ? productJson : data.payload, null, 2), imageHints: data.kind === "product_template" ? parseSourceImageHints(imageHints) : [] };
}

/** Photos Claude cropped for this draft: short-lived private links, newest file per row. Missing images never block the draft. */
async function loadMcpDraftImages(supabase: Awaited<ReturnType<typeof createClient>>, ownerId: string, draftId: string): Promise<Array<{ rowId: string; url: string }>> {
  try {
    const folder = mcpDraftImageFolder(ownerId, draftId);
    const { data: files, error } = await supabase.storage.from(MCP_DRAFT_IMAGE_BUCKET).list(folder, { limit: 1000 });
    if (error || !files?.length) return [];
    // Price list pages (@page-N) are only crop sources for crop_draft_images, never row or product images.
    const latest = latestMcpDraftImages(files.map((file) => file.name)).filter((image) => !isMcpDraftPageImage(image.rowId));
    if (!latest.length) return [];
    const { data: signed } = await supabase.storage.from(MCP_DRAFT_IMAGE_BUCKET).createSignedUrls(latest.map((image) => `${folder}/${image.name}`), 3600);
    return latest.flatMap((image, index) => { const url = signed?.[index]?.signedUrl; return url ? [{ rowId: image.rowId, url }] : []; });
  } catch (error) {
    console.error("MCP DRAFT IMAGES LOAD ERROR", error);
    return [];
  }
}

function stringParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function safeInternalReturnTo(value: string) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return "";
  }

  try {
    const parsed = new URL(value, "http://local.test");
    return parsed.origin === "http://local.test" ? `${parsed.pathname}${parsed.search}${parsed.hash}` : "";
  } catch {
    return "";
  }
}

function parseQuotationRowImportDraft(value: string) {
  if (!value) return null;

  try {
    const json = Buffer.from(value, "base64url").toString("utf8");
    const parsed = JSON.parse(json) as QuotationRowImportDraft;

    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function templatesHref(
  params: TemplatesSearchParams,
  updates: Partial<
    Record<
      | "manage"
      | "q"
      | "brand"
      | "main"
      | "sub"
      | "panelBrand"
      | "panelMain"
      | "panelSub"
      | "priceStatus"
      | "template"
      | "addTemplate"
      | "editTemplate",
      string | null
    >
  >,
) {
  const next = new URLSearchParams();

  for (const key of [
    "manage",
    "q",
    "brand",
    "main",
    "sub",
    "panelBrand",
    "panelMain",
    "panelSub",
    "priceStatus",
    "template",
    "addTemplate",
    "editTemplate",
  ] as const) {
    const updatedValue = updates[key];
    const value =
      updatedValue === undefined ? stringParam(params[key]) : updatedValue;

    if (value) {
      next.set(key, value);
    }
  }

  // /products/manage is the canonical Product Management URL: once "manage" resolves to "1", route
  // generated links there instead of /products/templates?manage=1, and drop the now-redundant manage=1
  // query param since the route itself already implies management mode. Library links (manage absent)
  // are untouched - same base path and query construction as before.
  const isManagementHref = next.get("manage") === "1";
  if (isManagementHref) {
    next.delete("manage");
  }

  const query = next.toString();
  const basePath = isManagementHref ? "/products/manage" : "/products/templates";
  return `${basePath}${query ? `?${query}` : ""}`;
}

function withHash(path: string, hash: string) {
  const hashIndex = path.indexOf("#");
  const basePath = hashIndex >= 0 ? path.slice(0, hashIndex) : path;
  return `${basePath}#${hash}`;
}

function templateSearchText(
  template: ProductTemplate,
  brandMap: Map<string, string>,
  categoryMap: Map<string, string>,
) {
  const tokens = [
    template.internal_selection_name,
    template.template_name,
    template.template_code,
    template.item_code,
    template.description,
    template.default_specification,
    template.origin,
    template.supplier_name,
    template.price_notes,
    template.price_check_note,
    brandMap.get(template.brand_id),
    template.main_category_id ? categoryMap.get(template.main_category_id) : null,
    template.sub_category_id ? categoryMap.get(template.sub_category_id) : null,
    ...(template.extra_sub_category_ids ?? []).map((id) => categoryMap.get(id)),
  ];

  for (const row of flattenWorkstationPricingRows<DeskingSizePricingRow>(template.desking_size_pricing ?? [])) {
    tokens.push(row.label, row.supplier_price_list_code, row.dimension_unit);
  }

  for (const row of flattenBaseModelPricingRows<VariantPricingRow>(template.variant_pricing ?? [])) {
    tokens.push(
      row.variant_name,
      row.display_name,
      row.supplier_price_list_code,
      row.dimension,
      row.specification,
    );
  }

  for (const row of template.category_pricing ?? []) {
    tokens.push(
      row.pricing_category_name,
      row.variant_name,
      row.display_name,
      row.supplier_price_list_code,
      row.dimension,
      row.specification,
    );
  }

  for (const row of template.accessory_pricing ?? []) {
    tokens.push(
      row.group_name,
      row.item_name,
      row.supplier_price_list_code,
      row.specification,
      ...(row.items ?? []).flatMap((item) => [
        item.item_name,
        item.supplier_price_list_code,
        item.specification,
      ]),
    );
  }

  return tokens.filter(Boolean).join(" ").toLowerCase();
}

function templateCountLabel(count: number) {
  return `${count} ${count === 1 ? "product" : "products"} found`;
}

function templateSelectionName(template: Pick<ProductTemplate, "internal_selection_name" | "template_name">) {
  return template.internal_selection_name?.trim() || template.template_name;
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${
        active
          ? "border-emerald-200 bg-emerald-50 text-emerald-900"
          : "border-zinc-200 bg-zinc-100 text-zinc-600"
      }`}
    >
      {active ? "active" : "inactive"}
    </span>
  );
}

function normalizeTemplateLifecycleStatus(
  template: Pick<ProductTemplate, "is_active" | "lifecycle_status">,
): "active" | "archived" | "discontinued" {
  if (template.lifecycle_status === "archived" || template.lifecycle_status === "discontinued") {
    return template.lifecycle_status;
  }

  return template.is_active ? "active" : "archived";
}

function TemplateLifecycleBadge({
  status,
}: {
  status: "active" | "archived" | "discontinued";
}) {
  const className = status === "active"
    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
    : status === "discontinued"
      ? "border-amber-200 bg-amber-50 text-amber-900"
      : "border-zinc-200 bg-zinc-100 text-zinc-600";

  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${className}`}>
      {status}
    </span>
  );
}

function productLibraryPrimaryImage(template: ProductTemplate) {
  return templateImageValue(template, "proposed_image_url_1")
    || template.default_image_url
    || template.reference_image_url
    || null;
}

function productLibraryImageCount(template: ProductTemplate) {
  const values = new Set<string>();
  const primary = productLibraryPrimaryImage(template);
  if (primary) values.add(primary);

  for (const slot of proposedImageSlots) {
    const value = templateImageValue(template, slot.field);
    if (value) values.add(value);
  }

  return values.size;
}

function Field({
  name,
  label,
  defaultValue,
  hint,
  placeholder,
  required,
  type = "text",
}: {
  name: string;
  label: string;
  defaultValue?: string | number | null;
  hint?: string;
  placeholder?: string;
  required?: boolean;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase text-zinc-500">
        {label}
      </span>
      <input
        name={name}
        type={type}
        step={type === "number" ? "0.01" : undefined}
        defaultValue={defaultValue ?? ""}
        placeholder={placeholder}
        required={required}
        className="mt-1 h-10 w-full rounded-md border border-zinc-200 px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      />
      {hint ? (
        <span className="mt-1 block text-xs leading-5 text-zinc-500">{hint}</span>
      ) : null}
    </label>
  );
}

function TextArea({
  name,
  label,
  defaultValue,
}: {
  name: string;
  label: string;
  defaultValue?: string | null;
}) {
  return (
    <label className="block md:col-span-2">
      <span className="text-xs font-semibold uppercase text-zinc-500">
        {label}
      </span>
      <textarea
        name={name}
        defaultValue={defaultValue ?? ""}
        rows={2}
        className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      />
    </label>
  );
}

function Checkbox({
  name,
  label,
  defaultChecked,
}: {
  name: string;
  label: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex h-10 items-center gap-2 text-sm font-medium text-zinc-700">
      <input
        name={name}
        type="checkbox"
        defaultChecked={defaultChecked}
        className="h-4 w-4 rounded border-zinc-300 text-emerald-900"
      />
      {label}
    </label>
  );
}

function SubmitButton({ label, pendingLabel }: { label: string; pendingLabel?: string }) {
  return (
    <PendingSubmitButton
      className="h-10 rounded-md bg-emerald-900 px-5 text-sm font-semibold text-white transition hover:bg-emerald-800"
      pendingLabel={pendingLabel}
    >
      {label}
    </PendingSubmitButton>
  );
}

function messageTone(message: string): "error" | "success" {
  const normalized = message.trim().toLowerCase();

  if (
    normalized.includes("could not") ||
    normalized.includes("required") ||
    normalized.includes("does not belong") ||
    normalized.includes("invalid") ||
    normalized.includes("failed")
  ) {
    return "error";
  }

  return "success";
}

function categoryPricingColumns(rows?: CategoryPricingRow[] | null) {
  const columns = ["Cat A", "Cat B", "Cat C", "Cat D"];

  (Array.isArray(rows) ? rows : []).forEach((row) => {
    Object.keys(row.prices ?? {}).forEach((category) => {
      if (!columns.includes(category)) {
        columns.push(category);
      }
    });
  });

  return columns;
}

function CurrencySelect({
  defaultValue,
  name = "currency",
}: {
  defaultValue?: string | null;
  name?: string;
}) {
  const currencies = ["AED", "USD", "EUR", "GBP", "SAR", "QAR", "KWD", "BHD", "OMR"];

  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase text-zinc-500">
        Currency
      </span>
      <select
        name={name}
        defaultValue={normalizeCurrency(defaultValue ?? defaultCurrency)}
        className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      >
        {currencies.map((currency) => (
          <option key={currency} value={currency}>
            {currency}
          </option>
        ))}
      </select>
    </label>
  );
}

function FormSection({
  children,
  description,
  title,
}: {
  children: ReactNode;
  description?: string;
  title: string;
}) {
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-zinc-950">{title}</h3>
        {description ? (
          <p className="mt-1 text-xs leading-5 text-zinc-500">{description}</p>
        ) : null}
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{children}</div>
    </section>
  );
}

function OptionTypeSelect({ defaultValue }: { defaultValue?: string | null }) {
  const visibleOptionTypes =
    defaultValue && !advancedOptionTypes.some((optionType) => optionType.value === defaultValue)
      ? [
          {
            value: defaultValue,
            label: `${optionTypeLabels.get(defaultValue) ?? defaultValue} (legacy)`,
          },
          ...advancedOptionTypes,
        ]
      : advancedOptionTypes;

  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase text-zinc-500">
        Option type
      </span>
      <select
        name="option_type"
        defaultValue={defaultValue ?? ""}
        required
        className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      >
        <option value="">Select option type</option>
        {visibleOptionTypes.map((optionType) => (
          <option key={optionType.value} value={optionType.value}>
            {optionType.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ComponentForm({
  templateId,
  pricingVersion,
  component,
}: {
  templateId: string;
  pricingVersion: number | string;
  component?: ProductComponent;
}) {
  return (
    <form
      action={component ? updateProductComponent : createProductComponent}
      className="space-y-4"
    >
      {component ? <input type="hidden" name="id" value={component.id} /> : null}
      <input type="hidden" name="template_id" value={templateId} />
      <input type="hidden" name="expected_pricing_version" value={pricingVersion} />
      <FormSection title="Option Identity">
        <OptionTypeSelect defaultValue={component?.option_type} />
        <Field
          name="component_group"
          label="Option group"
          defaultValue={component?.component_group}
          required
        />
        <Field
          name="component_name"
          label="Option name"
          defaultValue={component?.component_name}
          required
        />
        <Field
          name="component_code"
          label="Code"
          defaultValue={component?.component_code}
        />
      </FormSection>

      <FormSection title="Quantity & Pricing">
        <Field name="qty" label="Qty" type="number" defaultValue={component?.qty ?? 1} />
        <Field
          name="unit_label"
          label="Unit"
          defaultValue={component?.unit_label ?? "Pc"}
        />
        <Field
          name="unit_price"
          label="U.Price"
          type="number"
          defaultValue={component?.unit_price ?? 0}
        />
        <CurrencySelect defaultValue={component?.currency} />
        <Field
          name="sort_order"
          label="Sort order"
          type="number"
          defaultValue={component?.sort_order ?? 0}
        />
      </FormSection>

      <FormSection title="Behavior & Notes">
        <div className="flex flex-wrap items-end gap-4 md:col-span-2 xl:col-span-3">
          <Checkbox
            name="is_optional"
            label="Optional"
            defaultChecked={component?.is_optional ?? true}
          />
          <Checkbox
            name="is_default_selected"
            label="Default selected"
            defaultChecked={component?.is_default_selected ?? false}
          />
          <Checkbox
            name="is_active"
            label="Active"
            defaultChecked={component?.is_active ?? true}
          />
        </div>
        <TextArea name="description" label="Description" defaultValue={component?.description} />
        <TextArea
          name="price_notes"
          label="Pricing notes"
          defaultValue={component?.price_notes}
        />
      </FormSection>

      <div className="flex justify-end border-t border-zinc-200 pt-4">
        <SubmitButton label={component ? "Save option" : "Add option"} />
      </div>
    </form>
  );
}

function LinkedProductFamilyForm({
  link,
  pickerOptions,
  templateId,
}: { templateId: string } & (
  | { link: LinkedProductFamily; pickerOptions?: never }
  | { link?: never; pickerOptions: LinkedFamilyPickerOptions }
)) {
  return (
    <form action={link ? updateLinkedProductFamily : createLinkedProductFamily} className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {link ? <input type="hidden" name="id" value={link.id} /> : null}
      <input type="hidden" name="parent_template_id" value={templateId} />
      {pickerOptions ? <LinkedFamilyTemplatePicker {...pickerOptions} /> : null}
      <Field name="label" label="Label" defaultValue={link?.label} />
      <Field name="default_qty" label="Default qty" type="number" defaultValue={link?.default_qty ?? 0} />
      <Field name="sort_order" label="Sort order" type="number" defaultValue={link?.sort_order ?? 0} />
      <div className="flex flex-wrap items-end gap-4 md:col-span-2 xl:col-span-4">
        <Checkbox name="add_to_parent_price" label="Add price to parent row" defaultChecked={link?.add_to_parent_price ?? true} />
        <Checkbox name="append_to_specification" label="Append to specification" defaultChecked={link?.append_to_specification ?? true} />
        <Checkbox name="is_required" label="Required" defaultChecked={link?.is_required ?? false} />
        <Checkbox name="allow_multiple" label="Allow multiple" defaultChecked={link?.allow_multiple ?? true} />
        <Checkbox name="is_active" label="Active" defaultChecked={link?.is_active ?? true} />
      </div>
      <div className="md:col-span-2 xl:col-span-4">
        <SubmitButton label={link ? "Save link" : "Link Product Family"} />
      </div>
    </form>
  );
}

function TemplateMaterialGroupForm({
  link,
  linkedItemIds = new Set<string>(),
  linkedGroups = [],
  materials,
  materialGroups,
  returnTo,
  template,
}: {
  link?: ProductTemplateMaterialGroup;
  linkedItemIds?: Set<string>;
  linkedGroups?: ProductTemplateMaterialGroup[];
  materials: BrandMaterial[];
  materialGroups: BrandMaterialGroup[];
  returnTo: string;
  template: ProductTemplate;
}) {
  // A group can be linked more than once (Structure, Fronts, Top), each link with its own label; the save checks the label.
  const linkedGroupOptions = materialGroups
    .filter((group) => group.brand_id === template.brand_id)
    .filter((group) => (link ? group.id === link.material_group_id : true))
    .map((group) => (!link && linkedGroups.some((entry) => entry.is_active && entry.material_group_id === group.id)
      ? { ...group, group_name: `${group.group_name} (linked, add a label)` }
      : group));
  const formMaterials = materials
    .filter((material) => material.brand_id === template.brand_id)
    .filter((material) => (link ? material.material_group_id === link.material_group_id : true))
    .sort((left, right) =>
      left.material_group_id.localeCompare(right.material_group_id) ||
      materialCategoryLabel(left).localeCompare(materialCategoryLabel(right)) ||
      left.sort_order - right.sort_order ||
      (left.material_code ?? "").localeCompare(right.material_code ?? "") ||
      left.material_name.localeCompare(right.material_name),
    );

  return (
    <form action={link ? updateProductTemplateMaterialGroup : createProductTemplateMaterialGroup} className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {link ? <input type="hidden" name="id" value={link.id} /> : null}
      <input type="hidden" name="product_template_id" value={template.id} />
      <input type="hidden" name="return_to" value={returnTo} />
      <Field name="label_override" label="Label (Structure, Fronts... needed when a group is linked twice)" defaultValue={link?.label_override} />
      <Field name="sort_order" label="Sort order" type="number" defaultValue={link?.sort_order ?? 0} />
      <TemplateMaterialGroupSelectionPanel
        availableGroups={linkedGroupOptions.map((group) => ({ id: group.id, group_name: group.group_name }))}
        initialLinkedItemIds={Array.from(linkedItemIds)}
        initialMaterialGroupId={link?.material_group_id ?? ""}
        initialSelectionMode={link?.selection_mode ?? "full_group"}
        materials={formMaterials.map((material) => ({
          id: material.id,
          material_group_id: material.material_group_id,
          material_category: material.material_category,
          material_collection: material.material_collection,
          material_code: material.material_code,
          material_name: material.material_name,
        }))}
      />
      <MaterialGroupVariantVisibilityField choices={materialGroupVisibilityChoices(template)} initialTargets={link?.visible_for_targets} />
      <div className="flex flex-wrap items-end gap-4 md:col-span-2 xl:col-span-4">
        <Checkbox name="is_required" label="Required" defaultChecked={link?.is_required ?? false} />
        <Checkbox name="show_in_specification" label="Show in Specification" defaultChecked={link?.show_in_specification ?? true} />
        <Checkbox name="show_in_quotation" label="Show in Quotation" defaultChecked={link?.show_in_quotation ?? false} />
        {link ? <Checkbox name="is_active" label="Active" defaultChecked={link.is_active} /> : null}
      </div>
      <div className="md:col-span-2 xl:col-span-4">
        <SubmitButton label={link ? "Save material group" : "Link Material Group"} />
      </div>
    </form>
  );
}

function DeactivateTemplateMaterialGroupForm({ id, returnTo }: { id: string; returnTo: string }) {
  return (
    <form action={deactivateProductTemplateMaterialGroup}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="return_to" value={returnTo} />
      <button
        type="submit"
        className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:border-red-700"
      >
        Remove
      </button>
    </form>
  );
}

function DeactivateLinkedProductFamilyForm({ id }: { id: string }) {
  return (
    <form action={deactivateLinkedProductFamily}>
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:border-red-700"
      >
        Remove link
      </button>
    </form>
  );
}

function formatDate(value: string | null) {
  if (!value) {
    return "Not checked";
  }

  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatShortDate(value: string | null) {
  if (!value) return "Not set";

  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
  }).format(new Date(value));
}

function materialCategoryLabel(material: Pick<BrandMaterial, "material_category" | "material_collection">) {
  return materialDisplayCategoryLabel(material);
}

function materialSelectionModeLabel(value: ProductTemplateMaterialGroup["selection_mode"]) {
  if (value === "selected_categories") return "Categories";
  if (value === "selected_items") return "Individual";
  return "Full group";
}

function materialSummaryLabel(material: BrandMaterial) {
  return [material.material_code, material.material_name].filter(Boolean).join(" - ") || material.material_name;
}

function auditMetadataActorName(metadata: Record<string, unknown> | null | undefined) {
  const actorName = metadata?.actorName;

  return typeof actorName === "string" && actorName.trim() ? actorName : null;
}

function actorDisplayName(
  actorNameById: Map<string, string>,
  actorId?: string | null,
  metadata?: Record<string, unknown> | null,
) {
  if (actorId) {
    return actorNameById.get(actorId) ?? auditMetadataActorName(metadata) ?? "Unknown user";
  }

  return auditMetadataActorName(metadata) ?? "Unknown user";
}

function priceCheckState(
  template: ProductTemplate,
  latestBrandUpdate?: BrandPriceListUpdate | null,
  brandPriceBaselineAt?: string | null,
) {
  return productTemplatePriceCheckState({
    brandPriceBaselineAt,
    formatDate,
    latestBrandPriceListUpdate: latestBrandUpdate,
    template,
  });
}

function shouldLogPriceStatusDebug({
  brandId,
  brandName,
  selectedBrandFilter,
  selectedPanelBrandId,
}: {
  brandId: string;
  brandName?: string | null;
  selectedBrandFilter: string;
  selectedPanelBrandId: string;
}) {
  return brandName === "LAS MOBILI" || brandId === selectedBrandFilter || brandId === selectedPanelBrandId;
}

function PriceCheckStatus({
  actorNameById,
  brandPriceBaselineAt,
  latestBrandUpdate,
  template,
}: {
  actorNameById: Map<string, string>;
  brandPriceBaselineAt?: string | null;
  latestBrandUpdate?: BrandPriceListUpdate | null;
  template: ProductTemplate;
}) {
  const status = priceCheckState(template, latestBrandUpdate, brandPriceBaselineAt);
  const className = status.tone === "ok"
    ? "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-900"
    : status.tone === "notice"
      ? "inline-flex rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-900"
      : status.tone === "neutral"
        ? "inline-flex rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-semibold text-zinc-700"
        : "inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900";

  return (
    <div className="mt-2 grid gap-1">
      <span className={className}>{status.label}</span>
      <p className="text-xs text-zinc-500">
        {status.key === "checked" && template.last_price_checked_at
          ? `Price checked by ${actorDisplayName(actorNameById, template.last_price_checked_by)} on ${formatDate(template.last_price_checked_at)}${status.scheduledEffectiveFrom ? `; new complete price list scheduled for ${formatDate(status.scheduledEffectiveFrom)}` : ""}`
          : status.detail}
      </p>
      {template.price_check_note ? (
        <p className="line-clamp-2 text-xs text-zinc-500">{template.price_check_note}</p>
      ) : null}
    </div>
  );
}

function TemplateDetailHeaderActions({
  editHref,
  template,
}: {
  editHref: string;
  template: ProductTemplate;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        href={editHref}
        className="inline-flex h-10 items-center justify-center rounded-md border border-zinc-200 bg-white px-4 text-sm font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
      >
        Edit template details
      </Link>
      <details className="relative">
        <summary className="inline-flex h-10 cursor-pointer list-none items-center justify-center rounded-md border border-zinc-200 bg-white px-4 text-sm font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50">
          More
        </summary>
        <div className="absolute right-0 z-20 mt-2 w-56 rounded-lg border border-zinc-200 bg-white p-2 shadow-lg">
          <div className="mb-2 px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
            Template actions
          </div>
          <form action={markTemplatePriceChecked} className="mb-1">
            <input type="hidden" name="id" value={template.id} />
            <PendingSubmitButton
              className="flex w-full items-center justify-start rounded-md px-2 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50"
              pendingLabel="Marking checked..."
            >
              Mark price checked
            </PendingSubmitButton>
          </form>
          <form action={archiveProductTemplate} className="mb-1">
            <input type="hidden" name="id" value={template.id} />
            <ConfirmSubmitButton
              message="This will move the product template to Archive. You can restore it later."
              className="flex w-full items-center justify-start rounded-md px-2 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50"
              pendingLabel="Archiving..."
            >
              Archive
            </ConfirmSubmitButton>
          </form>
          <form action={markProductTemplateDiscontinued}>
            <input type="hidden" name="id" value={template.id} />
            <ConfirmSubmitButton
              message="This will hide the product from active Product Library and future quotations. Existing quotations will not be affected."
              className="flex w-full items-center justify-start rounded-md px-2 py-2 text-sm font-medium text-amber-700 transition hover:bg-amber-50"
              pendingLabel="Discontinuing..."
            >
              Discontinue
            </ConfirmSubmitButton>
          </form>
        </div>
      </details>
    </div>
  );
}

function BrandPriceListUpdateForm({
  brandId,
  update,
}: {
  brandId: string;
  update?: BrandPriceListUpdate;
}) {
  return (
    <form action={update ? updateBrandPriceListUpdate : createBrandPriceListUpdate} className="grid gap-2">
      {update ? <input type="hidden" name="id" value={update.id} /> : null}
      <input type="hidden" name="brand_id" value={brandId} />
      <Field name="title" label="Title" defaultValue={update?.title} required />
      <div className="grid gap-2 sm:grid-cols-2">
        <Field name="reference_no" label="Reference No." defaultValue={update?.reference_no} />
        <Field name="currency" label="Currency" defaultValue={update?.currency} />
        <Field name="effective_from" label="Effective from" type="date" defaultValue={update?.effective_from} />
        <Field name="received_at" label="Received date" type="date" defaultValue={update?.received_at} />
      </div>
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Status</span>
        <select
          name="status"
          defaultValue={update?.status ?? "draft"}
          className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-700 outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
        >
          <option value="draft">Draft</option>
          <option value="active">Active</option>
          <option value="archived">Archived</option>
        </select>
      </label>
      <Field name="attachment_url" label="Attachment URL" defaultValue={update?.attachment_url} />
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Notes</span>
        <textarea
          name="notes"
          defaultValue={update?.notes ?? ""}
          rows={3}
          className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
        />
      </label>
      <SubmitButton label={update ? "Save price list update" : "Add price list update"} />
    </form>
  );
}

function ProductTemplatePriceUpdateForm({
  priceListUpdates,
  returnTo,
  template,
}: {
  priceListUpdates: BrandPriceListUpdate[];
  returnTo: string;
  template: ProductTemplate;
}) {
  const activeUpdates = priceListUpdates.filter((update) => update.status === "active");

  return (
    <form key={template.pricing_version} action={updateProductTemplateDefaultPrice} className="grid gap-2">
      <input type="hidden" name="expected_pricing_version" value={template.pricing_version} />
      <input type="hidden" name="product_template_id" value={template.id} />
      <input type="hidden" name="return_to" value={returnTo} />
      <div className="rounded-md border border-zinc-200 bg-white p-2 text-xs text-zinc-600">
        Current price: <span className="font-semibold text-zinc-950">{formatMoney(template.currency, template.default_unit_price)}</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field name="new_default_unit_price" label="New price" type="number" defaultValue={template.default_unit_price} required />
        <CurrencySelect defaultValue={template.currency} />
      </div>
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Price list update</span>
        <select
          name="brand_price_list_update_id"
          defaultValue=""
          className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-700 outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
        >
          <option value="">No linked price list</option>
          {activeUpdates.map((update) => (
            <option key={update.id} value={update.id}>
              {update.title}{update.effective_from ? ` (${formatShortDate(update.effective_from)})` : ""}
            </option>
          ))}
        </select>
      </label>
      <Field name="effective_from" label="Effective from" type="date" />
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Note</span>
        <textarea
          name="note"
          rows={3}
          className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
        />
      </label>
      <ConfirmSubmitButton
        message="This updates the product template source price for future quotations only. Existing quotations will not change. Continue?"
        className="rounded-md border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 transition hover:border-emerald-700"
        pendingLabel="Updating source price..."
      >
        Update source price
      </ConfirmSubmitButton>
    </form>
  );
}

function DetailPriceUpdateForm({
  currency,
  label,
  priceField,
  priceListUpdates,
  productTemplateId,
  pricingVersion,
  returnTo,
  sourceRecordId,
  sourceTable,
  value,
}: {
  currency?: string | null;
  label: string;
  priceField: string;
  priceListUpdates: BrandPriceListUpdate[];
  productTemplateId: string;
  pricingVersion: number | string;
  returnTo: string;
  sourceRecordId?: string | null;
  sourceTable: string;
  value: number;
}) {
  const selectableUpdates = priceListUpdates.filter((update) => update.status !== "archived");

  if (!sourceRecordId) {
    return (
      <p className="rounded-md border border-dashed border-zinc-200 bg-white p-2 text-xs text-zinc-500">
        Save this template once before updating this source price with history.
      </p>
    );
  }

  return (
    <details
      className="mt-2"
      data-state-key={`template-detail-price-form-${productTemplateId}-${sourceRecordId}-${priceField}`}
      key={pricingVersion}
    >
      <summary className="inline-flex cursor-pointer rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-900 transition hover:border-emerald-700">
        Update price
      </summary>
      <form action={updateProductTemplateDetailPrice} className="mt-2 grid gap-2 rounded-md border border-zinc-200 bg-white p-3">
        <input type="hidden" name="expected_pricing_version" value={pricingVersion} />
        <input type="hidden" name="product_template_id" value={productTemplateId} />
        <input type="hidden" name="return_to" value={returnTo} />
        <input type="hidden" name="source_table" value={sourceTable} />
        <input type="hidden" name="source_record_id" value={sourceRecordId} />
        <input type="hidden" name="price_field" value={priceField} />
        <p className="text-xs text-zinc-500">
          {label}: <span className="font-semibold text-zinc-950">{formatMoney(currency ?? defaultCurrency, value)}</span>
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Field name="new_price" label="New price" type="number" defaultValue={value} required />
          <CurrencySelect defaultValue={currency} />
        </div>
        <label className="block">
          <span className="text-xs font-semibold uppercase text-zinc-500">Price list update</span>
          <select
            name="brand_price_list_update_id"
            defaultValue=""
            className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-700 outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
          >
            <option value="">No linked price list</option>
            {selectableUpdates.map((update) => (
              <option key={update.id} value={update.id}>
                {update.title}{update.effective_from ? ` (${formatShortDate(update.effective_from)})` : ""}
              </option>
            ))}
          </select>
        </label>
        <Field name="effective_from" label="Effective from" type="date" />
        <label className="block">
          <span className="text-xs font-semibold uppercase text-zinc-500">Note</span>
          <textarea
            name="note"
            rows={2}
            className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
          />
        </label>
        <ConfirmSubmitButton
          message="This updates source pricing for future quotations only. Existing quotations will not change. Continue?"
          className="rounded-md border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 transition hover:border-emerald-700"
          pendingLabel="Saving source price..."
        >
          Save source price
        </ConfirmSubmitButton>
      </form>
    </details>
  );
}

function DetailPriceRow({
  children,
  form,
}: {
  children: ReactNode;
  form: ReactNode;
}) {
  return (
    <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="text-sm text-zinc-600">{children}</div>
        <div className="sm:w-80">{form}</div>
      </div>
    </div>
  );
}

type ProductTemplatesContentProps = TemplatesPageProps & {
  auth?: Awaited<ReturnType<typeof requireProductLibraryManager>>;
  // Render the page body without the shell (the caller already drew it).
  bodyOnly?: boolean;
};

export async function ProductTemplatesPage({ searchParams }: TemplatesPageProps) {
  // Auth, role checks and every redirect run here, BEFORE any Suspense boundary.
  const auth = await requireProductLibraryManager();
  const params = (await searchParams) ?? {};

  // Draw the shell at once (title chosen from the search params, as each view did before); the data-heavy body
  // streams in under a content-area skeleton.
  const isManagement = stringParam(params.manage) === "1";
  const isPriceUpdates = !isManagement && stringParam(params.priceStatus) === "due";
  const { profile, displayName, user } = auth;
  return (
    <ErpAppShell
      eyebrow={isManagement ? "ProjectWorkflow" : undefined}
      title={isManagement ? "Product Management" : isPriceUpdates ? "Price Updates" : "Product Library"}
      description={
        isManagement
          ? "Add, edit, archive, and maintain reusable product templates and configurable options."
          : isPriceUpdates
            ? "Review products due for source price checks and price-list follow-up."
            : "Browse reusable product templates by brand, category, or search."
      }
      role={profile?.role ?? null}
      userDisplayName={displayName}
      userEmail={user.email}
      userAvatarUrl={profile?.avatar_url ?? null}
      userRole={profile?.role ?? null}
    >
      <Suspense fallback={<ListPageSkeleton />}>
        <ProductTemplatesContent searchParams={Promise.resolve(params)} auth={auth} bodyOnly />
      </Suspense>
    </ErpAppShell>
  );
}

async function ProductTemplatesContent({ searchParams, auth, bodyOnly }: ProductTemplatesContentProps) {
  const { user, profile, displayName } = auth ?? await requireProductLibraryManager();
  const canManageBrandPriceLists = canReviewBrandPrices(profile?.role, profile?.account_status);
  const params = (await searchParams) ?? {};
  const message = stringParam(params.message);
  const isManagementView = stringParam(params.manage) === "1";
  const searchQuery = stringParam(params.q).trim();
  // Old links may still carry panelBrand/panelMain/panelSub; in Product Management they act as the same filters.
  const selectedBrandFilter = stringParam(params.brand) || (isManagementView ? stringParam(params.panelBrand) : "");
  const selectedMainFilter = stringParam(params.main) || (isManagementView ? stringParam(params.panelMain) : "");
  const selectedSubFilter = stringParam(params.sub) || (isManagementView ? stringParam(params.panelSub) : "");
  const selectedPanelBrandId = stringParam(params.panelBrand);
  const selectedPanelMainId = stringParam(params.panelMain);
  const selectedPanelSubId = stringParam(params.panelSub);
  const selectedPriceStatusFilter = stringParam(params.priceStatus);
  const isPriceUpdatesView = selectedPriceStatusFilter === "due";
  const openTemplateId = stringParam(params.template);
  const showAddTemplate = stringParam(params.addTemplate) === "1";
  const editTemplateId = stringParam(params.editTemplate);
  const returnTo = safeInternalReturnTo(stringParam(params.returnTo));
  const managementListHref = templatesHref(params, {
    template: null,
    editTemplate: null,
    addTemplate: null,
  });
  // templatesHref already resolves the bare Management list back-link to the canonical /products/manage
  // (no manage=1 in the query, no /products/templates prefix), so no separate alias detour is needed.
  const managementBackHref = managementListHref;
  const quoteImportMode = stringParam(params.quoteImportMode);
  const quoteImportDraft = parseQuotationRowImportDraft(stringParam(params.quoteImportDraft));
  const supabase = await createClient();
  const mcpDraft = showAddTemplate || editTemplateId ? await loadPendingMcpDraft(supabase, stringParam(params.mcpDraft)) : null;
  const newTemplateMcpDraft = showAddTemplate && mcpDraft?.kind === "product_template" ? mcpDraft : null;

  const { data: brands, error: brandsError } = await supabase
    .from("brands")
    .select("id,name,default_currency,last_price_list_checked_at,last_price_list_checked_by,price_list_check_interval_days,price_list_check_note,price_check_mode")
    .eq("is_active", true)
    .order("name", { ascending: true })
    .returns<Brand[]>();

  if ((brands ?? []).length) {
    try {
      await ensureDefaultProductCategoryTree({
        supabase,
        brandIds: (brands ?? []).map((brand) => brand.id),
        userId: user.id,
      });
    } catch (seedError) {
      console.error("DEFAULT PRODUCT CATEGORY BACKFILL ERROR", seedError);
    }
  }

  // Categories follow the backfill; the other datasets are independent.
  const [
    { data: categories, error: categoriesError },
    { data: templates, error: templatesError },
    { data: components, error: componentsError },
    { data: linkedFamilies, error: linkedFamiliesError },
    { data: templateUsageRows, error: templateUsageRowsError },
    { data: materialGroups, error: materialGroupsError },
    { data: materials, error: materialsError },
    { data: templateMaterialGroups, error: templateMaterialGroupsError },
    { data: templateMaterialGroupItems, error: templateMaterialGroupItemsError },
    { data: brandPriceListUpdates, error: brandPriceListUpdatesError },
    { data: templatePriceHistory, error: templatePriceHistoryError },
    { data: templateDetailPriceHistory, error: templateDetailPriceHistoryError },
    { data: auditActivity, error: auditActivityError },
    { data: extraSubRows, error: extraSubRowsError },
    { data: categoryHeroRows, error: categoryHeroError },
    { data: categoryImageRows, error: categoryImageError },
  ] = await Promise.all([
    readProductPages((from, to) => supabase
      .from("product_categories")
      .select("id,brand_id,parent_id,name,code,description,is_active")
      .eq("is_active", true)
      .order("brand_id", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true })
      .order("id", { ascending: true }).range(from, to).returns<Category[]>()),
    readProductPages((from, to) => supabase
      .from("product_templates")
      .select(
        "creation_legacy,pricing_version,id,brand_id,main_category_id,sub_category_id,template_code,template_name,internal_selection_name,item_code,description,default_specification,material_suggestions,origin,supplier_name,default_image_url,reference_image_url,proposed_image_url_1,proposed_image_url_2,proposed_image_url_3,proposed_image_url_4,proposed_image_url_5,proposed_image_url_6,proposed_image_url_7,proposed_image_url_8,proposed_image_url_9,proposed_image_url_10,proposed_image_url_11,proposed_image_url_12,proposed_image_url_13,proposed_image_url_14,proposed_image_url_15,proposed_image_url_16,proposed_image_url_17,proposed_image_url_18,proposed_image_url_19,proposed_image_url_20,desking_size_pricing,variant_pricing,category_pricing,accessory_pricing,image_settings,unit_label,currency,default_unit_price,is_active,lifecycle_status,last_price_checked_at,last_price_checked_by,price_check_interval_days,price_check_note,price_notes,created_at",
      )
      .order("brand_id", { ascending: true })
      .order("template_name", { ascending: true })
      .order("id", { ascending: true }).range(from, to).returns<ProductTemplate[]>()),
    openTemplateId ? readProductPages((from, to) => supabase
      .from("product_components")
      .select("id,template_id,option_type,component_group,component_code,component_name,description,qty,unit_label,unit_price,currency,is_optional,is_default_selected,sort_order,is_active,calculation_data,last_price_checked_at,price_notes")
      .eq("template_id", openTemplateId)
      .order("template_id", { ascending: true })
      .order("component_group", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("component_name", { ascending: true })
      .order("id", { ascending: true }).range(from, to).returns<ProductComponent[]>()) : Promise.resolve({ data: [], error: null }),
    readProductPages((from, to) => supabase
      .from("product_template_linked_families")
      .select("id,parent_template_id,linked_template_id,label,is_required,allow_multiple,add_to_parent_price,append_to_specification,default_qty,sort_order,is_active")
      .order("parent_template_id", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true }).range(from, to).returns<LinkedProductFamily[]>()),
    readProductPages((from, to) => supabase
      .from("quotation_items")
      .select("source_template_id")
      .not("source_template_id", "is", null)
      .order("id", { ascending: true }).range(from, to).returns<Array<{ source_template_id: string | null }>>()),
    readProductPages((from, to) => supabase
      .from("brand_material_groups")
      .select("id,brand_id,group_name,description,sort_order,is_active")
      .eq("is_active", true)
      .order("brand_id", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("group_name", { ascending: true })
      .order("id", { ascending: true }).range(from, to).returns<BrandMaterialGroup[]>()),
    readProductPages((from, to) => supabase
      .from("brand_materials")
      .select("id,brand_id,material_group_id,material_category,material_collection,material_code,material_name,sort_order,is_active")
      .eq("is_active", true)
      .order("brand_id", { ascending: true })
      .order("material_group_id", { ascending: true })
      .order("material_category", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("material_code", { ascending: true })
      .order("id", { ascending: true }).range(from, to).returns<BrandMaterial[]>()),
    readProductPages((from, to) => supabase
      .from("product_template_material_groups")
      .select("id,product_template_id,material_group_id,selection_mode,label_override,is_required,allow_multiple,show_in_specification,show_in_quotation,sort_order,is_active,visible_for_targets")
      .order("product_template_id", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true }).range(from, to).returns<ProductTemplateMaterialGroup[]>()),
    readProductPages((from, to) => supabase
      .from("product_template_material_group_items")
      .select("id,product_template_material_group_id,brand_material_id,sort_order,is_active")
      .eq("is_active", true)
      .order("product_template_material_group_id", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true }).range(from, to).returns<ProductTemplateMaterialGroupItem[]>()),
    readProductPages((from, to) => supabase
      .from("brand_price_list_updates")
      .select("coverage_mode,id,brand_id,title,reference_no,currency,effective_from,received_at,status,notes,attachment_url,created_by,created_at,updated_at")
      .order("brand_id", { ascending: true })
      .order("effective_from", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true }).range(from, to).returns<BrandPriceListUpdate[]>()),
    openTemplateId ? readProductPages((from, to) => supabase
      .from("product_template_price_history")
      .select("id,product_template_id,brand_price_list_update_id,old_default_unit_price,new_default_unit_price,currency,effective_from,note,changed_by,changed_at")
      .eq("product_template_id", openTemplateId).order("product_template_id", { ascending: true })
      .order("changed_at", { ascending: false })
      .order("id", { ascending: true }).range(from, to).returns<ProductTemplatePriceHistory[]>()) : Promise.resolve({ data: [], error: null }),
    openTemplateId ? readProductPages((from, to) => supabase
      .from("product_template_detail_price_history")
      .select("id,product_template_id,brand_price_list_update_id,source_table,source_record_id,price_field,old_price,new_price,currency,effective_from,note,changed_by,changed_at")
      .eq("product_template_id", openTemplateId).order("product_template_id", { ascending: true })
      .order("changed_at", { ascending: false })
      .order("id", { ascending: true }).range(from, to).returns<ProductTemplateDetailPriceHistory[]>()) : Promise.resolve({ data: [], error: null }),
    openTemplateId ? supabase
      .from("audit_activity_log")
      .select("id,entity_type,entity_id,parent_entity_type,parent_entity_id,action,title,description,metadata,created_by,created_at")
      .in("entity_type", [
        "brand",
        "brand_price_list_update",
        "product_template",
        "product_template_price",
        "product_template_detail_price",
      ])
      .order("created_at", { ascending: false })
      .limit(500)
      .returns<AuditActivityEntry[]>() : Promise.resolve({ data: [], error: null }),
    // One read for every template's extra sub categories (filters/search only). Read-only, user session.
    readProductPages((from, to) => supabase
      .from("product_template_sub_categories")
      .select("product_template_id,sub_category_id,sort_order")
      .order("product_template_id", { ascending: true })
      .order("sub_category_id", { ascending: true }).range(from, to).returns<ExtraSubRow[]>()),
    // Category hero links: a separate small read so the page still works before the migration is applied.
    supabase
      .from("product_categories")
      .select("id,hero_template_id,hero_image_slot")
      .not("hero_template_id", "is", null),
    // Image chosen per sub category of a template (display only). Failure-tolerant: the page works without the table.
    readProductPages((from, to) => supabase
      .from("product_template_category_images")
      .select("product_template_id,sub_category_id,image_slot")
      .order("product_template_id", { ascending: true })
      .order("sub_category_id", { ascending: true }).range(from, to).returns<CategoryImageRow[]>()),
  ]);

  if (brandsError) console.error("TEMPLATE BRANDS LIST ERROR", brandsError.message);
  if (categoriesError) console.error("TEMPLATE CATEGORIES LIST ERROR", categoriesError.message);
  if (templatesError) console.error("PRODUCT TEMPLATES LIST ERROR", templatesError.message);
  if (componentsError) console.error("PRODUCT COMPONENTS LIST ERROR", componentsError.message);
  if (linkedFamiliesError) console.error("LINKED PRODUCT FAMILIES LIST ERROR", linkedFamiliesError.message);
  if (templateUsageRowsError) console.error("PRODUCT TEMPLATE USAGE LIST ERROR", templateUsageRowsError.message);
  if (materialGroupsError) console.error("BRAND MATERIAL GROUPS LIST ERROR", materialGroupsError.message);
  if (materialsError) console.error("BRAND MATERIALS LIST ERROR", materialsError.message);
  if (templateMaterialGroupsError) console.error("TEMPLATE MATERIAL GROUPS LIST ERROR", templateMaterialGroupsError.message);
  if (templateMaterialGroupItemsError) console.error("TEMPLATE MATERIAL GROUP ITEMS LIST ERROR", templateMaterialGroupItemsError.message);
  if (brandPriceListUpdatesError) console.error("BRAND PRICE LIST UPDATES ERROR", brandPriceListUpdatesError.message);
  if (templatePriceHistoryError) console.error("TEMPLATE PRICE HISTORY ERROR", templatePriceHistoryError.message);
  if (templateDetailPriceHistoryError) console.error("TEMPLATE DETAIL PRICE HISTORY ERROR", templateDetailPriceHistoryError.message);
  if (auditActivityError) console.error("AUDIT ACTIVITY LOG ERROR", auditActivityError.message);
  if (extraSubRowsError) console.error("TEMPLATE EXTRA SUB CATEGORIES LIST ERROR", extraSubRowsError.message);
  if (categoryHeroError) console.error("CATEGORY HERO LINKS ERROR", categoryHeroError.message);
  if (categoryImageError) console.error("TEMPLATE CATEGORY IMAGES LIST ERROR", categoryImageError.message);

  const manageBrandsHref = "/products/brands?addBrand=1";
  const brandList = brands ?? [];
  const categoryList = categories ?? [];
  // Extras may be under any main of the brand; only missing/inactive categories are ignored.
  const categoryParentById = new Map(categoryList.map((category) => [category.id, category.parent_id]));
  const extraSubIdsByTemplate = groupExtraSubIds(extraSubRows ?? [], templates ?? [], categoryParentById);
  const templateList = attachCategoryImageSlots(
    (templates ?? []).map((template) =>
      withExtraCategories(template, extraSubIdsByTemplate.get(template.id), categoryParentById),
    ),
    categoryImageRows,
  );
  // With a sub category filter, a template shows the image it chose for that sub; otherwise the default image.
  const libraryCardImagePath = (template: (typeof templateList)[number]) =>
    chosenCategoryImage(template as unknown as Parameters<typeof chosenCategoryImage>[0], selectedSubFilter)?.path ??
    productLibraryPrimaryImage(template);
  // Hero banner for the selected category: sub hero, else main hero. Read from data already loaded.
  const heroLinkByCategoryId = new Map<string, HeroLink>((categoryHeroRows ?? []).map((row) => [row.id as string, row as HeroLink]));
  const heroTemplateById = new Map<string, HeroTemplate>(templateList.map((template) => [template.id, template as unknown as HeroTemplate]));
  const categoryHero = pickCategoryHero({ subId: selectedSubFilter, mainId: selectedMainFilter, heroByCategoryId: heroLinkByCategoryId, templateById: heroTemplateById });
  const categoryHeroName = categoryHero ? categoryList.find((category) => category.id === categoryHero.categoryId)?.name ?? "Category" : "Category";
  const archiveEndpointById = new Map(templateList.map((template) => [template.id, template]));
  const templateLifecycleById = new Map<string, "active" | "archived" | "discontinued">(
    templateList.map((template) => [template.id, normalizeTemplateLifecycleStatus(template)]),
  );
  const activeTemplateList = templateList.filter((template) => templateLifecycleById.get(template.id) === "active");
  // Depends on the template batch only; started now and awaited after the actor-name read below so both run together.
  const supplierPriceStatusPromise = loadSupplierFamilyPriceStatusMap(supabase, activeTemplateList);
  supplierPriceStatusPromise.catch(() => undefined);
  const archivedTemplateList = templateList.filter((template) => templateLifecycleById.get(template.id) === "archived");
  const discontinuedTemplateList = templateList.filter((template) => templateLifecycleById.get(template.id) === "discontinued");
  const archivedLinkedFamilyList = (linkedFamilies ?? []).filter((link) => !link.is_active);
  const usedTemplateIds = new Set(
    (templateUsageRows ?? [])
      .map((row) => row.source_template_id)
      .filter((value): value is string => Boolean(value)),
  );
  const linkedTemplateIds = new Set(
    (linkedFamilies ?? []).flatMap((link) => [link.parent_template_id, link.linked_template_id]),
  );
  const materialGroupList = materialGroups ?? [];
  const materialList = materials ?? [];
  const materialById = new Map(materialList.map((material) => [material.id, material]));
  const activeTemplateMaterialGroupList = (templateMaterialGroups ?? []).filter((link) => link.is_active);
  const materialGroupItemList = templateMaterialGroupItems ?? [];
  const brandPriceListUpdateList = brandPriceListUpdates ?? [];
  const templatePriceHistoryList = templatePriceHistory ?? [];
  const templateDetailPriceHistoryList = templateDetailPriceHistory ?? [];
  const brandMap = new Map(brandList.map((brand) => [brand.id, brand.name]));
  // Supplier-code brands (Supplier Sources imports) get the Supplier price lines window here too, as in the quotation builder.
  const supplierCodeBrandIds = new Set(brandList.filter((brand) => brand.price_check_mode === "supplier_codes").map((brand) => brand.id));
  const announcementByBrand = await loadBrandPriceAnnouncements(supabase, brandList.map((brand) => brand.id)).catch(() => new Map<string, AnnouncementView>());
  const toArchivedTemplateResult = (
    template: ProductTemplate,
    lifecycleStatus: "archived" | "discontinued",
  ): ArchivedTemplateResult => ({
    brandName: brandMap.get(template.brand_id) ?? null,
    code: template.template_code,
    id: template.id,
    lifecycleStatus,
    linked: Boolean(linkedFamiliesError) || linkedTemplateIds.has(template.id),
    name: template.template_name,
    usedInQuotations: usedTemplateIds.has(template.id),
  });
  const archivedTemplateResults = archivedTemplateList.map((template) => toArchivedTemplateResult(template, "archived"));
  const discontinuedTemplateResults = discontinuedTemplateList.map((template) => toArchivedTemplateResult(template, "discontinued"));
  const categoryMap = new Map(
    categoryList.map((category) => [category.id, category.name]),
  );
  const mainCategories = categoryList.filter((category) => !category.parent_id);
  const subCategories = categoryList.filter((category) => category.parent_id);
  const visibleMainCategories = mainCategories.filter(
    (category) =>
      !selectedBrandFilter || category.brand_id === selectedBrandFilter,
  );
  const visibleSubCategories = subCategories.filter((category) => {
    if (selectedMainFilter) {
      return category.parent_id === selectedMainFilter;
    }

    return !selectedBrandFilter || category.brand_id === selectedBrandFilter;
  });
  const componentsByTemplate = new Map<string, ProductComponent[]>();
  const linkedFamiliesByTemplate = new Map<string, LinkedProductFamily[]>();
  const materialGroupsByTemplate = new Map<string, ProductTemplateMaterialGroup[]>();
  const materialGroupItemsByLink = new Map<string, ProductTemplateMaterialGroupItem[]>();
  const priceListUpdatesByBrand = new Map<string, BrandPriceListUpdate[]>();
  const latestPriceListUpdateByBrand = new Map<string, BrandPriceListUpdate>();
  const brandPriceBaselineByBrand = new Map<string, string>();
  const priceHistoryByTemplate = new Map<string, ProductTemplatePriceHistory[]>();
  const detailPriceHistoryByTemplate = new Map<string, ProductTemplateDetailPriceHistory[]>();
  const auditHistoryByTemplate = new Map<string, AuditActivityEntry[]>();
  const auditHistoryByPriceListUpdate = new Map<string, AuditActivityEntry[]>();

  for (const component of components ?? []) {
    const templateComponents = componentsByTemplate.get(component.template_id) ?? [];
    templateComponents.push(component);
    componentsByTemplate.set(component.template_id, templateComponents);
  }

  for (const link of (linkedFamilies ?? []).filter((link) => link.is_active)) {
    const templateLinks = linkedFamiliesByTemplate.get(link.parent_template_id) ?? [];
    templateLinks.push(link);
    linkedFamiliesByTemplate.set(link.parent_template_id, templateLinks);
  }

  for (const link of activeTemplateMaterialGroupList) {
    const templateLinks = materialGroupsByTemplate.get(link.product_template_id) ?? [];
    templateLinks.push(link);
    materialGroupsByTemplate.set(link.product_template_id, templateLinks);
  }

  for (const item of materialGroupItemList.filter((entry) => entry.is_active)) {
    materialGroupItemsByLink.set(item.product_template_material_group_id, [
      ...(materialGroupItemsByLink.get(item.product_template_material_group_id) ?? []),
      item,
    ]);
  }

  for (const update of brandPriceListUpdateList) {
    priceListUpdatesByBrand.set(update.brand_id, [
      ...(priceListUpdatesByBrand.get(update.brand_id) ?? []),
      update,
    ]);
  }

  for (const [brandId, updates] of priceListUpdatesByBrand.entries()) {
    const latestUpdate = latestBrandPriceListUpdate(updates);

    if (latestUpdate) {
      latestPriceListUpdateByBrand.set(brandId, latestUpdate);
    }
  }

  for (const brand of brandList) {
    const baselineDate = brandPriceBaselineDate({
      fallbackCheckedAt: brand.last_price_list_checked_at,
      latestBrandPriceListUpdate: latestPriceListUpdateByBrand.get(brand.id),
    });

    if (baselineDate) {
      brandPriceBaselineByBrand.set(brand.id, baselineDate);
    }
  }

  // Runtime-only inheritance: never write Brand intervals into Template records.
  for (const template of templateList) {
    template.brand_price_check_interval_days = brandList.find((brand) => brand.id === template.brand_id)?.price_list_check_interval_days ?? null;
    template.scheduled_brand_price_list_update = scheduledBrandPriceListUpdate(priceListUpdatesByBrand.get(template.brand_id) ?? []);
  }

  for (const template of activeTemplateList) {
    const brandName = brandMap.get(template.brand_id) ?? null;

    if (!shouldLogPriceStatusDebug({
      brandId: template.brand_id,
      brandName,
      selectedBrandFilter,
      selectedPanelBrandId,
    })) {
      continue;
    }

    const status = priceCheckState(
      template,
      latestPriceListUpdateByBrand.get(template.brand_id),
      brandPriceBaselineByBrand.get(template.brand_id),
    );

    console.log("Price status derived", {
      brandId: template.brand_id,
      brandLatestPriceListAt: brandPriceBaselineByBrand.get(template.brand_id) ?? null,
      brandName,
      reason: status.reason,
      status: status.key,
      templateCheckedAt: template.last_price_checked_at,
      templateCheckedBy: template.last_price_checked_by,
      templateCreatedAt: template.created_at,
      templateId: template.id,
      templateName: templateSelectionName(template),
    });
  }

  for (const history of templatePriceHistoryList) {
    priceHistoryByTemplate.set(history.product_template_id, [
      ...(priceHistoryByTemplate.get(history.product_template_id) ?? []),
      history,
    ]);
  }

  for (const history of templateDetailPriceHistoryList) {
    detailPriceHistoryByTemplate.set(history.product_template_id, [
      ...(detailPriceHistoryByTemplate.get(history.product_template_id) ?? []),
      history,
    ]);
  }

  const auditActivityList = auditActivity ?? [];
  const actorIds = Array.from(new Set(
    [
      ...brandList.map((brand) => brand.last_price_list_checked_by),
      ...templateList.map((template) => template.last_price_checked_by),
      ...brandPriceListUpdateList.map((update) => update.created_by),
      ...templatePriceHistoryList.map((history) => history.changed_by),
      ...templateDetailPriceHistoryList.map((history) => history.changed_by),
      ...auditActivityList.map((entry) => entry.created_by),
    ].filter((value): value is string => Boolean(value)),
  ));
  const actorNameById = new Map<string, string>();

  if (actorIds.length) {
    const { data: actorProfiles, error: actorProfilesError } = await supabase
      .from("profiles")
      .select("id,full_name,email")
      .in("id", actorIds)
      .returns<Array<{ id: string; full_name: string | null; email: string | null }>>();

    if (actorProfilesError) {
      console.error("TEMPLATE ACTOR PROFILES ERROR", actorProfilesError.message);
    } else {
      for (const profile of actorProfiles ?? []) {
        actorNameById.set(profile.id, profileDisplayName(profile));
      }
    }
  }

  // Not awaited: the supplier status only feeds each row's status badge, so it streams in after the rows are shown.
  const priceStatusOverridesPromise = supplierPriceStatusPromise.then((statusByTemplate) => {
    const overrides: Record<string, { detail: string; label: string; tone: "ok" | "notice" | "warning" | "neutral" }> = {};
    for (const [templateId, supplierStatus] of statusByTemplate) {
      if (supplierStatus.status === "legacy_manual") continue;
      const presentation = supplierFamilyStatusPresentation(supplierStatus);
      overrides[templateId] = {
        detail: presentation.detail,
        label: presentation.label,
        tone: presentation.tone === "success" ? "ok" : presentation.tone === "info" ? "notice" : presentation.tone === "danger" ? "warning" : presentation.tone,
      };
    }
    return overrides;
  });
  priceStatusOverridesPromise.catch(() => undefined);

  function buildManagementTemplateResult(template: ProductTemplate): ProductManagementTemplateRow {
    const firstVisibleImageSlot = proposedImageSlots.find((slot) =>
      Boolean(templateImageValue(template, slot.field)),
    );
    const firstImageValue = firstVisibleImageSlot
      ? templateImageValue(template, firstVisibleImageSlot.field)
      : template.default_image_url;
    const firstImageSettings = firstVisibleImageSlot
      ? templateImageDisplaySettings(template, firstVisibleImageSlot.field)
      : template.image_settings?.default_image_url;
    const chosenImage = chosenCategoryImage(template as unknown as Parameters<typeof chosenCategoryImage>[0], selectedSubFilter);
    const legacyStatus = priceCheckState(
      template,
      latestPriceListUpdateByBrand.get(template.brand_id),
      brandPriceBaselineByBrand.get(template.brand_id),
    );
    // The supplier status (when present) replaces this once it streams in; see priceStatusOverridesPromise.
    const status = {
      label: legacyStatus.label,
      tone: legacyStatus.tone === "ok" ? "success" as const : legacyStatus.tone === "notice" ? "info" as const : legacyStatus.tone === "warning" ? "warning" as const : "neutral" as const,
      detail: legacyStatus.key === "checked" && template.last_price_checked_at
        ? `Checked ${formatShortDate(template.last_price_checked_at)} by ${actorDisplayName(actorNameById, template.last_price_checked_by)}`
        : legacyStatus.detail,
    };

    return {
      announcement: announcementByBrand.get(template.brand_id) ?? null,
      id: template.id,
      brandId: template.brand_id,
      mainCategoryId: template.main_category_id ?? "",
      priceKey: legacyStatus.key,
      subCategoryId: template.sub_category_id ?? "",
      subCategoryIds: templateSubIds(template),
      mainCategoryIds: templateMainIds(template),
      editHref: templatesHref(params, {
        template: template.id,
        editTemplate: template.id,
        addTemplate: null,
      }),
      imageSettings: chosenImage ? templateImageDisplaySettings(template, chosenImage.slot as ProductTemplateImageField) : firstImageSettings,
      imageValue: chosenImage ? chosenImage.path : firstImageValue,
      isSelected: template.id === openTemplateId,
      lifecycleStatus: templateLifecycleById.get(template.id) ?? "active",
      openHref: templatesHref(params, {
        template: template.id,
        editTemplate: null,
        addTemplate: null,
      }),
      brandName: brandMap.get(template.brand_id) ?? "Unknown brand",
      categoryText: [
        template.main_category_id ? categoryMap.get(template.main_category_id) ?? "Main category" : null,
        template.sub_category_id ? categoryMap.get(template.sub_category_id) ?? "Sub category" : null,
      ].filter(Boolean).join(" / "),
      imageCount: productLibraryImageCount(template),
      path: [
        brandMap.get(template.brand_id) ?? "Unknown brand",
        template.main_category_id
          ? categoryMap.get(template.main_category_id) ?? "Main category"
          : "No main category",
        template.sub_category_id
          ? categoryMap.get(template.sub_category_id) ?? "No sub category"
          : "No sub category",
      ].join(" / "),
      priceStatusDetail: status.detail,
      priceStatusPending: true,
      priceStatusLabel: status.label,
      priceStatusTone: status.tone === "success" ? "ok" : status.tone === "info" ? "notice" : status.tone,
      priceText: formatMoney(template.currency, template.default_unit_price),
      searchText: templateSearchText(template, brandMap, categoryMap),
      templateCodeText: template.template_code || template.item_code
        ? [template.template_code, template.item_code].filter(Boolean).join(" / ")
        : "No template or item code",
      quoteName: template.template_name,
      templateName: templateSelectionName(template),
    };
  }

  const templateIds = new Set(templateList.map((template) => template.id));
  const priceListUpdateIds = new Set(brandPriceListUpdateList.map((update) => update.id));

  for (const entry of auditActivityList) {
    if (
      entry.entity_type === "product_template" &&
      entry.entity_id &&
      templateIds.has(entry.entity_id)
    ) {
      auditHistoryByTemplate.set(entry.entity_id, [
        ...(auditHistoryByTemplate.get(entry.entity_id) ?? []),
        entry,
      ]);
    }

    if (
      (entry.entity_type === "product_template_price" || entry.entity_type === "product_template_detail_price") &&
      entry.parent_entity_type === "product_template" &&
      entry.parent_entity_id &&
      templateIds.has(entry.parent_entity_id)
    ) {
      auditHistoryByTemplate.set(entry.parent_entity_id, [
        ...(auditHistoryByTemplate.get(entry.parent_entity_id) ?? []),
        entry,
      ]);
    }

    if (
      entry.entity_type === "brand_price_list_update" &&
      entry.entity_id &&
      priceListUpdateIds.has(entry.entity_id)
    ) {
      auditHistoryByPriceListUpdate.set(entry.entity_id, [
        ...(auditHistoryByPriceListUpdate.get(entry.entity_id) ?? []),
        entry,
      ]);
    }
  }

  const normalizedSearch = searchQuery.toLowerCase();
  const templatesMatchingStructure = activeTemplateList.filter((template) => {
    const matchesSearch =
      !normalizedSearch ||
      templateSearchText(template, brandMap, categoryMap).includes(normalizedSearch);
    const matchesBrand =
      !selectedBrandFilter || template.brand_id === selectedBrandFilter;
    const matchesMain =
      !selectedMainFilter || templateHasMain(template, selectedMainFilter);
    const matchesSub =
      !selectedSubFilter || templateHasSub(template, selectedSubFilter);

    return matchesSearch && matchesBrand && matchesMain && matchesSub;
  });
  const priceCheckSummary = templatesMatchingStructure.reduce(
    (summary, template) => {
      const key = priceCheckState(
        template,
        latestPriceListUpdateByBrand.get(template.brand_id),
        brandPriceBaselineByBrand.get(template.brand_id),
      ).key;

      return {
        ...summary,
        [key]: summary[key] + 1,
        total: summary.total + 1,
      };
    },
    { current: 0, needs_check: 0, due: 0, no_price_list_date: 0, scheduled: 0, checked: 0, total: 0 } satisfies Record<PriceSummaryKey | "total", number>,
  );
  const priceStatusOptions = [
    "current",
    "needs_check",
    "due",
    "no_price_list_date",
    "scheduled",
    "checked",
  ] satisfies PriceSummaryKey[];
  const filteredTemplates = templatesMatchingStructure.filter((template) => {
    if (!priceStatusOptions.includes(selectedPriceStatusFilter as PriceSummaryKey)) return true;

    return priceCheckState(
      template,
      latestPriceListUpdateByBrand.get(template.brand_id),
      brandPriceBaselineByBrand.get(template.brand_id),
    ).key === selectedPriceStatusFilter;
  });
  const selectedTemplateBase =
    activeTemplateList.find((template) => template.id === openTemplateId) ?? null;
  const selectedTemplate = selectedTemplateBase;
  const hasGlobalSearchOrFilters = Boolean(
    searchQuery ||
    selectedBrandFilter ||
    selectedMainFilter ||
    selectedSubFilter ||
    selectedPriceStatusFilter,
  );
  const selectedBrand =
    brandList.find((brand) => brand.id === selectedPanelBrandId) ?? null;
  const selectedBrandLatestRecord = selectedBrand
    ? (priceListUpdatesByBrand.get(selectedBrand.id) ?? []).find((update) => update.status === "draft" || update.status === "active")
    : undefined;
  const selectedMainCategory =
    mainCategories.find((category) => category.id === selectedPanelMainId) ?? null;
  const selectedSubCategory =
    subCategories.find((category) => category.id === selectedPanelSubId) ?? null;
  const selectedCategory = selectedSubCategory ?? selectedMainCategory ?? null;
  const templateFormDefaultBrandId = newTemplateMcpDraft?.brandId || selectedBrandFilter || selectedBrand?.id || "";
  const templateFormDefaultMainCategoryId = selectedMainFilter || selectedMainCategory?.id || "";
  const templateFormDefaultSubCategoryId = selectedSubFilter || selectedSubCategory?.id || "";
  const selectedBrandCategories = selectedBrand
    ? mainCategories.filter((category) => category.brand_id === selectedBrand.id)
    : [];
  const selectedBrandTemplates = selectedBrand
    ? activeTemplateList.filter((template) => template.brand_id === selectedBrand.id)
    : [];
  const selectedCategoryTemplates = selectedCategory
    ? selectedBrandTemplates.filter((template) =>
        selectedSubCategory
          ? templateHasSub(template, selectedSubCategory.id)
          : templateHasMain(template, selectedCategory.id)
      )
    : [];
  const selectedCategorySubcategories = selectedMainCategory
    ? subCategories.filter((category) => category.parent_id === selectedMainCategory.id)
    : [];
  const searchMatchedActiveTemplates = activeTemplateList.filter((template) => {
    return (
      !normalizedSearch ||
      templateSearchText(template, brandMap, categoryMap).includes(normalizedSearch)
    );
  });
  const brandScopedLibraryTemplates = searchMatchedActiveTemplates.filter((template) =>
    !selectedBrandFilter || template.brand_id === selectedBrandFilter,
  );
  const libraryCategoryOptions = visibleMainCategories
    .map((category) => ({
      id: category.id,
      label: category.name,
      count: brandScopedLibraryTemplates.filter((template) => templateHasMain(template, category.id)).length,
    }))
    .filter((category) => category.count > 0);
  const librarySubCategoryOptions = visibleSubCategories
    .map((category) => ({
      id: category.id,
      label: category.name,
      count: brandScopedLibraryTemplates.filter((template) => {
        if (selectedMainFilter && !templateHasMain(template, selectedMainFilter)) {
          return false;
        }
        return templateHasSub(template, category.id);
      }).length,
    }))
    .filter((category) => category.count > 0);
  const libraryBrandOptions = brandList
    .map((brand) => ({
      id: brand.id,
      label: brand.name,
      count: searchMatchedActiveTemplates.filter((template) => template.brand_id === brand.id).length,
    }))
    .filter((brand) => brand.count > 0);
  const libraryResultTemplates = templatesMatchingStructure;
  // Every active template: the browser filters this list instantly (see ProductManagementFilterProvider).
  const allManagementRows = activeTemplateList.map(buildManagementTemplateResult);
  const localBrandResults = selectedBrandTemplates.map(buildManagementTemplateResult);
  const localCategoryResults = selectedCategoryTemplates.map(buildManagementTemplateResult);

  if (!isManagementView) {
    const libraryBody = (
        <div className="px-5 py-6 sm:px-8">
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <Link
                href="/products"
                className="text-sm font-semibold text-emerald-900 transition hover:text-emerald-800"
              >
                Back to products
              </Link>
              {message ? (
                <p className={`rounded-md border px-3 py-2 text-sm ${
                  messageTone(message) === "error"
                    ? "border-red-200 bg-red-50 text-red-900"
                    : "border-emerald-200 bg-emerald-50 text-emerald-950"
                }`}>
                  {message}
                </p>
              ) : null}
            </div>

            <CategoryHeroBanner
              alt={categoryHeroName}
              path={categoryHero?.path ?? null}
            />

            <ProductLibraryBrowseControls
              key={`${selectedBrandFilter}:${selectedMainFilter}:${selectedSubFilter}:${searchQuery}`}
              brandOptions={libraryBrandOptions}
              categoryOptions={libraryCategoryOptions}
              subCategoryOptions={librarySubCategoryOptions}
              selectedBrandId={selectedBrandFilter}
              selectedCategoryId={selectedMainFilter}
              selectedSubCategoryId={selectedSubFilter}
              searchQuery={searchQuery}
              resultCount={libraryResultTemplates.length}
            />

            {selectedTemplate ? (
              <section className="mt-6 rounded-xl border border-zinc-200 bg-white shadow-sm">
                <div className="flex flex-col gap-5 p-5 lg:flex-row">
                  <div className="flex h-64 w-full items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 lg:w-72">
                    <ProductLibraryPreviewImage
                      alt={selectedTemplate.template_name}
                      className="flex h-full w-full items-center justify-center"
                      path={productLibraryPrimaryImage(selectedTemplate)}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Product Details</p>
                        <h2 className="mt-1 text-2xl font-semibold text-zinc-950">{templateSelectionName(selectedTemplate)}</h2>
                        {selectedTemplate.internal_selection_name ? (
                          <p className="mt-1 text-sm font-medium text-zinc-500">
                            Quote name: {selectedTemplate.template_name}
                          </p>
                        ) : null}
                        <p className="mt-2 text-sm text-zinc-500">
                          {brandMap.get(selectedTemplate.brand_id) ?? "Unknown brand"}
                          {selectedTemplate.main_category_id ? ` / ${categoryMap.get(selectedTemplate.main_category_id) ?? "Main category"}` : ""}
                          {selectedTemplate.sub_category_id ? ` / ${categoryMap.get(selectedTemplate.sub_category_id) ?? "Sub category"}` : ""}
                        </p>
                      </div>
                      <TemplateLifecycleBadge status={templateLifecycleById.get(selectedTemplate.id) ?? "active"} />
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Template Code</p>
                        <p className="mt-1 text-sm text-zinc-900">{selectedTemplate.template_code ?? "Not set"}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Item Code</p>
                        <p className="mt-1 text-sm text-zinc-900">{selectedTemplate.item_code ?? "Not set"}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Origin</p>
                        <p className="mt-1 text-sm text-zinc-900">{selectedTemplate.origin ?? "Not set"}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Images</p>
                        <p className="mt-1 text-sm text-zinc-900">{productLibraryImageCount(selectedTemplate)} available</p>
                      </div>
                    </div>
                    <div className="mt-4 grid gap-4 xl:grid-cols-2">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Description</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-zinc-700">
                          {selectedTemplate.description ?? "No description available."}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Specification</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-zinc-700">
                          {selectedTemplate.default_specification ?? "No specification available."}
                        </p>
                      </div>
                    </div>
                    <div className="mt-5 flex flex-wrap gap-2">
                      <Link
                        href={templatesHref(params, {
                          template: null,
                          editTemplate: null,
                        })}
                        className="inline-flex h-10 items-center rounded-md border border-zinc-200 px-4 text-sm font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
                      >
                        Back to results
                      </Link>
                      <Link
                        href={templatesHref(params, {
                          manage: "1",
                          template: selectedTemplate.id,
                          editTemplate: null,
                          addTemplate: null,
                        })}
                        className="inline-flex h-10 items-center rounded-md border border-zinc-200 px-4 text-sm font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
                      >
                        Open Full Detail
                      </Link>
                      <Link
                        href={templatesHref(params, {
                          manage: "1",
                          template: selectedTemplate.id,
                          editTemplate: selectedTemplate.id,
                          addTemplate: null,
                        })}
                        className="inline-flex h-10 items-center rounded-md border border-zinc-200 px-4 text-sm font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
                      >
                        Edit Template
                      </Link>
                      {supplierCodeBrandIds.has(selectedTemplate.brand_id) ? (
                        <div className="[&>button]:mt-0 [&>button]:h-10 [&>button]:px-4">
                          <SupplierPriceLinesAction templateId={selectedTemplate.id} templateName={templateSelectionName(selectedTemplate)} />
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </section>
            ) : null}

            {libraryResultTemplates.length ? (
              <section className="@container mt-6">
                <div className={productCardGridClass}>
                  {libraryResultTemplates.map((template) => {
                    const categoryNames = [template.main_category_id ? categoryMap.get(template.main_category_id) : null, template.sub_category_id ? categoryMap.get(template.sub_category_id) : null];

                    return (
                      <ProductCompactCard
                        key={template.id}
                        announcement={announcementByBrand.get(template.brand_id) ?? null}
                        badge={<TemplateLifecycleBadge status={templateLifecycleById.get(template.id) ?? "active"} />}
                        codeLine={templateCodeLine(template.template_code, template.item_code)}
                        descriptionLine={oneLineText(template.description, template.default_specification)}
                        editHref={templatesHref(params, {
                          manage: "1",
                          template: template.id,
                          editTemplate: template.id,
                          addTemplate: null,
                        })}
                        imageCount={productLibraryImageCount(template)}
                        media={
                          <ProductLibraryPreviewImage
                            alt={template.template_name}
                            className="flex h-full w-full items-center justify-center"
                            path={libraryCardImagePath(template)}
                          />
                        }
                        metaLine={brandAndCategoryLine(brandMap.get(template.brand_id) ?? "Unknown brand", categoryNames)}
                        openHref={templatesHref(params, {
                          template: template.id,
                          editTemplate: null,
                          addTemplate: null,
                        })}
                        quoteName={template.internal_selection_name ? template.template_name : null}
                        selected={selectedTemplate?.id === template.id}
                        title={templateSelectionName(template)}
                      />
                    );
                  })}
                </div>
              </section>
            ) : (
              <section className="mt-6 rounded-xl border border-dashed border-zinc-200 bg-white p-10 text-center shadow-sm">
                <h2 className="text-lg font-semibold text-zinc-950">No products found.</h2>
                <p className="mt-2 text-sm text-zinc-500">
                  Try another product name, item code, brand, category, or model.
                </p>
                <Link
                  href="/products/templates"
                  className="mt-4 inline-flex h-10 items-center rounded-md border border-zinc-200 px-4 text-sm font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
                >
                  Clear filters
                </Link>
              </section>
            )}
        </div>
    );

    if (bodyOnly) return libraryBody;

    return (
      <ErpAppShell
        title={isPriceUpdatesView ? "Price Updates" : "Product Library"}
        description={
          isPriceUpdatesView
            ? "Review products due for source price checks and price-list follow-up."
            : "Browse reusable product templates by brand, category, or search."
        }
        role={profile?.role ?? null}
        userDisplayName={displayName}
        userEmail={user.email}
        userAvatarUrl={profile?.avatar_url ?? null}
        userRole={profile?.role ?? null}
      >
        {libraryBody}
      </ErpAppShell>
    );
  }

  const toolsBrand = selectedBrandFilter ? brandList.find((brand) => brand.id === selectedBrandFilter) ?? null : null;
  const toolsBrandTemplates = toolsBrand ? activeTemplateList.filter((template) => template.brand_id === toolsBrand.id) : [];
  const toolsBrandLatestRecord = toolsBrand
    ? (priceListUpdatesByBrand.get(toolsBrand.id) ?? []).find((update) => update.status === "draft" || update.status === "active")
    : undefined;

  const pageBody = (
    <ProductManagementFilterProvider
      initialFilters={{
        brand: selectedBrandFilter,
        main: selectedMainFilter,
        priceStatus: selectedPriceStatusFilter,
        q: searchQuery,
        sub: selectedSubFilter,
      }}
      mainCategories={mainCategories.map((category) => ({ brandId: category.brand_id, id: category.id, name: category.name, parentId: "" }))}
      rows={allManagementRows}
      subCategories={subCategories.map((category) => ({ brandId: category.brand_id, id: category.id, name: category.name, parentId: category.parent_id ?? "" }))}
    >
      <div className="px-5 py-6 sm:px-8">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {isManagementView ? <div /> : (
              <Link
                href="/products"
                className="text-sm font-semibold text-emerald-900 transition hover:text-emerald-800"
              >
                Back to products
              </Link>
            )}
            {message ? (
              <p className={`rounded-md border px-3 py-2 text-sm ${
                messageTone(message) === "error"
                  ? "border-red-200 bg-red-50 text-red-900"
                  : "border-emerald-200 bg-emerald-50 text-emerald-950"
              }`}>
                {message}
              </p>
            ) : null}
          </div>

          <section>
            <div className="flex flex-col gap-3">
              <ProductManagementFilterBar
                addBrandHref={manageBrandsHref}
                addTemplateHref={templatesHref(params, { addTemplate: "1" })}
                brandOptions={brandList}
                markVisibleAction={markVisibleProductTemplatesPriceChecked}
              />

              {showAddTemplate ? (
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                  <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <h2 className="font-semibold text-zinc-950">
                        Add product template
                      </h2>
                      <p className="mt-1 text-sm text-zinc-500">
                        Create the template, then open it to manage pricing,
                        images, and linked product families.
                      </p>
                    </div>
                    <Link
                      href={templatesHref(params, { addTemplate: null })}
                      className="inline-flex h-10 items-center justify-center rounded-md border border-zinc-200 px-4 text-sm font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-white"
                    >
                      Cancel
                    </Link>
                  </div>
                  <ProductTemplateForm
                    brands={brandList}
                    categories={categoryList}
                    compactAccordionMode
                    defaultBrandId={templateFormDefaultBrandId}
                    defaultMainCategoryId={templateFormDefaultMainCategoryId}
                    defaultSubCategoryId={templateFormDefaultSubCategoryId}
                    importDraft={quoteImportMode === "new" ? quoteImportDraft : null}
                    importMode={quoteImportMode === "new" ? "new" : ""}
                    initialMessage={message}
                    mcpDraft={newTemplateMcpDraft}
                    returnTo={returnTo || templatesHref(params, { addTemplate: "1" })}
                  />
                </div>
              ) : null}
            </div>
          </section>

          <section className="mt-6 space-y-6">
            <div className="space-y-5">
              {!selectedTemplate ? (
              <>
              {toolsBrand ? (
                <section className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <h2 className="font-semibold text-zinc-950">{toolsBrand.name}</h2>
                      <p className="mt-1 text-sm text-zinc-500">
                        {toolsBrandTemplates.length} {toolsBrandTemplates.length === 1 ? "template" : "templates"}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <form action={markBrandPriceListCheckedAction}>
                        <input type="hidden" name="brand_id" value={toolsBrand.id} />
                        <PendingSubmitButton
                          className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
                          pendingLabel="Applying..."
                        >
                          Check brand prices
                        </PendingSubmitButton>
                      </form>
                      {toolsBrandTemplates.length ? (
                        <form action={markBrandTemplatesPriceChecked}>
                          <input type="hidden" name="brand_id" value={toolsBrand.id} />
                          <ConfirmSubmitButton
                            message={`Mark all active templates under ${toolsBrand.name} as price checked now?`}
                            className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
                            pendingLabel="Marking checked..."
                          >
                            Mark templates checked
                          </ConfirmSubmitButton>
                        </form>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_auto]">
                    <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm text-zinc-600">
                      <p>
                        Template status basis:{" "}
                        <span className="font-semibold text-zinc-950">
                          {brandPriceBaselineByBrand.get(toolsBrand.id) ? "Price list date recorded" : "No price list date"}
                        </span>
                      </p>
                      <p className="mt-1">
                        Latest price list: {brandPriceBaselineByBrand.get(toolsBrand.id)
                          ? formatShortDate(brandPriceBaselineByBrand.get(toolsBrand.id) ?? null)
                          : "No update recorded"}
                      </p>
                      {(latestPriceListUpdateByBrand.get(toolsBrand.id) ?? null)?.title ? (
                        <p className="mt-1">
                          Latest update record: {(latestPriceListUpdateByBrand.get(toolsBrand.id) ?? null)?.title}
                        </p>
                      ) : null}
                    </div>
                    <details className="rounded-lg border border-zinc-200 bg-white p-3">
                      <summary className="cursor-pointer text-xs font-semibold text-zinc-700">
                        Price list updates
                      </summary>
                      <div className="mt-3 space-y-3 text-xs leading-5 text-zinc-600">
                        {canManageBrandPriceLists ? <details data-state-key={`template-library-price-updates-add-${toolsBrand.id}`}>
                          <summary className="cursor-pointer rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 transition hover:border-zinc-400 hover:bg-zinc-50">
                            Add update
                          </summary>
                          <div className="mt-2 rounded-md border border-zinc-200 bg-zinc-50 p-3">
                            <BrandPriceListUpdateForm brandId={toolsBrand.id} />
                          </div>
                        </details> : null}
                        {canManageBrandPriceLists && toolsBrandLatestRecord ? (
                          <>
                            <details data-state-key={`template-library-price-updates-edit-${toolsBrand.id}`}>
                              <summary className="cursor-pointer rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 transition hover:border-zinc-400 hover:bg-zinc-50">
                                Edit latest
                              </summary>
                              <div className="mt-2 rounded-md border border-zinc-200 bg-zinc-50 p-3">
                                <BrandPriceListUpdateForm
                                  brandId={toolsBrand.id}
                                  update={toolsBrandLatestRecord}
                                />
                              </div>
                            </details>
                            {toolsBrandLatestRecord.status !== "archived" ? (
                              <form action={archiveBrandPriceListUpdate}>
                                <input type="hidden" name="id" value={toolsBrandLatestRecord.id} />
                                <ConfirmSubmitButton
                                  message="Archive this price list update?"
                                  className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 transition hover:border-zinc-400 hover:bg-zinc-50"
                                >
                                  Archive latest
                                </ConfirmSubmitButton>
                              </form>
                            ) : null}
                          </>
                        ) : (
                          <p>{toolsBrandLatestRecord ? "Price list records available; management requires a Brand price reviewer." : "No active or draft price list updates recorded yet."}</p>
                        )}
                      </div>
                    </details>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <details className="rounded-md border border-zinc-200 bg-white p-2">
                      <summary className="cursor-pointer text-xs font-semibold text-zinc-700">+ Main Category</summary>
                      <div className="mt-2 rounded-md border border-zinc-200 bg-zinc-50 p-3">
                        <QuickCategoryForm brandId={toolsBrand.id} />
                      </div>
                    </details>
                    {selectedMainFilter && categoryList.some((category) => category.id === selectedMainFilter && category.brand_id === toolsBrand.id) ? (
                      <details className="rounded-md border border-zinc-200 bg-white p-2">
                        <summary className="cursor-pointer text-xs font-semibold text-zinc-700">+ Sub Category</summary>
                        <div className="mt-2 rounded-md border border-zinc-200 bg-zinc-50 p-3">
                          <QuickCategoryForm brandId={toolsBrand.id} parentId={selectedMainFilter} />
                        </div>
                      </details>
                    ) : null}
                  </div>
                </section>
              ) : null}

              <ProductManagementTemplateResults
                emptyActions={
                  toolsBrand ? (
                    <Link
                      href={templatesHref(params, { addTemplate: "1" })}
                      className="inline-flex h-10 items-center justify-center rounded-lg bg-emerald-900 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800"
                    >
                      + Add Product Template
                    </Link>
                  ) : undefined
                }
                emptyDescription="Try another name, code, brand, category, or price status."
                emptyTitle="No products found"
                returnTo={managementListHref}
                priceStatusOverridesPromise={priceStatusOverridesPromise}
              />
              </>
              ) : null}

            {(selectedTemplate ? [selectedTemplate] : []).map((template) => {
              const templateComponents = componentsByTemplate.get(template.id) ?? [];
              const templatePriceHistoryRows = priceHistoryByTemplate.get(template.id) ?? [];
              const templateDetailPriceHistoryRows = detailPriceHistoryByTemplate.get(template.id) ?? [];
              const templateAuditRows = auditHistoryByTemplate.get(template.id) ?? [];
              const templateBrandPriceListUpdates = priceListUpdatesByBrand.get(template.brand_id) ?? [];
              const templateBaseReturnTo = templatesHref(params, { template: template.id });
              const templateLibraryReturnTo = templatesHref(params, {
                template: null,
                editTemplate: null,
                addTemplate: null,
              });
              const templatePriceUpdatesReturnTo = withHash(templateBaseReturnTo, `template-${template.id}-price-updates`);
              const templateMaterialsReturnTo = withHash(templateBaseReturnTo, `template-${template.id}-materials`);
              const templateEditHref = withHash(
                templatesHref(params, {
                  template: template.id,
                  editTemplate: template.id,
                  addTemplate: null,
                }),
                `template-${template.id}`,
              );
              const visibleImageSlots = proposedImageSlots.flatMap((slot) => {
                const value = templateImageValue(template, slot.field);
                const settings = templateImageDisplaySettings(template, slot.field);

                return value
                  ? [{ ...slot, settings, value }]
                  : [];
              });
              const priceListUpdateById = new Map(templateBrandPriceListUpdates.map((update) => [update.id, update]));
              const groups = new Map<string, ProductComponent[]>();
              const hasWorkstationSizePricing = Boolean(
                flattenWorkstationPricingRows<DeskingSizePricingRow>(template.desking_size_pricing ?? [], { activeGroupsOnly: true })
                  .some((row) => row.is_active !== false),
              );
              const activeTemplateComponents = templateComponents.filter(
                (component) =>
                  component.is_active &&
                  !(
                    hasWorkstationSizePricing &&
                    ["size_variant", "cluster_preset"].includes(component.option_type)
                  ),
              );

              for (const component of activeTemplateComponents) {
                const groupKey = `${component.option_type}:${component.component_group}`;
                const group = groups.get(groupKey) ?? [];
                group.push(component);
                groups.set(groupKey, group);
              }

              return (
                <article
                  key={template.id}
                  id={`template-${template.id}`}
                  data-preserve-anchor={`template-${template.id}`}
                  className="rounded-lg border border-zinc-200 bg-white shadow-sm"
                >
                  <div className="border-b border-zinc-200 p-5">
                    <div className="flex flex-col gap-4 border-b border-zinc-200 pb-5">
                    <div className="flex flex-wrap items-center gap-3">
                      <Link
                        href={isManagementView ? managementBackHref : "/products/templates"}
                        className="inline-flex h-10 items-center rounded-md border border-zinc-200 px-4 text-sm font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
                      >
                        {isManagementView ? "Back to Product Management" : "Back to Product Library"}
                      </Link>
                      <Link
                        href={templateLibraryReturnTo}
                        className="inline-flex h-10 items-center rounded-md border border-zinc-200 px-4 text-sm font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
                        >
                          Back to category
                        </Link>
                      </div>
                      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-500">
                            <Link href={templateLibraryReturnTo} className="transition hover:text-zinc-700">
                              {isManagementView ? "Product Management" : "Product Library"}
                            </Link>
                            <span>/</span>
                            <Link
                              href={templatesHref(params, {
                                brand: template.brand_id,
                                main: null,
                                sub: null,
                                template: null,
                                editTemplate: null,
                                addTemplate: null,
                              })}
                              className="transition hover:text-zinc-700"
                            >
                              {brandMap.get(template.brand_id) ?? "Unknown brand"}
                            </Link>
                            {template.main_category_id ? (
                              <>
                                <span>/</span>
                                <Link
                                  href={templatesHref(params, {
                                    brand: template.brand_id,
                                    main: template.main_category_id,
                                    sub: null,
                                    template: null,
                                    editTemplate: null,
                                    addTemplate: null,
                                  })}
                                  className="transition hover:text-zinc-700"
                                >
                                  {categoryMap.get(template.main_category_id) ?? "Main category"}
                                </Link>
                              </>
                            ) : null}
                            {template.sub_category_id ? (
                              <>
                                <span>/</span>
                                <Link
                                  href={templatesHref(params, {
                                    brand: template.brand_id,
                                    main: template.main_category_id,
                                    sub: template.sub_category_id,
                                    template: null,
                                    editTemplate: null,
                                    addTemplate: null,
                                  })}
                                  className="transition hover:text-zinc-700"
                                >
                                  {categoryMap.get(template.sub_category_id) ?? "Sub category"}
                                </Link>
                              </>
                            ) : null}
                            <span>/</span>
                            <span className="font-semibold text-zinc-950">{templateSelectionName(template)}</span>
                          </div>
                          <div className="mt-3 flex flex-wrap items-start gap-3">
                            <h2 className="text-2xl font-semibold text-zinc-950">
                              {templateSelectionName(template)}
                            </h2>
                            <TemplateLifecycleBadge status={templateLifecycleById.get(template.id) ?? "active"} />
                          </div>
                          {template.internal_selection_name ? (
                            <p className="mt-2 text-sm font-medium text-zinc-500">
                              Quote name: {template.template_name}
                            </p>
                          ) : null}
                          <p className="mt-2 text-sm text-zinc-500">
                            {brandMap.get(template.brand_id) ?? "Unknown brand"}
                            {template.main_category_id
                              ? ` / ${categoryMap.get(template.main_category_id) ?? "Main category"}`
                              : ""}
                            {template.sub_category_id
                              ? ` / ${categoryMap.get(template.sub_category_id) ?? "Sub category"}`
                              : ""}
                          </p>
                          <p className="mt-2 text-sm text-zinc-500">
                            {template.item_code ? `${template.item_code} / ` : ""}
                            {template.description ?? "No description yet."}
                          </p>
                        </div>
                        <TemplateDetailHeaderActions
                          editHref={templateEditHref}
                          template={template}
                        />
                      </div>
                    </div>

                    <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
                      <div className="min-w-0 space-y-5">
                        <section>
                          <TemplateDetailImageGallery
                            templateId={template.id}
                            visibleSlots={visibleImageSlots}
                          />
                        </section>
                      </div>
                      <aside className="w-full rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm">
                        <p className="text-xs font-semibold uppercase text-zinc-500">
                          Default U.Price
                        </p>
                        <p className="mt-1 text-lg font-semibold text-zinc-950">
                          {formatMoney(template.currency, template.default_unit_price)}
                        </p>
                        <PriceCheckStatus
                          actorNameById={actorNameById}
                          brandPriceBaselineAt={brandPriceBaselineByBrand.get(template.brand_id)}
                          latestBrandUpdate={latestPriceListUpdateByBrand.get(template.brand_id)}
                          template={template}
                        />
                        <form action={markTemplatePriceChecked} className="mt-3">
                          <input type="hidden" name="id" value={template.id} />
                          <input type="hidden" name="price_check_note" value="" />
                          <input type="hidden" name="return_to" value={withHash(templateBaseReturnTo, `template-${template.id}`)} />
                          <PendingSubmitButton
                            className="rounded-md border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 transition hover:border-emerald-700"
                            pendingLabel="Marking checked..."
                          >
                            Mark checked now
                          </PendingSubmitButton>
                        </form>
                        <details
                          className="mt-3"
                          id={`template-${template.id}-source-price`}
                          data-state-key={`template-source-price-${template.id}`}
                        >
                          <summary className="cursor-pointer text-xs font-semibold text-emerald-900">
                            Update source price
                          </summary>
                          <div className="mt-2 rounded-md border border-zinc-200 bg-zinc-50 p-3">
                            <ProductTemplatePriceUpdateForm
                              priceListUpdates={templateBrandPriceListUpdates}
                              returnTo={withHash(templateBaseReturnTo, `template-${template.id}-source-price`)}
                              template={template}
                            />
                          </div>
                        </details>
                        {templatePriceHistoryRows.length ? (
                          <div className="mt-4 border-t border-zinc-200 pt-3">
                            <p className="text-xs font-semibold uppercase text-zinc-500">Recent price history</p>
                            <div className="mt-2 grid gap-1.5">
                              {templatePriceHistoryRows.slice(0, 3).map((history) => {
                                const priceListUpdate = history.brand_price_list_update_id
                                  ? priceListUpdateById.get(history.brand_price_list_update_id)
                                  : null;
                                const amounts = formatPriceHistoryAmounts(history.old_default_unit_price, history.new_default_unit_price,
                                  (price) => formatMoney(history.currency ?? template.currency, price));

                                return (
                                  <p key={history.id} className="text-xs leading-5 text-zinc-500">
                                    {formatShortDate(history.changed_at)} - {actorDisplayName(actorNameById, history.changed_by)} updated source price {amounts.old} {"->"} {amounts.new}
                                    {priceListUpdate ? ` - ${priceListUpdate.title}` : ""}
                                  </p>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                        {templateAuditRows.length ? (
                          <div className="mt-4 border-t border-zinc-200 pt-3">
                            <p className="text-xs font-semibold uppercase text-zinc-500">Recent activity</p>
                            <div className="mt-2 grid gap-1.5">
                              {templateAuditRows.slice(0, 4).map((entry) => (
                                <p key={entry.id} className="text-xs leading-5 text-zinc-500">
                                  {formatShortDate(entry.created_at)} - {actorDisplayName(actorNameById, entry.created_by, entry.metadata)} - {entry.title}
                                </p>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </aside>
                    </div>

                    <details
                      className="mt-5"
                      data-state-key={`template-edit-${template.id}`}
                      open={editTemplateId === template.id}
                    >
                      <summary className="inline-flex cursor-pointer rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">
                        Edit template details
                      </summary>
                      <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                        <ProductTemplateForm
                          brands={brandList}
                          categories={categoryList}
                          compactAccordionMode
                          defaultBrandId={templateFormDefaultBrandId}
                          defaultMainCategoryId={templateFormDefaultMainCategoryId}
                          defaultSubCategoryId={templateFormDefaultSubCategoryId}
                          existingImportDraft={quoteImportMode === "existing" ? quoteImportDraft as ClientQuotationRowImportDraft | null : null}
                          key={template.pricing_version}
                          mcpDraft={editTemplateId === template.id && (mcpDraft?.kind === "template_price_update" || mcpDraft?.kind === "template_update") && mcpDraft.targetId === template.id ? mcpDraft : null}
                          importDraft={quoteImportMode === "existing" ? quoteImportDraft : null}
                          importMode={quoteImportMode === "existing" ? "existing" : ""}
                          returnTo={returnTo || withHash(
                            templatesHref(params, {
                              template: template.id,
                              editTemplate: template.id,
                              addTemplate: null,
                            }),
                            `template-${template.id}`,
                          )}
                          template={template}
                        />
                      </div>
                    </details>
                  </div>

                  {(activeTemplateComponents.length ||
                    flattenWorkstationPricingRows(template.desking_size_pricing ?? []).length ||
                    flattenBaseModelPricingRows(template.variant_pricing ?? []).length ||
                    template.category_pricing?.length ||
                    template.accessory_pricing?.length ||
                    templateDetailPriceHistoryRows.length) ? (
                    <div className="border-t border-zinc-200 p-5">
                      <details
                        id={`template-${template.id}-price-updates`}
                        data-state-key={`template-detail-prices-${template.id}`}
                      >
                        <summary className="cursor-pointer list-none rounded-lg border border-zinc-200 bg-zinc-50 p-4 transition hover:border-emerald-900">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                            <div>
                              <h3 className="text-sm font-semibold uppercase text-zinc-500">
                                Manual Price Changes
                              </h3>
                              <p className="mt-1 text-sm leading-6 text-zinc-500">
                                Change one price by hand, with a note and price history. Use this when there is no supplier price list. Future quotations use the new price. Old quotations do not change.
                              </p>
                            </div>
                            <span className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700">
                              Show Price Rows
                            </span>
                          </div>
                        </summary>
                        <div className="mt-4 space-y-5">
                          {activeTemplateComponents.length ? (
                            <section>
                              <h4 className="text-xs font-bold uppercase text-zinc-500">Components / Options</h4>
                              <div className="mt-2 grid gap-3">
                                {activeTemplateComponents.map((component) => (
                                  <DetailPriceRow
                                    key={component.id}
                                    form={
                                      <DetailPriceUpdateForm
                                        currency={component.currency}
                                        label={component.component_name}
                                        priceField="unit_price"
                                        priceListUpdates={templateBrandPriceListUpdates}
                                        productTemplateId={template.id}
                                        pricingVersion={template.pricing_version}
                                        returnTo={templatePriceUpdatesReturnTo}
                                        sourceRecordId={component.id}
                                        sourceTable="product_components"
                                        value={component.unit_price}
                                      />
                                    }
                                  >
                                    <p className="font-semibold text-zinc-950">{component.component_name}</p>
                                    <p className="mt-1 text-xs">
                                      {component.component_group} / {optionTypeLabels.get(component.option_type) ?? "Other"} / {formatMoney(component.currency, component.unit_price)}
                                    </p>
                                  </DetailPriceRow>
                                ))}
                              </div>
                            </section>
                          ) : null}

                          {flattenWorkstationPricingRows(template.desking_size_pricing ?? []).length ? (
                            <section>
                              <h4 className="text-xs font-bold uppercase text-zinc-500">Workstation Size / Base Price</h4>
                              <div className="mt-2 grid gap-3">
                                {flattenWorkstationPricingRows<DeskingSizePricingRow>(template.desking_size_pricing ?? [])
                                  .filter((row) => row.is_active !== false).map((row, index) => (
                                  <DetailPriceRow
                                    key={row.id ?? `desking-${index}`}
                                    form={
                                      <div className="grid gap-2">
                                        <DetailPriceUpdateForm
                                          currency={row.currency}
                                          label="Default price"
                                          priceField="default_price"
                                          priceListUpdates={templateBrandPriceListUpdates}
                                          productTemplateId={template.id}
                                          pricingVersion={template.pricing_version}
                                          returnTo={templatePriceUpdatesReturnTo}
                                          sourceRecordId={row.id}
                                          sourceTable="product_templates.desking_size_pricing"
                                          value={Number(row.default_price ?? 0)}
                                        />
                                        <DetailPriceUpdateForm
                                          currency={row.currency}
                                          label="Additional price"
                                          priceField="additional_price"
                                          priceListUpdates={templateBrandPriceListUpdates}
                                          productTemplateId={template.id}
                                          pricingVersion={template.pricing_version}
                                          returnTo={templatePriceUpdatesReturnTo}
                                          sourceRecordId={row.id}
                                          sourceTable="product_templates.desking_size_pricing"
                                          value={Number(row.additional_price ?? 0)}
                                        />
                                      </div>
                                    }
                                  >
                                    <p className="font-semibold text-zinc-950">{row.label || `${row.length ?? ""} x ${row.depth ?? ""} x ${row.height ?? ""}`}</p>
                                    <p className="mt-1 text-xs">
                                      Default {formatMoney(row.currency, Number(row.default_price ?? 0))} / Additional {formatMoney(row.currency, Number(row.additional_price ?? 0))}
                                    </p>
                                  </DetailPriceRow>
                                ))}
                              </div>
                            </section>
                          ) : null}

                          {flattenBaseModelPricingRows(template.variant_pricing ?? []).length ? (
                            <section>
                              <h4 className="text-xs font-bold uppercase text-zinc-500">Base Size / Main Price</h4>
                              <div className="mt-2 grid gap-3">
                                {flattenBaseModelPricingRows<VariantPricingRow>(template.variant_pricing ?? [])
                                  .filter((row) => row.is_active !== false).map((row, index) => (
                                  <DetailPriceRow
                                    key={row.id ?? `variant-${index}`}
                                    form={
                                      <DetailPriceUpdateForm
                                        currency={row.currency}
                                        label={row.display_name || row.variant_name || "Variant price"}
                                        priceField="price"
                                        priceListUpdates={templateBrandPriceListUpdates}
                                        productTemplateId={template.id}
                                        pricingVersion={template.pricing_version}
                                        returnTo={templatePriceUpdatesReturnTo}
                                        sourceRecordId={row.id}
                                        sourceTable="product_templates.variant_pricing"
                                        value={Number(row.price ?? 0)}
                                      />
                                    }
                                  >
                                    <p className="font-semibold text-zinc-950">{row.display_name || row.variant_name || "Variant"}</p>
                                    {row.variant_name && row.display_name && row.variant_name !== row.display_name ? (
                                      <p className="mt-1 text-[11px] uppercase tracking-wide text-zinc-500">Ref: {row.variant_name}</p>
                                    ) : null}
                                    {row.supplier_price_list_code ? (
                                      <p className="mt-1 text-[11px] text-zinc-500">Supplier code: {row.supplier_price_list_code}</p>
                                    ) : null}
                                    <p className="mt-1 text-xs">
                                      {row.dimension || "No dimension"} / {formatMoney(row.currency, Number(row.price ?? 0))}
                                    </p>
                                  </DetailPriceRow>
                                ))}
                              </div>
                            </section>
                          ) : null}

                          {template.category_pricing?.length ? (
                            <section>
                              <h4 className="text-xs font-bold uppercase text-zinc-500">Fabric / Leather / Finish Category Pricing</h4>
                              <div className="mt-2 grid gap-3">
                                {template.category_pricing
                                  .filter((row) => row.is_active !== false)
                                  .map((row, index) => (
                                    <DetailPriceRow
                                      key={row.id ?? `category-${index}`}
                                      form={
                                        <div className="grid gap-2">
                                          {categoryPricingColumns(template.category_pricing).map((category) => (
                                            <DetailPriceUpdateForm
                                              key={category}
                                              currency={row.currency}
                                              label={category}
                                              priceField={`prices.${category}`}
                                              priceListUpdates={templateBrandPriceListUpdates}
                                              productTemplateId={template.id}
                                              pricingVersion={template.pricing_version}
                                              returnTo={templatePriceUpdatesReturnTo}
                                              sourceRecordId={row.id}
                                              sourceTable="product_templates.category_pricing"
                                              value={Number(row.prices?.[category] ?? 0)}
                                            />
                                          ))}
                                        </div>
                                      }
                                    >
                                      <p className="font-semibold text-zinc-950">{row.display_name || row.variant_name || "Category row"}</p>
                                      {row.variant_name && row.display_name && row.variant_name !== row.display_name ? (
                                        <p className="mt-1 text-[11px] uppercase tracking-wide text-zinc-500">Ref: {row.variant_name}</p>
                                      ) : null}
                                      {row.supplier_price_list_code ? (
                                        <p className="mt-1 text-[11px] text-zinc-500">Supplier code: {row.supplier_price_list_code}</p>
                                      ) : null}
                                      <p className="mt-1 text-xs">{row.dimension || "No dimension"}</p>
                                    </DetailPriceRow>
                                  ))}
                              </div>
                            </section>
                          ) : null}

                          {template.accessory_pricing?.length ? (
                            <section>
                              <h4 className="text-xs font-bold uppercase text-zinc-500">Accessories / Optional Items</h4>
                              <div className="mt-2 grid gap-3">
                                {template.accessory_pricing
                                  .filter((group) => group.is_active !== false)
                                  .flatMap((group, groupIndex) =>
                                    (group.items ?? []).filter((item) => item.is_active !== false).map((item, itemIndex) => (
                                      <DetailPriceRow
                                        key={item.id ?? `accessory-${groupIndex}-${itemIndex}`}
                                        form={
                                          <DetailPriceUpdateForm
                                            currency={item.currency}
                                            label={item.item_name || "Add-on"}
                                            priceField="price"
                                            priceListUpdates={templateBrandPriceListUpdates}
                                            productTemplateId={template.id}
                                            pricingVersion={template.pricing_version}
                                            returnTo={templatePriceUpdatesReturnTo}
                                            sourceRecordId={item.id}
                                            sourceTable="product_templates.accessory_pricing"
                                            value={Number(item.price ?? 0)}
                                          />
                                        }
                                      >
                                        <p className="font-semibold text-zinc-950">{item.item_name || "Add-on"}</p>
                                        <p className="mt-1 text-xs">
                                          {group.group_name || "Accessories"} / {formatMoney(item.currency, Number(item.price ?? 0))}
                                        </p>
                                      </DetailPriceRow>
                                    )),
                                  )}
                              </div>
                            </section>
                          ) : null}

                          {templateDetailPriceHistoryRows.length ? (
                            <section className="border-t border-zinc-200 pt-4">
                              <h4 className="text-xs font-bold uppercase text-zinc-500">Recent Detail Price History</h4>
                              <div className="mt-2 grid gap-1.5">
                                {templateDetailPriceHistoryRows.slice(0, 5).map((history) => {
                                  const priceListUpdate = history.brand_price_list_update_id
                                    ? priceListUpdateById.get(history.brand_price_list_update_id)
                                    : null;
                                  const sourceLabel = history.source_table.replace("product_templates.", "").replaceAll("_", " ");
                                  const amounts = formatPriceHistoryAmounts(history.old_price, history.new_price,
                                    (price) => formatMoney(history.currency ?? template.currency, price));

                                  return (
                                    <p key={history.id} title={history.note === "Prices Only" ? history.source_record_id : undefined} className="text-xs leading-5 text-zinc-500">
                                      {formatShortDate(history.changed_at)} - {actorDisplayName(actorNameById, history.changed_by)} updated {sourceLabel} {history.price_field} {amounts.old} {"->"} {amounts.new}
                                      {history.note === "Prices Only" ? " - Prices Only" : ""}
                                      {priceListUpdate ? ` - ${priceListUpdate.title}` : ""}
                                    </p>
                                  );
                                })}
                              </div>
                            </section>
                          ) : null}
                        </div>
                      </details>
                    </div>
                  ) : null}

                  <div className="border-t border-zinc-200 p-5">
                    <details
                      id={`template-${template.id}-materials`}
                      data-state-key={`template-material-sections-${template.id}`}
                    >
                      <summary className="cursor-pointer list-none rounded-lg border border-zinc-200 bg-zinc-50 p-4 transition hover:border-emerald-900">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <h3 className="text-sm font-semibold uppercase text-zinc-500">
                              Material Groups / Finish Options
                            </h3>
                            <p className="mt-1 text-sm leading-6 text-zinc-500">
                              Link brand finish groups allowed for this template. Finish selection in quotations comes later.
                            </p>
                          </div>
                          <span className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700">
                            {(materialGroupsByTemplate.get(template.id) ?? []).length} linked groups
                          </span>
                        </div>
                      </summary>
                      <div className="mt-4">
                        <div className="rounded-lg border border-zinc-200 bg-white p-4">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                            <div>
                              <h4 className="text-sm font-semibold text-zinc-950">Selected / Linked Material Groups</h4>
                              <p className="mt-1 text-sm leading-6 text-zinc-500">
                                Each linked group is saved as its own finish option card. Add another group below without replacing the ones already selected.
                              </p>
                            </div>
                            <span className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-700">
                              {(materialGroupsByTemplate.get(template.id) ?? []).length} linked groups
                            </span>
                          </div>
                        <div className="mt-4 grid gap-3 lg:grid-cols-2">
                      {(materialGroupsByTemplate.get(template.id) ?? []).map((link) => {
                        const materialGroup = materialGroupList.find(
                          (candidate) => candidate.id === link.material_group_id,
                        );
                        const linkedMaterials = (materialGroupItemsByLink.get(link.id) ?? [])
                          .map((item) => materialById.get(item.brand_material_id) ?? null)
                          .filter((material): material is BrandMaterial => Boolean(material));
                        const selectedCount = linkedMaterials.length;
                        const selectedCategories = Array.from(new Set(
                          linkedMaterials.map((material) => materialCategoryLabel(material)),
                        ));
                        const availableSummary = link.selection_mode === "full_group"
                          ? "All finishes"
                          : link.selection_mode === "selected_categories"
                            ? (selectedCategories.length ? selectedCategories.join(", ") : "No categories selected")
                            : (
                                linkedMaterials.slice(0, 3).map(materialSummaryLabel).join(", ") +
                                (selectedCount > 3 ? ` +${selectedCount - 3} more` : "")
                              );
                        const selectionCountLabel = "Multiple selection";

                        return (
                          <div
                            key={link.id}
                            id={`material-link-${link.id}`}
                            className="rounded-lg border border-zinc-200 bg-zinc-50 p-4"
                          >
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div>
                                <p className="text-base font-semibold text-zinc-950">
                                  {link.label_override || materialGroup?.group_name || "Material group"}
                                </p>
                                {link.label_override && materialGroup?.group_name ? <p className="text-xs font-semibold text-zinc-500">{materialGroup.group_name}</p> : null}
                                <div className="mt-3 grid gap-1 text-sm text-zinc-600">
                                  <p><span className="font-semibold text-zinc-900">Mode:</span> {materialSelectionModeLabel(link.selection_mode)}</p>
                                  <p><span className="font-semibold text-zinc-900">Selected:</span> {availableSummary}</p>
                                  <p><span className="font-semibold text-zinc-900">Shows for:</span> {(() => {
                                    const labels = materialGroupVisibilityLabels(link.visible_for_targets, materialGroupVisibilityGroupsByKind(materialGroupVisibilityChoices(template)));
                                    return labels.length ? `${labels.slice(0, 3).join(", ")}${labels.length > 3 ? ` +${labels.length - 3} more` : ""}` : "All variants";
                                  })()}</p>
                                  <p><span className="font-semibold text-zinc-900">Required:</span> {link.is_required ? "Yes" : "No"}</p>
                                  <p><span className="font-semibold text-zinc-900">Show in Specification:</span> {link.show_in_specification ? "Yes" : "No"}</p>
                                  <p><span className="font-semibold text-zinc-900">Show in Quotation:</span> {link.show_in_quotation ? "Yes" : "No"}</p>
                                  <p><span className="font-semibold text-zinc-900">Sort order:</span> {link.sort_order}</p>
                                </div>
                                <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-bold uppercase">
                                  <span className="rounded border border-zinc-200 bg-white px-2 py-1 text-zinc-600">
                                    {selectionCountLabel}
                                  </span>
                                </div>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <details
                                  id={`template-${template.id}-material-link-${link.id}`}
                                  data-state-key={`template-material-group-edit-${link.id}`}
                                >
                                  <summary className="inline-flex cursor-pointer rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">
                                    Edit
                                  </summary>
                                  <div className="mt-3 w-[min(960px,calc(100vw-4rem))] rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
                                    <TemplateMaterialGroupForm
                                      link={link}
                                      linkedItemIds={new Set((materialGroupItemsByLink.get(link.id) ?? []).map((item) => item.brand_material_id))}
                                      linkedGroups={materialGroupsByTemplate.get(template.id) ?? []}
                                      materials={materialList}
                                      materialGroups={materialGroupList}
                                      returnTo={withHash(templateBaseReturnTo, `material-link-${link.id}`)}
                                      template={template}
                                    />
                                  </div>
                                </details>
                                <DeactivateTemplateMaterialGroupForm
                                  id={link.id}
                                  returnTo={withHash(templateBaseReturnTo, `material-link-${link.id}`)}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                      {!(materialGroupsByTemplate.get(template.id) ?? []).length ? (
                        <p className="rounded-md border border-dashed border-zinc-200 p-4 text-sm text-zinc-500">
                          No linked material groups yet. Add one below and it will appear here as a selected card.
                        </p>
                      ) : null}
                        </div>
                        </div>
                        <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                            <div>
                              <h4 className="text-sm font-semibold text-zinc-950">Add Another Material Group</h4>
                              <p className="mt-1 text-sm leading-6 text-zinc-500">
                                Use this form to link one more finish group. After linking, the form resets and the new group is added to the selected list above.
                              </p>
                            </div>
                          </div>
                          <details
                            className="mt-4"
                            data-state-key={`template-material-group-create-${template.id}`}
                          >
                            <summary className="inline-flex cursor-pointer rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50">
                              + Link Material Group
                            </summary>
                            <div className="mt-3 rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
                              <TemplateMaterialGroupForm
                                linkedGroups={materialGroupsByTemplate.get(template.id) ?? []}
                                materials={materialList}
                                materialGroups={materialGroupList}
                                returnTo={templateMaterialsReturnTo}
                                template={template}
                              />
                            </div>
                          </details>
                        </div>
                      </div>
                    </details>
                  </div>

                  <div className="border-t border-zinc-200 p-5">
                    <details data-state-key={`template-linked-family-sections-${template.id}`}>
                      <summary className="cursor-pointer list-none rounded-lg border border-zinc-200 bg-zinc-50 p-4 transition hover:border-emerald-900">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <h3 className="text-sm font-semibold uppercase text-zinc-500">
                              Linked Product Families / Screens & Add-ons
                            </h3>
                            <p className="mt-1 text-sm leading-6 text-zinc-500">
                              Connect reusable product families such as screens, pedestals, cable trays, and power modules. These can be selected manually when adding this product to a quotation.
                            </p>
                          </div>
                          <span className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700">
                            {(linkedFamiliesByTemplate.get(template.id) ?? []).length} linked families
                          </span>
                        </div>
                      </summary>
                      <div className="mt-4">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <details
                            className="shrink-0"
                            data-state-key={`template-linked-family-create-${template.id}`}
                          >
                         <summary className="cursor-pointer rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50">
                           + Link Product Family
                         </summary>
                            <div className="mt-3 w-[min(960px,calc(100vw-4rem))] rounded-lg border border-zinc-200 bg-zinc-50 p-4 shadow-sm">
                              <LinkedProductFamilyForm
                                templateId={template.id}
                                pickerOptions={buildLinkedFamilyOptions(template, activeTemplateList, brandMap, categoryMap)}
                              />
                            </div>
                          </details>
                        </div>
                        <div className="mt-4 grid gap-3 lg:grid-cols-2">
                      {(linkedFamiliesByTemplate.get(template.id) ?? []).map((link) => {
                        const linkedTemplate = activeTemplateList.find(
                          (candidate) => candidate.id === link.linked_template_id,
                        );

                        return (
                          <div key={link.id} className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                              <div>
                                <p className="font-semibold text-zinc-950">
                                  {link.label || "Linked family"} &rarr; {linkedTemplate?.template_name ?? "Unknown template"}
                                </p>
                                <p className="mt-1 text-xs leading-5 text-zinc-500">
                                  Default qty {link.default_qty}. {link.add_to_parent_price ? "Adds price" : "Price not added"}. {link.append_to_specification ? "Appends specification" : "Specification not appended"}.
                                </p>
                              </div>
                              <DeactivateLinkedProductFamilyForm id={link.id} />
                            </div>
                            <details
                              className="mt-3"
                              data-state-key={`template-linked-family-edit-${link.id}`}
                            >
                              <summary className="inline-flex cursor-pointer rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">
                                Edit link
                              </summary>
                              <div className="mt-3">
                                <LinkedProductFamilyForm
                                  link={link}
                                  templateId={template.id}
                                />
                              </div>
                            </details>
                          </div>
                        );
                      })}
                      {!(linkedFamiliesByTemplate.get(template.id) ?? []).length ? (
                        <p className="rounded-md border border-dashed border-zinc-200 p-4 text-sm text-zinc-500">
                          No linked product families yet.
                        </p>
                      ) : null}
                        </div>
                      </div>
                    </details>
                  </div>

                  {activeTemplateComponents.length ? (
                  <div className="border-t border-zinc-200 p-5">
                    <details>
                      <summary className="cursor-pointer list-none rounded-lg border border-zinc-200 bg-zinc-50 p-4 transition hover:border-emerald-900">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <h3 className="text-sm font-semibold uppercase text-zinc-500">
                              Legacy Advanced Options
                            </h3>
                            <p className="mt-1 text-sm leading-6 text-zinc-500">
                              Existing legacy options are kept for compatibility. Use only for rare custom logic, not normal accessories or price rows.
                            </p>
                          </div>
                          <span className="rounded-md bg-emerald-900 px-3 py-2 text-xs font-semibold text-white">
                            Show Advanced Options
                          </span>
                        </div>
                      </summary>
                      <div className="mt-4 border-t border-zinc-200 pt-4">
                        <details className="mb-4">
                          <summary className="inline-flex cursor-pointer rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50">
                            + Add Advanced Option
                          </summary>
                          <div className="mt-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4 shadow-sm">
                            <ComponentForm key={template.pricing_version} templateId={template.id} pricingVersion={template.pricing_version} />
                          </div>
                        </details>
                        <div className="space-y-4">
                          {Array.from(groups.entries()).map(([groupKey, group]) => {
                          const [optionType, groupName] = groupKey.split(":");

                          return (
                          <div
                            key={groupKey}
                            className="rounded-lg border border-zinc-200 bg-white p-4"
                          >
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="font-semibold text-zinc-950">
                                  {groupName}
                                </h4>
                                <span className="rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-xs font-semibold text-zinc-500">
                                  {optionTypeLabels.get(optionType) ?? "Other"}
                                </span>
                              </div>
                              <DeactivateGroupForm
                                pricingVersion={template.pricing_version}
                                componentGroup={groupName}
                                optionType={optionType}
                                templateId={template.id}
                              />
                            </div>
                            <div className="mt-3 grid gap-3 lg:grid-cols-2">
                              {group.map((component) => (
                                <div
                                  key={component.id}
                                  className="rounded-md border border-zinc-200 bg-zinc-50 p-3"
                                >
                                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                    <div>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <p className="font-medium text-zinc-950">
                                          {component.component_name}
                                        </p>
                                        <StatusBadge active={component.is_active} />
                                        <span className="rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-xs font-semibold text-zinc-500">
                                          {optionTypeLabels.get(component.option_type) ??
                                            "Other"}
                                        </span>
                                      </div>
                                      <p className="mt-1 text-sm text-zinc-500">
                                        {component.component_code
                                          ? `${component.component_code} / `
                                          : ""}
                                        Qty {component.qty} {component.unit_label}
                                        {" / "}
                                        {formatMoney(component.currency, component.unit_price)}
                                      </p>
                                      <p className="mt-1 text-xs text-zinc-500">
                                        Price checked:{" "}
                                        {formatDate(component.last_price_checked_at)}
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 flex-wrap gap-2">
                                      <form action={markComponentPriceChecked}>
                                        <input
                                          type="hidden"
                                          name="id"
                                          value={component.id}
                                        />
                                        <PendingSubmitButton
                                          className="rounded-md border border-emerald-200 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 transition hover:border-emerald-700"
                                          pendingLabel="Marking checked..."
                                        >
                                          Mark checked
                                        </PendingSubmitButton>
                                      </form>
                                      <DeactivateOptionForm id={component.id} templateId={template.id} pricingVersion={template.pricing_version} />
                                    </div>
                                  </div>
                                  <details className="mt-3">
                                    <summary className="inline-flex cursor-pointer rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">
                                      Edit option
                                    </summary>
                                    <div className="mt-3">
                                      <ComponentForm
                                        key={template.pricing_version}
                                        pricingVersion={template.pricing_version}
                                        templateId={template.id}
                                        component={component}
                                      />
                                    </div>
                                  </details>
                                </div>
                              ))}
                            </div>
                          </div>
                          );
                        })}
                          {!activeTemplateComponents.length ? (
                            <p className="rounded-md border border-dashed border-zinc-200 p-4 text-sm text-zinc-500">
                              No active advanced options yet.
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </details>
                  </div>
                  ) : null}
                </article>
              );
            })}

            {selectedCategory && !selectedTemplate && selectedCategoryTemplates.length ? (
              <section className="rounded-lg border border-dashed border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500">
                Open a product template to manage its images, pricing tables,
                linked product families, and advanced options.
              </section>
            ) : null}

            {!activeTemplateList.length ? (
              <section className="rounded-lg border border-dashed border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500">
                No product templates yet. Add the first template from the toolbar.
              </section>
            ) : null}

            <section className="rounded-lg border border-zinc-200 bg-white shadow-sm">
              <div className="border-b border-zinc-200 p-4">
                <h2 className="font-semibold text-zinc-950">Archive</h2>
                <p className="mt-1 text-sm text-zinc-500">
                  Archived products are hidden from active library. Unused archived records can be permanently deleted.
                </p>
              </div>
              <ProductManagementArchiveResults
                emptyMessage="No archived product templates."
                mode="archive"
                returnTo={managementListHref}
                templates={archivedTemplateResults}
                canRemoveLinks={canRemoveArchiveLinks(profile?.role, profile?.account_status)}
                linksLoadError={Boolean(linkedFamiliesError || templatesError || brandsError)}
                familyLinks={(linkedFamilies ?? []).map((link) => {
                  const parent = archiveEndpointById.get(link.parent_template_id);
                  const linked = archiveEndpointById.get(link.linked_template_id);
                  return { id: link.id, parent_template_id: link.parent_template_id,
                    linked_template_id: link.linked_template_id, is_active: link.is_active,
                    parentName: parent?.template_name ?? "Unavailable parent template",
                    linkedName: linked?.template_name ?? "Unavailable linked template",
                    parentBrand: brandMap.get(parent?.brand_id ?? "") ?? "Unknown brand",
                    linkedBrand: brandMap.get(linked?.brand_id ?? "") ?? "Unknown brand",
                  };
                })}
              />
              <div className="border-t border-zinc-200">
                <details>
                  <summary className="cursor-pointer px-4 py-4 font-semibold text-zinc-950">
                    Discontinued Products
                  </summary>
                  <div className="border-t border-zinc-200">
                    <div className="p-4">
                      <p className="text-sm text-zinc-500">
                        Discontinued products are hidden from new quotations but preserved for old quotation history.
                      </p>
                    </div>
                    <ProductManagementArchiveResults
                      emptyMessage="No discontinued product templates."
                      mode="discontinued"
                      returnTo={managementListHref}
                      templates={discontinuedTemplateResults}
                    />
                  </div>
                </details>
              </div>
              <div className="border-t border-zinc-200 p-4">
                <h3 className="font-semibold text-zinc-950">Archived Linked Families</h3>
              </div>
              <div className="divide-y divide-zinc-100">
                {archivedLinkedFamilyList.map((link) => {
                  const parentTemplate = templateList.find(
                    (template) => template.id === link.parent_template_id,
                  );
                  const linkedTemplate = templateList.find(
                    (template) => template.id === link.linked_template_id,
                  );

                  return (
                    <div
                      key={link.id}
                      className="grid gap-3 p-4 md:grid-cols-[1fr_auto] md:items-center"
                    >
                      <div>
                        <h3 className="font-semibold text-zinc-950">
                          {link.label || "Linked family"}
                        </h3>
                        <p className="mt-1 text-sm text-zinc-500">
                          {parentTemplate?.template_name ?? "Unknown parent"} / {linkedTemplate?.template_name ?? "Unknown linked template"}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2 md:justify-end">
                        <form action={restoreLinkedProductFamily}>
                          <input type="hidden" name="id" value={link.id} />
                          <button
                            type="submit"
                            className="inline-flex h-8 items-center rounded-md border border-zinc-200 px-3 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
                          >
                            Restore
                          </button>
                        </form>
                        <form action={permanentlyDeleteLinkedProductFamily}>
                          <input type="hidden" name="id" value={link.id} />
                          <ConfirmSubmitButton
                            message="Permanently delete this linked product family? This cannot be undone."
                            className="inline-flex h-8 items-center rounded-md border border-red-200 px-3 text-xs font-semibold text-red-700 transition hover:border-red-300 hover:bg-red-50"
                          >
                            Delete permanently
                          </ConfirmSubmitButton>
                        </form>
                      </div>
                    </div>
                  );
                })}
                {!archivedLinkedFamilyList.length ? (
                  <p className="p-6 text-sm text-zinc-500">
                    No archived linked product families.
                  </p>
                ) : null}
              </div>
            </section>
            </div>
          </section>
      </div>
    </ProductManagementFilterProvider>
  );

  if (bodyOnly) return pageBody;

  return (
    <ErpAppShell
      eyebrow={isManagementView ? "ProjectWorkflow" : undefined}
      title={isManagementView ? "Product Management" : "Product Library"}
      description={isManagementView
        ? "Add, edit, archive, and maintain reusable product templates and configurable options."
        : "Browse reusable product templates, search by brand or category, and open product details when you need them."}
      role={profile?.role ?? null}
      userDisplayName={displayName}
      userEmail={user.email}
      userAvatarUrl={profile?.avatar_url ?? null}
      userRole={profile?.role ?? null}
    >
      {pageBody}
    </ErpAppShell>
  );
}

export default ProductTemplatesPage;
