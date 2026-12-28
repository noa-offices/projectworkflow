"use client";

import type { TemplateChangePatch } from "@/lib/products/template-change-patches";
import { PRODUCT_PHOTO_SLOTS, productPhotoSlotField, type ProductChangeContext, type ProductChangePlan } from "@/lib/products/template-product-changes";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createProductTemplate, updateProductTemplate } from "@/app/products/templates/actions";
import {
  TemplateImportActionButton,
  TemplateImportBanner,
  type QuotationRowImportDraft,
} from "@/components/products/template-import-controls";
import {
  TemplateDetailImageGallery,
  TemplateReferenceImageFieldManager,
} from "@/components/products/template-image-galleries";
import { TemplatePricingSections } from "@/components/products/template-pricing-sections";
import {
  TemplateCategoryFields,
} from "@/components/products/template-category-fields";
import { TemplateFormShell } from "@/components/products/template-form-shell";
import { CopyAiExtractionPrompt, CopyAiSetupPlanningPrompt } from "@/components/products/copy-ai-extraction-prompt";
import { SmartProductJsonImport } from "@/components/products/smart-product-json-import";
import type { SourceImageHint } from "@/lib/products/source-image-hints";
import { resolveImportedSubCategories } from "@/lib/products/template-sub-categories";
import { draftSubCategoryImageChoices } from "@/lib/products/template-category-images";
import { liveImageOptions, savedLiveSlots, type LiveImageSlot } from "@/lib/products/template-category-images";
import type { HeroTemplate } from "@/lib/products/category-hero";
import { SMART_SAVE_INVALID_FIELDS_MESSAGE, useSmartSetupSaveFeedback } from "@/components/products/smart-setup-save-feedback";
import type { ExtractionPromptFocus } from "@/lib/products/product-template-ai-extraction-prompt";
import { PendingRowReferenceProvider } from "@/components/products/pending-row-reference-context";
import { PendingSubgroupReferenceProvider } from "@/components/products/pending-subgroup-reference-context";
import { defaultCurrency, normalizeCurrency, supportedCurrencies } from "@/lib/currencies";
import { baseModelPricingGroups, flattenBaseModelPricingRows, type BaseModelPricingGroup, type BaseModelPricingSubgroup } from "@/lib/products/base-model-pricing-groups";
import { flattenWorkstationPricingRows } from "@/lib/products/workstation-pricing-groups";
import { getDraftPricingSectionPresence, getSmartSetupOverwriteConflicts, type SmartSetupPricingSection, type SmartSetupSectionPresence } from "@/lib/products/smart-product-apply-state";
import type { ProductTemplateDraft } from "@/lib/products/product-template-draft";
import { mapDraftWorkstationPricing } from "@/lib/products/product-template-draft-workstation-adapter";
import { createSmartSaveTracker, smartSetupSectionActions, type SmartSetupApplySection } from "@/lib/products/smart-setup-section-apply";
import { mapDraftBaseModelPricing } from "@/lib/products/product-template-draft-base-model-adapter";
import { mapDraftPriceMatricesToCategoryGroups } from "@/lib/products/product-template-draft-category-adapter";
import { mapSmartDraftForApplyChecked } from "@/lib/products/smart-setup-apply-preview";
import { mapDraftModularPricing } from "@/lib/products/product-template-draft-modular-adapter";
import { mapDraftOptionGroupsToAccessories } from "@/lib/products/product-template-draft-accessory-adapter";
import { draftForSmartSetupReviewApply, smartReviewMatrixOverrides, type SmartSetupReviewRoutingPlan } from "@/lib/products/smart-product-review-routing";
import type { AccessoryConditionalConfiguration } from "@/lib/products/accessory-conditional-configuration";
import type { ProductTemplateGroupReferenceType } from "@/lib/products/product-template-group-references";
import { createClient as createBrowserSupabase } from "@/lib/supabase/client";
import { isFrameworkRedirect, SAVE_REQUEST_FAILED_MESSAGE, STAGED_IMAGE_BUCKET, uploadStagedImages, type StagedUploadCache } from "@/lib/products/staged-image-upload";
import { pendingRowImageKey, pendingSubgroupImageKey, type PendingProductTemplateRowImage, type PendingProductTemplateSubgroupImage, type SmartAppliedPricingSubgroups } from "@/lib/products/smart-product-row-images";
import { productTemplateFormSmartWorkspace } from "@/lib/products/product-template-form-smart-workspace";
import type { ManufacturerPriceDifference } from "@/lib/products/manufacturer-update-diff";
import { applyManufacturerPricePatches, manufacturerPricingFormStateFromSnapshot } from "@/lib/products/manufacturer-price-patches";
import { applyManufacturerFieldPatches, type ManufacturerFieldPatch, type ManufacturerFieldPatchState } from "@/lib/products/manufacturer-field-patches";
import { applyManufacturerUpdateActions, type ManufacturerItemAction } from "@/lib/products/manufacturer-item-actions";
import { ManufacturerFinishGuidancePanel } from "@/components/products/manufacturer-finish-guidance";
import { mergeManufacturerFinishGuidance, normalizeManufacturerFinishGuidance, type ManufacturerFinishGuidance } from "@/lib/products/manufacturer-finish-guidance";
import { deleteTemporaryProductSource } from "@/lib/products/temporary-product-source";
import { accessoryPricingReferenceIssues } from "@/lib/products/accessory-pricing-parser";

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

type ProductTemplateImageDisplaySettings = {
  fit?: "contain" | "cover";
  zoom?: number;
  positionX?: number;
  positionY?: number;
};

type ProductTemplateImageSettings = {
  [key in ProductTemplateImageField]?: ProductTemplateImageDisplaySettings;
} & {
  default_image_url?: ProductTemplateImageDisplaySettings;
};

type BrandOption = {
  id: string;
  name: string;
  default_currency?: string | null;
};

type CategoryOption = {
  id: string;
  brand_id: string;
  parent_id: string | null;
  name: string;
};

type DeskingSizePricingRow = {
  id?: string;
  label?: string;
  supplier_price_list_code?: string;
  base_supplier_price_list_code?: string;
  length?: number;
  depth?: number;
  height?: number;
  dimension_unit?: string;
  layout_type?: string;
  default_price?: number | null;
  additional_price?: number | null;
  additional_supplier_price_list_code?: string;
  currency?: string;
  specification?: string;
  importantRequirements?: string[];
  default_dimension?: string;
  sort_order?: number;
  is_active?: boolean;
};

type VariantPricingRow = {
  id?: string;
  variant_name?: string;
  display_name?: string;
  supplier_price_list_code?: string;
  dimension?: string;
  price?: number | null;
  currency?: string;
  specification?: string;
  is_active?: boolean;
  sort_order?: number;
};

type CategoryPricingRow = {
  id?: string;
  group_id?: string;
  group_name?: string;
  items?: CategoryPricingRow[];
  price_categories?: string[];
  pricing_type?: string | null;
  pricing_category_id?: string | null;
  pricing_category_name?: string | null;
  variant_name?: string;
  display_name?: string;
  supplier_price_list_code?: string;
  dimension?: string;
  currency?: string;
  prices?: Record<string, number | null>;
  specification?: string;
  modular_default_dimension?: string | null;
  modular_default_specification?: string | null;
  is_active?: boolean;
  sort_order?: number;
};

type AccessoryPricingRow = {
  id?: string;
  group_name?: string;
  default_item_ids?: string[];
  item_name?: string;
  supplier_price_list_code?: string;
  price?: number | null;
  currency?: string;
  specification?: string;
  is_active?: boolean;
  sort_order?: number;
  items?: Array<Record<string, unknown>>;
  conditional_configuration?: AccessoryConditionalConfiguration;
};

type ProductTemplate = {
  pricing_version?: number | string;
  id: string;
  brand_id: string;
  main_category_id: string | null;
  sub_category_id: string | null;
  /** Extra sub categories (filters/search only); the primary sub is sub_category_id. */
  extra_sub_category_ids?: string[];
  /** Chosen image slot per sub category (display only). */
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
  image_settings?: ProductTemplateImageSettings | null;
  unit_label?: string | null;
  currency: string;
  default_unit_price: number;
  price_notes?: string | null;
};

type SubmitMode = "create" | "update";
type FocusSection = "pricing" | "details";

type ProductTemplateFormProps = {
  brands: BrandOption[];
  categories: CategoryOption[];
  compactAccordionMode?: boolean;
  defaultBrandId?: string;
  defaultMainCategoryId?: string;
  defaultSubCategoryId?: string;
  extraHiddenFields?: ReactNode;
  /** A pending draft Claude saved through the connector: opens Smart Setup with its JSON, and is marked applied when this new template saves. */
  mcpDraft?: { id: string; title: string; json: string; kind?: string; imageHints?: SourceImageHint[]; images?: Array<{ rowId: string; url: string }>; productImages?: string[]; productImageRows?: string[]; changes?: TemplateChangePatch[]; productPhotos?: Array<{ rowId: string; url: string }> } | null;
  existingImportDraft?: QuotationRowImportDraft | null;
  focusSection?: FocusSection;
  importDraft?: QuotationRowImportDraft | null;
  importMode?: "new" | "existing" | "";
  initialMessage?: string;
  mode?: SubmitMode;
  onCancel?: () => void;
  onSubmitAction?: (formData: FormData) => void | { ok: boolean; message: string } | Promise<void | { ok: boolean; message: string }>;
  returnTo?: string;
  template?: ProductTemplate;
};

const proposedImageSlots: Array<{ field: ProductTemplateImageField; label: string }> = [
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
];

function fallbackTemplateId() {
  return globalThis.crypto?.randomUUID?.() ?? `template-${Date.now()}`;
}

function templateImageValue(
  template: ProductTemplate | undefined,
  field: ProductTemplateImageField,
) {
  return template?.[field] ?? null;
}

function templateImageDisplaySettings(
  template: ProductTemplate | undefined,
  field: ProductTemplateImageField,
) {
  const settings = template?.image_settings?.[field];
  return settings && typeof settings === "object" ? settings : undefined;
}

function quotationRowImportDescription(draft: QuotationRowImportDraft | null) {
  return [draft?.model_snapshot, draft?.notes]
    .filter((value): value is string => Boolean(value?.trim()))
    .join("\n\n");
}

function appendedImportSpecification(specification: string | null | undefined, size: string | null | undefined) {
  return [specification?.trim() || null, size?.trim() ? `Dimension: ${size.trim()}` : null]
    .filter(Boolean)
    .join("\n");
}

function cancelTemplateImportHref({
  returnTo,
  templateId,
}: {
  returnTo: string;
  templateId: string;
}) {
  const searchParams = new URLSearchParams();
  searchParams.set("message", "Template import cancelled.");
  searchParams.set("editTemplate", templateId);
  searchParams.set("template", templateId);

  if (returnTo) {
    searchParams.set("returnTo", returnTo);
  }

  return `/products/templates?${searchParams.toString()}`;
}

function FormSection({
  children,
  className,
  description,
  isOpen = true,
  onToggle,
  summary,
  title,
}: {
  children: ReactNode;
  className?: string;
  description?: string;
  isOpen?: boolean;
  onToggle?: () => void;
  summary?: string;
  title: string;
}) {
  return (
    <section className={`overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm ${className ?? ""}`}>
      <button
        type="button"
        onClick={onToggle}
        className={`w-full px-5 py-4 text-left transition hover:bg-zinc-50 ${onToggle ? "" : "cursor-default"}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">{title}</h3>
            {description ? (
              <p className="mt-1 text-xs leading-5 text-zinc-500">{description}</p>
            ) : null}
            {summary ? (
              <p className="mt-2 text-xs font-medium leading-5 text-zinc-500">{summary}</p>
            ) : null}
          </div>
          {onToggle ? (
            <span className="shrink-0 text-xs font-semibold text-zinc-500">
              {isOpen ? "Hide" : "Show"}
            </span>
          ) : null}
        </div>
      </button>
      <div hidden={!isOpen} className="border-t border-zinc-100 p-5">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{children}</div>
      </div>
    </section>
  );
}

function Field({
  defaultValue,
  hint,
  label,
  name,
  placeholder,
  required = false,
  type = "text",
}: {
  defaultValue?: string | number | null;
  hint?: string;
  label: string;
  name: string;
  placeholder?: string;
  required?: boolean;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase text-zinc-500">{label}</span>
      <input
        name={name}
        type={type}
        defaultValue={defaultValue ?? ""}
        placeholder={placeholder}
        required={required}
        step={type === "number" ? "0.01" : undefined}
        className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      />
      {hint ? <span className="mt-1 block text-[11px] leading-5 text-zinc-500">{hint}</span> : null}
    </label>
  );
}

function TextArea({
  defaultValue,
  label,
  name,
}: {
  defaultValue?: string | null;
  label: string;
  name: string;
}) {
  return (
    <label className="block md:col-span-2 xl:col-span-3">
      <span className="text-xs font-semibold uppercase text-zinc-500">{label}</span>
      <textarea
        name={name}
        rows={4}
        defaultValue={defaultValue ?? ""}
        className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      />
    </label>
  );
}

function CurrencySelect({ defaultValue }: { defaultValue?: string | null }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase text-zinc-500">Currency</span>
      <select
        name="currency"
        defaultValue={normalizeCurrency(defaultValue ?? defaultCurrency)}
        className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      >
        {supportedCurrencies.map((currency) => (
          <option key={currency.code} value={currency.code}>
            {currency.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ProductTemplateForm({
  brands,
  categories,
  compactAccordionMode = false,
  defaultBrandId,
  defaultMainCategoryId,
  defaultSubCategoryId,
  extraHiddenFields,
  mcpDraft = null,
  existingImportDraft,
  focusSection = "details",
  importDraft,
  importMode = "",
  initialMessage,
  mode,
  onCancel,
  onSubmitAction,
  returnTo = "/products/templates",
  template,
}: ProductTemplateFormProps) {
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pricesOnlyCheckRelease, setPricesOnlyCheckRelease] = useState<string | null | undefined>(undefined);
  const [imageProgress, setImageProgress] = useState<string | null>(null);
  const stagedUploadsRef = useRef<StagedUploadCache<File>>(new Map());
  const preserveFailedSave = useRef(false);
  const guardFormReset = useCallback((form: HTMLFormElement | null) => {
    if (!form) return;
    // React resets the form during commit, when its synthetic event handlers are disabled.
    const guard = (event: Event) => {
      if (preserveFailedSave.current) event.preventDefault();
    };
    form.addEventListener("reset", guard);
    return () => form.removeEventListener("reset", guard);
  }, []);
  const smartSave = useSmartSetupSaveFeedback();
  const templateId = useMemo(() => template?.id ?? fallbackTemplateId(), [template?.id]);
  const pricingRef = useRef<HTMLDivElement | null>(null);
  // Tracks which AI extraction focus the user last selected in "Copy AI Extraction Prompt", so
  // Smart Product Setup can present a focus-appropriate review UI (for example a simplified
  // Accessories / Electrification view) for the JSON extracted using that same focus.
  const [selectedExtractionFocus, setSelectedExtractionFocus] = useState<ExtractionPromptFocus | null>(null);
  const [selectedBrandId, setSelectedBrandId] = useState(template?.brand_id ?? defaultBrandId ?? "");
  const selectedBrand = brands.find((brand) => brand.id === selectedBrandId) ?? null;
  const brandDefaultCurrency = selectedBrand?.default_currency ?? defaultCurrency;
  const allowImportPrefill = !template && importMode === "new";
  const templateCurrency = template?.currency ?? (allowImportPrefill ? importDraft?.currency : null) ?? brandDefaultCurrency;
  const selectedMainCategoryId = template?.main_category_id ?? defaultMainCategoryId ?? "";
  const selectedSubCategoryId = template?.sub_category_id ?? defaultSubCategoryId ?? "";
  const [liveMainCategoryId, setLiveMainCategoryId] = useState(selectedMainCategoryId);
  // Live reference image slots (including pending, unsaved ones) for the per-sub image selector.
  const [liveImageSlots, setLiveImageSlots] = useState<LiveImageSlot[]>(() => savedLiveSlots(template as unknown as HeroTemplate | null));
  const [appendSubRequest, setAppendSubRequest] = useState<{ nonce: number; ids: string[] }>({ nonce: 0, ids: [] });
  const [categoryImageRequest, setCategoryImageRequest] = useState<{ nonce: number; choices: Record<string, string> }>({ nonce: 0, choices: {} });
  // A Claude "changes" draft for this saved product: sub categories and product photos the person ticked in Edit in Smart Setup.
  const [replaceSubRequest, setReplaceSubRequest] = useState<{ nonce: number; ids: string[] }>({ nonce: 0, ids: [] });
  const [claudePhotoRequest, setClaudePhotoRequest] = useState<{ nonce: number; photos: Array<{ field: string; url: string }>; onDone?: (placed: number, failed: number) => void } | undefined>(undefined);
  const subCategoryImportContext = { mainId: liveMainCategoryId, brandId: selectedBrandId, categories };
  const showExistingImportBanner = Boolean(template && existingImportDraft);
  const submitMode = mode ?? (template ? "update" : "create");
  const [expandedSections, setExpandedSections] = useState({
    smartSetup: (Boolean(template?.id) && submitMode === "update") || Boolean(mcpDraft),
    details: !compactAccordionMode,
    advanced: false,
    gallery: Boolean(mcpDraft?.productImages?.length),
    pricing: false,
  });
  const [currentPricingData, setCurrentPricingData] = useState<SmartSetupSectionPresence>({ workstation: false, baseModel: false, category: false, modular: false, accessory: false });
  const [approvedSmartDraft, setApprovedSmartDraft] = useState<ProductTemplateDraft | null>(null);
  const [smartSourcePdfMeta, setSmartSourcePdfMeta] = useState<{ sourcePdfStoragePath?: string; sourcePdfFileName?: string } | null>(null);
  const [materialSuggestions, setMaterialSuggestions] = useState<ManufacturerFinishGuidance[]>(() => normalizeManufacturerFinishGuidance(template?.material_suggestions));
  const [smartSetupNotice, setSmartSetupNotice] = useState("");
  const [claudeChangesUsed, setClaudeChangesUsed] = useState(false);
  const [workstationReplacement, setWorkstationReplacement] = useState<{ pricing?: unknown; rows: DeskingSizePricingRow[]; subgroups?: BaseModelPricingSubgroup[]; version: number } | null>(null);
  const [baseModelReplacement, setBaseModelReplacement] = useState<{ groups: BaseModelPricingGroup<VariantPricingRow>[]; rows: VariantPricingRow[]; flatSubgroups?: BaseModelPricingSubgroup[]; version: number } | null>(null);
  const [categoryReplacement, setCategoryReplacement] = useState<{ groups: CategoryPricingRow[]; version: number } | null>(null);
  const [modularReplacement, setModularReplacement] = useState<{ groups: CategoryPricingRow[]; version: number } | null>(null);
  const [accessoryReplacement, setAccessoryReplacement] = useState<{ groups: AccessoryPricingRow[]; version: number } | null>(null);
  const [pendingRowImages, setPendingRowImages] = useState<Record<string, PendingProductTemplateRowImage>>({});
  const pendingRowImagesRef = useRef<Record<string, PendingProductTemplateRowImage>>({});
  const [pendingSubgroupImages, setPendingSubgroupImages] = useState<Record<string, PendingProductTemplateSubgroupImage>>({});
  const pendingSubgroupImagesRef = useRef<Record<string, PendingProductTemplateSubgroupImage>>({});
  const replacePendingImages = (images: PendingProductTemplateRowImage[]) => setPendingRowImages((current) => {
    const next = Object.fromEntries(images.map((image) => [pendingRowImageKey(image.pricingType, image.rowId), image]));
    Object.entries(current).forEach(([key, image]) => { if (next[key]?.previewUrl !== image.previewUrl) URL.revokeObjectURL(image.previewUrl); });
    pendingRowImagesRef.current = next; return next;
  });
  const mergePendingImages = (images: PendingProductTemplateRowImage[]) => setPendingRowImages((current) => {
    const next = { ...current, ...Object.fromEntries(images.map((image) => [pendingRowImageKey(image.pricingType, image.rowId), image])) };
    images.forEach((image) => { const previous = current[pendingRowImageKey(image.pricingType, image.rowId)]; if (previous && previous.previewUrl !== image.previewUrl) URL.revokeObjectURL(previous.previewUrl); });
    pendingRowImagesRef.current = next; return next;
  });
  const replacePendingImage = (pricingType: ProductTemplateGroupReferenceType, rowId: string, file: File, previewUrl: string) => setPendingRowImages((current) => {
    const key = pendingRowImageKey(pricingType, rowId); const previous = current[key]; if (previous && previous.previewUrl !== previewUrl) URL.revokeObjectURL(previous.previewUrl);
    const next = { ...current, [key]: { file, previewUrl, pricingType, rowId } }; pendingRowImagesRef.current = next; return next;
  });
  const removePendingImage = (pricingType: ProductTemplateGroupReferenceType, rowId: string) => setPendingRowImages((current) => {
    const key = pendingRowImageKey(pricingType, rowId); const previous = current[key]; if (previous) URL.revokeObjectURL(previous.previewUrl);
    const next = { ...current }; delete next[key]; pendingRowImagesRef.current = next; return next;
  });
  useEffect(() => () => Object.values(pendingRowImagesRef.current).forEach((image) => URL.revokeObjectURL(image.previewUrl)), []);
  const replacePendingSubgroupImages = (images: PendingProductTemplateSubgroupImage[]) => setPendingSubgroupImages((current) => { const next = Object.fromEntries(images.map((image) => [pendingSubgroupImageKey(image.pricingType, image.groupId, image.subgroupId), image])); Object.entries(current).forEach(([key, image]) => { if (next[key]?.previewUrl !== image.previewUrl) URL.revokeObjectURL(image.previewUrl); }); pendingSubgroupImagesRef.current = next; return next; });
  const mergePendingSubgroupImages = (images: PendingProductTemplateSubgroupImage[]) => setPendingSubgroupImages((current) => { const next = { ...current, ...Object.fromEntries(images.map((image) => [pendingSubgroupImageKey(image.pricingType, image.groupId, image.subgroupId), image])) }; images.forEach((image) => { const previous = current[pendingSubgroupImageKey(image.pricingType, image.groupId, image.subgroupId)]; if (previous && previous.previewUrl !== image.previewUrl) URL.revokeObjectURL(previous.previewUrl); }); pendingSubgroupImagesRef.current = next; return next; });
  const replacePendingSubgroupImage = (pricingType: ProductTemplateGroupReferenceType, groupId: string, subgroupId: string, file: File, previewUrl: string) => setPendingSubgroupImages((current) => { const key = pendingSubgroupImageKey(pricingType, groupId, subgroupId); const previous = current[key]; if (previous && previous.previewUrl !== previewUrl) URL.revokeObjectURL(previous.previewUrl); const next = { ...current, [key]: { file, previewUrl, pricingType, groupId, subgroupId } }; pendingSubgroupImagesRef.current = next; return next; });
  const removePendingSubgroupImage = (pricingType: ProductTemplateGroupReferenceType, groupId: string, subgroupId: string) => setPendingSubgroupImages((current) => { const key = pendingSubgroupImageKey(pricingType, groupId, subgroupId); const previous = current[key]; if (previous) URL.revokeObjectURL(previous.previewUrl); const next = { ...current }; delete next[key]; pendingSubgroupImagesRef.current = next; return next; });
  useEffect(() => () => Object.values(pendingSubgroupImagesRef.current).forEach((image) => URL.revokeObjectURL(image.previewUrl)), []);
  const replacementVersionRef = useRef<Partial<Record<SmartSetupApplySection, number>>>({});
  const lastApplyVersionsRef = useRef<Partial<Record<SmartSetupApplySection, number>>>({});
  function requestSmartDraftApply(draft: ProductTemplateDraft, routingPlan?: SmartSetupReviewRoutingPlan, confirmed = false, images: PendingProductTemplateRowImage[] = [], subgroupAssignments: SmartAppliedPricingSubgroups[] = [], subgroupImages: PendingProductTemplateSubgroupImage[] = [], sourcePdfMeta?: { sourcePdfStoragePath?: string; sourcePdfFileName?: string }, incremental = false, incrementalSections: SmartSetupPricingSection[] = []) {
    const { applyDraft, workstation, baseModel, categoryResult, modularResult, accessoryResult } = mapSmartDraftForApplyChecked(draft, routingPlan, subgroupAssignments); // may throw (also when rows would be lost); nothing below changes state until it has succeeded
    lastApplyVersionsRef.current = {};
    const subgroupFor = (pricingType: ProductTemplateGroupReferenceType, groupId: string) => subgroupAssignments.find((entry) => entry.pricingType === pricingType && entry.groupId === groupId)?.subgroups;
    const flatSubgroups = subgroupAssignments.find((entry) => entry.sourceKey === "base_model:rows" && entry.pricingType === "base_model")?.subgroups;
    const baseModelGroups = baseModel.groups.map((group) => ({ ...group, subgroups: subgroupFor("base_model", group.id) }));
    const category = { ...categoryResult, groups: categoryResult.groups.map((group) => ({ ...group, subgroups: subgroupFor("finish_category", group.id) })) };
    const modular = { ...modularResult, groups: modularResult.groups.map((group) => ({ ...group, subgroups: subgroupFor("modular", group.id) })) };
    const accessories = { ...accessoryResult, groups: accessoryResult.groups.map((group) => ({ ...group, subgroups: subgroupFor("accessory", group.id) })) };
    const draftPresence = getDraftPricingSectionPresence(applyDraft);
    draftPresence.workstation = workstation.rows.length > 0;
    draftPresence.baseModel = baseModel.rows.length > 0 || baseModel.groups.length > 0;
    draftPresence.category = category.groups.length > 0;
    if (!modular.compatible) draftPresence.modular = false;
    if (!accessories.groups.length) draftPresence.accessory = false;
    const conflicts = getSmartSetupOverwriteConflicts(draftPresence, currentPricingData);
    if (conflicts.length && !confirmed) return conflicts;
    setSmartSourcePdfMeta(sourcePdfMeta ?? null);
    if (incremental) {
      mergePendingImages(images);
      mergePendingSubgroupImages(subgroupImages);
    } else {
      replacePendingImages(images);
      replacePendingSubgroupImages(subgroupImages);
    }
    // Existing-template edit: a reviewed section that was intentionally emptied is cleared; untouched sections are never touched.
    const sectionActions = smartSetupSectionActions({ incremental, changedSections: incrementalSections, hasContent: { workstation: workstation.rows.length > 0, baseModel: baseModel.rows.length > 0 || baseModel.groups.length > 0, category: category.groups.length > 0, modular: applyDraft.pricing.modularGroups.length > 0 && modular.compatible, accessory: accessories.groups.length > 0 }, blocked: { modular: applyDraft.pricing.modularGroups.length > 0 && !modular.compatible } });
    const appliedVersions: Partial<Record<SmartSetupApplySection, number>> = {};
    const nextReplacementVersion = (section: SmartSetupApplySection, current?: { version: number } | null) => { const version = Math.max(replacementVersionRef.current[section] ?? 0, current?.version ?? 0) + 1; replacementVersionRef.current[section] = version; appliedVersions[section] = version; return version; };
    if (sectionActions.workstation === "apply") setWorkstationReplacement({ rows: workstation.rows, ...(workstation.pricing ? { pricing: workstation.pricing } : {}), subgroups: workstation.pricing ? undefined : subgroupAssignments.find((entry) => entry.pricingType === "workstation")?.subgroups, version: nextReplacementVersion("workstation", workstationReplacement) });
    else if (sectionActions.workstation === "clear") setWorkstationReplacement({ pricing: [], rows: [], version: nextReplacementVersion("workstation", workstationReplacement) });
    if (sectionActions.baseModel === "apply") setBaseModelReplacement({ groups: baseModelGroups, rows: baseModel.rows, flatSubgroups, version: nextReplacementVersion("baseModel", baseModelReplacement) });
    else if (sectionActions.baseModel === "clear") setBaseModelReplacement({ groups: [], rows: [], flatSubgroups: undefined, version: nextReplacementVersion("baseModel", baseModelReplacement) });
    if (sectionActions.category === "apply") setCategoryReplacement({ groups: category.groups, version: nextReplacementVersion("category", categoryReplacement) });
    else if (sectionActions.category === "clear") setCategoryReplacement({ groups: [], version: nextReplacementVersion("category", categoryReplacement) });
    if (sectionActions.modular === "apply") setModularReplacement({ groups: modular.groups, version: nextReplacementVersion("modular", modularReplacement) });
    else if (sectionActions.modular === "clear") setModularReplacement({ groups: [], version: nextReplacementVersion("modular", modularReplacement) });
    if (sectionActions.accessory === "apply") setAccessoryReplacement({ groups: accessories.groups, version: nextReplacementVersion("accessory", accessoryReplacement) });
    else if (sectionActions.accessory === "clear") setAccessoryReplacement({ groups: [], version: nextReplacementVersion("accessory", accessoryReplacement) });
    lastApplyVersionsRef.current = appliedVersions;
    const modularMessage = applyDraft.pricing.modularGroups.length && !modular.compatible
      ? ` Modular Pricing was not applied because the detected modular groups use incompatible price-category columns. ${modular.errors.join(" ")}`
      : "";
    const modularWarnings = modular.warnings.length ? ` ${modular.warnings.join(" ")}` : "";
    const accessoryMessage = [...accessories.errors, ...accessories.warnings].length ? ` ${[...accessories.errors, ...accessories.warnings].join(" ")}` : "";
    const mappingWarnings = [...workstation.warnings, ...baseModel.warnings, ...category.warnings].length
      ? ` ${[...workstation.warnings, ...baseModel.warnings, ...category.warnings].join(" ")}`
      : "";
    if (applyDraft.materialSuggestions.length) setMaterialSuggestions((current) => mergeManufacturerFinishGuidance(current, applyDraft.materialSuggestions));
    const manualSuggestions = `${applyDraft.materialSuggestions.length ? " Manufacturer finish guidance was added. It does not create Material Library records." : ""}${applyDraft.linkedFamilySuggestions.length ? " Linked product family suggestions require manual review/linking." : ""}`;
    const appliedAny = workstation.rows.length || baseModel.rows.length || baseModel.groups.length || category.groups.length || modular.compatible && modular.groups.length || accessories.groups.length;
    setExpandedSections((current) => ({ ...current, pricing: true }));
    const importedSubs = resolveImportedSubCategories(applyDraft.subCategories, subCategoryImportContext); if (importedSubs.ids.length) setAppendSubRequest((current) => ({ nonce: current.nonce + 1, ids: importedSubs.ids })); const imageChoices = draftSubCategoryImageChoices(applyDraft.subCategoryImages, mcpDraft?.productImageRows, (name) => resolveImportedSubCategories([name], subCategoryImportContext).ids[0]); if (Object.keys(imageChoices).length) setCategoryImageRequest((current) => ({ nonce: current.nonce + 1, choices: imageChoices })); const subCategoryNotice = importedSubs.warnings.length ? ` ${importedSubs.warnings.join(" ")}` : importedSubs.ids.length ? " Sub categories from the file were added to the form." : "";
    const filledDetails = template ? 0 : fillEmptyTemplateDetails(applyDraft);
    setApprovedSmartDraft(applyDraft); setSmartSetupNotice((filledDetails ? `Product details from the file filled ${filledDetails} empty field${filledDetails === 1 ? "" : "s"}. ` : "") + `${appliedAny ? "AI draft applied to supported Product Template pricing. Review all values before saving." : "No pricing data was applied."}${modularMessage}${modularWarnings}${accessoryMessage}${mappingWarnings}${manualSuggestions}${subCategoryNotice}`); return true;
  }
  /** A new template takes the file's name, code, specification and other details, but only into fields that are still empty. */
  function fillEmptyTemplateDetails(draft: ProductTemplateDraft): number {
    const form = pricingRef.current?.closest("form");
    if (!form) return 0;
    const values: Record<string, string | null | undefined> = {
      template_name: draft.template.templateName, item_code: draft.template.itemCode, template_code: draft.template.templateCode,
      default_specification: draft.template.specification, description: draft.template.description, origin: draft.template.origin,
      supplier_name: draft.template.supplierName, internal_selection_name: draft.template.internalSelectionName,
    };
    let filled = 0;
    for (const [name, value] of Object.entries(values)) {
      const field = form.elements.namedItem(name);
      if (!value?.trim() || !(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || field.value.trim()) continue;
      field.value = value.trim(); field.dispatchEvent(new Event("input", { bubbles: true })); filled += 1;
    }
    if (filled) setExpandedSections((current) => ({ ...current, details: true }));
    return filled;
  }
  function currentFormSnapshot() {
    const form = pricingRef.current?.closest("form");
    if (!form) return null;
    const data = new FormData(form);
    const fields = ["template_name", "template_code", "item_code", "internal_selection_name", "description", "default_specification", "origin", "supplier_name", "currency", "desking_size_pricing", "variant_pricing", "category_pricing", "modular_item_pricing", "modular_item_pricing_defaults", "accessory_pricing"];
    return Object.fromEntries(fields.map((field) => [field, typeof data.get(field) === "string" ? String(data.get(field)) : ""]));
  }
  function currentSmartWorkspace() { const snapshot = currentFormSnapshot(); return snapshot ? { ...productTemplateFormSmartWorkspace(snapshot, template), sourcePdfStoragePath: smartSourcePdfMeta?.sourcePdfStoragePath, sourcePdfFileName: smartSourcePdfMeta?.sourcePdfFileName } : null; }
  function applyManufacturerPricingState(state: Pick<ManufacturerFieldPatchState, "deskingSizePricing" | "variantPricing" | "categoryPricing" | "modularPricing" | "accessoryPricing">, affected: Set<string>) {
    if (affected.has("workstation")) setWorkstationReplacement((current) => ({ pricing: state.deskingSizePricing, rows: [], version: (current?.version ?? 0) + 1 }));
    if (affected.has("base_model")) {
      const normalized = baseModelPricingGroups<VariantPricingRow>(state.variantPricing);
      const legacy = normalized.find((group) => group.isSyntheticLegacyGroup);
      setBaseModelReplacement((current) => ({ groups: normalized.filter((group) => !group.isSyntheticLegacyGroup), rows: legacy?.items ?? [], flatSubgroups: legacy?.subgroups, version: (current?.version ?? 0) + 1 }));
    }
    if (affected.has("category_matrix")) setCategoryReplacement((current) => ({ groups: state.categoryPricing as CategoryPricingRow[], version: (current?.version ?? 0) + 1 }));
    if (affected.has("modular")) setModularReplacement((current) => ({ groups: state.modularPricing as CategoryPricingRow[], version: (current?.version ?? 0) + 1 }));
    if (affected.has("accessory")) setAccessoryReplacement((current) => ({ groups: state.accessoryPricing as AccessoryPricingRow[], version: (current?.version ?? 0) + 1 }));
  }
  function applyManufacturerPrices(patches: ManufacturerPriceDifference[], checkRelease: string | null) {
    const snapshot = currentFormSnapshot();
    if (!snapshot) return { ok: false as const, message: "Current Product Template form state is unavailable." };
    const result = applyManufacturerPricePatches(manufacturerPricingFormStateFromSnapshot(snapshot), patches);
    if (!result.ok) return { ok: false as const, message: result.errors.join(" ") };
    applyManufacturerPricingState(result.state, new Set(patches.map((patch) => patch.pricingType)));
    if (template && !onSubmitAction && patches.length) setPricesOnlyCheckRelease(checkRelease);
    setExpandedSections((current) => ({ ...current, pricing: true }));
    setSmartSetupNotice(`${patches.length} manufacturer price field${patches.length === 1 ? "" : "s"} applied locally. Save the Product Template to persist.`);
    return { ok: true as const };
  }
  function applyManufacturerFields(patches: ManufacturerFieldPatch[], actions: ManufacturerItemAction[]) {
    const snapshot = currentFormSnapshot(); const form = pricingRef.current?.closest("form");
    if (!snapshot || !form) return { ok: false as const, message: "Current Product Template form state is unavailable." };
    const result = actions.length ? applyManufacturerUpdateActions(snapshot, patches, actions) : applyManufacturerFieldPatches(snapshot, patches);
    if (!result.ok) return { ok: false as const, message: result.errors.join(" ") };
    applyManufacturerPricingState(result.state, new Set([...patches.filter((patch) => patch.scope === "row").map((patch) => patch.section), ...actions.map((action) => action.kind === "add" ? action.destination : action.item.existing.pricingType)]));
    Object.entries(result.state.templateValues).forEach(([name, value]) => {
      const field = form.elements.namedItem(name);
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) { field.value = value; field.dispatchEvent(new Event("input", { bubbles: true })); }
    });
    setExpandedSections((current) => ({ ...current, details: patches.some((patch) => patch.scope === "template") || current.details, pricing: patches.some((patch) => patch.scope === "row") || current.pricing }));
    const count = patches.length + actions.length; setSmartSetupNotice(`${count} manufacturer change${count === 1 ? "" : "s"} applied locally. Save the Product Template to persist.`);
    return { ok: true as const };
  }
  // Edit-in-Smart-Setup "Save Changes": the form is submitted (once) only after EVERY replaced section has reported its replacement
  // version as committed to its own form inputs (see useReplacementCommitSignal). No timers, frame counts, or polling.
  const smartSaveRef = useRef<{ id: number; tracker: ReturnType<typeof createSmartSaveTracker> } | null>(null);
  const smartSaveSeq = useRef(0);
  const [smartSaveReady, setSmartSaveReady] = useState(0);
  const notifyReplacementCommitted = useCallback((section: string, version: number) => {
    const pending = smartSaveRef.current;
    if (pending?.tracker.committed(section, version)) setSmartSaveReady(pending.id);
  }, []);
  useEffect(() => {
    if (!smartSaveReady) return;
    const pending = smartSaveRef.current;
    if (!pending || pending.id !== smartSaveReady) return;
    smartSaveRef.current = null;
    // Report only: the modal covers the form, so it must be told what the submit below does.
    const imageCountToUpload = Object.keys(pendingRowImagesRef.current).length + Object.keys(pendingSubgroupImagesRef.current).length;
    smartSave.step(imageCountToUpload ? `Uploading images 0 of ${imageCountToUpload}...` : "Saving template...");
    pricingRef.current?.closest("form")?.requestSubmit();
    // The browser blocks the submit without telling the modal when a field is invalid.
    if (pricingRef.current?.closest("form")?.matches(":invalid") !== false) smartSave.fail(SMART_SAVE_INVALID_FIELDS_MESSAGE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smartSaveReady]);
  const requestIncrementalSmartDraftApply = (draft: ProductTemplateDraft, routingPlan?: SmartSetupReviewRoutingPlan, confirmed = false, images: PendingProductTemplateRowImage[] = [], subgroupAssignments: SmartAppliedPricingSubgroups[] = [], subgroupImages: PendingProductTemplateSubgroupImage[] = [], sourcePdfMeta?: { sourcePdfStoragePath?: string; sourcePdfFileName?: string }) => {
    void confirmed;
    const current = currentSmartWorkspace();
    const currentDraft = current ? draftForSmartSetupReviewApply(current.draft, current.plan) : null;
    const nextDraft = routingPlan ? draftForSmartSetupReviewApply(draft, routingPlan) : draft;
    const changed: SmartSetupPricingSection[] = currentDraft ? [
      JSON.stringify(mapDraftWorkstationPricing(currentDraft)) !== JSON.stringify(mapDraftWorkstationPricing(nextDraft)) ? "workstation" : null,
      JSON.stringify(mapDraftBaseModelPricing(currentDraft, smartReviewMatrixOverrides(current!.plan))) !== JSON.stringify(mapDraftBaseModelPricing(nextDraft, routingPlan ? smartReviewMatrixOverrides(routingPlan) : undefined)) ? "baseModel" : null,
      JSON.stringify(mapDraftPriceMatricesToCategoryGroups(currentDraft, smartReviewMatrixOverrides(current!.plan))) !== JSON.stringify(mapDraftPriceMatricesToCategoryGroups(nextDraft, routingPlan ? smartReviewMatrixOverrides(routingPlan) : undefined)) ? "category" : null,
      JSON.stringify(mapDraftModularPricing(currentDraft)) !== JSON.stringify(mapDraftModularPricing(nextDraft)) ? "modular" : null,
      JSON.stringify(mapDraftOptionGroupsToAccessories(currentDraft, current!.plan)) !== JSON.stringify(mapDraftOptionGroupsToAccessories(nextDraft, routingPlan)) ? "accessory" : null,
    ].filter((section): section is SmartSetupPricingSection => section !== null) : ["workstation", "baseModel", "category", "modular", "accessory"];
    return requestSmartDraftApply(draft, routingPlan, true, images, subgroupAssignments, subgroupImages, sourcePdfMeta, true, changed);
  };
  const claudeProductContext: ProductChangeContext | undefined = mcpDraft?.changes && template ? {
    brandId: selectedBrandId || null,
    mainCategoryId: liveMainCategoryId || null,
    subCategoryIds: [...(template.sub_category_id ? [template.sub_category_id] : []), ...(template.extra_sub_category_ids ?? []).filter((id) => id !== template.sub_category_id)],
    slotFilled: Array.from({ length: PRODUCT_PHOTO_SLOTS }, (_value, index) => Boolean(liveImageSlots.find((slot) => slot.field === productPhotoSlotField(index + 1))?.value)),
    categoryImages: template.category_image_slots ?? {},
    categories,
    uploadedPhotos: new Set((mcpDraft.productPhotos ?? []).map((photo) => photo.rowId)),
  } : undefined;
  const applyClaudeProductPlan = (plan: ProductChangePlan, photoUrls: Record<string, string>) => new Promise<{ placed: number; failed: number }>((resolve) => {
    if (plan.subCategoryIds) { const ids = plan.subCategoryIds; setReplaceSubRequest((current) => ({ nonce: current.nonce + 1, ids })); }
    const choices = Object.fromEntries(Object.entries(plan.subCategoryImages).map(([id, slot]) => [id, productPhotoSlotField(slot)]));
    if (Object.keys(choices).length) setCategoryImageRequest((current) => ({ nonce: current.nonce + 1, choices }));
    const photos = plan.photos.flatMap((photo) => photoUrls[photo.photo] ? [{ field: productPhotoSlotField(photo.slot), url: photoUrls[photo.photo] }] : []);
    const missing = plan.photos.length - photos.length;
    if (!photos.length) { resolve({ placed: 0, failed: missing }); return; }
    setClaudePhotoRequest((current) => ({ nonce: (current?.nonce ?? 0) + 1, photos, onDone: (placed, failed) => resolve({ placed, failed: failed + missing }) }));
  });
  const requestSaveSmartChanges = (draft: ProductTemplateDraft, routingPlan?: SmartSetupReviewRoutingPlan, confirmed = false, images: PendingProductTemplateRowImage[] = [], subgroupAssignments: SmartAppliedPricingSubgroups[] = [], subgroupImages: PendingProductTemplateSubgroupImage[] = [], sourcePdfMeta?: { sourcePdfStoragePath?: string; sourcePdfFileName?: string }) => {
    smartSaveRef.current = null; // a retry discards a stale handoff; the incremental diff makes re-applying idempotent
    const response = requestIncrementalSmartDraftApply(draft, routingPlan, confirmed, images, subgroupAssignments, subgroupImages, sourcePdfMeta);
    if (Array.isArray(response)) return response;
    const id = smartSaveSeq.current + 1;
    smartSaveSeq.current = id;
    const tracker = createSmartSaveTracker(lastApplyVersionsRef.current);
    smartSaveRef.current = { id, tracker };
    smartSave.begin("Preparing changes...");
    if (tracker.readyNow()) setSmartSaveReady(id);
    return "pending" as const; // Smart Setup stays open until the submit hands off to the update action
  };
  const updatePricingData = useCallback((section: keyof SmartSetupSectionPresence, hasData: boolean) => {
    setCurrentPricingData((current) => current[section] === hasData ? current : { ...current, [section]: hasData });
  }, []);
  // Counts the images in the form, including ones added but not saved yet.
  const imageCount = liveImageSlots.filter((slot) => Boolean(slot.value)).length;
  useEffect(() => {
    if (focusSection !== "pricing") {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      pricingRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [focusSection, template?.id]);

  function setAllSectionsOpen(nextValue: boolean) {
    setExpandedSections({
      smartSetup: nextValue,
      details: nextValue,
      advanced: nextValue,
      gallery: nextValue,
      pricing: nextValue,
    });
  }

  function handleInvalidFieldName(fieldName: string) {
    if ([
      "brand_id",
      "main_category_id",
      "sub_category_id",
      "template_name",
      "item_code",
      "default_specification",
    ].includes(fieldName)) {
      setExpandedSections((current) => ({ ...current, details: true }));
      return;
    }

    if ([
      "internal_selection_name",
      "template_code",
      "origin",
      "supplier_name",
      "description",
      "price_notes",
    ].includes(fieldName)) {
      setExpandedSections((current) => ({ ...current, advanced: true }));
      return;
    }

    if ([
      "reference_image_url",
      ...proposedImageSlots.map((slot) => slot.field),
    ].includes(fieldName)) {
      setExpandedSections((current) => ({ ...current, gallery: true }));
      return;
    }

    if (["unit_label", "currency", "default_unit_price"].includes(fieldName)) {
      setExpandedSections((current) => ({ ...current, pricing: true }));
      return;
    }

    if ([
      "desking_size_pricing",
      "variant_pricing",
      "accessory_pricing",
      "category_pricing",
    ].includes(fieldName)) {
      setExpandedSections((current) => ({ ...current, pricing: true }));
    }
  }

  const baseSubmitAction = onSubmitAction ?? (submitMode === "update" ? updateProductTemplate : createProductTemplate);
  const submitWithPendingImages = async (formData: FormData) => {
    preserveFailedSave.current = true;
    setSaveError(null);
    // Re-validate the exact final "accessory_pricing" payload the hidden input submitted - the same
    // shared check the server parser uses - so a dangling option_item Required Companion reference is
    // blocked here instead of round-tripping to the server. Never auto-fixed; nothing is stripped or
    // restored, and createProductTemplate/updateProductTemplate is not called when issues remain.
    const rawAccessoryPricing = formData.get("accessory_pricing");
    if (typeof rawAccessoryPricing === "string" && rawAccessoryPricing) {
      let parsedAccessoryGroups: unknown;
      try {
        parsedAccessoryGroups = JSON.parse(rawAccessoryPricing);
      } catch {
        parsedAccessoryGroups = [];
      }
      const finalAccessoryReferenceIssues = accessoryPricingReferenceIssues(Array.isArray(parsedAccessoryGroups) ? parsedAccessoryGroups : []);
      if (finalAccessoryReferenceIssues.length) {
        handleInvalidFieldName("accessory_pricing");
        const message = `Template was not saved. ${finalAccessoryReferenceIssues[0].message} Fix this, then press Save again.`;
        setSaveError(message);
        smartSave.fail(message);
        return;
      }
    }

    // Images go straight from the browser to Storage (the user's own session); the save request carries only their paths.
    const rowImages = Object.values(pendingRowImagesRef.current), subgroupImages = Object.values(pendingSubgroupImagesRef.current);
    const rowKey = (image: (typeof rowImages)[number]) => `row\u0000${image.pricingType}\u0000${image.rowId}`;
    const subgroupKey = (image: (typeof subgroupImages)[number]) => `subgroup\u0000${image.pricingType}\u0000${image.groupId}\u0000${image.subgroupId}`;
    const staged = await uploadStagedImages({
      entries: [...rowImages.map((image) => ({ key: rowKey(image), file: image.file })), ...subgroupImages.map((image) => ({ key: subgroupKey(image), file: image.file }))],
      cache: stagedUploadsRef.current,
      upload: async (file, path) => {
        const { error } = await createBrowserSupabase().storage.from(STAGED_IMAGE_BUCKET).upload(path, file, { contentType: file.type, cacheControl: "3600", upsert: true });
        if (error) throw new Error(error.message || "storage error");
      },
      onProgress: (done, total) => { const progress = total ? `Uploading images ${done} of ${total}...` : null; setImageProgress(progress); if (progress) smartSave.step(progress); },
    });
    setImageProgress(null);
    if (!staged.ok) { setSaveError(staged.message); smartSave.fail(staged.message); return; } // staged work stays in the form; nothing was sent
    smartSave.step("Saving template...");
    formData.set("pending_row_references", JSON.stringify(rowImages.map((image) => ({ pricingType: image.pricingType, rowId: image.rowId, stagedPath: staged.paths.get(rowKey(image)) }))));
    formData.set("pending_subgroup_references", JSON.stringify(subgroupImages.map((image) => ({ pricingType: image.pricingType, groupId: image.groupId, subgroupId: image.subgroupId, stagedPath: staged.paths.get(subgroupKey(image)) }))));
    if (smartSourcePdfMeta?.sourcePdfStoragePath) formData.set("temporary_source_pdf_path", smartSourcePdfMeta.sourcePdfStoragePath);
    let result: Awaited<ReturnType<typeof baseSubmitAction>>;
    try { result = await baseSubmitAction(formData); }
    catch (error) { if (isFrameworkRedirect(error)) { await smartSave.redirected(error); throw error; } preserveFailedSave.current = true; setSaveError(SAVE_REQUEST_FAILED_MESSAGE); smartSave.fail(SAVE_REQUEST_FAILED_MESSAGE); return; }
    if (result && !result.ok) {
      preserveFailedSave.current = true;
      setSaveError(result.message);
      smartSave.fail(result.message);
      return;
    }
    preserveFailedSave.current = false;
    await smartSave.saved();
    if (smartSourcePdfMeta?.sourcePdfStoragePath) {
      const cleanup = await deleteTemporaryProductSource(smartSourcePdfMeta.sourcePdfStoragePath);
      if (cleanup.ok) setSmartSourcePdfMeta(null);
      else setSmartSetupNotice("Product Template saved. Temporary source PDF cleanup could not be completed.");
    }
  };
  const cleanupTemporarySourceOnCancel = () => { if (smartSourcePdfMeta?.sourcePdfStoragePath) void deleteTemporaryProductSource(smartSourcePdfMeta.sourcePdfStoragePath); };

  return (
    <TemplateFormShell
      action={submitWithPendingImages}
      formRef={guardFormReset}
      preventReset={() => preserveFailedSave.current}
      cancelHref={onCancel ? undefined : returnTo}
      initialMessage={initialMessage}
      onInvalidFieldName={handleInvalidFieldName}
      onCancel={onCancel}
      onCancelStart={cleanupTemporarySourceOnCancel}
      pendingLabel={submitMode === "update" ? "Saving template..." : "Adding template..."}
      pendingMessage={submitMode === "update" ? "Saving template..." : "Adding product to library..."}
      submitLabel={submitMode === "update" ? "Save template" : "Add template"}
    >
      <input type="hidden" name="id" value={templateId} />
      {template ? <input type="hidden" name="expected_pricing_version" value={template.pricing_version ?? ""} /> : null}
      {pricesOnlyCheckRelease !== undefined ? <>
        <input type="hidden" name="prices_only_applied" value="1" />
        <input type="hidden" name="prices_only_check_release" value={pricesOnlyCheckRelease ?? ""} />
      </> : null}
      {imageProgress ? <p role="status" className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-800">{imageProgress}</p> : null}
      {saveError ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">{saveError}</p> : null}
      <input type="hidden" name="return_to" value={returnTo} />
      {extraHiddenFields}
      {/* A "changes" draft is marked applied only once something from it was used (Use ticked); a plain save leaves it open. */}
      {mcpDraft && (!mcpDraft.changes || claudeChangesUsed) ? <input type="hidden" name="mcp_draft_id" value={mcpDraft.id} /> : null}
      <FormSection
        title="Smart Product Setup"
        description="Use external AI to plan, extract, and review manufacturer product data before saving."
        className="border-emerald-200 bg-emerald-50/40"
        isOpen={expandedSections.smartSetup}
        onToggle={() => setExpandedSections((current) => ({ ...current, smartSetup: !current.smartSetup }))}
        summary={!expandedSections.smartSetup ? "AI planning, extraction, import & update tools. 4 AI tools available." : undefined}
      >
        <div className="space-y-3 md:col-span-2 xl:col-span-3">
          {template?.id && submitMode === "update" ? <section className="rounded-lg border-2 border-emerald-600 bg-white p-3"><h3 className="text-xs font-bold tracking-wide text-emerald-950">EDIT IN SMART SETUP</h3><p className="mt-1 text-xs text-zinc-700">Open this saved Product Template in Smart Setup to review pricing groups, accessories, and add more JSON. No PDF required.</p>{mcpDraft?.changes ? <p className="mt-2 rounded-md border border-emerald-400 bg-emerald-50 px-2 py-1.5 text-xs font-semibold text-emerald-950" data-testid="claude-changes-waiting">Changes from Claude are waiting: {mcpDraft.changes.length} change{mcpDraft.changes.length === 1 ? "" : "s"}, {mcpDraft.images?.length ?? 0} row photo{(mcpDraft.images?.length ?? 0) === 1 ? "" : "s"}{mcpDraft.productPhotos?.length ? `, ${mcpDraft.productPhotos.length} product photo${mcpDraft.productPhotos.length === 1 ? "" : "s"}` : ""}. Open Edit in Smart Setup, tick what to use, press Use ticked, then Save Changes. {claudeChangesUsed ? "Used: press Save Changes to keep them." : "Saving before Use ticked keeps nothing and leaves the draft open."}</p> : null}<div className="mt-3"><SmartProductJsonImport selectedBrandId={selectedBrandId} brands={brands.map((brand) => ({ id: brand.id, name: brand.name }))} savedBrandId={template?.brand_id} onBrandChange={setSelectedBrandId} mode="edit_existing" templateId={template.id} templateName={template.template_name} buttonLabel="Edit in Smart Setup" loadInitialWorkspace={currentSmartWorkspace} onRequestApply={requestSaveSmartChanges} saveFeedback={smartSave} claudeChanges={mcpDraft?.changes ? { title: mcpDraft.title, patches: mcpDraft.changes, images: mcpDraft.images ?? [], productPhotos: mcpDraft.productPhotos ?? [], productContext: claudeProductContext, onApplyProduct: applyClaudeProductPlan, onUsed: () => setClaudeChangesUsed(true) } : undefined} /></div></section> : null}{!template && (approvedSmartDraft || Object.values(currentPricingData).some(Boolean)) ? <section className="rounded-lg border-2 border-emerald-600 bg-white p-3" data-testid="new-template-smart-setup-review"><h3 className="text-xs font-bold tracking-wide text-emerald-950">REVIEW IN SMART SETUP</h3><p className="mt-1 text-xs text-zinc-700">Open what is applied to this new template in Smart Setup to review pricing groups, accessories and images, or add more JSON. Changes go back to this form; nothing is saved until you press Add template.</p><div className="mt-3"><SmartProductJsonImport selectedBrandId={selectedBrandId} brands={brands.map((brand) => ({ id: brand.id, name: brand.name }))} onBrandChange={setSelectedBrandId} mode="edit_existing" templateName="New template" buttonLabel="Edit in Smart Setup" loadInitialWorkspace={currentSmartWorkspace} subCategoryContext={subCategoryImportContext} onRequestApply={requestIncrementalSmartDraftApply} /></div></section> : null}
          <section className="rounded-lg border border-zinc-200 bg-white/80 p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2"><div><h3 className="text-xs font-bold tracking-wide text-zinc-900">AI PROMPT TOOLS</h3><p className="mt-1 text-xs text-zinc-600">Prepare instructions to use with ChatGPT, Gemini, Claude, or another LLM.</p></div><span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-600">External AI</span></div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3"><div className="flex items-center gap-2"><span className="flex size-5 items-center justify-center rounded-full border border-zinc-300 bg-white text-[10px] font-bold text-zinc-700">1</span><p className="text-sm font-semibold text-zinc-900">Setup Planning</p></div><p className="mt-1 text-xs text-zinc-600">Plan product splits, pages &amp; batches.</p><p className="mt-1 text-[11px] text-zinc-500">Returns a setup plan — not JSON. Best for large or complicated price lists.</p><div className="mt-3"><CopyAiSetupPlanningPrompt /></div></div>
              <div className="rounded-md border border-emerald-200 bg-emerald-50/60 p-3"><div className="flex items-center gap-2"><span className="flex size-5 items-center justify-center rounded-full bg-emerald-700 text-[10px] font-bold text-white">2</span><p className="text-sm font-semibold text-emerald-950">Extract Product Data</p></div><p className="mt-1 text-xs text-emerald-900">Generate ProductTemplateDraft JSON for selected product/pages.</p><p className="mt-1 text-[11px] text-emerald-800">Use after deciding which product/pages to extract.</p><div className="mt-3"><CopyAiExtractionPrompt onFocusChange={setSelectedExtractionFocus} /></div></div>
            </div>
          </section>
          <div className="flex justify-center text-sm font-semibold text-emerald-700" aria-hidden="true">↓</div>
          <section className="rounded-lg border border-emerald-200 bg-white/80 p-3">
            <div><h3 className="text-xs font-bold tracking-wide text-emerald-950">IMPORT &amp; UPDATE</h3><p className="mt-1 text-xs text-emerald-900">Review AI-generated JSON before applying it to this Product Template.</p></div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div className="rounded-md border border-emerald-300 bg-emerald-50 p-3"><div className="flex items-center gap-2"><span className="flex size-5 items-center justify-center rounded-full bg-emerald-700 text-[10px] font-bold text-white">3</span><p className="text-sm font-semibold text-emerald-950">Import &amp; Review JSON</p></div><p className="mt-1 text-xs text-emerald-900">Paste new AI extraction.</p>{mcpDraft && !template ? <p className="mt-2 rounded-md border border-emerald-400 bg-white px-2 py-1.5 text-xs font-semibold text-emerald-950">Draft from Claude: {mcpDraft.title}. It opens already checked, with Claude&apos;s images. Look it over (Try a configuration shows a model&apos;s accessories and total), press Apply to Product Template, then Add template.</p> : null}<div className="mt-3"><SmartProductJsonImport initialRawJson={mcpDraft && !template ? mcpDraft.json : undefined} imageHints={mcpDraft && !template ? mcpDraft.imageHints : undefined} draftImages={mcpDraft && !template ? mcpDraft.images : undefined} selectedBrandId={selectedBrandId} brands={brands.map((brand) => ({ id: brand.id, name: brand.name }))} savedBrandId={template?.brand_id} onBrandChange={setSelectedBrandId} buttonLabel="Import & Review JSON" restoreAppliedJson={Boolean(saveError)} focus={selectedExtractionFocus} subCategoryContext={subCategoryImportContext} onRequestApply={requestSmartDraftApply} /></div></div>
              {template || approvedSmartDraft ? <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3"><p className="text-sm font-semibold text-zinc-900">Update Existing Template</p><p className="mt-1 text-xs text-zinc-600">Add data or update saved content.</p>{mcpDraft && template && !mcpDraft.changes ? <p className="mt-2 rounded-md border border-emerald-400 bg-white px-2 py-1.5 text-xs font-semibold text-emerald-950">{mcpDraft.kind === "template_update" ? `Changes from Claude: ${mcpDraft.title}. Review current vs new in Selected Sections, tick what to apply, then press Save. Nothing is deleted.` : `New prices from Claude: ${mcpDraft.title}. Review old vs new in Prices Only, apply, then press Save.`}</p> : null}<div className="mt-3"><SmartProductJsonImport initialPricesOnlyJson={mcpDraft && template && mcpDraft.kind !== "template_update" && !mcpDraft.changes ? mcpDraft.json : undefined} initialSelectedSectionsJson={mcpDraft && template && mcpDraft.kind === "template_update" && !mcpDraft.changes ? mcpDraft.json : undefined} selectedBrandId={selectedBrandId} brands={brands.map((brand) => ({ id: brand.id, name: brand.name }))} savedBrandId={template?.brand_id} onBrandChange={setSelectedBrandId} buttonLabel="Update Existing Template" loadInitialWorkspace={currentSmartWorkspace} onApplyManufacturerFields={applyManufacturerFields} onApplyManufacturerPrices={applyManufacturerPrices} priceHistoryBrandId={template && !onSubmitAction ? selectedBrandId : undefined} subCategoryContext={subCategoryImportContext} onRequestApply={requestIncrementalSmartDraftApply} /></div></div> : null}
            </div>
            <p className="mt-3 rounded-md border border-emerald-100 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-950"><span className="font-semibold">Information:</span> Nothing is saved until you apply the reviewed data and save the Product Template.</p>
          </section>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-emerald-100 bg-white/60 px-3 py-2 text-xs text-emerald-950"><span className="font-semibold">1&nbsp; Copy Prompt</span><span aria-hidden="true">→</span><span className="font-semibold">2&nbsp; Generate JSON</span><span aria-hidden="true">→</span><span className="font-semibold">3&nbsp; Import &amp; Review</span><span aria-hidden="true">→</span><span className="font-semibold">4&nbsp; Apply &amp; Save</span><span className="text-emerald-800">Use Setup Planning first for complex price lists.</span></div>
        </div>
      </FormSection>
      {smartSetupNotice ? <details className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950"><summary className="cursor-pointer font-semibold">AI data applied. {smartSetupNotice.includes("No pricing data") ? "Review the result." : "Show notes."}</summary><p className="mt-2 text-xs leading-5">{smartSetupNotice}</p></details> : null}
      {!template && importDraft && importMode === "new" ? (
        <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950 shadow-sm">
          <p className="font-semibold">Quotation row imported into the existing Add Template form.</p>
          <p className="mt-1 text-xs leading-5 text-emerald-900">
            Review the normal Product Library form below, then save when you are ready.
          </p>
        </section>
      ) : null}
      {compactAccordionMode ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setAllSectionsOpen(true)}
            className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-emerald-500 hover:text-emerald-900"
          >
            Expand all
          </button>
          <button
            type="button"
            onClick={() => setAllSectionsOpen(false)}
            className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-emerald-500 hover:text-emerald-900"
          >
            Collapse all
          </button>
        </div>
      ) : null}
      {showExistingImportBanner && existingImportDraft ? (
        <TemplateImportBanner
          cancelHref={cancelTemplateImportHref({
            returnTo,
            templateId,
          })}
          importDraft={existingImportDraft}
          templateId={templateId}
        />
      ) : null}
      <FormSection
        title="Product Details"
        description="Set the core product identity and category placement."
        isOpen={expandedSections.details}
        onToggle={compactAccordionMode ? () => setExpandedSections((current) => ({ ...current, details: !current.details })) : undefined}
        summary={compactAccordionMode
          ? [template?.template_name, selectedBrand?.name].filter(Boolean).join(" / ") || "Basic product identity and notes."
          : undefined}
      >
        {existingImportDraft ? (
          <div className="md:col-span-2 xl:col-span-3">
            <TemplateImportActionButton
              action="basic"
              draft={existingImportDraft}
              label="Use specification / dimension"
              templateId={templateId}
            />
          </div>
        ) : null}
        <TemplateCategoryFields
          allowQuickCreate={!template}
          brands={brands.map((brand) => ({ id: brand.id, name: brand.name }))}
          categories={categories}
          defaultBrandId={selectedBrandId}
          defaultMainCategoryId={selectedMainCategoryId}
          defaultSubCategoryId={selectedSubCategoryId}
          defaultExtraSubCategoryIds={template?.extra_sub_category_ids}
          imageOptions={liveImageOptions(liveImageSlots, template as unknown as HeroTemplate | null)}
          defaultCategoryImages={template?.category_image_slots}
          appendSubRequest={appendSubRequest}
          replaceSubRequest={replaceSubRequest}
          categoryImageRequest={categoryImageRequest}
          onMainChange={setLiveMainCategoryId}
          onBrandChange={setSelectedBrandId}
        />
        <Field
          name="template_name"
          label="Item Name / Template Name"
          defaultValue={template?.template_name ?? (allowImportPrefill ? importDraft?.item_name_snapshot ?? importDraft?.model_snapshot : null)}
          required
        />
        <Field
          name="item_code"
          label="Item Code"
          defaultValue={template?.item_code ?? (allowImportPrefill ? importDraft?.item_code_snapshot : null)}
        />
        <TextArea
          name="default_specification"
          label="Technical Specification"
          defaultValue={template?.default_specification ?? (allowImportPrefill
            ? appendedImportSpecification(importDraft?.specification_snapshot, importDraft?.size_snapshot)
            : null)}
        />
        <div className="rounded-md border border-dashed border-zinc-200 bg-zinc-50 p-3 text-xs leading-5 text-zinc-500 md:col-span-2 xl:col-span-1">
          Dimension is calculated from workstation size pricing when available.
          Finish and accessory choices still come from Template Options.
        </div>
      </FormSection>

      <FormSection
        title="Advanced Details"
        description="Additional internal, supplier, origin, description, and pricing-note fields."
        isOpen={expandedSections.advanced}
        onToggle={() => setExpandedSections((current) => ({ ...current, advanced: !current.advanced }))}
      >
        <Field
          name="template_code"
          label="Template Code"
          defaultValue={template?.template_code ?? (allowImportPrefill ? importDraft?.item_code_snapshot : null)}
        />
        <Field
          name="internal_selection_name"
          label="Internal Selection Name"
          defaultValue={template?.internal_selection_name}
          placeholder="Vintage Executive / Vintage Conference / Vintage Visitor"
          hint="Used only inside the software to help users identify similar templates. Client documents still use Item Name / Template Name."
        />
        <TextArea
          name="description"
          label="Product Description"
          defaultValue={template?.description ?? (allowImportPrefill ? quotationRowImportDescription(importDraft ?? null) : null)}
        />
        <Field
          name="origin"
          label="Origin override"
          defaultValue={template?.origin ?? (allowImportPrefill ? importDraft?.origin_snapshot : null)}
        />
        <Field
          name="supplier_name"
          label="Supplier override"
          defaultValue={template?.supplier_name ?? (allowImportPrefill ? importDraft?.supplier_name_snapshot : null)}
        />
        <TextArea
          name="price_notes"
          label="Pricing / Formula Notes"
          defaultValue={template?.price_notes}
        />
      </FormSection>

      <input type="hidden" name="material_suggestions" value={JSON.stringify(materialSuggestions)} />
      <div className="px-5 pb-5"><ManufacturerFinishGuidancePanel guidance={materialSuggestions} onChange={setMaterialSuggestions} />{!materialSuggestions.length ? <details className="rounded-lg border border-zinc-200 bg-white p-3"><summary className="cursor-pointer text-sm font-semibold">Manufacturer Finish Guidance <span className="ml-1 text-xs font-normal text-zinc-500">No guidance groups</span></summary><div className="mt-3"><p className="text-xs text-zinc-500">Manufacturer guidance only. Actual selectable finishes are controlled by the Materials &amp; Finishes setup below.</p><button type="button" onClick={() => setMaterialSuggestions([{ id: crypto.randomUUID(), label: "New finish guidance", notes: null, supplierCodes: [], referenceCodes: [] }])} className="mt-2 text-xs font-semibold text-emerald-900">+ Add guidance group</button></div></details> : null}</div>

      <div ref={pricingRef}>
        <FormSection
          title="Pricing & Configuration"
          description="Set the fallback commercial values and configure detailed product pricing."
          isOpen={expandedSections.pricing}
          onToggle={() => setExpandedSections((current) => ({ ...current, pricing: !current.pricing }))}
          summary={`${templateCurrency} ${Number(template?.default_unit_price ?? 0).toFixed(2)} fallback unit price`}
        >
          <div className="md:col-span-2 xl:col-span-3 grid gap-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 md:grid-cols-4">
          <Field name="unit_label" label="Unit" defaultValue={template?.unit_label ?? (allowImportPrefill ? importDraft?.unit_label : null) ?? "Pc"} />
          <CurrencySelect defaultValue={templateCurrency} />
          <Field name="default_unit_price" label="Default / Fallback Unit Price" type="number" defaultValue={template?.default_unit_price ?? (allowImportPrefill ? importDraft?.unit_price : null) ?? 0} />
          <div className="flex items-end">
            <p className="text-xs leading-5 text-zinc-500">
              Fallback values are used when no applicable detailed pricing configuration is selected.
            </p>
          </div>
          </div>
          <div className="md:col-span-2 xl:col-span-3">
            <div className="mb-4 border-t border-zinc-200 pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Detailed Pricing Setup</p>
            </div>
            <PendingRowReferenceProvider value={{ images: pendingRowImages, remove: removePendingImage, replace: replacePendingImage }}>
            <PendingSubgroupReferenceProvider value={{ images: pendingSubgroupImages, remove: removePendingSubgroupImage, replace: replacePendingSubgroupImage }}>
            <TemplatePricingSections
              key={[
                template?.id ?? "new",
                flattenWorkstationPricingRows(template?.desking_size_pricing ?? []).length,
                flattenBaseModelPricingRows(template?.variant_pricing ?? []).length,
                template?.accessory_pricing?.length ?? 0,
                template?.category_pricing?.length ?? 0,
                (template?.category_pricing ?? []).map((row) => Object.keys(row.prices ?? {}).join(",")).join("|"),
              ].join(":")}
              accessoryPricingRows={template?.accessory_pricing}
              brandDefaultCurrency={brandDefaultCurrency}
              categoryPricingRows={template?.category_pricing}
              compactAccordionMode={compactAccordionMode}
              deskingSizePricingRows={template?.desking_size_pricing}
              importDraft={existingImportDraft}
              templateCurrency={template?.currency}
              templateId={templateId}
              templateIsPersisted={Boolean(template)}
              variantPricingRows={template?.variant_pricing}
              onSectionDataChange={updatePricingData}
              onReplacementCommitted={notifyReplacementCommitted}
              workstationReplacement={workstationReplacement}
              baseModelReplacement={baseModelReplacement}
              categoryReplacement={categoryReplacement}
              modularReplacement={modularReplacement}
              accessoryReplacement={accessoryReplacement}
            />
            </PendingSubgroupReferenceProvider>
            </PendingRowReferenceProvider>
          </div>
        </FormSection>

        <FormSection
          title="Reference Images"
          description="Add product reference images. Click an image card or paste a PNG, JPG, JPEG, or WebP image from the clipboard."
          isOpen={expandedSections.gallery}
          onToggle={() => setExpandedSections((current) => ({ ...current, gallery: !current.gallery }))}
          summary={`${imageCount} images`}
        >
          {existingImportDraft ? (
            <div className="md:col-span-2 xl:col-span-3">
              <TemplateImportActionButton
                action="image"
                draft={existingImportDraft}
                label="Add row image to gallery"
                templateId={templateId}
              />
            </div>
          ) : null}
          <input
            type="hidden"
            name="reference_image_url"
            defaultValue={template?.reference_image_url ?? (allowImportPrefill ? importDraft?.specified_image_url_snapshot : null) ?? ""}
          />
          <div className="md:col-span-2 xl:col-span-3">
            <TemplateReferenceImageFieldManager
              importDraft={existingImportDraft}
              onSlotsChange={setLiveImageSlots}
              initialSlots={proposedImageSlots.map((slot) => ({
                ...slot,
                sessionUploadInfo: null,
                settings: templateImageDisplaySettings(template, slot.field),
                value: templateImageValue(template, slot.field) ?? (
                  slot.field === "proposed_image_url_1" && allowImportPrefill
                    ? importDraft?.proposed_image_url_snapshot ?? importDraft?.specified_image_url_snapshot ?? null
                    : null
                ),
              }))}
              templateExists={Boolean(template)}
              templateId={templateId}
              draftImageUrls={mcpDraft && !template ? mcpDraft.productImages : undefined}
              claudePhotoRequest={claudePhotoRequest}
            />
          </div>
        </FormSection>
      </div>

      {template ? (
        <div
          hidden={!expandedSections.gallery}
          className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Current Gallery</p>
          <div className="mt-3">
            <TemplateDetailImageGallery
              templateId={template.id}
              visibleSlots={proposedImageSlots
                .map((slot) => ({
                  ...slot,
                  settings: templateImageDisplaySettings(template, slot.field),
                  value: templateImageValue(template, slot.field),
                }))
                .filter((slot): slot is typeof slot & { value: string } => Boolean(slot.value))}
            />
          </div>
        </div>
      ) : null}

    </TemplateFormShell>
  );
}
