"use client";

import { blockLinkedFinishServerAdd, buildLinkedFinishSnapshot, linkedFinishQtyWarning } from "@/lib/quotations/linked-finish-snapshot";
import { SupplierCoverageAction } from "./supplier-coverage-popup";
import { ManualPriceLinesButton } from "./manual-price-lines-button";
import { SupplierPriceLinesAction } from "./supplier-price-lines-popup";
import { Fragment, useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState, useTransition, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { addProductTemplateToQuotation } from "@/app/quotations/actions";
import { accessoryVisibilitySelections, finishRowsForVisibleLinks, isMaterialGroupVisibleFor, materialGroupVisibilitySelections } from "@/lib/products/material-group-visibility";
import { linkProductTemplateMaterialGroup } from "@/app/products/templates/actions";
import type { SavedMaterialGroupLink } from "./link-material-group-picker";
import { SaveToMyCollectionButton } from "./save-to-my-collection-button";
import type { LinkedFinishChoice, SavedSetupPlainState } from "@/lib/products/saved-setups/recipe";
import { defaultSetupName } from "@/lib/products/saved-setups/default-name";
import { LINE_RECIPE_FORM_FIELD, buildLineConfigurationRecipe, withConfigurationRecipe } from "@/lib/products/saved-setups/line-recipe";
import { baseModelPlacement } from "@/lib/products/saved-setups/base-model-placement";
import { AddFromClientHistoryButton } from "./add-from-client-history-button";
import { historyDiscountNote, type HistoryDiscount } from "@/lib/quotations/client-history/client-history-view";
import { withHistoryClientFacing } from "@/lib/quotations/client-history/client-history-client-facing";
import type { ClientFacing } from "@/lib/quotations/client-facing-brand";
import { AddFromGalleryButton } from "./add-from-gallery-button";
import { AddFromMyCollectionButton } from "./add-from-my-collection-button";
import { SetupReplayBanner } from "./setup-replay-banner";
import { evaluateSetup, specificationDrift, type SetupProblem } from "@/lib/products/saved-setups/replay";
import type { SavedSetupSpecOverrides } from "@/lib/products/saved-setups/recipe";
import type { SetupForUse } from "@/lib/products/saved-setups/saved-setups-service";
import { listProductTemplateRowReferences } from "@/app/products/templates/row-reference-actions";
import { listProductTemplateSubgroupReferences } from "@/app/products/templates/subgroup-reference-actions";
import {
  createProductTemplateForQuotationModal,
  markTemplatePriceCheckedForQuotationModal,
  updateProductTemplateForQuotationModal,
} from "@/app/products/templates/actions";
import type { ImageDisplaySettings } from "@/components/images/image-adjustment-dialog";
import { ProductTemplateForm } from "@/components/products/product-template-form";
import { ManufacturerFinishGuidancePanel } from "@/components/products/manufacturer-finish-guidance";
import { FinalSpecificationAiControl } from "@/components/quotations/final-specification-ai-control";
import { normalizeManufacturerFinishGuidance } from "@/lib/products/manufacturer-finish-guidance";
import {
  FinishSelectionsEditor,
  LinkedFinishSelectionsEditor,
  type FinishSelectionEditorRow,
  type FinishMaterial,
  type FinishMaterialBrand,
  type FinishMaterialGroup,
  type ProductTemplateMaterialGroupItemLink,
  type ProductTemplateMaterialGroupLink,
} from "@/components/quotations/finish-selections-editor";
import { formatMoney, normalizeCurrency } from "@/lib/currencies";
import { resolveLibraryExchangeRates } from "@/lib/products/library-default-rates";
import {
  IMAGE_PREVIEW_ZOOM_MAX,
  IMAGE_PREVIEW_ZOOM_MIN,
  nextImagePreviewZoomIn,
  nextImagePreviewZoomOut,
  type ImagePreviewZoomMode,
} from "@/lib/quotations/image-preview-zoom";
import { createLocalId, localNow, workspaceItemDisplayPricing, type LocalQuotationItem, type LocalQuotationWorkspace } from "@/lib/local/quotation-workspace";
import { friendlyPriceHealth, productTemplatePriceCheckState } from "@/lib/product-price-check";
import { keepSupplierStatus, newRecordSupplierStatus, withSupplierStatus } from "@/lib/products/supplier-status-record";
import {
  groupedStandardCategoryPricingRows,
} from "@/lib/products/category-pricing-groups";
import {
  isDirectModularPricingGroup,
  isSingleStarterModularGroup,
  modularItemPricingGroups,
  modularPricingDefaultsFromRows,
  modularRowRole,
  modularSelectionFamily,
} from "@/lib/products/modular-pricing";
import { configuratorModes } from "@/lib/quotations/configurator-choosers";
import { applyModularRowQuantity, BASE_MODEL_DISABLED_NOTE, MODULAR_DISABLED_NOTE, modularGroupsExcludeBaseModels, SINGLE_STARTER_HINT, validateModularCompositionGroups } from "@/lib/products/modular-composition";
import { resolveMainAccessoryTargets } from "@/lib/products/main-accessory-targets";
import { accessoryItemPrice, evaluateAccessoryRules, resolveAccessoryCategory, type AccessoryMainCategory } from "@/lib/products/accessory-rule-setup";
import { accessoryApplicabilityTargetKey } from "@/lib/products/accessory-conditional-configuration";
import { flattenBaseModelPricingRows, type BaseModelPricingGroup } from "@/lib/products/base-model-pricing-groups";
import { MATRIX_FAMILY_MISSING_MESSAGE, mixedProductFamilies, productFamilyOptions, selectedProductFamily, type ProductFamilyOption } from "@/lib/products/product-family-options";
import { linkedProductFamilyChange, type LinkedFamilyStored } from "@/lib/products/linked-product-family";
import { linkedAccessoriesToKeep, type LinkedParentRow } from "@/lib/products/linked-default-accessories";
import { linkedAddAnotherLabel, linkedAddSelection, linkedPositionPlaceholder, lowestLinkedPrice, mainProductUnitWidthCm, rowsByWidthMatch, widthMatchedRow } from "@/lib/products/linked-product-suggestions";
import { baseModelPricingSubgroupForRow, baseModelSubgroupReferenceKey } from "@/lib/products/base-model-pricing-subgroups";
import { guidedBaseModelSelection } from "@/lib/quotations/guided-base-model-selection";
import { requiredComponentOverrideReport, requiredCompanionItems, withRequiredOverride, withoutRequiredOverride, type RequiredComponentOverrides } from "@/lib/quotations/required-component-overrides";
import { activeBaseModelPricingGroups, composeSystemAndMainSpecification, isSystemBaseRow, nativeBaseModelTargets, nativeSystemState, normalizeSystemQuantity, remapBaseModelTargetsToOwnerGroups, systemPricingSnapshot, systemSelectedOptionSnapshot } from "@/lib/quotations/native-system-base";
import type { ProductTemplateSubgroupReferencePreview } from "@/lib/products/product-template-subgroup-references";
import type { AccessoryGroupEvaluation } from "@/lib/products/accessory-conditional-configuration";
import { filterCompatibleBaseModelGroups, unionStructuralSupportCompatibleTargets } from "@/lib/products/structural-support-compatibility";
import { defaultProductAccessoryQuantities, evaluateProductAccessorySelection } from "@/lib/quotations/product-accessory-configuration";
import { accessorySuggestedQuantities, nextSuggestedQuantityFills, refreshSuggestedQuantities, type SuggestedQuantityFills } from "@/lib/products/suggested-accessory-quantities";
import { accessoryOptionLabel } from "@/lib/quotations/accessory-option-label";
import { flattenWorkstationPricingRows, workstationPricingGroups } from "@/lib/products/workstation-pricing-groups";
import { variantOptionLabel } from "@/lib/products/variant-option-label";
import { productTemplateRowReferenceKey, selectedRowReferencePreview, type ProductTemplateRowReferencePreview } from "@/lib/products/product-template-row-references";
import { formatRuleMoney, quotationLinePricing, ruleExactAmount, type PricingRule } from "@/lib/quotation-pricing";
import {
  activeAccessoryRows,
  activeVariantRows,
  categoryPriceColumns,
  priceConfiguration,
  priceModularItems,
  toQuotePrice,
  type AccessoryPricingItem,
  type AccessoryPricingRow,
  type CategoryPricingRow,
  type DeskingSizePricingRow,
  type VariantPricingRow,
} from "@/lib/products/configuration-price";
import { configuratorHeaderTotal } from "./configurator-header-total";
import { configurationFingerprint, formatReconfiguredMoney, reconfigurationDraft, reconfigureUnitPrice, reconfigureWarnings, snapshotObject, type ReconfigureChanges, type ReconfigureTarget } from "./local-reconfigure";
import { roundSourceAmount } from "@/lib/quotations/source-price-components";
import { announcedSnapshot, type AnnouncementView } from "@/lib/products/price-announcements";
import { AnnouncedPriceBadge } from "@/components/products/announced-price-badge";
import { AnnouncedPriceTick } from "@/components/quotations/announced-price-tick";
import { keepDimensionLine } from "@/lib/quotations/final-specification-ai-check";
import { buildFinalSpecificationRequest, specificationForAi } from "@/lib/quotations/final-specification-ai-selection";
import {
  buildCompanyStyleProductSpecification,
  buildDirectModularDimensionSuggestion,
  buildModularCompositionSpecification,
  buildModularWorkstationSummary,
  isWorkstationCategory,
  resolveProductDimensionSnapshot,
  resolveFinalProductSpecification,
  resolveProductOriginSnapshot,
  resolveProductSpecificationSnapshot,
} from "@/lib/quotations/product-template-snapshot";
import {
  markQuotationImagePathFailed,
  normalizeProductImageSnapshotPath,
  resolveQuotationImageUrl,
} from "@/lib/quotation-image-path";
import { LinkedAccessoryList } from "./linked-accessory-list";
import { LinkedAccessoryPopup } from "./linked-accessory-popup";
import { linkedAccessoryPopupBlockReason, linkedAccessoryRow } from "@/lib/products/linked-accessory-rules";
import { chosenCategoryImage } from "@/lib/products/template-category-images";
import { CategoryHeroBanner } from "@/components/products/category-hero-banner";
import { heroLinkMap, pickCategoryHero, type HeroTemplate } from "@/lib/products/category-hero";
import { templateHasMain, templateHasSub, templateMainIds, templateSubIds } from "@/lib/products/template-sub-categories";
import { linkedAccessorySummary as linkedAccessorySummaryText, linkedAccessoryName } from "./linked-accessory-view";
import { AccessoryBlockedList, accessoryBlockedEntries, AccessoryGroupCounts, AccessoryGroupsToolbar, revealAccessoryGroup } from "./accessory-group-status";
import { persistedPriceComponents } from "@/lib/products/price-components";

/** A row's saved supplier parts, carried into the line snapshot for office documents (Purchase Order, RFQ) only. */
function rowPriceComponents(row: unknown) {
  return row && typeof row === "object" ? (row as { price_components?: unknown }).price_components : undefined;
}

export type ProductLibraryBrand = {
  default_currency?: string | null;
  id: string;
  name: string;
  origin?: string | null;
  last_price_list_checked_at?: string | null;
};

export type ProductLibraryCategory = {
  id: string;
  brand_id: string;
  parent_id: string | null;
  name: string;
  /** Hero image link (template id + image slot). Display only. */
  hero_template_id?: string | null;
  hero_image_slot?: string | null;
};

export type ProductLibraryTemplate = {
  pricing_version?: number | string;
  id: string;
  brand_id: string;
  main_category_id: string | null;
  sub_category_id: string | null;
  /** Extra subs, for picker filters/counts only. Quotation data uses the primary sub. */
  extra_sub_category_ids?: string[];
  extra_main_category_ids?: string[];
  /** Image slot chosen per sub category (display only; quotations use the normal image fields). */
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
  image_settings?: Record<string, Partial<ImageDisplaySettings> | undefined> | null;
  desking_size_pricing: unknown;
  variant_pricing: unknown;
  category_pricing: CategoryPricingRow[] | null;
  accessory_pricing: AccessoryPricingRow[] | null;
  unit_label?: string | null;
  currency: string;
  default_unit_price: number;
  created_at: string | null;
  last_price_checked_at: string | null;
  price_check_interval_days: number | null;
  price_check_note?: string | null;
  price_notes?: string | null;
  brand_latest_price_list_at?: string | null;
  latest_brand_price_list_update?: {
    title?: string | null;
    effective_from: string | null;
    received_at: string | null;
    created_at: string | null;
    status: string;
  } | null;
  supplier_family_price_presentation?: {
    label: string;
    tone: "success" | "info" | "warning" | "danger" | "neutral";
    detail: string;
    actionHref?: string;
    manualCheck?: boolean;
  };
  supplier_family_price_load_state?: "loaded" | "unavailable";
  // True until the (streamed) supplier status has arrived; shows a neutral placeholder instead of the legacy label.
  supplier_family_price_loading?: boolean;
  // The Brand's open price change notice. Information only until someone ticks it for one quotation item.
  announced_price_change?: AnnouncementView | null;
};

type LinkedProductInstance = {
  id: string;
  label: string;
};

export type ProductLibraryComponent = {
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
};

export type ProductLibraryLinkedFamily = {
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
  /** Default picks for the linked product's required accessory groups (see lib/products/linked-default-accessories). */
  default_accessories?: unknown;
};

const optionTypeLabels = new Map([
  ["material_finish", "Material / Finish"],
  ["fabric_category", "Fabric Category"],
  ["size_variant", "Size Variant"],
  ["cluster_preset", "Cluster Preset"],
  ["linked_addon", "Linked Add-on"],
  ["other", "Other"],
]);

const optionTypeOrder = [
  "material_finish",
  "fabric_category",
  "size_variant",
  "cluster_preset",
  "linked_addon",
  "other",
];

function numberValue(value: unknown, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function linkedProductInstanceKey(linkId: string, instanceId: string) {
  return `${linkId}:${instanceId}`;
}

function defaultLinkedProductInstance(linkId: string): LinkedProductInstance {
  return {
    id: `${linkId}-default`,
    label: "",
  };
}

function parseSizeLabel(label?: string | null) {
  const normalized = (label ?? "")
    .replace(/[A-Za-z]+$/g, "")
    .trim();
  const parts = normalized
    .split(/\s*x\s*/i)
    .map((part) => Number(part.trim()))
    .filter((value) => Number.isFinite(value));

  if (parts.length !== 3) {
    return null;
  }

  return {
    depth: parts[1],
    height: parts[2],
    length: parts[0],
  };
}

function normalizedWorkstationLayoutType(value: unknown) {
  return value === "Linear" || value === "Cluster" || value === "Both" ? value : "Linear";
}

function normalizedSizePricingRow(row: DeskingSizePricingRow, index: number): DeskingSizePricingRow {
  const parsedLabel = parseSizeLabel(
    typeof row.default_dimension === "string" && row.default_dimension.trim()
      ? row.default_dimension
      : row.label,
  );
  const length = parsedLabel?.length ?? numberValue(row.length);
  const depth = parsedLabel?.depth ?? numberValue(row.depth);
  const height = parsedLabel?.height ?? numberValue(row.height);
  const baseSupplierPriceListCode = row.base_supplier_price_list_code?.trim() || row.supplier_price_list_code?.trim() || "";

  return {
    ...row,
    additional_supplier_price_list_code: row.additional_supplier_price_list_code?.trim() || "",
    base_supplier_price_list_code: baseSupplierPriceListCode,
    currency: normalizeCurrency(row.currency ?? "AED"),
    default_dimension: row.default_dimension?.trim() || (length && depth && height ? `${length}x${depth}x${height}` : ""),
    depth,
    height,
    id: row.id ?? `size-${index}`,
    is_active: row.is_active !== false,
    label: row.label?.trim() || `${length}x${depth}x${height}`,
    length,
    layout_type: normalizedWorkstationLayoutType(row.layout_type),
    specification: row.specification?.trim() || "",
    supplier_price_list_code: baseSupplierPriceListCode,
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : index,
  };
}

function formatPriceCheckDate(value: string | null) {
  if (!value) return "";

  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
  }).format(new Date(value));
}

function finishSnapshotValue(finishes: FinishSelectionEditorRow[]) {
  const visibleFinishes = finishes.filter((finish) => finish.show_in_quotation === true);

  if (!visibleFinishes.length) return null;

  const groups = new Map<string, { label: string; items: string[] }>();

  visibleFinishes.forEach((finish, index) => {
    const groupKey =
      finish.product_template_material_group_id ||
      finish.material_group_id ||
      finish.group_label ||
      `group-${index}`;
    const groupLabel = finish.group_label || "Finish";
    const itemLabel = [finish.finish_code, finish.finish_name].filter(Boolean).join(" ").trim() ||
      finish.finish_description ||
      "Selected finish";
    const existing = groups.get(groupKey);

    if (existing) {
      existing.items.push(itemLabel);
      return;
    }

    groups.set(groupKey, {
      label: groupLabel,
      items: [itemLabel],
    });
  });

  return Array.from(groups.values())
    .map((group) => `${group.label}: ${group.items.join(", ")}`)
    .join("\n");
}

function finishSelectionLabel(finish: FinishSelectionEditorRow) {
  const itemLabel = [finish.finish_code, finish.finish_name].filter(Boolean).join(" | ").trim() ||
    finish.finish_description ||
    "Selected finish";

  return `${finish.group_label || "Finish"} - ${itemLabel}`;
}

function priceCheckState(template: ProductLibraryTemplate) {
  return productTemplatePriceCheckState({
    brandPriceBaselineAt: template.brand_latest_price_list_at,
    formatDate: formatPriceCheckDate,
    latestBrandPriceListUpdate: template.latest_brand_price_list_update,
    template,
  });
}

function PriceCheckBadge({
  compact = false,
  inline = false,
  onSupplierStatus,
  template,
}: {
  compact?: boolean;
  /** One-row layout for the sticky product header: badge, note and button side by side, the note cut to one line. Default look is unchanged. */
  inline?: boolean;
  onSupplierStatus?: (templateId: string, presentation: ProductLibraryTemplate["supplier_family_price_presentation"] | null) => void;
  template: ProductLibraryTemplate;
}) {
  const supplierPresentation = template.supplier_family_price_presentation ?? null;
  // Inline: one wrapping row. Child buttons lose their top margin, and helper texts become 12px.
  const wrapperClass = inline ? "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 [&_button]:mt-0 [&_span.block]:text-xs [&_span.block]:leading-4" : compact ? "mt-1 block" : "grid gap-1";
  if (template.supplier_family_price_loading) {
    return (
      <span className={wrapperClass}>
        <span className="inline-flex rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-bold text-zinc-500">Checking price status…</span>
      </span>
    );
  }
  if (template.supplier_family_price_load_state === "unavailable") {
    return <span className={wrapperClass}><span title="Reload the page to try again" className="inline-flex rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-bold text-zinc-700">Supplier price status unavailable</span>{!compact && !inline ? <span className="block text-[11px] font-medium text-zinc-500">Reload the page to try again</span> : null}</span>;
  }
  const status = priceCheckState(template);
  // Same state as before, in plain words. Selecting a Product is never blocked by its health.
  const legacyHealth = friendlyPriceHealth(status, template.latest_brand_price_list_update, "quotation");
  const health = supplierPresentation ?? legacyHealth;
  const tone = supplierPresentation?.tone === "success" ? "ok" : supplierPresentation?.tone === "info" ? "notice" : supplierPresentation?.tone ?? status.tone;
  const badgeClass = tone === "ok"
    ? "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-900"
    : tone === "notice"
      ? "inline-flex rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-900"
      : tone === "neutral"
        ? "inline-flex rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-bold text-zinc-700"
        : tone === "danger"
          ? "inline-flex rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-900"
          : "inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900";

  return (
    <span className={wrapperClass}>
      <span className={inline ? badgeClass.replace("text-[10px]", "text-xs") : badgeClass} title={supplierPresentation?.detail}>{health.label}</span>
      {!compact ? supplierPresentation?.actionHref ? <SupplierCoverageAction brandId={template.brand_id} templateId={template.id} templateName={templateSelectionName(template)} detail={supplierPresentation.detail} /> : inline ? <span title={supplierPresentation?.detail ?? legacyHealth.helper} className="min-w-0 max-w-[32rem] truncate text-xs font-medium text-zinc-500">{supplierPresentation?.detail ?? legacyHealth.helper}</span> : <span className="block text-[11px] font-medium text-zinc-500">{supplierPresentation?.detail ?? legacyHealth.helper}</span> : null}
      {!compact && supplierPresentation?.manualCheck ? <ManualPriceLinesButton templateId={template.id} templateName={templateSelectionName(template)} onSupplierStatus={onSupplierStatus} /> : null}
      {!compact && supplierPresentation && !supplierPresentation.actionHref && !supplierPresentation.manualCheck ? <SupplierPriceLinesAction templateId={template.id} templateName={templateSelectionName(template)} onSupplierStatus={onSupplierStatus} /> : null}
    </span>
  );
}

function activeWorkstationPricingGroups(rows: unknown) {
  return workstationPricingGroups<DeskingSizePricingRow>(Array.isArray(rows) ? rows : [])
    .filter((group) => group.is_active)
    .map((group) => ({
      ...group,
      items: group.items
        .map((row, index) => normalizedSizePricingRow({ ...row, id: row.id || `${group.id}-size-${index}` }, index))
        .filter((row) => row.is_active !== false)
        .filter((row) => Boolean(row.label?.trim() || row.default_dimension?.trim() || numberValue(row.default_price) > 0 || numberValue(row.additional_price) > 0))
        .sort((left, right) => numberValue(left.sort_order) - numberValue(right.sort_order)),
    }));
}

/* Private signed thumbnails intentionally use native image elements. */
/* eslint-disable @next/next/no-img-element */
function BaseModelBrowseAll({ currency, groups, onSelect, rowReferences, selectedRowId, subgroupReferences }: { currency: string; groups: BaseModelPricingGroup<VariantPricingRow>[]; onSelect: (rowId: string) => void; rowReferences: Readonly<Record<string, ProductTemplateRowReferencePreview>>; selectedRowId: string | null; subgroupReferences: Readonly<Record<string, ProductTemplateSubgroupReferencePreview>> }) {
  const rowButton = (group: BaseModelPricingGroup<VariantPricingRow>, row: VariantPricingRow) => { const rowId = row.id; if (!rowId) return null; const reference = rowReferences[productTemplateRowReferenceKey("base_model", group.id, rowId)]; return <button key={rowId} type="button" onClick={() => onSelect(rowId)} className={`flex w-full items-center gap-2 rounded-md border p-2 text-left text-xs ${selectedRowId === rowId ? "border-emerald-700 bg-emerald-50" : "border-zinc-200 bg-white"}`}>{reference?.previewUrl ? <img src={reference.previewUrl} alt="Model reference" className="h-10 w-10 shrink-0 rounded border border-zinc-200 object-contain" loading="lazy" decoding="async" /> : null}<span className="min-w-0"><span className="block font-semibold text-zinc-900">{pricingDisplayName(row) || row.variant_name}</span><span className="block text-zinc-500">{[row.dimension, formatMoney(row.currency ?? currency, numberValue(row.price))].filter(Boolean).join(" · ")}</span></span></button>; };
  return <div className="mt-2 space-y-3">{groups.map((group) => { const subgroups = [...(group.subgroups ?? [])].filter((subgroup) => subgroup.is_active).sort((a, b) => a.sort_order - b.sort_order); const ungrouped = group.items.filter((row) => row.id && !baseModelPricingSubgroupForRow(group, row.id)); return <section key={group.id} className="rounded-lg border border-zinc-200 bg-zinc-50 p-2"><p className="text-[10px] font-bold uppercase tracking-wide text-zinc-600">{group.group_name}</p><div className="mt-2 space-y-3">{subgroups.map((subgroup) => { const reference = subgroupReferences[baseModelSubgroupReferenceKey("base_model", group.id, subgroup.id)]; const rows = group.items.filter((row) => row.id && subgroup.row_ids.includes(row.id)); return <div key={subgroup.id} className="rounded-md border border-zinc-200 bg-white p-2"><div className="flex items-center gap-2">{reference?.previewUrl ? <img src={reference.previewUrl} alt={`${subgroup.subgroup_name} reference`} className="h-14 w-14 shrink-0 rounded border border-zinc-200 object-contain" loading="lazy" decoding="async" /> : null}<div><p className="text-xs font-semibold text-zinc-900">{subgroup.subgroup_name}</p><p className="text-[10px] text-zinc-500">{rows.length} models</p></div></div><div className="mt-2 grid gap-1 sm:grid-cols-2">{rows.map((row) => rowButton(group, row))}</div></div>; })}{ungrouped.length ? <div><p className="text-[10px] font-semibold uppercase text-zinc-500">{subgroups.length ? "Other Models" : "Models"}</p><div className="mt-1 grid gap-1 sm:grid-cols-2">{ungrouped.map((row) => rowButton(group, row))}</div></div> : null}</div></section>; })}</div>;
}
/* eslint-enable @next/next/no-img-element */

function systemBaseOptionLabel(row: VariantPricingRow, fallbackCurrency: string) {
  return pricingOptionLabel({ currency: row.currency ?? fallbackCurrency, dimension: row.dimension, displayName: pricingDisplayName(row) || row.variant_name || "", price: numberValue(row.price), supplierCode: row.supplier_price_list_code });
}

function BaseModelHierarchySelector({ currency, groups, onSelect, rowReferences, selectedRowId, subgroupReferences }: { currency: string; groups: BaseModelPricingGroup<VariantPricingRow>[]; onSelect: (rowId: string) => void; rowReferences: Readonly<Record<string, ProductTemplateRowReferencePreview>>; selectedRowId: string | null; subgroupReferences: Readonly<Record<string, ProductTemplateSubgroupReferencePreview>> }) {
  // Start from the selected row (restored setup or earlier choice); with no row selected this is exactly groups[0] and "".
  const [groupId, setGroupId] = useState(() => baseModelPlacement(groups, selectedRowId)?.groupId ?? groups[0]?.id ?? "");
  const [subgroupId, setSubgroupId] = useState(() => baseModelPlacement(groups, selectedRowId)?.subgroupId ?? "");
  const { group, rows, subgroups, ungrouped, resolvedSubgroupId: fixedSubgroup } = guidedBaseModelSelection(groups, groupId, subgroupId);
  return <div className="mt-2 grid gap-3"><div className="grid gap-3 sm:grid-cols-2">{groups.length > 1 ? <label><span className="text-[10px] font-bold uppercase text-zinc-500">Choose Product Family</span><select value={group?.id ?? ""} onChange={(event) => { setGroupId(event.target.value); setSubgroupId(""); onSelect(""); }} className="mt-1 h-9 w-full border border-zinc-300 bg-white px-2 text-xs">{groups.map((item) => <option key={item.id} value={item.id}>{item.group_name}</option>)}</select></label> : null}{subgroups.length ? <label><span className="text-[10px] font-bold uppercase text-zinc-500">Choose Configuration</span>{subgroups.length === 1 && !ungrouped.length ? <p className="mt-1 h-9 rounded border border-zinc-200 bg-zinc-50 px-2 py-2 text-xs">{subgroups[0].subgroup_name}</p> : <select value={fixedSubgroup} onChange={(event) => { setSubgroupId(event.target.value); onSelect(""); }} className="mt-1 h-9 w-full border border-zinc-300 bg-white px-2 text-xs"><option value="">Choose configuration</option>{subgroups.map((item) => <option key={item.id} value={item.id}>{item.subgroup_name}</option>)}{ungrouped.length ? <option value="__ungrouped__">Other Models</option> : null}</select>}</label> : null}</div><label><span className="text-[10px] font-bold uppercase text-zinc-500">Choose Model / Size</span><select value={selectedRowId ?? ""} disabled={!rows.length} onChange={(event) => onSelect(event.target.value)} className="mt-1 h-9 w-full border border-zinc-300 bg-white px-2 text-xs"><option value="">{rows.length ? "Choose model" : subgroups.length ? "Choose configuration first" : "No models available"}</option>{rows.map((row) => <option key={row.id} value={row.id}>{pricingOptionLabel({ currency: row.currency ?? currency, dimension: row.dimension, displayName: pricingDisplayName(row), price: numberValue(row.price), supplierCode: row.supplier_price_list_code })}</option>)}</select></label><details><summary className="cursor-pointer text-xs font-semibold text-emerald-900">Browse all models</summary><BaseModelBrowseAll currency={currency} groups={groups} onSelect={onSelect} rowReferences={rowReferences} selectedRowId={selectedRowId} subgroupReferences={subgroupReferences} /></details></div>;
}

function activeModularGroups(rows?: CategoryPricingRow[] | null) {
  return modularItemPricingGroups(rows)
    .map((group, groupIndex) => {
      const sourceGroup = group as CategoryPricingRow;

      return {
      id: sourceGroup.id ?? `modular-group-${groupIndex}`,
      group_name: sourceGroup.group_name?.trim() || "Modular Items",
      is_active: sourceGroup.is_active !== false,
      sort_order: numberValue(sourceGroup.sort_order, groupIndex),
      // Preserve the Phase 2 direct-pricing mode and composition contract.
      modular_pricing_mode: sourceGroup.modular_pricing_mode ?? null,
      modular_composition: sourceGroup.modular_composition ?? null,
      modular_excludes_base_models: sourceGroup.modular_excludes_base_models === true,
      items: (sourceGroup.items ?? [])
        .filter((row) => row.is_active !== false)
        .filter((row) => row.variant_name || row.display_name || row.dimension || numberValue(row.price) > 0 || Object.values(row.prices ?? {}).some((price) => numberValue(price) > 0))
        .sort((left, right) => numberValue(left.sort_order) - numberValue(right.sort_order)),
    };
  })
    .filter((group) => group.is_active !== false)
    .filter((group) => group.items.length > 0)
    .sort((left, right) => left.sort_order - right.sort_order);
}

function pricingDisplayName(row?: { display_name?: string; variant_name?: string } | null) {
  return row?.display_name?.trim() || row?.variant_name?.trim() || "";
}

function pricingOptionLabel({
  currency,
  dimension,
  displayName,
  price,
  supplierCode,
}: {
  currency: string;
  dimension?: string | null;
  displayName: string;
  price?: number;
  supplierCode?: string | null;
}) {
  const primarySupplierCode = supplierCode?.split(/[,;\n]/)[0]?.trim() || "";
  const parts = [
    displayName,
    dimension?.trim() || "",
    typeof price === "number" ? formatMoney(currency, price) : "",
  ].filter(Boolean);
  const label = parts.join(" - ");
  return primarySupplierCode ? `${primarySupplierCode} — ${label}` : label;
}

function InternalMetaLine({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  if (!value?.trim()) {
    return null;
  }

  return (
    <p className="text-xs leading-5 text-zinc-500">
      <span className="font-semibold text-zinc-700">{label}:</span> {value}
    </p>
  );
}

function ImportantRequirementsBlock({ requirements }: { requirements?: string[] }) {
  const items = requirements?.filter((item) => item.trim()) ?? [];
  return items.length ? <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-950"><p className="font-semibold">Important Requirements</p><ul className="mt-1 list-disc space-y-0.5 pl-4">{items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul></div> : null;
}

function AccessoryItemMetadata({ groupId, item, onViewDiagram, rowReferences }: { groupId: string; item: AccessoryPricingItem; onViewDiagram: (item: AccessoryPricingItem, previewUrl: string) => void; rowReferences: Readonly<Record<string, ProductTemplateRowReferencePreview>> }) {
  const dimension = item.dimension?.trim();
  const showsDimension = Boolean(dimension && !item.item_name?.toLocaleLowerCase().includes(dimension.toLocaleLowerCase()));
  const reference = item.id ? rowReferences[productTemplateRowReferenceKey("accessory", groupId, item.id)] : null;
  return <>{showsDimension ? <span className="mt-1 block text-[11px] text-zinc-500"><span className="font-semibold text-zinc-700">Size:</span> {dimension}</span> : null}{reference?.previewUrl ? <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); onViewDiagram(item, reference.previewUrl!); }} className="mt-1 text-[11px] font-semibold text-emerald-900 hover:text-emerald-700">View diagram</button> : null}</>;
}

function AccessoryCategoryPriceSelector({ group, item, value, mainCategory, onChange, currency }: { group: ReturnType<typeof activeAccessoryRows>[number]; item: AccessoryPricingItem; value?: string; mainCategory?: AccessoryMainCategory; onChange: (value: string) => void; currency: string }) {
  const { availableCategories, selectedCategory, unitPrice } = accessoryItemPrice(group, item, resolveAccessoryCategory(group, item, value, mainCategory));
  if (!selectedCategory) return null;
  return <span className="mt-1 flex items-center gap-2 text-[11px] text-zinc-600"><span>Category:</span><select aria-label="Category" value={selectedCategory.id} onChange={(event) => onChange(event.target.value)} className="h-7 border border-zinc-300 bg-white px-1 text-[11px]"><>{availableCategories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}</></select><span className="font-semibold text-zinc-900">{formatMoney(item.currency ?? currency, unitPrice)}</span></span>;
}

function accessoryDisplayPrice(group: ReturnType<typeof activeAccessoryRows>[number], item: AccessoryPricingItem, categoryId?: string, mainCategory?: AccessoryMainCategory) {
  return accessoryItemPrice(group, item, resolveAccessoryCategory(group, item, categoryId, mainCategory)).unitPrice;
}

function AccessoryGroupHeader({ expanded, groupName, itemCount, required, chooseOne = false, selectedCount, onToggle }: { expanded: boolean; groupName: string; itemCount: number; required: boolean; chooseOne?: boolean; selectedCount: number; onToggle: () => void }) {
  return <button type="button" aria-expanded={expanded} onClick={onToggle} className="flex w-full items-center justify-between gap-3 text-left">
    <span className="min-w-0 text-xs font-semibold text-zinc-900"><span aria-hidden="true" className="mr-1.5 text-zinc-500">{expanded ? "▾" : "▸"}</span>{groupName}</span>
    <AccessoryGroupCounts itemCount={itemCount} selectedCount={selectedCount} required={required} chooseOne={chooseOne} />
  </button>;
}

function ModularGroupHeader({ expanded, groupName, selectionSummary, onToggle }: { expanded: boolean; groupName: string; selectionSummary: string; onToggle: () => void }) {
  return <button type="button" aria-expanded={expanded} onClick={onToggle} className="flex w-full items-center justify-between gap-3 text-left">
    <span className="min-w-0 text-xs font-bold uppercase tracking-wide text-zinc-700"><span aria-hidden="true" className="mr-1.5 text-zinc-500">{expanded ? "▾" : "▸"}</span>{groupName}</span>
    <span className="shrink-0 text-[10px] font-medium text-zinc-500">{selectionSummary}</span>
  </button>;
}

function AccessoryConfigurationFields({
  evaluations,
  groups,
  onQuantityChange,
  quantities,
  rowCurrency,
  rowReferences,
  onViewDiagram,
  isGroupExpanded,
  onGroupExpandedChange,
  onResetRequired,
  ordinaryOptionGroupIds,
  lockedItemIds,
  categoryChoice,
  mainCategory,
  onCategoryChange,
}: {
  /** Linked-product popup only: required items that cannot be removed. Absent = unchanged standalone display. */
  lockedItemIds?: ReadonlySet<string>;
  categoryChoice: (groupId: string, itemId: string) => string | undefined;
  mainCategory?: AccessoryMainCategory;
  onCategoryChange: (groupId: string, itemId: string, categoryId: string) => void;
  /** Groups whose option_item rules are triggered by an ordinary accessory item (for example a Stirrup Kit). Empty/absent = unchanged display. */
  ordinaryOptionGroupIds?: ReadonlySet<string>;
  onResetRequired: (itemId: string) => void;
  evaluations: AccessoryGroupEvaluation[];
  groups: ReturnType<typeof activeAccessoryRows>;
  /** fromSuggestion: the quantity was filled from the rule's suggested quantity (ticking an item). */
  onQuantityChange: (groupItemIds: string[], itemId: string, quantity: number, replaceGroup: boolean, fromSuggestion?: boolean) => void;
  quantities: Record<string, number>;
  rowCurrency: string;
  rowReferences: Readonly<Record<string, ProductTemplateRowReferencePreview>>;
  onViewDiagram: (item: AccessoryPricingItem, previewUrl: string) => void;
  isGroupExpanded: (groupId: string, defaultExpanded: boolean) => boolean;
  onGroupExpandedChange: (groupId: string, expanded: boolean) => void;
}) {
  const sections = [
    { role: "companion", title: "Required Components" },
    { role: "conditional_option", title: "Conditional Options" },
    { role: "accessory", title: "Optional Items" },
  ] as const;

  return sections.map((section) => {
    const sectionGroups = evaluations.flatMap((evaluation) => {
      // An optional (not required) companion that follows another item is listed with the optional items.
      const sectionRole = ordinaryOptionGroupIds?.has(evaluation.groupId) && evaluation.role === "companion" && !evaluation.required ? "accessory" : evaluation.role;
      if (!evaluation.visible || sectionRole !== section.role) return [];
      const group = groups.find((candidate) => candidate.id === evaluation.groupId);
      if (!group) return [];
      const allowed = new Set(evaluation.allowedItemIds);
      return [{ evaluation, group, items: group.items.filter((item) => allowed.has(item.id ?? "")) }];
    });
    if (!sectionGroups.length) return null;

    return (
      <div key={section.role} className="mt-4 space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">{section.title}</p>
        {sectionGroups.map(({ evaluation, group, items }) => {
          const priceFor = (item: AccessoryPricingItem) => accessoryDisplayPrice(group, item, categoryChoice(group.id, item.id ?? ""), mainCategory);
          const categoryPicker = (item: AccessoryPricingItem) => item.id
            ? <AccessoryCategoryPriceSelector key={item.id} group={group} item={item} currency={rowCurrency}
                value={categoryChoice(group.id, item.id)} mainCategory={mainCategory} onChange={(value) => onCategoryChange(group.id, item.id!, value)} />
            : null;
          const exactlyOne = evaluation.maxSelections === 1;
          const groupItemIds = group.items.map((item) => item.id ?? "").filter(Boolean);
          const selectedId = evaluation.selectedItemIds[0] ?? "";
          const validationMessage = evaluation.validationCode
            ? exactlyOne && evaluation.required
              ? `Select one ${group.group_name}.`
              : evaluation.validationMessage
            : null;
          const selectedCount = evaluation.selectedItemIds.length;
          const requiredItemId = evaluation.role === "companion" && evaluation.required && items.length === 1 && evaluation.requiredQuantity !== null ? items[0]?.id ?? "" : "";
          const expanded = isGroupExpanded(group.id, false);

          return (
            <fieldset key={group.id} data-accessory-group={group.id} className="border border-zinc-200 bg-zinc-50 p-2">
              <AccessoryGroupHeader expanded={expanded} groupName={group.group_name} itemCount={items.length} required={evaluation.required} chooseOne={evaluation.maxSelections === 1} selectedCount={selectedCount} onToggle={() => onGroupExpandedChange(group.id, !expanded)} />
              {expanded && exactlyOne ? (<>
                <select
                  value={selectedId}
                  onChange={(event) => {
                    const suggested = evaluation.fixedQuantity === null ? evaluation.suggestedQuantities?.[event.target.value] : undefined;
                    onQuantityChange(groupItemIds, event.target.value, event.target.value ? suggested ?? 1 : 0, true, Boolean(event.target.value) && suggested !== undefined);
                  }}
                  className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                >
                  <option value="">{evaluation.required ? `Select ${group.group_name}` : `No ${group.group_name}`}</option>
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>{accessoryOptionLabel(item, formatMoney(item.currency ?? rowCurrency, priceFor(item)))}</option>
                  ))}
                </select>
                {selectedId && evaluation.fixedQuantity === null && evaluation.suggestedQuantities?.[selectedId] !== undefined ? (
                  <label className="mt-1 flex items-center justify-end gap-2 text-xs text-zinc-700">
                    <span>Qty</span>
                    <input type="number" min={1} step={1} value={quantities[selectedId] || evaluation.suggestedQuantities?.[selectedId]} onChange={(event) => onQuantityChange(groupItemIds, selectedId, Math.max(1, Math.trunc(Number(event.target.value) || 1)), false)} className="h-8 w-20 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                  </label>
                ) : null}
                {items.filter((item) => item.id === selectedId).map(categoryPicker)}
                {items.filter((item) => item.id === selectedId).map((item) => <AccessoryItemMetadata key={item.id} groupId={group.id} item={item} rowReferences={rowReferences} onViewDiagram={onViewDiagram} />)}</>
              ) : expanded ? (
                <div className="mt-1 space-y-2">
                  {items.map((item) => {
                    const itemId = item.id ?? "";
                    const isRequired = itemId === requiredItemId;
                    const locked = Boolean(lockedItemIds?.has(itemId));
                    const quantity = isRequired ? evaluation.selectedQuantity : quantities[itemId] ?? 0;
                    const lockedFixedQuantity = ordinaryOptionGroupIds?.has(group.id) && evaluation.fixedQuantity !== null ? evaluation.fixedQuantity : null;
                    // An optional rule's suggested quantity fills the box when ticked; it stays editable.
                    const suggestedQuantity = !isRequired && lockedFixedQuantity === null ? evaluation.suggestedQuantities?.[itemId] : undefined;
                    return (
                      <Fragment key={itemId}>
                      <label className="grid gap-2 text-xs text-zinc-700 sm:grid-cols-[1fr_auto_80px] sm:items-center">
                        <span className="min-w-0">
                          <input type="checkbox" checked={quantity > 0} onChange={(event) => onQuantityChange(groupItemIds, itemId, event.target.checked ? (isRequired ? evaluation.requiredQuantity ?? 1 : lockedFixedQuantity ?? suggestedQuantity ?? Math.max(1, quantity || 1)) : 0, false, event.target.checked && suggestedQuantity !== undefined)} disabled={locked || undefined} className="mr-2 h-4 w-4 rounded border-zinc-300 align-middle" />
                          <span className="font-medium text-zinc-900">{item.item_name}</span>{locked ? <span className="ml-1 text-[10px] font-semibold text-zinc-500">(required, locked)</span> : null}
                          {item.supplier_price_list_code ? <span className="mt-1 block text-[11px] text-zinc-500"><span className="font-semibold text-zinc-700">Supplier Code:</span> {item.supplier_price_list_code}</span> : null}<AccessoryItemMetadata groupId={group.id} item={item} rowReferences={rowReferences} onViewDiagram={onViewDiagram} />
                        </span>
                        <span className="font-semibold">{formatMoney(item.currency ?? rowCurrency, priceFor(item))}</span>
                        <input type="number" min={1} step={1} value={quantity || (isRequired ? evaluation.requiredQuantity : null) || suggestedQuantity || 1} disabled={quantity <= 0 || (!isRequired && evaluation.fixedQuantity !== null)} readOnly={locked || undefined} onChange={(event) => onQuantityChange(groupItemIds, itemId, Math.max(1, Math.trunc(Number(event.target.value) || 1)), false)} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800 disabled:bg-zinc-100" />
                      </label>
                      {categoryPicker(item)}
                      </Fragment>
                    );
                  })}
                </div>
              ) : null}
              {expanded && validationMessage ? <p className="mt-1 text-[10px] text-amber-700">{validationMessage}</p> : null}
              {expanded && requiredItemId ? <p className="mt-1 text-[10px] text-zinc-600">Required: {evaluation.requiredQuantity}{evaluation.overridden ? <span className="ml-1 text-amber-700">Required by the selected configuration — manually overridden. <button type="button" onClick={() => onResetRequired(requiredItemId)} className="font-semibold underline">Reset to required</button></span> : null}</p> : null}
            </fieldset>
          );
        })}
      </div>
    );
  });
}

/** Keeps untouched suggested quantities in line with the selected model (renders nothing). */
function SuggestedQuantityRefresh({ quantities, fills, suggestions, onRefresh }: {
  quantities: Record<string, number>;
  fills: SuggestedQuantityFills;
  suggestions: Record<string, number>;
  onRefresh: (quantities: Record<string, number>, fills: SuggestedQuantityFills) => void;
}) {
  useEffect(() => {
    const result = refreshSuggestedQuantities(quantities, fills, suggestions);
    if (result.changed) onRefresh(result.quantities, result.fills);
  });
  return null;
}

function StructuralSupportFields({ groups, evaluations, quantities, rowCurrency, onQuantityChange }: {
  groups: ReturnType<typeof activeAccessoryRows>;
  evaluations: AccessoryGroupEvaluation[];
  quantities: Record<string, number>;
  rowCurrency: string;
  onQuantityChange: (groupId: string, itemId: string, quantity: number) => void;
}) {
  const supports = groups.flatMap((group) => group.items.filter((item) => item.role === "structural_support").map((item) => ({ group, item })));
  const companionGroups = evaluations.flatMap((evaluation) => {
    if (!evaluation.visible || evaluation.role !== "companion" || !evaluation.required) return [];
    const group = groups.find((candidate) => candidate.id === evaluation.groupId);
    if (!group?.conditional_configuration?.applicability.some((rule) => rule.target?.kind === "option_item")) return [];
    const allowed = new Set(evaluation.allowedItemIds);
    return [{ evaluation, group, items: group.items.filter((item) => allowed.has(item.id ?? "")) }];
  });
  if (!supports.length) return null;
  return <div className="mt-3 space-y-3"><div><p className="text-xs font-bold uppercase tracking-wide text-zinc-700">Structural Support</p><div className="mt-2 space-y-2">{supports.map(({ group, item }) => { const id = item.id ?? ""; const quantity = quantities[id] ?? 0; return <label key={`${group.id}:${id}`} className="grid gap-2 rounded border border-zinc-200 bg-zinc-50 p-2 text-xs sm:grid-cols-[1fr_auto] sm:items-center"><span><input type="checkbox" checked={quantity > 0} onChange={(event) => onQuantityChange(group.id, id, event.target.checked ? Math.max(1, quantity || 1) : 0)} className="mr-2 h-4 w-4 rounded border-zinc-300 align-middle" /><span className="font-medium text-zinc-900">{item.item_name}</span>{item.supplier_price_list_code ? <span className="mt-1 block text-[11px] text-zinc-500">Supplier Code: {item.supplier_price_list_code}</span> : null}{item.dimension ? <span className="mt-1 block text-[11px] text-zinc-500">{item.dimension}</span> : null}</span><span className="font-semibold">{formatMoney(item.currency ?? rowCurrency, numberValue(item.price))}</span></label>; })}</div></div>{companionGroups.length ? <div><p className="text-xs font-bold uppercase tracking-wide text-zinc-700">Required With Selected Support</p><div className="mt-2 space-y-2">{companionGroups.flatMap(({ evaluation, group, items }) => items.map((item) => <div key={`${group.id}:${item.id}`} className="grid gap-2 rounded border border-zinc-200 bg-zinc-50 p-2 text-xs sm:grid-cols-[1fr_auto] sm:items-center"><span><span className="font-medium text-zinc-900">✓ {item.item_name}</span>{item.supplier_price_list_code ? <span className="mt-1 block text-[11px] text-zinc-500">Supplier Code: {item.supplier_price_list_code}</span> : null}<span className="mt-1 block text-[11px] font-semibold text-zinc-700">Qty: {evaluation.fixedQuantity ?? quantities[item.id ?? ""] ?? 0} · Required</span></span><span className="font-semibold">{formatMoney(item.currency ?? rowCurrency, numberValue(item.price))}</span></div>))}</div></div> : null}</div>;
}

function matchesTemplateSearch({
  brandNameById,
  categoryNameById,
  normalizedSearch,
  template,
}: {
  brandNameById: Map<string, string>;
  categoryNameById: Map<string, string>;
  normalizedSearch: string;
  template: ProductLibraryTemplate;
}) {
  return [
    template.internal_selection_name,
    template.template_name,
    template.item_code,
    template.template_code,
    template.description,
    template.default_specification,
    template.origin,
    template.supplier_name,
    brandNameById.get(template.brand_id),
    template.main_category_id ? categoryNameById.get(template.main_category_id) : null,
    template.sub_category_id ? categoryNameById.get(template.sub_category_id) : null,
    ...(template.extra_sub_category_ids ?? []).map((id) => categoryNameById.get(id)),
    ...flattenWorkstationPricingRows<DeskingSizePricingRow>(template.desking_size_pricing ?? []).flatMap((row) => [
      row.label,
      row.supplier_price_list_code,
    ]),
    ...flattenBaseModelPricingRows<VariantPricingRow>(template.variant_pricing ?? []).flatMap((row) => [
      row.variant_name,
      row.display_name,
      row.supplier_price_list_code,
      row.specification,
    ]),
    ...(template.category_pricing ?? []).flatMap((row) => [
      row.modular_default_specification,
      row.modular_default_dimension,
      row.variant_name,
      row.display_name,
      row.supplier_price_list_code,
      row.specification,
    ]),
  ]
    .filter(Boolean)
    .some((value) => value?.toLowerCase().includes(normalizedSearch));
}

function templateSelectionName(template: Pick<ProductLibraryTemplate, "internal_selection_name" | "template_name">) {
  return template.internal_selection_name?.trim() || template.template_name;
}

function deskingRole(component: ProductLibraryComponent) {
  return component.calculation_data?.desking_role ?? "";
}

function isDeskingTemplate({
  mainCategory,
  subCategory,
  templateComponents,
}: {
  mainCategory: string | null | undefined;
  subCategory: string | null | undefined;
  templateComponents: ProductLibraryComponent[];
}) {
  return (
    /workstation|desking/.test(mainCategory?.toLowerCase() ?? "") ||
    /workstation|desking/.test(subCategory?.toLowerCase() ?? "") ||
    templateComponents.some((component) => Boolean(deskingRole(component)))
  );
}

function ProductThumbnail({
  label,
  path,
  selected,
  sizeClassName = "h-16 w-16",
}: {
  label?: string;
  path: string | null;
  selected?: boolean;
  /** Box size; the picture keeps the same signed-URL loading and "No image" fallback. */
  sizeClassName?: string;
}) {
  const [previewUrl, setPreviewUrl] = useState("");

  useEffect(() => {
    let cancelled = false;

    if (!path) {
      window.queueMicrotask(() => {
        if (!cancelled) setPreviewUrl("");
      });
      return;
    }

    void resolveQuotationImageUrl(normalizeProductImageSnapshotPath(path) ?? path)
      .then((url) => {
        if (!cancelled) setPreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl("");
      });

    return () => {
      cancelled = true;
    };
  }, [path]);

  return (
    <div
      className={`flex ${sizeClassName} shrink-0 items-center justify-center overflow-hidden border bg-white text-center text-[10px] ${
        selected ? "border-emerald-900 ring-2 ring-emerald-900/20" : "border-dashed border-zinc-300"
      } text-zinc-400`}
      title={label}
    >
      {previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={previewUrl}
          alt="Product template"
          loading="lazy"
          decoding="async"
          onError={() => {
            if (path) markQuotationImagePathFailed(normalizeProductImageSnapshotPath(path) ?? path);
            setPreviewUrl("");
          }}
          className="block h-full w-full object-contain"
        />
      ) : (
        <span className="px-1">No image</span>
      )}
    </div>
  );
}

function LinkedFinishSection({ summary, children }: { summary: string; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="mt-3 border-t border-zinc-200 pt-2">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="flex w-full flex-wrap items-baseline gap-x-2 text-left text-xs">
        <span className="font-semibold text-emerald-900">Finishes (optional)</span>
        {summary ? <span className="min-w-0 break-words text-zinc-600">{summary}</span> : null}
      </button>
      {expanded ? <div className="mt-2 max-h-[32rem] overflow-auto">{children}</div> : null}
    </div>
  );
}

function LinkedScreenDiagram({ row, references, onView }: {
  row: ReturnType<typeof linkedAccessoryRow>;
  references: Record<string, ProductTemplateRowReferencePreview> | undefined;
  onView: (url: string) => void;
}) {
  if (!row || !references) return null;
  const previewUrl = selectedRowReferencePreview(
    references, row.kind === "base_model" ? "base_model" : "finish_category", row.groupId, row.rowId,
  )?.previewUrl;
  if (!previewUrl) return null;

  return (
    <div className="mt-2 shrink-0">
      <button type="button" onClick={() => onView(previewUrl)} className="block cursor-zoom-in rounded-md transition hover:opacity-80" aria-label="View larger product diagram">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={previewUrl} alt="Model reference" className="h-16 w-16 rounded-md border border-zinc-200 bg-white object-contain" loading="lazy" decoding="async" />
      </button>
      <button type="button" onClick={() => onView(previewUrl)} className="mt-1 text-[10px] font-semibold text-emerald-900 hover:text-emerald-700">View larger</button>
    </div>
  );
}

function ProductImagePreviewDialog({
  aboveLinkedPopup = false,
  currentIndex,
  images,
  onClose,
  onNavigate,
  onSelect,
  templateName,
}: {
  aboveLinkedPopup?: boolean;
  currentIndex: number;
  images: Array<{ label: string; path?: string; previewUrl?: string }>;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
  onSelect?: (path: string) => void;
  templateName: string;
}) {
  const [previewUrl, setPreviewUrl] = useState("");
  // "fit" renders the image at its natural size (never upscaled), shrunk only as far as the
  // preview area requires; a number is an explicit user-chosen zoom percentage.
  const [zoomMode, setZoomMode] = useState<ImagePreviewZoomMode>("fit");
  const currentImage = images[currentIndex] ?? null;
  const zoomIn = () => setZoomMode(nextImagePreviewZoomIn);
  const zoomOut = () => setZoomMode(nextImagePreviewZoomOut);
  const toggleFitAnd100 = () => setZoomMode((current) => (current === "fit" ? 100 : "fit"));
  const zoomOutDisabled = zoomMode !== "fit" && zoomMode <= IMAGE_PREVIEW_ZOOM_MIN;
  const zoomInDisabled = zoomMode !== "fit" && zoomMode >= IMAGE_PREVIEW_ZOOM_MAX;

  useEffect(() => {
    let cancelled = false;
    const path = currentImage?.path ?? null;
    if (currentImage?.previewUrl) return;

    if (!path) {
      window.queueMicrotask(() => {
        if (!cancelled) setPreviewUrl("");
      });
      return;
    }

    void resolveQuotationImageUrl(normalizeProductImageSnapshotPath(path) ?? path)
      .then((url) => {
        if (!cancelled) setPreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl("");
      });

    return () => {
      cancelled = true;
    };
  }, [currentImage?.path, currentImage?.previewUrl]);

  const navigate = useCallback((nextIndex: number) => { setZoomMode("fit"); onNavigate(nextIndex); }, [onNavigate]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === "ArrowLeft" && currentIndex > 0) {
        event.preventDefault();
        navigate(currentIndex - 1);
        return;
      }

      if (event.key === "ArrowRight" && currentIndex < images.length - 1) {
        event.preventDefault();
        navigate(currentIndex + 1);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [currentIndex, images.length, onClose, navigate]);

  if (!currentImage) {
    return null;
  }

  return (
    <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }} className={`fixed inset-0 ${aboveLinkedPopup ? "z-[90]" : "z-50"} flex items-center justify-center bg-zinc-950/60 px-3 py-3 sm:px-4 sm:py-6`}>
      <div role="dialog" aria-modal="true" aria-label="Product diagram preview" className="flex max-h-[94vh] w-full max-w-6xl flex-col rounded-2xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-200 px-4 py-3 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">{currentImage.label}</p>
            <h3 className="mt-1 truncate text-lg font-semibold text-zinc-900">{templateName}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-zinc-300 px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-zinc-500 hover:text-zinc-950"
          >
            Close
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 sm:p-5">
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto rounded-xl border border-zinc-200 bg-zinc-50 p-3 sm:p-4">
            {currentImage.previewUrl || previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={currentImage.previewUrl || previewUrl}
                alt={`${templateName} ${currentImage.label}`}
                onDoubleClick={toggleFitAnd100}
                className="max-h-[78vh] max-w-full object-contain"
                style={{ width: zoomMode === "fit" ? undefined : `${zoomMode}%` }}
              />
            ) : (
              <div className="flex h-[360px] w-full items-center justify-center text-sm text-zinc-500">Image preview unavailable</div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {images.length > 1 ? <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate(currentIndex - 1)}
                disabled={currentIndex === 0}
                className="rounded-md border border-zinc-300 px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={() => navigate(currentIndex + 1)}
                disabled={currentIndex >= images.length - 1}
                className="rounded-md border border-zinc-300 px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button><span className="text-xs text-zinc-500">{currentIndex + 1} / {images.length}</span>
            </div> : <span />}
            <div className="flex items-center gap-2"><button type="button" onClick={zoomOut} disabled={zoomOutDisabled} aria-label="Zoom out" className="rounded-md border border-zinc-300 px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40">−</button><button type="button" onClick={() => setZoomMode("fit")} className="rounded-md border border-zinc-300 px-3 py-2 text-xs font-semibold">Fit</button><span className="w-10 text-center text-xs text-zinc-600">{zoomMode === "fit" ? "Fit" : `${zoomMode}%`}</span><button type="button" onClick={zoomIn} disabled={zoomInDisabled} aria-label="Zoom in" className="rounded-md border border-zinc-300 px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40">+</button>{onSelect ? <button
              type="button"
              onClick={() => currentImage.path && onSelect(currentImage.path)}
              className="rounded-md bg-emerald-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800"
            >
              Use this image
            </button> : null}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProductLibrarySelector({
  brands,
  canManageProductLibrary = false,
  categories,
  clientHistory,
  components,
  defaultCurrencyRates = {},
  linkedFamilies,
  materialGroups,
  materials,
  onAddLocalItem,
  onMaterialGroupLinked,
  pricingRule,
  reconfigure,
  quotationId,
  returnTo,
  sectionId,
  templateMaterialGroupItems,
  templateMaterialGroups,
  templates,
  triggerClassName,
  triggerLabel = "Add from Product Library",
}: {
  brands: ProductLibraryBrand[];
  canManageProductLibrary?: boolean;
  categories: ProductLibraryCategory[];
  /** The quotation's client, for "Add from {client} history" next to My Collection. Omitted => no history button. */
  clientHistory?: { clientId: string | null; clientName: string; quoteCurrency?: string | null };
  components: ProductLibraryComponent[];
  defaultCurrencyRates?: Record<string, string>;
  linkedFamilies: ProductLibraryLinkedFamily[];
  materialGroups: FinishMaterialGroup[];
  materials: FinishMaterial[];
  onAddLocalItem?: (item: LocalQuotationItem) => void;
  /** Keeps a material group linked from this popup. Omitted => no "Link material group" button. */
  onMaterialGroupLinked?: (saved: SavedMaterialGroupLink) => void;
  /** The quotation's pricing rule. Without one the item is priced by the legacy rule. */
  pricingRule?: PricingRule;
  reconfigure?: {
    mode: "reconfigure";
    target: ReconfigureTarget;
    workspace: Pick<LocalQuotationWorkspace, "layout_settings" | "metadata">;
    onClose: () => void;
    onUpdate: (targetId: string, draft: LocalQuotationItem, changes: ReconfigureChanges) => boolean;
  };
  quotationId: string;
  returnTo: string;
  sectionId: string;
  templateMaterialGroupItems: ProductTemplateMaterialGroupItemLink[];
  templateMaterialGroups: ProductTemplateMaterialGroupLink[];
  templates: ProductLibraryTemplate[];
  triggerClassName?: string;
  triggerLabel?: string;
}) {
  const isLocalMode = Boolean(onAddLocalItem);
  const exchangeRateHelpId = useId();
  const [isTemplateActionPending, startTemplateActionTransition] = useTransition();
  const [isOpen, setIsOpen] = useState(false);
  const [reconfigureError, setReconfigureError] = useState("");
  const [reconfigureBaseline, setReconfigureBaseline] = useState<{
    fingerprint: string; raw: number; currentPrice: string | null; missingRate: boolean;
    image: string | null; dimension: string | null; specChanged: boolean;
    displayedSpec: string | null; displayedDimension: string | null;
    rates: Record<string, number>;
  } | null>(null);
  const [applyCurrentPrice, setApplyCurrentPrice] = useState(false);
  const [confirmFixedDiscount, setConfirmFixedDiscount] = useState<string | null>(null);
  const [acceptStaleChoices, setAcceptStaleChoices] = useState(false);
  const [useGeneratedSpec, setUseGeneratedSpec] = useState(false);
  const [resetDimension, setResetDimension] = useState(false);
  const [resetImage, setResetImage] = useState(false);
  const [templateRecords, setTemplateRecords] = useState(() => templates);
  const [brandId, setBrandId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [search, setSearch] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [selectedOptions, setSelectedOptions] = useState<Record<string, Record<string, string | string[]>>>({});
  const [selectedImages, setSelectedImages] = useState<Record<string, string>>({});
  const [imagePreview, setImagePreview] = useState<{ templateId: string; imageIndex: number } | null>(null);
  const [diagramPreview, setDiagramPreview] = useState<{ label: string; templateId: string; linkedInstanceKey?: string; linkedPanel?: true; title: string; url: string } | null>(null);
  const [additionalClusterQuantities, setAdditionalClusterQuantities] = useState<Record<string, number>>({});
  const [accessoryQuantities, setAccessoryQuantities] = useState<Record<string, Record<string, number>>>({});
  const [selectedDeskingSizes, setSelectedDeskingSizes] = useState<Record<string, string>>({});
  const [selectedVariantRows, setSelectedVariantRows] = useState<Record<string, string>>({});
  // Native System / Base row per template: an independent priced Base/Model selection (Main Product stays in selectedVariantRows).
  const [selectedSystemRows, setSelectedSystemRows] = useState<Record<string, string>>({});
  // Manual System / Base units per template (integer >= 1). No automatic Main -> System quantity relation is persisted in the saved schema.
  const [selectedSystemQuantities, setSelectedSystemQuantities] = useState<Record<string, number>>({});
  const [loadedRowReferences, setLoadedRowReferences] = useState<{ templateId: string; images: Record<string, ProductTemplateRowReferencePreview> }>({ templateId: "", images: {} });
  const [linkedRowReferencesByTemplate, setLinkedRowReferencesByTemplate] = useState<Partial<Record<string, typeof loadedRowReferences>>>({});
  const linkedRowReferenceRequests = useRef(new Map<string, Promise<typeof loadedRowReferences>>());
  const [loadedSubgroupReferences, setLoadedSubgroupReferences] = useState<{ templateId: string; images: Record<string, ProductTemplateSubgroupReferencePreview> }>({ templateId: "", images: {} });
  const [selectedCategoryGroups, setSelectedCategoryGroups] = useState<Record<string, string>>({});
  const [selectedFamilyKeys, setSelectedFamilyKeys] = useState<Record<string, string>>({});
  const [selectedCategoryRows, setSelectedCategoryRows] = useState<Record<string, string>>({});
  const [selectedFabricCategories, setSelectedFabricCategories] = useState<Record<string, string>>({});
  const [selectedModularQuantities, setSelectedModularQuantities] = useState<Record<string, Record<string, number>>>({});
  const [expandedDirectModularRow, setExpandedDirectModularRow] = useState<string | null>(null);
  const [configuredDimensions, setConfiguredDimensions] = useState<Record<string, string>>({});
  const [configuredDimensionEditedByTemplate, setConfiguredDimensionEditedByTemplate] = useState<Record<string, boolean>>({});
  const [quotationBrands, setQuotationBrands] = useState<Record<string, string>>({});
  const [quotationOrigins, setQuotationOrigins] = useState<Record<string, string>>({});
  const [dimensionBeforeEditing, setDimensionBeforeEditing] = useState<{ templateId: string; value: string | undefined } | null>(null);
  const [configuredSpecifications, setConfiguredSpecifications] = useState<Record<string, string>>({});
  const [finalSpecifications, setFinalSpecifications] = useState<Record<string, string>>({});
  const [finalSpecificationEditedByTemplate, setFinalSpecificationEditedByTemplate] = useState<Record<string, boolean>>({});
  const [selectedWorkstationLayouts, setSelectedWorkstationLayouts] = useState<Record<string, string>>({});
  const [pricingAccessoryQuantities, setPricingAccessoryQuantities] = useState<Record<string, Record<string, number>>>(() => Object.fromEntries(templates.map((template) => [template.id, defaultProductAccessoryQuantities(template.accessory_pricing)])));
  // Item quantities filled from an optional rule's suggested quantity and not changed since, per template.
  const [suggestedAccessoryFills, setSuggestedAccessoryFills] = useState<Record<string, SuggestedQuantityFills>>({});
  const [requiredOverrides, setRequiredOverrides] = useState<Record<string, RequiredComponentOverrides>>({});
  const [selectedAccessoryCategories, setSelectedAccessoryCategories] = useState<Record<string, string>>({});
  const [expandedAccessoryGroups, setExpandedAccessoryGroups] = useState<Record<string, boolean>>({});
  const [expandedModularGroupByTemplate, setExpandedModularGroupByTemplate] = useState<Record<string, string | null>>({});
  const [modularSelectionFamilyNoticeByTemplate, setModularSelectionFamilyNoticeByTemplate] = useState<Record<string, string | null>>({});
  const [linkedProductInstancesByLinkId, setLinkedProductInstancesByLinkId] = useState<Record<string, LinkedProductInstance[]>>({});
  const [linkedProductQuantities, setLinkedProductQuantities] = useState<Record<string, number>>({});
  // Linked instances whose full form is open. Unset: required links open, others show their compact row / summary.
  const [expandedLinkedInstances, setExpandedLinkedInstances] = useState<Record<string, boolean>>({});
  const [linkedAccessoryQuantities, setLinkedAccessoryQuantities] = useState<Record<string, Record<string, number>>>({});
  // The linked instance whose "Edit accessories" popup is open.
  const [linkedAccessoryCategories, setLinkedAccessoryCategories] = useState<Record<string, Record<string, string>>>({});
  const [linkedPerScreenFixedQuantities, setLinkedPerScreenFixedQuantities] = useState<Record<string, true | undefined>>({});
  const [linkedAccessoryPopupKey, setLinkedAccessoryPopupKey] = useState<string | null>(null);
  const [selectedLinkedVariants, setSelectedLinkedVariants] = useState<Record<string, string>>({});
  const [selectedLinkedCategoryGroups, setSelectedLinkedCategoryGroups] = useState<Record<string, string>>({});
  const [selectedLinkedCategories, setSelectedLinkedCategories] = useState<Record<string, string>>({});
  const [selectedLinkedFabricCategories, setSelectedLinkedFabricCategories] = useState<Record<string, string>>({});
  const [exchangeRates, setExchangeRates] = useState<Record<string, Record<string, string>>>({});
  const [discountTypes, setDiscountTypes] = useState<Record<string, string>>({});
  const [discountValues, setDiscountValues] = useState<Record<string, string>>({});
  const [selectedFinishesByTemplate, setSelectedFinishesByTemplate] = useState<Record<string, FinishSelectionEditorRow[]>>({});
  const [linkedFinishesByInstance, setLinkedFinishesByInstance] = useState<Record<string, LinkedFinishChoice[]>>({});
  const [templatePriceOverrides, setTemplatePriceOverrides] = useState<Record<string, number | undefined>>({});
  const [announcedTicks, setAnnouncedTicks] = useState<Record<string, boolean>>({});
  const [templateEditor, setTemplateEditor] = useState<
    | { currentPreviewUnitPrice: number; mode: "edit" | "price_check"; templateId: string }
    | { defaultBrandId?: string; mode: "create" }
    | null
  >(null);
  const [templateActionMessageById, setTemplateActionMessageById] = useState<Record<string, string>>({});
  const [pendingPriceUpdateChoice, setPendingPriceUpdateChoice] = useState<{
    previousUnitPrice: number;
    templateId: string;
  } | null>(null);

  // My Collection replay: set only when a saved setup was opened; null in the normal Product Library flow.
  // "Add from {client} history": the discount of the old line, shown as one short line in the configurator for that product.
  const [historyNote, setHistoryNote] = useState<{ templateId: string; text: string; type: string; value: string } | null>(null);
  // The client brand/country of the history line, for the product opened from history only.
  const [historyClientFacing, setHistoryClientFacing] = useState<{ templateId: string; patch: Partial<ClientFacing> } | null>(null);
  const [replay, setReplay] = useState<{ key: number; problems: SetupProblem[]; setupName: string; specOverrides: SavedSetupSpecOverrides; templateId: string } | null>(null);
  const brandNameById = useMemo(
    () => new Map(brands.map((brand) => [brand.id, brand.name])),
    [brands],
  );
  const brandOriginById = useMemo(
    () => new Map(brands.map((brand) => [brand.id, brand.origin ?? null])),
    [brands],
  );
  const templateById = useMemo(
    () => new Map(templateRecords.map((template) => [template.id, template])),
    [templateRecords],
  );
  const linkedInstancesForLink = (link: ProductLibraryLinkedFamily) =>
    link.allow_multiple
      ? (linkedProductInstancesByLinkId[link.id]?.length
          ? linkedProductInstancesByLinkId[link.id]
          : [defaultLinkedProductInstance(link.id)])
      : [defaultLinkedProductInstance(link.id)];
  const linkedFamiliesByParent = useMemo(() => {
    const map = new Map<string, ProductLibraryLinkedFamily[]>();

    for (const link of linkedFamilies) {
      if (!link.is_active) continue;

      const list = map.get(link.parent_template_id) ?? [];
      list.push(link);
      map.set(link.parent_template_id, list);
    }

    for (const list of map.values()) {
      list.sort((left, right) => numberValue(left.sort_order) - numberValue(right.sort_order));
    }

    return map;
  }, [linkedFamilies]);
  const categoryNameById = useMemo(
    () => new Map(categories.map((category) => [category.id, category.name])),
    [categories],
  );
  const mainCategories = categories.filter((category) => !category.parent_id);
  // Hero banner: sub hero, else main hero, from data already loaded (only active templates can be a source).
  const pickerCategoryHero = pickCategoryHero({
    subId: subcategoryId,
    mainId: categoryId,
    heroByCategoryId: heroLinkMap(categories),
    templateById: templateById as unknown as ReadonlyMap<string, HeroTemplate>,
  });
  const subcategories = categories.filter((category) => category.parent_id);
  const componentsByTemplate = useMemo(() => {
    const map = new Map<string, ProductLibraryComponent[]>();

    for (const component of components) {
      const templateComponents = map.get(component.template_id) ?? [];
      templateComponents.push(component);
      map.set(component.template_id, templateComponents);
    }

    return map;
  }, [components]);
  const normalizedSearch = search.trim().toLowerCase();
  const hasSearch = normalizedSearch.length > 0;
  const filteredTemplates = templateRecords.filter((template) => {
    const matchesSearch = !hasSearch || matchesTemplateSearch({
      brandNameById,
      categoryNameById,
      normalizedSearch,
      template,
    });

    if (hasSearch) {
      return matchesSearch;
    }

    if (brandId && template.brand_id !== brandId) return false;
    if (categoryId && !templateHasMain(template, categoryId)) return false;
    if (subcategoryId && !templateHasSub(template, subcategoryId)) return false;

    return true;
  });
  const selectedTemplate = selectedTemplateId
    ? templateById.get(selectedTemplateId) ?? null
    : null;
  const rowReferenceImages = loadedRowReferences.templateId === selectedTemplateId ? loadedRowReferences.images : {};
  const subgroupReferenceImages = loadedSubgroupReferences.templateId === selectedTemplateId ? loadedSubgroupReferences.images : {};
  const linkedAccessoryTemplateId = linkedAccessoryPopupKey && selectedTemplateId
    ? linkedFamiliesByParent.get(selectedTemplateId)?.find((link) =>
        linkedInstancesForLink(link).some((instance) => linkedProductInstanceKey(link.id, instance.id) === linkedAccessoryPopupKey),
      )?.linked_template_id
    : undefined;
  const linkedDiagramPreviewActive = Boolean(diagramPreview?.linkedInstanceKey && (
    diagramPreview.linkedPanel
      ? selectedTemplateId && linkedFamiliesByParent.get(selectedTemplateId)?.some((link) =>
          link.linked_template_id === diagramPreview.templateId && linkedInstancesForLink(link).some((instance) =>
            linkedProductInstanceKey(link.id, instance.id) === diagramPreview.linkedInstanceKey,
          ),
        )
      : diagramPreview.linkedInstanceKey === linkedAccessoryPopupKey
        && diagramPreview.templateId === linkedAccessoryTemplateId
  ));
  useEffect(() => {
    if (!isOpen || !selectedTemplateId || !templateById.has(selectedTemplateId)) return;
    let active = true;
    const requests = linkedRowReferenceRequests.current;
    const childIds = new Set((linkedFamiliesByParent.get(selectedTemplateId) ?? []).map((link) => link.linked_template_id));
    for (const linkedAccessoryTemplateId of childIds) {
      if (!templateById.has(linkedAccessoryTemplateId)) continue;
      let request = requests.get(linkedAccessoryTemplateId);
      if (!request) {
        request = listProductTemplateRowReferences(linkedAccessoryTemplateId).then((references) => ({
          templateId: linkedAccessoryTemplateId,
          images: Object.fromEntries(references.map((reference) => [
            productTemplateRowReferenceKey(reference.pricingType, reference.groupId, reference.rowId),
            reference,
          ])),
        })).catch((error) => {
          requests.delete(linkedAccessoryTemplateId);
          throw error;
        });
        requests.set(linkedAccessoryTemplateId, request);
      }
      void request.then((loaded) => {
        if (!active) return;
        setLinkedRowReferencesByTemplate((current) => current[loaded.templateId] === loaded
          ? current
          : { ...current, [loaded.templateId]: loaded });
      }).catch((error) => {
        if (active) console.error("PRODUCT LIBRARY LINKED ROW REFERENCES LOAD ERROR", error);
      });
    }
    return () => { active = false; };
  }, [isOpen, selectedTemplateId, linkedFamiliesByParent, templateById]);
  useEffect(() => {
    if (!selectedTemplateId) return;
    let active = true;
    void Promise.all([listProductTemplateRowReferences(selectedTemplateId), listProductTemplateSubgroupReferences(selectedTemplateId)]).then(([rowReferences, subgroupReferences]) => {
      if (active) { setLoadedRowReferences({ templateId: selectedTemplateId, images: Object.fromEntries(rowReferences.map((reference) => [productTemplateRowReferenceKey(reference.pricingType, reference.groupId, reference.rowId), reference])) }); setLoadedSubgroupReferences({ templateId: selectedTemplateId, images: Object.fromEntries(subgroupReferences.map((reference) => [baseModelSubgroupReferenceKey(reference.pricingType, reference.groupId, reference.subgroupId), reference])) }); }
    }).catch((error) => { console.error("PRODUCT LIBRARY ROW REFERENCES LOAD ERROR", error); if (active) { setLoadedRowReferences({ templateId: selectedTemplateId, images: {} }); setLoadedSubgroupReferences({ templateId: selectedTemplateId, images: {} }); } });
    return () => { active = false; };
  }, [selectedTemplateId]);
  const finishBrands: FinishMaterialBrand[] = brands;
  const finishMaterialsById = useMemo(() => new Map(materials.map((material) => [material.id, material])), [materials]);
  const productCountByBrand = useMemo(() => {
    const map = new Map<string, number>();

    for (const template of templateRecords) {
      map.set(template.brand_id, (map.get(template.brand_id) ?? 0) + 1);
    }

    return map;
  }, [templateRecords]);
  const productCountByCategory = useMemo(() => {
    const map = new Map<string, number>();

    for (const template of templateRecords) {
      // Primary main plus the mains of extra subs: one count per main per template.
      for (const mainId of templateMainIds(template)) {
        map.set(mainId, (map.get(mainId) ?? 0) + 1);
      }
      // Primary sub plus extra subs: one count per sub category per template, never twice.
      for (const subId of templateSubIds(template)) {
        map.set(subId, (map.get(subId) ?? 0) + 1);
      }
    }

    return map;
  }, [templateRecords]);
  const visibleMainCategories = mainCategories.filter((category) => {
    if (brandId && category.brand_id !== brandId) return false;

    return (productCountByCategory.get(category.id) ?? 0) > 0;
  });
  const visibleSubcategories = subcategories.filter((category) => {
    if (brandId && category.brand_id !== brandId) return false;
    if (categoryId && category.parent_id !== categoryId) return false;

    return (productCountByCategory.get(category.id) ?? 0) > 0;
  });

  // A product was just marked as checked: show its new Supplier status in the open Product Library, no page reload.
  const updateSupplierStatus = (templateId: string, presentation: ProductLibraryTemplate["supplier_family_price_presentation"] | null) => {
    setTemplateRecords((current) => current.map((template) => (template.id === templateId ? withSupplierStatus(template, presentation) : template)));
  };

  const updateTemplateRecord = (nextTemplate: ProductLibraryTemplate) => {
    // The server's copy of a saved template has no Supplier status; keep the one this page computed.
    setTemplateRecords((current) =>
      current.map((template) => (template.id === nextTemplate.id ? keepSupplierStatus(nextTemplate, template) : template)),
    );
    setTemplateActionMessageById((current) => ({
      ...current,
      [nextTemplate.id]: "",
    }));
  };

  const addTemplateRecord = (newTemplate: ProductLibraryTemplate) => {
    setTemplateRecords((current) => [...current, newRecordSupplierStatus(newTemplate, current)]);
    setPricingAccessoryQuantities((current) => ({ ...current, [newTemplate.id]: defaultProductAccessoryQuantities(newTemplate.accessory_pricing) }));
  };

  const closeTemplateEditor = () => {
    setTemplateEditor(null);
  };
  const accessoryGroupExpansionKey = (templateId: string, groupId: string) => `${templateId}:${groupId}`;

  // "Add from My Collection": hydrate the EXISTING per-template state from a saved recipe, then open the normal
  // configurator. Nothing is added to the quotation and no price is restored; the Add path prices as usual.
  // historyDiscount: null = the old line had no discount (the configurator discount is cleared); a value = applied to this product.
  const applyHistoryDiscount = (tid: string, historyDiscount: HistoryDiscount | null) => {
    setDiscountTypes((current) => ({ ...current, [tid]: historyDiscount ? historyDiscount.discountType : "none" }));
    setDiscountValues((current) => ({ ...current, [tid]: historyDiscount ? String(historyDiscount.discountValue) : "" }));
    setHistoryNote(historyDiscount ? { templateId: tid, text: historyDiscountNote(historyDiscount), type: historyDiscount.discountType, value: String(historyDiscount.discountValue) } : null);
  };

  const openSetupFromCollection = (setup: SetupForUse, savedLinkedItems?: unknown): string | null => {
    const template = templateById.get(setup.templateId);
    if (!template) return "This product is not available in this Product Library.";
    setHistoryClientFacing(null);
    const evaluation = evaluateSetup(setup.recipe, setup.specOverrides, template, {
      componentIds: (componentsByTemplate.get(template.id) ?? []).map((component) => component.id),
      materialIds: materials.map((material) => material.id),
      linkedFamilyIds: (linkedFamiliesByParent.get(template.id) ?? []).map((link) => link.id),
    });
    const plain = evaluation.state;
    if (!plain) return "This product is no longer available.";
    const tid = template.id;
    const put = <T,>(setter: Dispatch<SetStateAction<Record<string, T>>>, value: T | null | undefined) =>
      setter((current) => {
        const next = { ...current };
        if (value === null || value === undefined || value === "") delete next[tid]; else next[tid] = value;
        return next;
      });
    const putKeyed = <T,>(setter: Dispatch<SetStateAction<Record<string, T>>>, key: string, value: T | null | undefined) =>
      setter((current) => {
        const next = { ...current };
        if (value === null || value === undefined || value === "") delete next[key]; else next[key] = value;
        return next;
      });
    // A saved line carries ONE pricing mode: with modular quantities above 0 the base values (a legacy variant row or matrix row) are ignored.
    const savedModularSide = Object.values(plain.modularQuantities ?? {}).some((quantity) => Number(quantity) > 0);
    put(setSelectedVariantRows, savedModularSide ? null : plain.variantRowId);
    put(setSelectedSystemRows, plain.systemRowId);
    put(setSelectedSystemQuantities, plain.systemQuantity);
    put(setSelectedCategoryGroups, plain.categoryGroupId);
    put(setSelectedCategoryRows, savedModularSide ? null : plain.categoryRowId);
    put(setSelectedFabricCategories, plain.fabricCategory);
    put(setSelectedDeskingSizes, plain.workstationSizeId);
    put(setSelectedWorkstationLayouts, plain.workstationLayout);
    put(setAdditionalClusterQuantities, plain.additionalClusterQuantity);
    put(setSelectedModularQuantities, plain.modularQuantities);
    put(setPricingAccessoryQuantities, plain.pricingAccessoryQuantities);
    put(setAccessoryQuantities, plain.componentAccessoryQuantities);
    put(setRequiredOverrides, plain.requiredOverrides);
    put(setSelectedOptions, plain.componentOptionSelections);
    put(setSelectedFinishesByTemplate, plain.finishes as FinishSelectionEditorRow[] | undefined);
    put(setSelectedImages, plain.selectedImage);
    put(setConfiguredDimensions, plain.dimensionOverride);
    put<boolean>(setConfiguredDimensionEditedByTemplate, plain.dimensionOverride ? true : null);
    put(setConfiguredSpecifications, plain.workstationSpecification);
    put(setQuotationBrands, plain.brandOverride);
    put(setQuotationOrigins, plain.originOverride);
    // The edited specification is applied (or offered) by the banner, which can see the CURRENT generated text.
    put(setFinalSpecifications, null);
    put(setFinalSpecificationEditedByTemplate, null);
    setSelectedAccessoryCategories((current) => ({
      ...Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(`${tid}:`))),
      ...(plain.accessoryCategoryChoices ?? {}),
    }));
    const savedLabels = Array.isArray(savedLinkedItems) ? savedLinkedItems.map(snapshotObject) : [];
    for (const link of linkedFamiliesByParent.get(tid) ?? []) {
      const ids = plain.linkedInstances?.[link.id];
      const child = templateById.get(link.linked_template_id);
      const instances = ids?.map((id) => {
        const index = savedLabels.findIndex((item) => child && item.template_code === child.template_code && item.template_name === child.template_name);
        const saved = index >= 0 ? savedLabels.splice(index, 1)[0] : undefined;
        const hasFinishes = plain.linkedSelections?.[linkedProductInstanceKey(link.id, id)]?.finishes?.length;
        return { id, label: hasFinishes && typeof saved?.label === "string" ? saved.label : "" };
      });
      setLinkedProductInstancesByLinkId((current) => {
        const next = { ...current };
        if (instances?.length) next[link.id] = instances; else delete next[link.id];
        return next;
      });
      for (const id of ids ?? [`${link.id}-default`]) {
        const key = linkedProductInstanceKey(link.id, id);
        const selection = plain.linkedSelections?.[key];
        putKeyed(setSelectedLinkedVariants, key, selection?.variantRowId);
        putKeyed(setSelectedLinkedCategoryGroups, key, selection?.categoryGroupId);
        putKeyed(setSelectedLinkedCategories, key, selection?.categoryId);
        putKeyed(setSelectedLinkedFabricCategories, key, selection?.fabricCategory);
        putKeyed(setLinkedProductQuantities, key, selection?.quantity);
        putKeyed(setLinkedAccessoryQuantities, key, selection?.accessoryQuantities);
        putKeyed(setLinkedAccessoryCategories, key, selection?.accessoryCategories);
        putKeyed(setLinkedFinishesByInstance, key, selection?.finishes);
        putKeyed<true | undefined>(setLinkedPerScreenFixedQuantities, key, selection?.perScreenFixedQuantities);
      }
    }
    setReplay({ key: Date.now(), problems: evaluation.validation.problems, setupName: setup.setupName, specOverrides: setup.specOverrides, templateId: tid });
    setSelectedTemplateId(tid);
    setIsOpen(true);
    return null;
  };

  // "Add from {client} history" (configured item): the EXISTING replay above, then the old line's discount on top of it.
  const openSetupFromHistory = (setup: SetupForUse, historyDiscount: HistoryDiscount | null): string | null => {
    const problem = openSetupFromCollection(setup);
    if (!problem) applyHistoryDiscount(setup.templateId, historyDiscount);
    return problem;
  };

  // "Add from {client} history" (library item): open the normal product view for that product. Nothing is added or priced here.
  const openProductFromHistory = (templateId: string, historyDiscount: HistoryDiscount | null): string | null => {
    if (!templateById.get(templateId)) return "This product is not available in this Product Library.";
    setReplay(null);
    applyHistoryDiscount(templateId, historyDiscount);
    setSelectedTemplateId(templateId);
    setIsOpen(true);
    return null;
  };

  const preloadReconfigure = useEffectEvent(() => {
    if (!reconfigure) return;
    const { line, setup } = reconfigure.target;
    const problem = openSetupFromCollection({
      id: line.id, templateId: setup.templateId, setupName: setup.defaultName,
      recipe: setup.recipe, specOverrides: setup.specOverrides,
    }, snapshotObject(snapshotObject(line.source_component_data).linked_products).items);
    if (problem) {
      setReconfigureError(problem);
      setIsOpen(true);
      return;
    }
    const conversion = snapshotObject(snapshotObject(line.source_component_data).currency_conversion);
    const rates = Object.fromEntries(Object.entries(snapshotObject(conversion.exchange_rates ?? conversion.rates))
      .filter(([, rate]) => (typeof rate === "string" || typeof rate === "number") && Number(rate) > 0)
      .map(([currency, rate]) => [currency, String(rate)]));
    setExchangeRates({ [setup.templateId]: rates });
    setDiscountTypes({ [setup.templateId]: line.discount_type });
    setDiscountValues({ [setup.templateId]: String(line.discount_value) });
    if (setup.specOverrides.specification_edited || !setup.specOverrides.generated_specification_hash) {
      setFinalSpecifications({ [setup.templateId]: line.specification_snapshot ?? "" });
      setFinalSpecificationEditedByTemplate({ [setup.templateId]: true });
    }
    const previousDimension = snapshotObject(line.source_component_data).dimension;
    if (setup.specOverrides.dimension || previousDimension !== line.size_snapshot) {
      setConfiguredDimensions({ [setup.templateId]: line.size_snapshot ?? setup.specOverrides.dimension ?? "" });
      setConfiguredDimensionEditedByTemplate({ [setup.templateId]: true });
    }
  });

  const reconfigureId = reconfigure?.target.line.id;
  useEffect(() => {
    if (!reconfigureId) return;
    const frame = requestAnimationFrame(() => preloadReconfigure());
    return () => cancelAnimationFrame(frame);
  }, [reconfigureId]);

  function closeSelector() {
    setHistoryClientFacing(null);
    if (reconfigure) reconfigure.onClose();
    else setIsOpen(false);
  }

  return (
    <>
      {!reconfigure ? <><button
        type="button"
        onClick={() => setIsOpen(true)}
        className={triggerClassName ?? "border border-zinc-300 bg-white px-3 py-2 text-xs font-bold text-emerald-900 transition hover:bg-emerald-50"}
      >
        {triggerLabel}
      </button>
      <AddFromMyCollectionButton onChoose={openSetupFromCollection} />
      <AddFromGalleryButton onChoose={openSetupFromCollection} />
      {clientHistory ? (
        <AddFromClientHistoryButton clientId={clientHistory.clientId} clientName={clientHistory.clientName} quoteCurrency={clientHistory.quoteCurrency ?? null} onOpenProduct={openProductFromHistory} onOpenSetup={openSetupFromHistory} onClientFacing={(templateId, patch) => setHistoryClientFacing(patch ? { templateId, patch } : null)} />
      ) : null}</> : null}

      {isOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/30 p-0 sm:px-4 sm:py-6">
          <div className="flex h-[100dvh] w-full min-w-0 flex-col overflow-hidden bg-white shadow-xl sm:h-[90vh] sm:w-[min(1200px,96vw)] sm:border sm:border-zinc-300">
            <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950">
                  {reconfigure ? "Reconfigure item" : "Product Library"}
                </h2>
                <p className="text-xs text-zinc-500">
                  {reconfigure ? reconfigure.target.line.item_name_snapshot : "Add a reusable template as an editable quotation snapshot."}
                </p>
              </div>
              <button
                type="button"
                onClick={closeSelector}
                className="h-10 shrink-0 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-600 transition hover:text-zinc-950 sm:h-auto sm:border-0 sm:bg-transparent sm:px-0 sm:text-zinc-500"
              >
                {reconfigure ? "Cancel" : "Close"}
              </button>
            </div>

            {reconfigure && !selectedTemplate ? (
              <div role="status" className="p-4 text-sm text-amber-950">
                <p className="font-semibold">Changed since this line was saved</p>
                <p>{reconfigureError || "Loading saved choices..."}</p>
              </div>
            ) : null}
            {!selectedTemplate && !reconfigure ? (
              <>
                <div className="grid shrink-0 gap-2 border-b border-zinc-200 bg-zinc-50 p-3 [&_button]:min-h-10 [&_input]:min-h-10 [&_select]:min-h-10 xl:grid-cols-[minmax(220px,1fr)_170px_170px_170px_80px] xl:[&_button]:min-h-9 xl:[&_input]:min-h-9 xl:[&_select]:min-h-9">
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search products..."
                    className="h-9 border border-zinc-300 bg-white px-3 text-sm outline-none focus:border-emerald-800"
                  />
                  <select
                    value={brandId}
                    onChange={(event) => {
                      setBrandId(event.target.value);
                      setCategoryId("");
                      setSubcategoryId("");
                    }}
                    className={`h-9 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800 ${hasSearch ? "opacity-60" : ""}`}
                  >
                    <option value="">All brands</option>
                    {brands.map((brand) => (
                      <option key={brand.id} value={brand.id}>
                        {brand.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={categoryId}
                    onChange={(event) => {
                      setCategoryId(event.target.value);
                      setSubcategoryId("");
                    }}
                    className={`h-9 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800 ${hasSearch ? "opacity-60" : ""}`}
                  >
                    <option value="">All categories</option>
                    {visibleMainCategories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={subcategoryId}
                    onChange={(event) => setSubcategoryId(event.target.value)}
                    className={`h-9 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800 ${hasSearch ? "opacity-60" : ""}`}
                  >
                    <option value="">All subcategories</option>
                    {visibleSubcategories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setBrandId("");
                      setCategoryId("");
                      setSubcategoryId("");
                      setSearch("");
                      setSelectedTemplateId("");
                      setHistoryClientFacing(null);
                    }}
                    className="h-9 border border-zinc-300 bg-white px-2 text-xs font-semibold text-zinc-600 transition hover:border-zinc-400"
                  >
                    Reset
                  </button>
                </div>
                {!hasSearch && pickerCategoryHero ? (
                  <div className="shrink-0 px-3 pt-3">
                    <CategoryHeroBanner alt="Category hero" path={pickerCategoryHero.path} />
                  </div>
                ) : null}
                {hasSearch ? (
                  <div className="shrink-0 border-b border-zinc-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
                    Searching across all products
                  </div>
                ) : null}
              </>
            ) : null}

            <div className={`grid min-h-0 flex-1 overflow-hidden ${selectedTemplate ? "grid-cols-1" : "lg:grid-cols-[220px_minmax(320px,1fr)_420px]"}`}>
              <aside className={`${selectedTemplate ? "hidden" : "min-h-0 overflow-y-auto border-b border-zinc-200 bg-zinc-50 p-3 lg:border-b-0 lg:border-r"}`}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase text-zinc-500">Library</p>
                  <span className="text-[11px] font-semibold text-zinc-500">{templateRecords.length} products</span>
                </div>
                <div className="space-y-2">
                  {brands.map((brand) => {
                    const brandCategories = mainCategories.filter(
                      (category) =>
                        category.brand_id === brand.id && (productCountByCategory.get(category.id) ?? 0) > 0,
                    );
                    const brandCount = productCountByBrand.get(brand.id) ?? 0;

                    if (!brandCount && !brandCategories.length) return null;

                    return (
                      <details key={brand.id} className="border border-zinc-200 bg-white">
                        <summary
                          className="cursor-pointer px-2 py-2 text-xs font-bold text-zinc-800 transition hover:text-emerald-900"
                          onClick={() => {
                            setBrandId(brand.id);
                            setCategoryId("");
                            setSubcategoryId("");
                          }}
                        >
                          {brand.name} <span className="font-semibold text-zinc-400">({brandCount})</span>
                        </summary>
                        {canManageProductLibrary ? (
                          <div className="border-t border-zinc-100 px-2 py-1">
                            <button
                              type="button"
                              onClick={() => setTemplateEditor({ defaultBrandId: brand.id, mode: "create" })}
                              className="w-full rounded border border-zinc-300 bg-white px-2 py-1 text-[10px] font-semibold text-emerald-900 transition hover:border-emerald-500 hover:bg-emerald-50"
                            >
                              + Add new product
                            </button>
                          </div>
                        ) : null}
                        <div className="border-t border-zinc-100 py-1">
                          {brandCategories.map((category) => {
                            const categorySubcategories = subcategories.filter(
                              (child) =>
                                child.parent_id === category.id && (productCountByCategory.get(child.id) ?? 0) > 0,
                            );
                            const categoryCount = productCountByCategory.get(category.id) ?? 0;

                            return (
                              <details key={category.id} className="border-t border-zinc-100">
                                <summary
                                  className={`cursor-pointer px-3 py-1.5 text-xs transition hover:bg-emerald-50 hover:text-emerald-900 ${
                                    categoryId === category.id ? "bg-emerald-50 font-bold text-emerald-950" : "text-zinc-600"
                                  }`}
                                  onClick={() => {
                                    setBrandId(brand.id);
                                    setCategoryId(category.id);
                                    setSubcategoryId("");
                                  }}
                                >
                                  {category.name} <span className="text-zinc-400">({categoryCount})</span>
                                </summary>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBrandId(brand.id);
                                    setCategoryId(category.id);
                                    setSubcategoryId("");
                                  }}
                                  className="block w-full px-5 py-1 text-left text-[11px] font-semibold text-zinc-500 transition hover:bg-emerald-50 hover:text-emerald-900"
                                >
                                  All {category.name}
                                </button>
                                {categorySubcategories.map((subcategory) => (
                                  <button
                                    key={subcategory.id}
                                    type="button"
                                    onClick={() => {
                                      setBrandId(brand.id);
                                      setCategoryId(category.id);
                                      setSubcategoryId(subcategory.id);
                                    }}
                                    className={`block w-full px-5 py-1 text-left text-[11px] transition hover:bg-emerald-50 hover:text-emerald-900 ${
                                      subcategoryId === subcategory.id ? "bg-emerald-50 font-bold text-emerald-950" : "text-zinc-500"
                                    }`}
                                  >
                                    {subcategory.name} <span className="text-zinc-400">({productCountByCategory.get(subcategory.id) ?? 0})</span>
                                  </button>
                                ))}
                              </details>
                            );
                          })}
                        </div>
                      </details>
                    );
                  })}
                </div>
              </aside>

              <section className={`${selectedTemplate ? "hidden" : "min-h-0 overflow-y-auto border-b border-zinc-200 p-3 lg:border-b-0 lg:border-r"}`}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase text-zinc-500">Products</p>
                  <span className="text-xs font-semibold text-zinc-500">{filteredTemplates.length} found</span>
                </div>
                <div className="space-y-2">
                  {filteredTemplates.map((template) => {
                    const mainCategory = template.main_category_id
                      ? categoryNameById.get(template.main_category_id)
                      : null;
                    const subCategory = template.sub_category_id
                      ? categoryNameById.get(template.sub_category_id)
                      : null;
                    // With a sub category filter, show the image this template chose for that sub; otherwise the default.
                    const chosenImagePath = chosenCategoryImage(template as unknown as Parameters<typeof chosenCategoryImage>[0], subcategoryId)?.path ?? null;
                    const thumbnailPath = chosenImagePath ?? [
                      template.proposed_image_url_1 ?? template.default_image_url,
                      template.proposed_image_url_2,
                      template.proposed_image_url_3,
                      template.proposed_image_url_4,
                      template.proposed_image_url_5,
                      template.proposed_image_url_6,
                      template.proposed_image_url_7,
                      template.proposed_image_url_8,
                      template.proposed_image_url_9,
                      template.proposed_image_url_10,
                      template.proposed_image_url_11,
                      template.proposed_image_url_12,
                      template.proposed_image_url_13,
                      template.proposed_image_url_14,
                      template.proposed_image_url_15,
                      template.proposed_image_url_16,
                      template.proposed_image_url_17,
                      template.proposed_image_url_18,
                      template.proposed_image_url_19,
                      template.proposed_image_url_20,
                      template.reference_image_url,
                    ].find((value) => Boolean(value)) ?? null;
                    const selected = selectedTemplateId === template.id;

                    return (
                      <button
                        key={template.id}
                        type="button"
                        onClick={() => { if (template.id !== selectedTemplateId) setHistoryClientFacing(null); setSelectedTemplateId(template.id); }}
                        className={`flex min-h-20 w-full min-w-0 gap-3 border p-2 text-left transition hover:border-emerald-700 hover:bg-emerald-50 ${
                          selected ? "border-emerald-900 bg-emerald-50" : "border-zinc-200 bg-white"
                        }`}
                      >
                        <ProductThumbnail path={thumbnailPath ?? null} selected={selected} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-zinc-950">
                            {templateSelectionName(template)}
                          </span>
                          {template.internal_selection_name ? (
                            <span className="mt-1 block text-[11px] font-medium text-zinc-500">
                              Quote name: {template.template_name}
                            </span>
                          ) : null}
                          <span className="mt-1 block text-xs text-zinc-500">
                            {brandNameById.get(template.brand_id) ?? "Unknown brand"}
                            {mainCategory ? ` / ${mainCategory}` : ""}
                            {subCategory ? ` / ${subCategory}` : ""}
                          </span>
                          <span className="mt-1 block text-[11px] font-semibold text-zinc-500">
                            {template.item_code ?? template.template_code ?? "No code"}
                          </span>
                          <PriceCheckBadge compact template={template} />
                          <AnnouncedPriceBadge announcement={template.announced_price_change} className="mt-1" />
                        </span>
                      </button>
                    );
                  })}

                  {!filteredTemplates.length ? (
                    <p className="border border-dashed border-zinc-200 p-6 text-center text-sm text-zinc-500">
                      No products found. Try changing search or filters.
                    </p>
                  ) : null}
                </div>
              </section>

              <section className={`min-h-0 overflow-y-auto bg-white ${selectedTemplate ? "" : ""}`}>
                {!selectedTemplate ? (
                  <div className="flex min-h-full items-center justify-center p-6 text-center text-sm text-zinc-500">
                    Select a product to configure and add it.
                  </div>
                ) : null}
                {selectedTemplate ? [selectedTemplate].map((template) => {
                  const mainCategory = template.main_category_id
                    ? categoryNameById.get(template.main_category_id)
                    : null;
                  const subCategory = template.sub_category_id
                    ? categoryNameById.get(template.sub_category_id)
                    : null;
                  const templateComponents = componentsByTemplate.get(template.id) ?? [];
                  const activeWorkstationGroups = activeWorkstationPricingGroups(template.desking_size_pricing);
                  const sizePricingRows = activeWorkstationGroups.flatMap((group) => group.items)
                    .sort((left, right) => numberValue(left.sort_order) - numberValue(right.sort_order));
                  const workstationCurrencies = Array.from(
                    new Set(sizePricingRows.map((row) => normalizeCurrency(row.currency ?? template.currency))),
                  );
                  const variantRows = activeVariantRows(template.variant_pricing);
                  const variantGroups = activeBaseModelPricingGroups<VariantPricingRow>(template.variant_pricing);
                  const categoryGroups = groupedStandardCategoryPricingRows(template.category_pricing);
                  const selectedCategoryGroup =
                    categoryGroups.find((group) => group.id === selectedCategoryGroups[template.id]) ??
                    categoryGroups[0] ??
                    null;
                  const categoryRows = (selectedCategoryGroup?.items ?? []).filter((row) => row.is_active !== false);
                  const modularGroups = activeModularGroups(template.category_pricing);
                  const modularRows = modularGroups.flatMap((group) => group.items);
                  const modularDefaults = modularPricingDefaultsFromRows(template.category_pricing);
                  const allAccessoryGroups = variantGroups.some((group) => group.items.some(isSystemBaseRow)) ? remapBaseModelTargetsToOwnerGroups(activeAccessoryRows(template.accessory_pricing), variantGroups) : activeAccessoryRows(template.accessory_pricing);
                  const accessoryGroups = allAccessoryGroups
                    .filter((group) => !group.conditional_configuration)
                    .map((group) => ({ ...group, items: group.items.filter((item) => item.role !== "structural_support" && item.role !== "companion") }))
                    .filter((group) => group.items.length);
                  const templateLinkedFamilies = linkedFamiliesByParent.get(template.id) ?? [];
                  const usesWorkstationFlow = sizePricingRows.length > 0;
                  const usesVariantPricing = !usesWorkstationFlow && variantRows.length > 0;
                  const usesModularPricing = modularRows.length > 0;
                  const usesDirectModularPricing = usesModularPricing && modularGroups.some((group) => isDirectModularPricingGroup(group));
                  // A template may offer modular items AND a Price Matrix: the matrix chooser is then shown too (one pricing mode per line, see pricingModes below).
                  // Base / Model groups AND Category / Matrix groups on one template: one "Choose Product Family" list offers both (no automatic matrix row).
                  const mixedFamilies = usesVariantPricing && !nativeSystemState(variantGroups).active && mixedProductFamilies(variantGroups, categoryGroups);
                  const usesCategoryPricing = (!usesVariantPricing || mixedFamilies) && categoryRows.length > 0;
                  const templatePricingAccessoryQuantities = pricingAccessoryQuantities[template.id] ?? {};
                  const templateModularQuantities = selectedModularQuantities[template.id] ?? {};
                  // Native System / Base: inactive (no role="system_base" rows) => everything below is unchanged.
                  const nativeSystem = nativeSystemState(variantGroups, selectedSystemRows[template.id]);
                  const rawSelectedVariantRow =
                    usesVariantPricing
                      ? variantRows.find((row) => row.id === selectedVariantRows[template.id] && !isSystemBaseRow(row) && (!nativeSystem.active || nativeSystem.eligibleGroups.some((group) => group.items.some((item) => item.id === row.id)))) ?? null
                      : null;
                  // One pricing mode per line: modular items OR a Base / Model row / Price Matrix choice (a template with only one of them is never
                  // constrained). A saved line that carries both keeps the modular side (it priced from the modular rows) and the base values are ignored.
                  const modularQuantitySelected = usesModularPricing && modularGroups.some((group) => group.items.some((row) => Math.max(0, Math.trunc(numberValue(templateModularQuantities[row.id ?? row.variant_name ?? row.display_name ?? ""]))) > 0));
                  const pricingModes = configuratorModes({
                    hasModularRows: usesModularPricing,
                    hasWorkstationRows: false,
                    hasBaseModelRows: usesVariantPricing,
                    hasPriceMatrixRows: usesCategoryPricing,
                    modularSelected: modularQuantitySelected,
                    workstationSelected: false,
                    baseModelSelected: Boolean(rawSelectedVariantRow),
                    priceMatrixSelected: usesCategoryPricing && categoryRows.some((row) => Boolean(row.id) && row.id === selectedCategoryRows[template.id]),
                  });
                  const modularModeActive = pricingModes.exclusive && pricingModes.mode === "modular";
                  const selectedVariantRow = modularModeActive ? null : rawSelectedVariantRow;
                  const selectedWorkstationVariantRow =
                    usesWorkstationFlow
                      ? variantRows.find((row) => row.id === selectedVariantRows[template.id]) ?? null
                      : null;
                  const selectedVariantGroup = selectedVariantRow
                    ? variantGroups.find((group) => group.items.some((row) => row.id === selectedVariantRow.id)) ?? null
                    : null;
                  const selectedVariantSubgroup = selectedVariantRow?.id && selectedVariantGroup ? baseModelPricingSubgroupForRow(selectedVariantGroup, selectedVariantRow.id) : null;
                  const selectedVariantReference = selectedRowReferencePreview(rowReferenceImages, "base_model", selectedVariantGroup?.id, selectedVariantRow?.id, () => selectedVariantGroup?.id && selectedVariantSubgroup ? subgroupReferenceImages[baseModelSubgroupReferenceKey("base_model", selectedVariantGroup.id, selectedVariantSubgroup.id)] : null);
                  // With modular items on the same template the Price Matrix is only used when the user chose a row (no automatic first row).
                  const selectedCategoryRow =
                    usesCategoryPricing && !modularModeActive
                      ? categoryRows.find((row) => row.id === selectedCategoryRows[template.id]) ??
                        (usesModularPricing || mixedFamilies ? null : categoryRows[0] ?? null)
                      : null;
                  // Standard Finish groups save their row pictures as "finish_category" (modular groups use "modular", not shown in this box).
                  const selectedCategoryReference = selectedRowReferencePreview(rowReferenceImages, "finish_category", selectedCategoryGroup?.id, selectedCategoryRow?.id);
                  // Matrix Modular category choices must come only from the actual matrix modular rows'
                  // own price columns, never from the template-wide category list (which may include
                  // unrelated Category/Matrix groups). This stays correct even if some modular groups
                  // in the same template are Direct-priced, since direct rows carry no `prices` keys.
                  const availableCategoryColumns = usesModularPricing && !pricingModes.usePriceMatrix
                    ? categoryPriceColumns(modularRows)
                    : (selectedCategoryGroup?.price_categories ?? categoryPriceColumns(template.category_pricing));
                  const savedFabricCategory = selectedFabricCategories[template.id];
                  const selectedFabricCategory = savedFabricCategory && availableCategoryColumns.includes(savedFabricCategory)
                    ? savedFabricCategory
                    : availableCategoryColumns[0] ?? "";
                  const selectedMatrixColumn = selectedCategoryGroup?.price_columns.find((column) => column.id === selectedFabricCategory);
                  const mainAccessoryCategory = selectedCategoryRow && selectedFabricCategory ? selectedMatrixColumn ?? selectedFabricCategory : undefined;
                  const accessoryCategoryChoice = (groupId: string, itemId: string) => selectedAccessoryCategories[`${template.id}:${groupId}:${itemId}`];
                  const setAccessoryCategoryChoice = (groupId: string, itemId: string, categoryId: string) =>
                    setSelectedAccessoryCategories((current) => ({ ...current, [`${template.id}:${groupId}:${itemId}`]: categoryId }));
                  const selectedModularItems = priceModularItems(modularGroups, templateModularQuantities, selectedFabricCategory);
                  // Modular pricing, snapshots and the modular specification apply only when a modular item has a quantity above 0.
                  const modularInUse = usesModularPricing && selectedModularItems.length > 0;
                  const modularCompositionIssue = validateModularCompositionGroups(
                    modularGroups,
                    (groupId, rowId) => numberValue(templateModularQuantities[rowId] ?? 0) * (modularGroups.some((group) => group.id === groupId && group.items.some((row) => (row.id ?? "") === rowId)) ? 1 : 0),
                  );
                  // Opt-in one-way-only: only a template whose modular group sets modular_excludes_base_models is affected.
                  const excludesBaseModels = usesModularPricing && modularGroupsExcludeBaseModels(modularGroups);
                  const baseSectionDisabled = (excludesBaseModels && selectedModularItems.length > 0) || pricingModes.baseModelDisabled;
                  const modularSectionDisabled = (excludesBaseModels && Boolean(selectedVariantRow)) || pricingModes.modularDisabled;
                  const priceMatrixSectionDisabled = pricingModes.priceMatrixDisabled;
                  const clearModularSelection = () => setSelectedModularQuantities((current) => { const next = { ...current }; delete next[template.id]; return next; });
                  // Clearing the model / size (and the Price Matrix choice) enables the modular items again.
                  const clearBaseModelSelection = () => {
                    setSelectedVariantRows((current) => { const next = { ...current }; delete next[template.id]; return next; });
                    setSelectedCategoryRows((current) => { const next = { ...current }; delete next[template.id]; return next; });
                  };
                  // The other mode's values are cleared when a mode becomes active (never both).
                  const clearBaseValuesForModular = () => {
                    if (!pricingModes.exclusive) return;
                    setSelectedVariantRows((current) => { if (current[template.id] === undefined) return current; const next = { ...current }; delete next[template.id]; return next; });
                    setSelectedCategoryRows((current) => { if (current[template.id] === undefined) return current; const next = { ...current }; delete next[template.id]; return next; });
                  };
                  const hasUnavailableSelectedPrice = (usesModularPricing && !usesDirectModularPricing && selectedModularItems.some((line) => line.row.unavailable_categories?.includes(selectedFabricCategory))) || Boolean(usesCategoryPricing && selectedCategoryRow?.unavailable_categories?.includes(selectedFabricCategory));
                  // All modular groups (Direct and Matrix alike) share the same compact accordion; for an
                  // all-Direct template this is identical to the old direct-only id list, so X3 is unaffected.
                  const allModularGroupIds = usesModularPricing ? modularGroups.map((group) => group.id) : [];
                  const defaultExpandedModularGroupId =
                    allModularGroupIds.find((id) => selectedModularItems.some((line) => line.groupId === id)) ??
                    allModularGroupIds[0] ??
                    null;
                  const expandedModularGroupId = expandedModularGroupByTemplate[template.id] !== undefined
                    ? expandedModularGroupByTemplate[template.id]
                    : defaultExpandedModularGroupId;
                  const activeModularGroupIdByFamily = new Map<string, string>();
                  if (usesDirectModularPricing) {
                    for (const group of modularGroups) {
                      if (!isDirectModularPricingGroup(group)) continue;
                      const family = modularSelectionFamily(group);
                      if (!family || activeModularGroupIdByFamily.has(family)) continue;
                      if (selectedModularItems.some((line) => line.groupId === group.id && line.qty > 0)) {
                        activeModularGroupIdByFamily.set(family, group.id);
                      }
                    }
                  }
                  const modularSelectionFamilyNotice = modularSelectionFamilyNoticeByTemplate[template.id] ?? null;
                  const setDirectModularRowQuantity = (groupId: string, rowId: string, nextQty: number) => {
                    if (modularSectionDisabled) return;
                    const group = modularGroups.find((candidate) => candidate.id === groupId) ?? null;
                    const family = group ? modularSelectionFamily(group) : null;
                    if (nextQty > 0 && family) {
                      const activeGroupId = activeModularGroupIdByFamily.get(family);
                      if (activeGroupId && activeGroupId !== groupId) {
                        setModularSelectionFamilyNoticeByTemplate((current) => ({
                          ...current,
                          [template.id]: "Choose one configuration family. Clear the current selection before selecting another.",
                        }));
                        return;
                      }
                    }
                    if (modularSelectionFamilyNotice) {
                      setModularSelectionFamilyNoticeByTemplate((current) => ({ ...current, [template.id]: null }));
                    }
                    if (nextQty > 0) clearBaseValuesForModular();
                    // A single-starter group (max_starters === 1) replaces the starter instead of adding a second one.
                    setSelectedModularQuantities((current) => ({
                      ...current,
                      [template.id]: applyModularRowQuantity(group, current[template.id] ?? {}, rowId, nextQty),
                    }));
                  };
                  const groupSelectionSummaryForAi = usesDirectModularPricing
                    ? modularGroups
                        .filter((group) => isDirectModularPricingGroup(group) && selectedModularItems.some((line) => line.groupId === group.id))
                        .map((group) => group.group_name || "Modular Items")
                        .join(", ") || null
                    : null;
                  const groupedOptions = new Map<string, ProductLibraryComponent[]>();
                  const templateSelections = selectedOptions[template.id] ?? {};
                  const additionalClusterQty = Math.max(
                    0,
                    Math.trunc(numberValue(additionalClusterQuantities[template.id], 0)),
                  );
                  const templateAccessoryQuantities = accessoryQuantities[template.id] ?? {};
                  const isDesking = usesWorkstationFlow || (!usesVariantPricing && !usesCategoryPricing && (
                    isDeskingTemplate({
                      mainCategory,
                      subCategory,
                      templateComponents,
                    })
                  ));
                  const selectedSizeRow =
                    sizePricingRows.find((row) => row.id === selectedDeskingSizes[template.id]) ??
                    sizePricingRows[0] ??
                    null;
                  const selectedWorkstationGroup = selectedSizeRow
                    ? activeWorkstationGroups.find((group) => group.items.some((row) => row.id === selectedSizeRow.id)) ?? null
                    : null;
                  // A desk / workstation run of direct-priced modules is written guide style (places, size each, includes, overall size).
                  const workstationModules = modularInUse && usesDirectModularPricing && isWorkstationCategory(mainCategory, subCategory)
                    ? selectedModularItems.map((line) => {
                        const group = modularGroups.find((candidate) => candidate.id === line.groupId) as
                          { group_name?: string | null; modular_composition?: unknown; seats_per_module?: unknown } | undefined;
                        return {
                          dimension: line.row.dimension,
                          groupName: group?.group_name ?? line.groupName ?? null,
                          inRun: Boolean(group?.modular_composition),
                          itemName: pricingDisplayName(line.row) || line.row.variant_name || "Modular item",
                          quantity: line.qty,
                          seatsPerModule: Number(group?.seats_per_module) || null,
                          specification: line.row.specification,
                        };
                      })
                    : null;
                  const workstationDimension = workstationModules
                    ? buildModularWorkstationSummary({ items: workstationModules })?.dimension ?? null
                    : null;
                  const suggestedDirectModularDimension = workstationDimension ?? (usesDirectModularPricing
                    ? buildDirectModularDimensionSuggestion(selectedModularItems.map((line) => ({
                        dimension: line.row.dimension,
                        itemName: pricingDisplayName(line.row) || line.row.variant_name || "Modular item",
                        quantity: line.qty,
                      })))
                    : null);
                  const hasConfiguredDimensionOverride = Boolean(configuredDimensionEditedByTemplate[template.id]);
                  const configuredDimension = modularInUse
                    ? suggestedDirectModularDimension ?? modularDefaults.defaultDimension ?? ""
                    : selectedSizeRow?.default_dimension ?? selectedSizeRow?.label ?? "";
                  const configuredSpecification = usesWorkstationFlow || modularInUse
                    ? configuredSpecifications[template.id] ??
                      (usesWorkstationFlow
                        ? selectedSizeRow?.specification
                        : modularDefaults.defaultSpecification) ??
                      template.default_specification ??
                      template.description ??
                      ""
                    : "";
                  const selectedWorkstationLayout = usesWorkstationFlow
                    ? (
                        selectedSizeRow?.layout_type === "Both"
                          ? selectedWorkstationLayouts[template.id] ?? "Linear"
                          : selectedSizeRow?.layout_type ?? "Linear"
                      )
                    : "";
                  const hasMixedWorkstationCurrencies = usesWorkstationFlow && workstationCurrencies.length > 1;
                  const missingRequiredWorkstationSelection = usesWorkstationFlow && !selectedSizeRow;
                  // Modular items are required only when no model / size (Base / Model row or Price Matrix choice) is chosen, and the other way round.
                  const baseModeChosen = Boolean(selectedVariantRow) || pricingModes.usePriceMatrix;
                  const missingRequiredModularSelection = usesModularPricing && (selectedModularItems.length > 0 ? Boolean(modularCompositionIssue) : !baseModeChosen);
                  // Main Product target, plus the selected System / Base target when native System pricing is active.
                  const variantModelTargets = nativeBaseModelTargets({
                    mainGroupId: selectedVariantGroup?.id,
                    mainRowId: selectedVariantRow?.id,
                    systemGroupId: nativeSystem.selected?.group.id,
                    systemRowId: nativeSystem.selected?.row.id,
                  });
                  const missingRequiredSystemSelection = usesVariantPricing && nativeSystem.requiresSystem && (!nativeSystem.selected || !selectedVariantRow);
                  // Same priority as the server action (shared helper): workstation, modular, Base / Model, Price Matrix.
                  const selectedMainAccessoryTargets = resolveMainAccessoryTargets({
                    workstation: usesWorkstationFlow && selectedWorkstationGroup?.id && selectedSizeRow?.id
                      ? [{ kind: "workstation" as const, group_id: selectedWorkstationGroup.id, row_id: selectedSizeRow.id }]
                      : [],
                    usesModularPricing: modularInUse,
                    modular: selectedModularItems.map((item) => ({ kind: "modular" as const, group_id: item.groupId, row_id: item.id })),
                    baseModel: usesVariantPricing ? variantModelTargets : [],
                    priceMatrix: usesCategoryPricing && selectedCategoryGroup?.id && selectedCategoryRow?.id
                      ? [{ kind: "price_matrix" as const, group_id: selectedCategoryGroup.id, row_id: selectedCategoryRow.id }]
                      : [],
                  });
                  const selectedStructuralSupportTargets = allAccessoryGroups.flatMap((group) =>
                    group.items
                      .filter((item) => item.role === "structural_support" && Number(templatePricingAccessoryQuantities[item.id ?? ""]) > 0)
                      .flatMap((item) => item.id ? [{ kind: "option_item" as const, group_id: group.id, row_id: item.id }] : []),
                  );
                  const selectedAccessoryModelTargets = [...selectedMainAccessoryTargets, ...selectedStructuralSupportTargets];
                  // Structural Support -> Compatible Main Product filtering: no selected support, or a selected
                  // support with no compatibleTargets, leaves variantGroups unchanged (filterCompatibleBaseModelGroups
                  // is a no-op for both). Multiple selected supports use the UNION of their valid targets.
                  const selectedStructuralSupportItems = allAccessoryGroups.flatMap((group) =>
                    group.items.filter((item) => item.role === "structural_support" && Number(templatePricingAccessoryQuantities[item.id ?? ""]) > 0),
                  );
                  const structuralSupportCompatibleTargets = unionStructuralSupportCompatibleTargets(
                    selectedStructuralSupportItems.map((item) => ({ compatibleTargets: item.compatible_targets })),
                  );
                  const filteredVariantGroups = filterCompatibleBaseModelGroups(nativeSystem.eligibleGroups, structuralSupportCompatibleTargets);
                  const familyOptions = mixedFamilies ? productFamilyOptions(filteredVariantGroups, categoryGroups) : [];
                  const selectedFamily = mixedFamilies ? selectedProductFamily(familyOptions, selectedFamilyKeys[template.id], { matrixGroupId: selectedCategoryGroup?.id ?? null, matrixRowSelected: Boolean(selectedCategoryRow), baseGroupId: selectedVariantGroup?.id ?? null }) : null;
                  const matrixFamilySelected = selectedFamily?.kind === "price_matrix";
                  // Changing family clears both model choices (one pricing source per line) and re-evaluates the accessories for "no model yet".
                  const changeFamily = (option: ProductFamilyOption) => {
                    setSelectedFamilyKeys((current) => ({ ...current, [template.id]: option.key }));
                    setSelectedVariantRows((current) => { const next = { ...current }; delete next[template.id]; return next; });
                    setSelectedCategoryRows((current) => { const next = { ...current }; delete next[template.id]; return next; });
                    if (option.kind === "price_matrix") setSelectedCategoryGroups((current) => ({ ...current, [template.id]: option.id }));
                    setPricingAccessoryQuantities((current) => ({ ...current, [template.id]: evaluateProductAccessorySelection({ accessoryGroups: allAccessoryGroups, selectedModelTarget: null, selectedQuantities: current[template.id] ?? {} }).activeQuantities }));
                  };
                  const accessoryTargetQuantities: Record<string, number> = Object.fromEntries([
                    ...selectedModularItems.map((item) => [accessoryApplicabilityTargetKey({ kind: "modular" as const, group_id: item.groupId, row_id: item.id }), item.qty]),
                    ...selectedStructuralSupportTargets.map((target) => [accessoryApplicabilityTargetKey(target), templatePricingAccessoryQuantities[target.row_id] ?? 1]),
                    ...(nativeSystem.selected ? [[accessoryApplicabilityTargetKey({ kind: "base_model" as const, group_id: nativeSystem.selected.group.id, row_id: String(nativeSystem.selected.row.id) }), normalizeSystemQuantity(selectedSystemQuantities[template.id])]] : []),
                  ]);
                  const templateRequiredOverrides = requiredOverrides[template.id] ?? {};
                  // Shared with the linked-product accessory popup (lib/products/accessory-rule-setup).
                  const { configuration: accessoryConfiguration, requiredComponentTrigger, optionItemRequiredTrigger, ordinaryOptionGroupIds, ordinaryOptionDependentItemIds } = evaluateAccessoryRules({
                    groups: allAccessoryGroups,
                    baseModelGroupId: usesVariantPricing ? selectedVariantGroup?.id : null,
                    baseModelRowId: usesVariantPricing ? selectedVariantRow?.id : null,
                    targets: selectedAccessoryModelTargets,
                    targetQuantities: accessoryTargetQuantities,
                    quantities: templatePricingAccessoryQuantities,
                    overrides: templateRequiredOverrides,
                  });
                  const overriddenRequiredComponents = requiredComponentOverrideReport(accessoryConfiguration.groups);
                  const updateStructuralSupportQuantity = (groupId: string, itemId: string, quantity: number) => {
                    // Switching structural support can make the currently selected Base/Model row
                    // incompatible; clear it here (never leave an invisible incompatible row selected)
                    // instead of altering any saved pricing data.
                    const nextAccessoryQuantities = { ...templatePricingAccessoryQuantities };
                    if (quantity > 0) nextAccessoryQuantities[itemId] = quantity;
                    else delete nextAccessoryQuantities[itemId];
                    const nextStructuralSupportItems = allAccessoryGroups.flatMap((group) => group.items.filter((item) => item.role === "structural_support" && Number(nextAccessoryQuantities[item.id ?? ""]) > 0));
                    const nextCompatibleTargets = unionStructuralSupportCompatibleTargets(nextStructuralSupportItems.map((item) => ({ compatibleTargets: item.compatible_targets })));
                    const nextFilteredVariantGroups = filterCompatibleBaseModelGroups(nativeSystem.eligibleGroups, nextCompatibleTargets);
                    const stillCompatible = !selectedVariantRow || nextFilteredVariantGroups.some((group) => group.items.some((row) => row.id === selectedVariantRow.id));
                    if (!stillCompatible) setSelectedVariantRows((current) => { const next = { ...current }; delete next[template.id]; return next; });
                    setPricingAccessoryQuantities((current) => {
                      const next = { ...(current[template.id] ?? {}) };
                      if (quantity > 0) next[itemId] = quantity;
                      else delete next[itemId];
                      const targets = allAccessoryGroups.flatMap((group) => group.items.filter((item) => item.role === "structural_support" && Number(next[item.id ?? ""]) > 0).flatMap((item) => item.id ? [{ kind: "option_item" as const, group_id: group.id, row_id: item.id }] : []));
                      const structuralCompanionGroupIds = new Set(allAccessoryGroups.filter((group) => group.conditional_configuration?.applicability.some((rule) => rule.target?.kind === "option_item")).map((group) => group.id));
                      allAccessoryGroups.filter((group) => structuralCompanionGroupIds.has(group.id)).flatMap((group) => group.items).forEach((item) => { if (item.id) delete next[item.id]; });
                      const evaluation = evaluateProductAccessorySelection({ accessoryGroups: allAccessoryGroups, selectedModelTargets: [...selectedMainAccessoryTargets, ...targets], selectedQuantities: next });
                      evaluation.groups.filter((group) => structuralCompanionGroupIds.has(group.groupId) && group.visible && group.required && group.fixedQuantity !== null).forEach((group) => {
                        const requiredItemId = group.allowedItemIds.length === 1 ? group.allowedItemIds[0] : null;
                        if (requiredItemId) next[requiredItemId] = group.fixedQuantity!;
                      });
                      return { ...current, [template.id]: next };
                    });
                  };
                  const missingConditionalModelSelection = accessoryConfiguration.hasConditionalConfiguration && selectedAccessoryModelTargets.length === 0;
                  const missingRequiredAccessorySelection = !accessoryConfiguration.valid || missingConditionalModelSelection;
                  const conditionalFieldEvaluations = accessoryConfiguration.groups.filter((evaluation) =>
                    allAccessoryGroups.some((group) => group.id === evaluation.groupId && Boolean(group.conditional_configuration) && (ordinaryOptionGroupIds.has(group.id) || !group.conditional_configuration?.applicability.some((rule) => rule.target?.kind === "option_item"))),
                  );
                  const ownAccessoryGroupStates = [
                    ...conditionalFieldEvaluations.filter((evaluation) => evaluation.visible).map((evaluation) => ({ id: evaluation.groupId, required: evaluation.required, chooseOne: evaluation.maxSelections === 1, selectedCount: evaluation.selectedItemIds.length })),
                    ...accessoryGroups.map((group) => ({ id: group.id, required: group.group_is_required, chooseOne: false, selectedCount: group.items.filter((item) => (templatePricingAccessoryQuantities[item.id ?? item.item_name ?? ""] ?? 0) > 0).length })),
                  ];
                  const setAllOwnAccessoryGroups = (expanded: boolean) => setExpandedAccessoryGroups((current) => ({ ...current, ...Object.fromEntries(ownAccessoryGroupStates.map((group) => [accessoryGroupExpansionKey(template.id, group.id), expanded])) }));
                  const openBlockedAccessoryGroup = (groupId: string) => {
                    setExpandedAccessoryGroups((current) => ({ ...current, [accessoryGroupExpansionKey(template.id, groupId)]: true }));
                    // after the group has opened
                    window.setTimeout(() => revealAccessoryGroup(document, groupId), 0);
                  };
                  // The main product's chosen row: a link's default accessories can depend on it (bench desks, single desks).
                  const linkedParentRow: LinkedParentRow = selectedVariantRow
                    ? { groupId: selectedVariantGroup?.id ?? null, rowId: selectedVariantRow.id ?? null, name: pricingDisplayName(selectedVariantRow) || selectedVariantRow.variant_name || null }
                    : selectedCategoryRow
                      ? { groupId: selectedCategoryGroup?.id ?? null, rowId: selectedCategoryRow.id ?? null, name: pricingDisplayName(selectedCategoryRow) || selectedCategoryRow.variant_name || null }
                      : usesWorkstationFlow && selectedSizeRow
                        ? { groupId: selectedWorkstationGroup?.id ?? null, rowId: selectedSizeRow.id ?? null, name: selectedSizeRow.label ?? null }
                        : null;
                  const price = priceConfiguration({
                    template,
                    configuration: {
                      selectedVariantRow, selectedCategoryRow, selectedFabricCategory, selectedWorkstationVariantRow,
                      selectedFabricCategoryLabel: selectedMatrixColumn?.label,
                      modularInUse, modularItems: selectedModularItems, accessoryConfiguration, selectedAccessoryCategories,
                      usesWorkstationFlow, system: { row: nativeSystem.selected?.row, quantity: selectedSystemQuantities[template.id] },
                      workstation: isDesking && selectedSizeRow ? {
                        accessoryQuantities: templateAccessoryQuantities, additionalClusterQty, configuredDimension,
                        selectedLayoutType: selectedWorkstationLayout, selectedSize: selectedSizeRow,
                      } : undefined,
                      needs: { missingRequiredWorkstationSelection, missingRequiredSystemSelection, missingRequiredModularSelection,
                        missingRequiredAccessorySelection, hasUnavailableSelectedPrice },
                    },
                    context: {
                      accessoryGroups: allAccessoryGroups, components: templateComponents, linkedMode: "legacy",
                      linked: templateLinkedFamilies.map((link) => ({
                        link, childTemplate: templateById.get(link.linked_template_id), parentRow: linkedParentRow,
                        instances: linkedInstancesForLink(link).map((instance) => {
                          const instanceKey = linkedProductInstanceKey(link.id, instance.id);
                          return {
                            instance, quantity: linkedProductQuantities[instanceKey], accessoryQuantities: linkedAccessoryQuantities[instanceKey],
                            accessoryCategories: linkedAccessoryCategories[instanceKey],
                            perScreenFixedQuantities: linkedPerScreenFixedQuantities[instanceKey],
                            selection: { variantRowId: selectedLinkedVariants[instanceKey], categoryGroupId: selectedLinkedCategoryGroups[instanceKey],
                              categoryId: selectedLinkedCategories[instanceKey], fabricCategory: selectedLinkedFabricCategories[instanceKey] },
                          };
                        }),
                      })),
                    },
                  });
                  const { linked: selectedLinkedProducts, derivedDesking, selectedCategoryPrice, systemQuantity, matchingAccessoryTotal, matchingLinkedProductTotal,
                    hasMixedAccessoryCurrencies, hasMixedLinkedProductCurrencies } = price;
                  const selectedLinkedProductCount = selectedLinkedProducts.filter((line) => line.qty > 0).length;
                  const hasRequiredLinkedProduct = selectedLinkedProducts.some((line) => line.link.is_required);
                  // A linked product (for example a screen) with a required accessory group still empty: nothing can be added or saved.
                  const linkedMissingMessages = selectedLinkedProducts.flatMap((line) => line.qty > 0
                    ? line.missingRequiredAccessories.map((missing) => `${line.instance.label.trim() || line.link.label?.trim() || line.childTemplate.template_name}: ${missing.message}`)
                    : []);
                  const missingRequiredLinkedAccessory = linkedMissingMessages.length > 0;
                  const linkedLineByKey = new Map(selectedLinkedProducts.map((line) => [line.instanceKey, line] as const));
                  type LinkedLine = (typeof selectedLinkedProducts)[number];
                  // The main product's selected row: its width and persons/desks drive the linked suggestions on "Add".
                  const linkedMainRow = selectedVariantRow ?? selectedCategoryRow ?? (usesWorkstationFlow && selectedSizeRow ? { label: selectedSizeRow.label ?? null } : null);
                  const linkedMainWidth = mainProductUnitWidthCm(linkedMainRow);
                  const linkedLabel = (line: LinkedLine) => line.link.label?.trim() || line.childTemplate.template_name;
                  const linkedStored = (key: string): LinkedFamilyStored => ({
                    variantRowId: selectedLinkedVariants[key], categoryGroupId: selectedLinkedCategoryGroups[key],
                    categoryId: selectedLinkedCategories[key], fabricCategory: selectedLinkedFabricCategories[key],
                  });
                  // What "Add" fills in: the row matching the main product's width (only where the user has not picked a row) and a suggested qty.
                  const linkedAddChoice = (line: LinkedLine, stored: LinkedFamilyStored) => linkedAddSelection({
                    variantGroups: line.childVariantGroups, categoryGroups: line.childCategoryGroups, variantRows: line.childAllVariantRows,
                    nativeSystemActive: nativeSystemState(line.childVariantGroups).active, stored,
                    mainRow: linkedMainRow, linkLabel: line.link.label, childName: line.childTemplate.template_name,
                  });
                  const applyLinkedAdd = (line: LinkedLine, key: string, stored: LinkedFamilyStored) => {
                    const choice = linkedAddChoice(line, stored);
                    if (choice.variantRowId) setSelectedLinkedVariants((current) => ({ ...current, [key]: choice.variantRowId as string }));
                    if (choice.categoryId) setSelectedLinkedCategories((current) => ({ ...current, [key]: choice.categoryId as string }));
                    setLinkedProductQuantities((current) => ({ ...current, [key]: choice.qty }));
                    setExpandedLinkedInstances((current) => ({ ...current, [key]: true }));
                  };
                  const clearLinkedInstanceState = (key: string) => {
                    const drop = <T,>(current: Record<string, T>) => {
                      if (!(key in current)) return current;
                      const next = { ...current };
                      delete next[key];
                      return next;
                    };
                    setLinkedProductQuantities(drop);
                    setLinkedPerScreenFixedQuantities(drop);
                    setLinkedAccessoryCategories(drop);
                    setLinkedFinishesByInstance(drop);
                    setLinkedAccessoryQuantities(drop);
                    setSelectedLinkedCategoryGroups(drop);
                    setSelectedLinkedCategories(drop);
                    setSelectedLinkedVariants(drop);
                    setSelectedLinkedFabricCategories(drop);
                    setExpandedLinkedInstances(drop);
                  };
                  // Remove: a second (third...) instance goes away; the only instance goes back to its compact "+ Add" row.
                  const removeLinkedLine = (line: LinkedLine) => {
                    const instances = linkedInstancesForLink(line.link);
                    clearLinkedInstanceState(line.instanceKey);
                    if (line.link.allow_multiple && instances.length > 1) {
                      setLinkedProductInstancesByLinkId((current) => ({
                        ...current,
                        [line.link.id]: instances.filter((instance) => instance.id !== line.instance.id),
                      }));
                      return;
                    }
                    setLinkedProductQuantities((current) => ({ ...current, [line.instanceKey]: 0 }));
                    setExpandedLinkedInstances((current) => ({ ...current, [line.instanceKey]: false }));
                    if (line.link.allow_multiple && instances[0]?.label) {
                      setLinkedProductInstancesByLinkId((current) => ({ ...current, [line.link.id]: instances.map((instance) => ({ ...instance, label: "" })) }));
                    }
                  };
                  // Variant options: sizes matching the main product first, the other sizes after (all stay selectable).
                  const linkedRowOptions = <R extends { id?: string; display_name?: string | null; variant_name?: string | null }>(
                    rows: readonly R[], render: (row: R, index: number) => ReactNode,
                  ): ReactNode => {
                    const { matching, others } = rowsByWidthMatch(rows, linkedMainWidth);
                    if (!matching.length || !others.length) return rows.map(render);
                    return <>
                      <optgroup label="Matching size">{matching.map((row) => render(row, rows.indexOf(row)))}</optgroup>
                      <optgroup label="Other sizes">{others.map((row) => render(row, rows.indexOf(row)))}</optgroup>
                    </>;
                  };
                  const addAnotherLinked = (line: LinkedLine) => {
                    const id = createLocalId("linked-instance");
                    setLinkedProductInstancesByLinkId((current) => ({
                      ...current,
                      [line.link.id]: [...linkedInstancesForLink(line.link), { id, label: "" }],
                    }));
                    applyLinkedAdd(line, linkedProductInstanceKey(line.link.id, id), {});
                  };
                  const { mainItemCurrency, mainItemUnitPrice, mainItemLabel, additionalClusterLine, workstationOptionalLine,
                    pricingAccessorySummary, modularSummary, linkedProductSummary, linkedAccessorySummary, systemContribution, selectedPricingAccessories } = price.lines;
                  const { originalCurrencyTotals, rowCurrency } = price.buckets;
                  const activeAnnouncement = template.announced_price_change?.state === "active" ? template.announced_price_change : null;
                  const { rates: templateExchangeRates, defaultedCurrencies } = resolveLibraryExchangeRates(
                    originalCurrencyTotals, defaultCurrencyRates, exchangeRates[template.id] ?? {},
                  );
                  const { announcedBlocked, announcedChange, nonAedCurrencies, missingExchangeRateCurrencyList, missingExchangeRate,
                    convertedPreviewTotal, previewCurrency, rawPreviewUnitPriceWithConversion, previewUnitPriceWithConversion, effectiveQuoteUnitPrice } = toQuotePrice({
                    buckets: price.buckets, rates: templateExchangeRates, rule: pricingRule, override: templatePriceOverrides[template.id],
                    announced: activeAnnouncement && { percent: activeAnnouncement.percent, checked: Boolean(announcedTicks[template.id]) },
                  });
                  const previousQuotedPrice =
                    pendingPriceUpdateChoice?.templateId === template.id
                      ? pendingPriceUpdateChoice.previousUnitPrice
                      : null;
                  const pendingUpdatedPrice =
                    pendingPriceUpdateChoice?.templateId === template.id
                      ? ruleExactAmount(pricingRule, previewUnitPriceWithConversion)
                      : null;
                  const needsUpdatedPriceDecision = pendingUpdatedPrice !== null &&
                    previousQuotedPrice !== null &&
                    Math.abs(pendingUpdatedPrice - previousQuotedPrice) > 0.009;
                  const selectedDiscountType = discountTypes[template.id] ?? "none";
                  const rawDiscountValue = Math.max(0, numberValue(discountValues[template.id], 0));
                  const selectedDiscountValue = selectedDiscountType === "percent"
                    ? Math.min(rawDiscountValue, 100)
                    : selectedDiscountType === "amount"
                      ? rawDiscountValue
                      : 0;
                  const linePreview = quotationLinePricing(pricingRule, effectiveQuoteUnitPrice, selectedDiscountType === "percent" ? "percent" : "amount", selectedDiscountValue);
                  const unitDiscountAmount = linePreview.discountAmount;
                  const netPricePreview = linePreview.netPrice;
                  const netTotalPreview = linePreview.netTotal;
                  const proposedImageFields = [
                    "proposed_image_url_1",
                    "proposed_image_url_2",
                    "proposed_image_url_3",
                    "proposed_image_url_4",
                    "proposed_image_url_5",
                    "proposed_image_url_6",
                    "proposed_image_url_7",
                    "proposed_image_url_8",
                    "proposed_image_url_9",
                    "proposed_image_url_10",
                    "proposed_image_url_11",
                    "proposed_image_url_12",
                    "proposed_image_url_13",
                    "proposed_image_url_14",
                    "proposed_image_url_15",
                    "proposed_image_url_16",
                    "proposed_image_url_17",
                    "proposed_image_url_18",
                    "proposed_image_url_19",
                    "proposed_image_url_20",
                  ] as const;
                  const availableProposedImages = proposedImageFields
                    .map((field) => ({
                      field,
                      label: `Image ${field.replace("proposed_image_url_", "")}`,
                      path:
                        field === "proposed_image_url_1"
                          ? template.proposed_image_url_1 ?? template.default_image_url
                          : template[field],
                    }))
                    .filter((image): image is { field: (typeof proposedImageFields)[number]; label: string; path: string } =>
                      Boolean(image.path),
                    );
                  const proposedImages = availableProposedImages.map((image) => image.path);
                  const selectedImage =
                    selectedImages[template.id] &&
                    proposedImages.includes(selectedImages[template.id])
                      ? selectedImages[template.id]
                      : proposedImages[0] ?? "";
                  const selectedImageField =
                    availableProposedImages.find((image) => image.path === selectedImage)?.field ??
                    null;
                  const selectedImageSettings = selectedImageField
                    ? template.image_settings?.[selectedImageField] ??
                      (selectedImageField === "proposed_image_url_1"
                        ? template.image_settings?.default_image_url
                        : undefined)
                    : undefined;
                  const localSelectedImagePath = normalizeProductImageSnapshotPath(selectedImage);
                  const templateMaterialLinks = templateMaterialGroups.filter((link) => link.product_template_id === template.id);
                  const templateMaterialLinkIds = new Set(templateMaterialLinks.map((link) => link.id));
                  const templateMaterialItems = templateMaterialGroupItems.filter((item) =>
                    templateMaterialLinkIds.has(item.product_template_material_group_id),
                  );
                  // "Show only for these variants": linked groups hidden for the chosen group/row are not offered, and their finishes never reach the line.
                  const materialVisibilitySelections = materialGroupVisibilitySelections([
                    ...selectedMainAccessoryTargets,
                    ...(usesVariantPricing && selectedVariantGroup?.id ? [{ kind: "base_model", group_id: selectedVariantGroup.id, row_id: selectedVariantRow?.id ?? null }] : []),
                    ...(usesCategoryPricing && !modularModeActive && selectedCategoryGroup?.id ? [{ kind: "price_matrix", group_id: selectedCategoryGroup.id, row_id: selectedCategoryRow?.id ?? null }] : []),
                    ...(usesWorkstationFlow && selectedWorkstationGroup?.id ? [{ kind: "workstation", group_id: selectedWorkstationGroup.id, row_id: selectedSizeRow?.id ?? null }] : []),
                    ...accessoryVisibilitySelections(allAccessoryGroups, templatePricingAccessoryQuantities),
                  ]);
                  const hiddenMaterialLinkIds = templateMaterialLinks
                    .filter((link) => !isMaterialGroupVisibleFor(link.visible_for_targets, materialVisibilitySelections))
                    .map((link) => link.id);
                  const selectedFinishes = finishRowsForVisibleLinks(selectedFinishesByTemplate[template.id] ?? [], templateMaterialLinks, materialVisibilitySelections);

                  for (const component of templateComponents) {
                    const groupKey = `${component.option_type}:${component.component_group}`;
                    const groupOptions = groupedOptions.get(groupKey) ?? [];
                    groupOptions.push(component);
                    groupedOptions.set(groupKey, groupOptions);
                  }
                  const effectiveSelectedIds = Array.from(groupedOptions.entries()).flatMap(
                    ([groupKey, groupOptions]) => {
                      const [optionType] = groupKey.split(":");
                      const selectedValue = templateSelections[groupKey];
                      const selectableOptions = groupOptions.filter(
                        (option) => deskingRole(option) !== "accessory",
                      );
                      const accessoryIds = groupOptions
                        .filter(
                          (option) =>
                            deskingRole(option) === "accessory" ||
                            (isDesking && option.option_type === "linked_addon"),
                        )
                        .filter((option) => numberValue(templateAccessoryQuantities[option.id]) > 0)
                        .map((option) => option.id);

                      if (accessoryIds.length) {
                        const selectedId =
                          typeof selectedValue === "string"
                            ? selectedValue
                            : selectableOptions.find((option) => option.is_default_selected)?.id ??
                              (isDesking &&
                              selectableOptions.some((option) =>
                                ["base_size", "cluster_type"].includes(deskingRole(option)),
                              )
                                ? selectableOptions[0]?.id ?? ""
                                : "");

                        return selectedId ? [selectedId, ...accessoryIds] : accessoryIds;
                      }

                      if (optionType === "linked_addon") {
                        if (Array.isArray(selectedValue)) return selectedValue;

                        return selectableOptions
                          .filter((option) => option.is_default_selected)
                          .map((option) => option.id);
                      }

                      if (typeof selectedValue === "string") {
                        return selectedValue ? [selectedValue] : [];
                      }

                      const defaultOption =
                        selectableOptions.find((option) => option.is_default_selected) ??
                        (isDesking &&
                        selectableOptions.some((option) =>
                          ["base_size", "cluster_type"].includes(deskingRole(option)),
                        )
                          ? selectableOptions[0]
                          : undefined);

                      return defaultOption ? [defaultOption.id] : [];
                    },
                  );
                  const effectiveSelectedNames = effectiveSelectedIds
                    .map((id) => templateComponents.find((component) => component.id === id)?.component_name)
                    .filter(Boolean);
                  const selectedOptionSnapshots = effectiveSelectedIds
                    .map((id) => templateComponents.find((component) => component.id === id))
                    .filter((component): component is ProductLibraryComponent => Boolean(component))
                    .map((component) => ({
                      item_type: component.option_type ?? "component_option",
                      id: component.id,
                      group: component.component_group,
                      label: component.component_name,
                      specification: component.description ?? "",
                      component_code: component.component_code,
                      qty: numberValue(component.qty, 1),
                      unit_label: component.unit_label ?? "Pc",
                      price: numberValue(component.unit_price),
                      currency: normalizeCurrency(component.currency ?? template.currency),
                    }));
                  const hasMixedOptionCurrencies = effectiveSelectedIds
                    .map((id) => templateComponents.find((component) => component.id === id))
                    .filter(Boolean)
                    .some(
                      (option) =>
                        normalizeCurrency(option?.currency) !== normalizeCurrency(template.currency),
                    );
                  const accessorySnapshots = selectedPricingAccessories.map((line) => ({
                    item_type: "add_on",
                    group_name: line.groupName,
                    item_name: line.accessory.item_name,
                    qty: line.qty,
                    id: line.accessory.id ?? null,
                    group_id: line.groupId,
                    dimension: line.accessory.dimension ?? null,
                    selected_category_id: line.selectedCategory?.id ?? null,
                    selected_category_label: line.selectedCategory?.label ?? null,
                    price: line.unitPrice,
                    currency: normalizeCurrency(line.accessory.currency ?? rowCurrency),
                    supplier_price_list_code: line.accessory.supplier_price_list_code ?? null,
                    ...persistedPriceComponents(rowPriceComponents(line.accessory)),
                    specification: line.accessory.specification ?? "",
                    ...(line.accessory.importantRequirements?.length ? { importantRequirements: line.accessory.importantRequirements } : {}),
                  }));
                  const linkedProductSnapshots = selectedLinkedProducts.map((line) => ({
                    item_type: "linked_product",
                    label: line.instance.label.trim() || line.link.label || line.childTemplate.template_name,
                    template_name: line.childTemplate.template_name,
                    template_code: line.childTemplate.template_code,
                    selected_variant: line.childVariantRow?.variant_name ?? null,
                    selected_category: line.childCategoryRow ? line.childCategory : null,
                    dimension: line.childCategoryRow?.dimension ?? line.childVariantRow?.dimension ?? null,
                    supplier_price_list_code:
                      line.childCategoryRow?.supplier_price_list_code ??
                      line.childVariantRow?.supplier_price_list_code ??
                      null,
                    ...persistedPriceComponents(rowPriceComponents(line.childCategoryRow ?? line.childVariantRow)),
                    specification: line.childCategoryRow?.specification ?? line.childVariantRow?.specification ?? null,
                    qty: line.qty,
                    unit_price: line.unitPrice,
                    currency: normalizeCurrency(line.currency),
                    add_to_parent_price: line.link.add_to_parent_price,
                    append_to_specification: line.link.append_to_specification,
                    accessories: line.selectedAccessories.map((accessoryLine) => ({
                      group_name: accessoryLine.groupName,
                      item_name: accessoryLine.accessory.item_name,
                      qty: accessoryLine.qty,
                      price: numberValue(accessoryLine.accessory.price),
                      currency: normalizeCurrency(accessoryLine.accessory.currency ?? line.currency),
                      supplier_price_list_code: accessoryLine.accessory.supplier_price_list_code ?? null,
                      ...persistedPriceComponents(rowPriceComponents(accessoryLine.accessory)),
                    })),
                  }));
                  const sourceCurrencyTotals = Object.fromEntries(
                    Array.from(originalCurrencyTotals.entries()).map(([currency, amount]) => [
                      normalizeCurrency(currency),
                      ruleExactAmount(pricingRule, amount),
                    ]),
                  );
                  const sourcePriceReference = {
                    original_source_price: originalCurrencyTotals.size === 1
                      ? Array.from(originalCurrencyTotals.values())[0]
                      : null,
                    original_source_currency: originalCurrencyTotals.size === 1
                      ? Array.from(originalCurrencyTotals.keys())[0]
                      : null,
                    original_source_totals: sourceCurrencyTotals,
                    source_price_type: derivedDesking
                      ? "desking_size_pricing"
                      : modularInUse
                        ? "modular_item_pricing"
                      : selectedCategoryRow
                        ? "category_pricing"
                        : selectedVariantRow
                          ? "variant_pricing"
                          : selectedOptionSnapshots.length
                            ? "component_options"
                            : "template_default",
                    source_price_label: derivedDesking?.sizeLabel ||
                      (modularInUse
                        ? `${selectedModularItems.length} modular items / ${selectedFabricCategory}`
                        : null) ||
                      pricingDisplayName(selectedCategoryRow) ||
                      pricingDisplayName(selectedVariantRow) ||
                      effectiveSelectedNames.join(", ") ||
                      template.template_name,
                    converted_quotation_price: effectiveQuoteUnitPrice,
                    quotation_currency: previewCurrency,
                  };
                  const originSnapshot = resolveProductOriginSnapshot(
                    template.origin,
                    brandOriginById.get(template.brand_id) ?? null,
                  );
                  const quotationBrand = quotationBrands[template.id]?.trim() || brandNameById.get(template.brand_id) || null;
                  const quotationOrigin = quotationOrigins[template.id]?.trim() || originSnapshot;
                  const supplierNameSnapshot = template.supplier_name ?? null;
                  const modularCompositionSpecification = modularInUse
                    ? buildModularCompositionSpecification({
                        items: selectedModularItems.map((line) => ({
                          dimension: line.row.dimension,
                          itemName: pricingDisplayName(line.row) || line.row.variant_name || "Modular item",
                          importantRequirements: line.row.importantRequirements,
                          quantity: line.qty,
                          specification: line.row.specification,
                        })),
                        accessories: usesDirectModularPricing ? accessorySnapshots : [],
                        modularDefaultSpecification: configuredSpecification || modularDefaults.defaultSpecification,
                        modularPricingMode: usesDirectModularPricing ? "direct" : "matrix",
                        selectedCategory: selectedFabricCategory,
                        templateDefaultSpecification: template.default_specification,
                        templateDescription: template.description,
                      })
                    : null;
                  // System / Base specification precedes (never replaces) the Main Product specification.
                  const variantSpecification = nativeSystem.selected
                    ? composeSystemAndMainSpecification(nativeSystem.selected.row.specification, selectedVariantRow?.specification)
                    : selectedVariantRow?.specification;
                  const systemOptionSnapshot = nativeSystem.selected
                    ? systemSelectedOptionSnapshot(nativeSystem.selected.group.id, nativeSystem.selected.row, systemQuantity)
                    : null;
                  const workstationSpecification = workstationModules
                    ? buildModularWorkstationSummary({
                        items: workstationModules,
                        accessories: accessorySnapshots,
                        linkedProductSnapshots,
                        selectedOptionSnapshots,
                      })?.specification ?? null
                    : null;
                  const companyStyleSpecification = workstationSpecification ?? buildCompanyStyleProductSpecification({
                    accessorySnapshots: usesDirectModularPricing ? [] : accessorySnapshots,
                    linkedProductSnapshots,
                    primarySpecification:
                      (usesWorkstationFlow ? configuredSpecification : null) ??
                      modularCompositionSpecification ??
                      selectedCategoryRow?.specification ??
                      variantSpecification ??
                      null,
                    selectedOptionSnapshots,
                    selectedWorkstationVariant: selectedWorkstationVariantRow,
                    template: modularInUse
                      ? {
                          ...template,
                          default_specification:
                            modularDefaults.defaultSpecification ?? template.default_specification,
                        }
                      : template,
                  });
                  const localSpecification = resolveProductSpecificationSnapshot({
                    companyStyleSpecification,
                    selectedCategorySpecification:
                      (usesWorkstationFlow ? configuredSpecification : null) ??
                      modularCompositionSpecification ??
                      selectedCategoryRow?.specification ??
                      null,
                    selectedVariantSpecification: variantSpecification ?? null,
                    selectedWorkstationVariantSpecification: selectedWorkstationVariantRow?.specification,
                    template: modularInUse
                      ? {
                          ...template,
                          default_specification:
                            modularDefaults.defaultSpecification ?? template.default_specification,
                        }
                      : template,
                  });
                  const localDimension = resolveProductDimensionSnapshot({
                    derivedDeskingDimension:
                      modularInUse || usesWorkstationFlow
                        ? configuredDimension
                        : derivedDesking?.dimension,
                    selectedSizeLabel: selectedSizeRow?.label,
                    selectedCategoryDimension: selectedCategoryRow?.dimension,
                    selectedVariantDimension: selectedVariantRow?.dimension,
                    selectedWorkstationVariantDimension: selectedWorkstationVariantRow?.dimension ?? null,
                  });
                  const generatedFinalSpecification = localSpecification || "";
                  const quotationDimension = hasConfiguredDimensionOverride
                    ? configuredDimensions[template.id]?.trim() || (reconfigure ? null : localDimension)
                    : localDimension;
                  const finalSpecificationWasEdited = Boolean(finalSpecificationEditedByTemplate[template.id]);
                  const finalSpecification = resolveFinalProductSpecification({
                    editedSpecification: finalSpecifications[template.id],
                    generatedSpecification: generatedFinalSpecification,
                    wasEdited: finalSpecificationWasEdited,
                  });
                  const savedFinalSpecification = finalSpecificationWasEdited ? finalSpecification : localSpecification;
                  const selectedSupplierPriceListCode =
                    (modularInUse
                      ? selectedModularItems
                          .map((line) => line.row.supplier_price_list_code?.trim() || "")
                          .filter(Boolean)
                          .join(", ")
                      : null) ||
                    (usesWorkstationFlow && selectedSizeRow
                      ? [
                          selectedSizeRow.base_supplier_price_list_code?.trim() || selectedSizeRow.supplier_price_list_code?.trim() || "",
                          selectedSizeRow.additional_supplier_price_list_code?.trim() || "",
                        ].filter(Boolean).join(", ")
                      : null) ||
                    selectedCategoryRow?.supplier_price_list_code?.trim() ||
                    selectedVariantRow?.supplier_price_list_code?.trim() ||
                    selectedSizeRow?.supplier_price_list_code?.trim() ||
                    selectedWorkstationVariantRow?.supplier_price_list_code?.trim() ||
                    null;
                  const modularItemSnapshots = selectedModularItems.map((line) => ({
                    item_type: "modular_item",
                    group_id: line.groupId,
                    group_name: line.groupName,
                    label: pricingDisplayName(line.row) || line.row.variant_name || "Modular item",
                    item_name: pricingDisplayName(line.row) || line.row.variant_name || "Modular item",
                    selected_category: selectedFabricCategory,
                    supplier_price_list_code: line.row.supplier_price_list_code ?? null,
                    ...persistedPriceComponents(rowPriceComponents(line.row)),
                    specification: line.row.specification ?? "",
                    ...(line.row.importantRequirements?.length ? { importantRequirements: line.row.importantRequirements } : {}),
                    dimension: line.row.dimension ?? null,
                    qty: line.qty,
                    unit_price: ruleExactAmount(pricingRule, line.unitPrice),
                    total: ruleExactAmount(pricingRule, line.total),
                    currency: normalizeCurrency(line.row.currency ?? rowCurrency),
                  }));
                  const linkedFinishSnapshot = buildLinkedFinishSnapshot(selectedLinkedProducts, linkedFinishesByInstance, templateMaterialGroups, materialGroups, finishMaterialsById);
                  const localProductItem: LocalQuotationItem = {
                    id: createLocalId("item"),
                    quotation_id: quotationId,
                    section_id: sectionId,
                    item_type: "product",
                    source_template_id: template.id,
                    source_component_data: {
                      ...(linkedFinishSnapshot && { linked_finish_snapshot: linkedFinishSnapshot }),
                      template_code: template.template_code,
                      template_name: template.template_name,
                      brand_name: brandNameById.get(template.brand_id) ?? null,
                      brand: brandNameById.get(template.brand_id) ?? null,
                      brand_id: template.brand_id,
                      origin: originSnapshot,
                      origin_country: originSnapshot,
                      country_of_origin: originSnapshot,
                      supplier_name: supplierNameSnapshot,
                      supplier: supplierNameSnapshot,
                      supplier_price_list_code: selectedSupplierPriceListCode,
                      specification: savedFinalSpecification,
                      importantRequirements: Array.from(new Set([...(selectedSizeRow?.importantRequirements ?? []), ...(selectedVariantRow?.importantRequirements ?? []), ...(selectedCategoryRow?.importantRequirements ?? []), ...selectedModularItems.flatMap((line) => line.row.importantRequirements ?? [])])),
                      description: template.description ?? null,
                      default_specification:
                        (usesWorkstationFlow || modularInUse ? configuredSpecification : null) ??
                        (modularInUse ? modularDefaults.defaultSpecification : null) ??
                        template.default_specification ??
                        null,
                      dimension: localDimension,
                      dimensions: localDimension,
                      size_label: localDimension,
                      default_image_url: template.default_image_url,
                      reference_image_url: template.reference_image_url,
                      proposed_image_url_1: template.proposed_image_url_1,
                      proposed_image_url_2: template.proposed_image_url_2,
                      proposed_image_url_3: template.proposed_image_url_3,
                      proposed_image_url_4: template.proposed_image_url_4,
                      proposed_image_url_5: template.proposed_image_url_5,
                      proposed_image_url_6: template.proposed_image_url_6,
                      proposed_image_url_7: template.proposed_image_url_7,
                      proposed_image_url_8: template.proposed_image_url_8,
                      proposed_image_url_9: template.proposed_image_url_9,
                      proposed_image_url_10: template.proposed_image_url_10,
                      proposed_image_url_11: template.proposed_image_url_11,
                      proposed_image_url_12: template.proposed_image_url_12,
                      proposed_image_url_13: template.proposed_image_url_13,
                      proposed_image_url_14: template.proposed_image_url_14,
                      proposed_image_url_15: template.proposed_image_url_15,
                      proposed_image_url_16: template.proposed_image_url_16,
                      proposed_image_url_17: template.proposed_image_url_17,
                      proposed_image_url_18: template.proposed_image_url_18,
                      proposed_image_url_19: template.proposed_image_url_19,
                      proposed_image_url_20: template.proposed_image_url_20,
                      selected_proposed_image_url: selectedImage || null,
                      selected_option_ids: effectiveSelectedIds,
                      selected_options: effectiveSelectedNames,
                      selected_options_snapshot: modularInUse
                        ? modularItemSnapshots
                        : systemOptionSnapshot ? [systemOptionSnapshot, ...selectedOptionSnapshots] : selectedOptionSnapshots,
                      source_price_reference: sourcePriceReference,
                      ...(announcedChange && activeAnnouncement ? { announced_price_change: announcedSnapshot(activeAnnouncement, announcedChange) } : {}),
                      ...(derivedDesking
                        ? {
                            desking: {
                              workstation_row_id: selectedSizeRow?.id ?? null,
                              workstation_group_id: selectedWorkstationGroup?.id ?? null,
                              size_label: derivedDesking.sizeLabel,
                              cluster_label: derivedDesking.clusterLabel,
                              dimension: derivedDesking.dimension,
                              configured_dimension: configuredDimension || null,
                              default_dimension: selectedSizeRow?.default_dimension ?? null,
                              default_specification: selectedSizeRow?.specification ?? null,
                              importantRequirements: selectedSizeRow?.importantRequirements ?? [],
                              layout_type: selectedWorkstationLayout || null,
                              total_modules: derivedDesking.totalModules,
                              total_seats: derivedDesking.totalSeats,
                              default_price: derivedDesking.basePrice,
                              additional_price: derivedDesking.additionalPrice,
                              base_supplier_price_list_code:
                                derivedDesking.baseSupplierPriceListCode,
                              additional_supplier_price_list_code:
                                derivedDesking.additionalSupplierPriceListCode,
                              additional_qty: derivedDesking.additionalClusterQty,
                              accessory_price: derivedDesking.accessoryPrice,
                              final_price: derivedDesking.unitPrice,
                              formula: derivedDesking.formula,
                            },
                          }
                        : {}),
                      ...(selectedVariantRow ? { variant_pricing: selectedVariantRow } : {}),
                      ...(nativeSystem.selected ? { system_pricing: systemPricingSnapshot(nativeSystem.selected.group.id, nativeSystem.selected.row, systemQuantity) } : {}),
                      ...(overriddenRequiredComponents.length ? { required_component_overrides: overriddenRequiredComponents } : {}),
                      ...(selectedCategoryRow
                        ? {
                            category_pricing: {
                              selected_group: selectedCategoryGroup?.group_name ?? null,
                              selected_row: selectedCategoryRow,
                              selected_category: selectedFabricCategory,
                              selected_price: selectedCategoryPrice,
                            },
                          }
                        : {}),
                      ...(modularInUse
                        ? {
                            modular_pricing: {
                              configured_dimension: configuredDimension || null,
                              default_dimension: modularDefaults.defaultDimension,
                              default_specification: modularDefaults.defaultSpecification,
                              selected_category: selectedFabricCategory,
                              items: modularItemSnapshots,
                            },
                          }
                        : {}),
                      ...(accessorySnapshots.length
                        ? {
                            add_ons: {
                              groups: allAccessoryGroups
                                .map((group) => ({
                                  group_name: group.group_name,
                                  items: accessorySnapshots.filter((snapshot) => snapshot.group_name === group.group_name),
                                }))
                                .filter((group) => group.items.length > 0),
                              matching_currency_total: matchingAccessoryTotal,
                              mixed_currency_warning: hasMixedAccessoryCurrencies,
                            },
                          }
                        : {}),
                      ...(linkedProductSnapshots.length
                        ? {
                            linked_products: {
                              items: linkedProductSnapshots,
                              matching_currency_total: matchingLinkedProductTotal,
                              mixed_currency_warning: hasMixedLinkedProductCurrencies,
                            },
                          }
                        : {}),
                      ...(nonAedCurrencies.length
                        ? {
                            currency_conversion: {
                              exchange_rates: templateExchangeRates,
                              source_totals: announcedChange ? announcedChange.uplifted : sourceCurrencyTotals,
                              converted_total_aed: effectiveQuoteUnitPrice,
                            },
                          }
                        : {}),
                    },
                    manual_serial: null,
                    item_code_snapshot: template.item_code ?? template.template_code,
                    item_name_snapshot: template.template_name,
                    brand_name_snapshot: quotationBrand,
                    category_name_snapshot: [mainCategory, subCategory].filter(Boolean).join(" / ") || null,
                    specified_image_url_snapshot: null,
                    proposed_image_url_snapshot: localSelectedImagePath || null,
                    specification_snapshot: savedFinalSpecification,
                    finish_selections_snapshot: selectedFinishes,
                    selected_options_snapshot: [
                      ...(systemOptionSnapshot ? [systemOptionSnapshot] : []),
                      ...(modularInUse ? modularItemSnapshots : selectedOptionSnapshots),
                      ...accessorySnapshots,
                      ...linkedProductSnapshots,
                    ],
                    internal_components_snapshot: linkedProductSnapshots,
                    room_name_snapshot: null,
                    model_snapshot:
                      modularInUse
                        ? (selectedModularItems.length ? `${selectedModularItems.length} modular items` : null)
                        : selectedCategoryRow?.variant_name || selectedVariantRow?.variant_name || null,
                    finish_snapshot: finishSnapshotValue(selectedFinishes),
                    size_snapshot: quotationDimension,
                    origin_snapshot: quotationOrigin,
                    warranty_snapshot: null,
                    supplier_name_snapshot: supplierNameSnapshot,
                    supplier_notes_snapshot: null,
                    allow_material_continuation_page: false,
                    qty: 1,
                    unit_label: template.unit_label ?? "Pc",
                    unit_price: effectiveQuoteUnitPrice,
                    discount_type: selectedDiscountType === "percent" ? "percent" : "amount",
                    discount_value: selectedDiscountType === "none" ? 0 : selectedDiscountValue,
                    net_price: netPricePreview,
                    net_total: netTotalPreview,
                    currency: previewCurrency,
                    sort_order: 0,
                    is_optional: false,
                    parent_item_id: null,
                    include_in_total: true,
                    internal_cost: 0,
                    margin_type: "amount",
                    margin_value: 0,
                    is_rate_only: false,
                    line_style: "normal",
                    row_height: null,
                    cell_layout: selectedImageSettings
                      ? { images: { proposed_image_url_snapshot: selectedImageSettings } }
                      : {},
                    is_active: true,
                    notes: null,
                    created_at: localNow(),
                    updated_at: localNow(),
                    source_item_id: null,
                  };
                  // My Collection: plain, price-free snapshot of this template's selections (additive; not part of the line).
                  const savedSetupState: SavedSetupPlainState = {
                    templateId: template.id,
                    // Display-only main code: supplier code of the first selected main row (first modular item / base size).
                    mainCode: (selectedSupplierPriceListCode ?? "").split(",")[0]?.trim() || null,
                    variantRowId: selectedVariantRow?.id ?? null,
                    variantGroupId: baseModelPlacement(variantGroups, selectedVariantRow?.id)?.groupId ?? null,
                    subgroupId: baseModelPlacement(variantGroups, selectedVariantRow?.id)?.subgroupId ?? null,
                    systemRowId: nativeSystem.selected ? String(nativeSystem.selected.row.id) : null,
                    systemQuantity: nativeSystem.selected ? systemQuantity : null,
                    categoryGroupId: selectedCategoryGroup?.id ?? null,
                    categoryRowId: selectedCategoryRow?.id ?? null,
                    fabricCategory: modularInUse || selectedCategoryRow ? selectedFabricCategory : null,
                    workstationSizeId: usesWorkstationFlow ? selectedSizeRow?.id ?? null : null,
                    workstationLayout: usesWorkstationFlow ? selectedWorkstationLayout : null,
                    additionalClusterQuantity: additionalClusterQty,
                    modularQuantities: templateModularQuantities,
                    pricingAccessoryQuantities: templatePricingAccessoryQuantities,
                    componentAccessoryQuantities: templateAccessoryQuantities,
                    requiredOverrides: templateRequiredOverrides,
                    componentOptionSelections: templateSelections,
                    accessoryCategoryChoices: Object.fromEntries(
                      Object.entries(selectedAccessoryCategories).filter(([key]) => key.startsWith(`${template.id}:`)),
                    ),
                    finishes: selectedFinishes as Array<Record<string, unknown>>,
                    selectedImage: selectedImage || null,
                    linkedInstances: Object.fromEntries(
                      templateLinkedFamilies.map((link) => [link.id, linkedInstancesForLink(link).map((instance) => instance.id)]),
                    ),
                    linkedSelections: Object.fromEntries(
                      templateLinkedFamilies.flatMap((link) =>
                        linkedInstancesForLink(link).map((instance) => {
                          const instanceKey = linkedProductInstanceKey(link.id, instance.id);
                          // The user's picks plus the defaults the screen got, so the saved setup shows the same kits.
                          const kept = linkedAccessoriesToKeep(linkedAccessoryQuantities[instanceKey], linkedPerScreenFixedQuantities[instanceKey], linkedLineByKey.get(instanceKey)?.autoAccessoryQuantities ?? {});
                          return [instanceKey, {
                            variantRowId: selectedLinkedVariants[instanceKey] ?? null,
                            categoryGroupId: selectedLinkedCategoryGroups[instanceKey] ?? null,
                            categoryId: selectedLinkedCategories[instanceKey] ?? null,
                            fabricCategory: selectedLinkedFabricCategories[instanceKey] ?? null,
                            quantity: linkedProductQuantities[instanceKey] ?? null,
                            accessoryQuantities: kept.accessoryQuantities,
                            perScreenFixedQuantities: kept.perScreenFixedQuantities,
                            accessoryCategories: linkedAccessoryCategories[instanceKey],
                            finishes: linkedFinishesByInstance[instanceKey],
                          }] as const;
                        }),
                      ),
                    ),
                    dimensionOverride: hasConfiguredDimensionOverride ? configuredDimensions[template.id]?.trim() || null : null,
                    workstationSpecification: configuredSpecifications[template.id] ?? null,
                    brandOverride: quotationBrands[template.id]?.trim() || null,
                    originOverride: quotationOrigins[template.id]?.trim() || null,
                    specificationEdited: finalSpecificationWasEdited,
                    editedSpecification: finalSpecificationWasEdited ? finalSpecification : null,
                    generatedSpecification: generatedFinalSpecification,
                  };
                  // My Collection: additive only. configuration_recipe is the one key added to the line snapshot; nothing else changes.
                  localProductItem.source_component_data = withConfigurationRecipe(
                    localProductItem.source_component_data as Record<string, unknown>,
                    savedSetupState,
                  );
                  // Added again from client history: the same client sees the same brand/country as last time.
                  if (historyClientFacing?.templateId === template.id) {
                    localProductItem.source_component_data = withHistoryClientFacing(localProductItem, historyClientFacing.patch).source_component_data;
                  }
                  const target = reconfigure?.target;
                  const savedLine = target?.line;
                  const fingerprint = target ? configurationFingerprint(buildLineConfigurationRecipe(savedSetupState).recipe) : "";
                  if (target && replay && !reconfigureBaseline) {
                    setReconfigureBaseline({
                      fingerprint,
                      raw: rawPreviewUnitPriceWithConversion,
                      currentPrice: missingExchangeRate || replay.problems.length ? null : formatReconfiguredMoney(pricingRule, previewCurrency, previewUnitPriceWithConversion),
                      missingRate: missingExchangeRate,
                      image: localProductItem.proposed_image_url_snapshot,
                      dimension: localDimension,
                      specChanged: specificationDrift(target.setup.specOverrides, generatedFinalSpecification) === "changed",
                      displayedSpec: savedFinalSpecification,
                      displayedDimension: quotationDimension,
                      rates: Object.fromEntries(nonAedCurrencies.map((currency) => [currency, Number(templateExchangeRates[currency])])),
                    });
                  }
                  const configurationChanged = Boolean(reconfigureBaseline && fingerprint !== reconfigureBaseline.fingerprint);
                  const staleProblems = replay?.problems ?? [];
                  const configuredCurrencyChanged = Boolean(savedLine && normalizeCurrency(savedLine.currency) !== previewCurrency);
                  const baselineRateChanged = Boolean(reconfigureBaseline && Object.entries(reconfigureBaseline.rates)
                    .some(([currency, rate]) => nonAedCurrencies.includes(currency) && Number(templateExchangeRates[currency]) !== rate));
                  const requiresCurrentPrice = configurationChanged && (configuredCurrencyChanged || reconfigureBaseline?.missingRate || staleProblems.length > 0 ||
                    baselineRateChanged || (reconfigureBaseline && savedLine && savedLine.unit_price + rawPreviewUnitPriceWithConversion < reconfigureBaseline.raw));
                  const useCandidatePrice = applyCurrentPrice || configurationChanged;
                  const reconfiguredCurrency = savedLine && !useCandidatePrice ? savedLine.currency : previewCurrency;
                  const reconfiguredUnitPrice = savedLine && reconfigureBaseline
                    ? reconfigureUnitPrice(pricingRule, savedLine.unit_price, reconfigureBaseline.raw, rawPreviewUnitPriceWithConversion, configurationChanged, applyCurrentPrice)
                    : effectiveQuoteUnitPrice;
                  const priceChanged = Boolean(savedLine && useCandidatePrice &&
                    (reconfiguredUnitPrice !== savedLine.unit_price || reconfiguredCurrency !== savedLine.currency || applyCurrentPrice || configurationChanged));
                  const reconfiguredPricingContext = {
                    layout_settings: reconfigure?.workspace.layout_settings,
                    metadata: priceChanged ? undefined : reconfigure?.workspace.metadata,
                  };
                  const reconfiguredPricing = savedLine ? workspaceItemDisplayPricing(reconfiguredPricingContext, { ...savedLine, unit_price: reconfiguredUnitPrice }) : null;
                  const reconfiguredGross = savedLine ? workspaceItemDisplayPricing(
                    { layout_settings: reconfiguredPricingContext.layout_settings },
                    { ...savedLine, unit_price: reconfiguredPricing?.unitPrice ?? reconfiguredUnitPrice, discount_type: "none", discount_value: 0 },
                  ).netTotal : effectiveQuoteUnitPrice;
                  const fixedCurrencyDecision = Boolean(savedLine && savedLine.discount_type === "amount" && savedLine.discount_value > 0 &&
                    useCandidatePrice && configuredCurrencyChanged);
                  const wouldChangeDiscount = Boolean(savedLine && reconfiguredPricing && reconfiguredPricing.discountValue !== savedLine.discount_value);
                  const savedDimension = savedLine ? snapshotObject(savedLine.source_component_data).dimension : null;
                  const savedImage = normalizeProductImageSnapshotPath(target?.setup.recipe.selected_image ?? null);
                  const savedCrop = snapshotObject(snapshotObject(savedLine?.cell_layout).images).proposed_image_url_snapshot;
                  const keepImage = Boolean(savedLine && (savedImage !== savedLine.proposed_image_url_snapshot || savedCrop));
                  const imageChanged = Boolean(savedLine && reconfigureBaseline && (
                    resetImage || localProductItem.proposed_image_url_snapshot !== reconfigureBaseline.image || (configurationChanged && !keepImage)
                  ));
                  const changes: ReconfigureChanges = {
                    configuration: configurationChanged,
                    linkedFinishes: Boolean(savedLine && JSON.stringify(snapshotObject(savedLine.source_component_data).linked_finish_snapshot) !== JSON.stringify(linkedFinishSnapshot)),
                    price: priceChanged,
                    specification: Boolean(savedLine && (configurationChanged || useGeneratedSpec || (reconfigureBaseline && savedFinalSpecification !== reconfigureBaseline.displayedSpec))),
                    dimension: Boolean(savedLine && (configurationChanged || resetDimension || (reconfigureBaseline && quotationDimension !== reconfigureBaseline.displayedDimension))),
                    image: imageChanged,
                  };
                  const warnings = target && reconfigureBaseline ? reconfigureWarnings({
                    savedPrice: formatReconfiguredMoney(pricingRule, target.line.currency, target.line.unit_price),
                    currentPrice: reconfigureBaseline.currentPrice ?? (!configurationChanged && !missingExchangeRate && !staleProblems.length ? formatReconfiguredMoney(pricingRule, previewCurrency, previewUnitPriceWithConversion) : null),
                    specChanged: reconfigureBaseline.specChanged,
                    savedDimension: typeof savedDimension === "string" ? savedDimension : target.line.size_snapshot,
                    currentDimension: reconfigureBaseline.dimension,
                    problems: staleProblems.map((problem) => problem.label),
                  }) : [];
                  const formatPreviewAmount = (amount: number) => reconfigure
                    ? formatReconfiguredMoney(pricingRule, reconfiguredCurrency, amount)
                    : formatRuleMoney(pricingRule, previewCurrency, amount);
                  const hasReconfigurationChanges = Object.values(changes).some(Boolean);
                  const blockServerFinishAdd = blockLinkedFinishServerAdd(isLocalMode, Boolean(reconfigure), selectedLinkedProducts, linkedFinishesByInstance);
                  const existingAddBlocked = missingExchangeRate || price.status === "needs" || needsUpdatedPriceDecision || missingRequiredLinkedAccessory;
                  const reconfigureBlocked = !reconfigureBaseline || ((changes.configuration || changes.price || changes.specification || changes.dimension || changes.image) && (
                    existingAddBlocked || wouldChangeDiscount || (requiresCurrentPrice && !applyCurrentPrice) ||
                    (fixedCurrencyDecision && confirmFixedDiscount !== reconfiguredCurrency) ||
                    (applyCurrentPrice && staleProblems.length > 0 && !configurationChanged) ||
                    (staleProblems.length > 0 && (configurationChanged || applyCurrentPrice) && !acceptStaleChoices)
                  ));
                  const mainItemDimension = usesWorkstationFlow
                    ? selectedSizeRow?.label ?? derivedDesking?.dimension ?? null
                    : modularInUse
                      ? localDimension
                    : selectedCategoryRow?.dimension ?? selectedVariantRow?.dimension ?? localDimension;
                  const selectedFinishSummary = selectedFinishes
                    .filter((finish) => Boolean(
                      finish.finish_code ||
                      finish.finish_name ||
                      finish.finish_description,
                    ))
                    .map((finish) => finishSelectionLabel(finish));
                  const selectedModelLabel = modularInUse
                    ? selectedModularItems
                        .map((line) => `${pricingDisplayName(line.row) || line.row.variant_name || "Modular item"} x ${line.qty}`)
                        .join(", ")
                    : usesWorkstationFlow
                      ? [
                          selectedSizeRow?.label,
                          selectedWorkstationVariantRow
                            ? pricingDisplayName(selectedWorkstationVariantRow) || selectedWorkstationVariantRow.variant_name
                            : null,
                        ].filter(Boolean).join(" / ") || null
                      : pricingDisplayName(selectedCategoryRow) || pricingDisplayName(selectedVariantRow) || null;
                  const finalSpecificationAiRequest = buildFinalSpecificationRequest({
                    currentSpecification: specificationForAi(finalSpecification, { brand: brandNameById.get(template.brand_id), origin: originSnapshot }),
                    productName: template.template_name,
                    selectedModel: selectedModelLabel,
                    selectedDimensions: localDimension,
                    finishes: [],
                    options: selectedOptionSnapshots.map((option) => ({ label: option.label, selected: true })),
                    accessories: [
                      ...selectedPricingAccessories.map((line) => ({ label: line.accessory.item_name, quantity: line.qty })),
                      ...selectedLinkedProducts.flatMap((line) => line.qty > 0
                        ? line.selectedAccessories.map((accessoryLine) => ({ label: accessoryLine.accessory.item_name, quantity: accessoryLine.qty }))
                        : []),
                    ],
                    companions: selectedLinkedProducts.map((line) => ({
                      label: [
                        line.instance.label.trim() || line.link.label || line.childTemplate.template_name,
                        line.childVariantRow?.variant_name || (line.childCategoryRow ? line.childCategory : null),
                      ].filter(Boolean).join(": "),
                      quantity: line.qty,
                    })),
                    selectedRowFacts: [
                      usesWorkstationFlow || modularInUse ? configuredSpecification : null,
                      selectedCategoryRow?.specification,
                      nativeSystem.selected?.row.specification,
                      selectedVariantRow?.specification,
                      selectedSizeRow?.specification,
                      selectedWorkstationVariantRow?.specification,
                      ...selectedModularItems.map((line) => line.row.specification),
                      ...selectedOptionSnapshots.map((option) => option.specification),
                      ...selectedPricingAccessories.map((line) => line.accessory.specification),
                      ...selectedLinkedProducts.flatMap((line) => line.qty > 0
                        ? [line.childCategoryRow?.specification, line.childVariantRow?.specification]
                        : []),
                      usesDirectModularPricing && groupSelectionSummaryForAi
                        ? `Selected Direct Modular group: ${groupSelectionSummaryForAi}`
                        : null,
                      modularInUse ? modularDefaults.defaultSpecification : null,
                    ],
                  });
                  const sourceTotalsList = Array.from(originalCurrencyTotals.entries())
                    .filter(([, amount]) => amount > 0)
                    .map(([currency, amount]) => ({
                      amount: roundSourceAmount(amount),
                      currency: normalizeCurrency(currency),
                    }));
                  const headerTotal = configuratorHeaderTotal({
                    pricingRule,
                    sourceTotals: originalCurrencyTotals,
                    missingExchangeRate: missingExchangeRate && (!reconfigure || useCandidatePrice),
                    currency: reconfigure ? reconfiguredCurrency : previewCurrency,
                    quantity: reconfiguredPricing?.qty ?? localProductItem.qty,
                    beforeDiscountTotal: reconfiguredGross,
                    line: reconfiguredPricing ?? linePreview,
                    discountType: selectedDiscountType,
                    formatQuoteAmount: reconfigure ? formatPreviewAmount : undefined,
                  });
                  return (
                    <article
                      key={template.id}
                      className="min-h-full bg-zinc-50"
                    >
                      <div className="sticky top-0 z-10 border-b border-zinc-200 bg-white px-4 py-2 shadow-sm lg:px-6">
                        <div className="flex min-w-0 items-center gap-3">
                          {!reconfigure ? <button
                            type="button"
                            onClick={() => { setHistoryClientFacing(null); setSelectedTemplateId(""); }}
                            className="shrink-0 text-sm font-semibold text-emerald-900 transition hover:text-emerald-700"
                          >
                            {"< Back to products"}
                          </button> : null}
                          <p
                            className="min-w-0 truncate text-xs font-semibold uppercase tracking-wide text-zinc-500"
                            title={[
                              "Product Library",
                              brandNameById.get(template.brand_id) ?? "Unknown brand",
                              mainCategory,
                              subCategory,
                              templateSelectionName(template),
                            ].filter(Boolean).join(" / ")}
                          >
                            Product Library / {brandNameById.get(template.brand_id) ?? "Unknown brand"}
                            {mainCategory ? ` / ${mainCategory}` : ""}
                            {subCategory ? ` / ${subCategory}` : ""}
                            {` / ${templateSelectionName(template)}`}
                          </p>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                            <h3 className="text-lg font-semibold leading-tight text-zinc-950">
                              {templateSelectionName(template)}
                            </h3>
                            {template.internal_selection_name ? (
                              <p className="text-sm font-medium text-zinc-500">
                                Quote name: {template.template_name}
                              </p>
                            ) : null}
                            <PriceCheckBadge inline template={template} onSupplierStatus={updateSupplierStatus} />
                            <AnnouncedPriceBadge announcement={template.announced_price_change} />
                          </div>
                          <div className="rounded-lg bg-emerald-50 px-3 py-1.5 tabular-nums text-emerald-950" aria-label="Configuration prices">
                            {headerTotal.source.length ? (
                              <p className="flex flex-wrap items-baseline gap-x-2 text-xs font-medium">
                                <span>Source</span>
                                {headerTotal.source.map((amount) => (
                                  <span key={amount} className={headerTotal.note ? "whitespace-nowrap text-base font-semibold" : "whitespace-nowrap"}>{amount}</span>
                                ))}
                              </p>
                            ) : null}
                            {headerTotal.note ? <p className="text-xs font-medium text-amber-900">{headerTotal.note}</p> : null}
                            {headerTotal.quote ? (
                              <div className="flex flex-wrap items-baseline gap-x-2">
                                {headerTotal.quote.unit ? <span className="text-xs">Unit {headerTotal.quote.unit}</span> : null}
                                <span className="text-xs font-semibold">{headerTotal.quote.label}</span>
                                <strong className="whitespace-nowrap text-xl leading-tight">{headerTotal.quote.total}</strong>
                                {headerTotal.quote.previous ? <s className="text-xs text-zinc-600"><span className="sr-only">Before discount </span>{headerTotal.quote.previous}</s> : null}
                                {headerTotal.quote.discount ? <span className="text-xs font-semibold">{headerTotal.quote.discount}</span> : null}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      {reconfigure && savedLine && reconfigureBaseline ? (
                        <div className="space-y-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950 lg:px-6">
                          {warnings.length ? (
                            <>
                              <p className="font-semibold">Changed since this line was saved</p>
                              <ul className="list-disc pl-5">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
                            </>
                          ) : null}
                          <div className="flex flex-wrap gap-3">
                            {warnings.some((warning) => warning.startsWith("Unit price:")) || requiresCurrentPrice || applyCurrentPrice ? (
                              <button type="button" className="font-semibold underline disabled:opacity-60" disabled={missingExchangeRate} onClick={() => { setApplyCurrentPrice(!applyCurrentPrice); setConfirmFixedDiscount(null); }}>
                                {applyCurrentPrice ? "Keep saved price basis" : "Apply new price"}
                              </button>
                            ) : null}
                            {(reconfigureBaseline.specChanged || configurationChanged) && finalSpecificationWasEdited ? (
                              <button type="button" className="font-semibold underline" onClick={() => {
                                setUseGeneratedSpec(true);
                                setFinalSpecificationEditedByTemplate({});
                                setFinalSpecifications({});
                              }}>Use new generated text</button>
                            ) : null}
                            {quotationDimension !== localDimension || (savedLine.size_snapshot || null) !== (localDimension || null) ? (
                              <button type="button" className="font-semibold underline" onClick={() => {
                                setResetDimension(true);
                                setConfiguredDimensions({});
                                setConfiguredDimensionEditedByTemplate({});
                              }}>Reset to new generated dimension</button>
                            ) : null}
                            {keepImage ? <button type="button" className="font-semibold underline" onClick={() => {
                              setResetImage(true);
                              setSelectedImages({});
                            }}>Reset to library image</button> : null}
                          </div>
                          {reconfigureBaseline.specChanged ? (
                            <details>
                              <summary className="cursor-pointer font-semibold">Compare specification text</summary>
                              <p className="mt-1 whitespace-pre-wrap"><strong>Saved:</strong> {savedLine.specification_snapshot || "None"}</p>
                              <p className="mt-1 whitespace-pre-wrap"><strong>Generated now:</strong> {generatedFinalSpecification || "None"}</p>
                            </details>
                          ) : null}
                          {keepImage && !imageChanged ? <p>The saved quotation image and crop will be kept.</p> : null}
                          {missingExchangeRate ? <p>Add the missing exchange rate below to compare current library prices.</p> : null}
                          {staleProblems.length > 0 && !configurationChanged ? <p>Review the unavailable choices before applying a new price.</p> : null}
                          {requiresCurrentPrice && !applyCurrentPrice ? <p>Apply the current library price to update this configuration. The original price difference cannot be calculated safely.</p> : null}
                          {configurationChanged && !requiresCurrentPrice && !applyCurrentPrice ? <p>The unit price starts from the saved price and applies the cost of your selection changes at current rates.</p> : null}
                          {wouldChangeDiscount && useCandidatePrice ? <p>The new price cannot retain this discount. Adjust the discount on the quotation line first.</p> : null}
                          {fixedCurrencyDecision ? (
                            <label className="flex gap-2">
                              <input type="checkbox" checked={confirmFixedDiscount === reconfiguredCurrency} onChange={(event) => setConfirmFixedDiscount(event.target.checked ? reconfiguredCurrency : null)} />
                              Keep the fixed discount of {savedLine.discount_value} in {reconfiguredCurrency} instead of {savedLine.currency}.
                            </label>
                          ) : null}
                          {staleProblems.length > 0 && (configurationChanged || applyCurrentPrice) ? (
                            <label className="flex gap-2">
                              <input type="checkbox" checked={acceptStaleChoices} onChange={(event) => setAcceptStaleChoices(event.target.checked)} />
                              I reviewed the unavailable choices and want to save the current selections.
                            </label>
                          ) : null}
                          {reconfigureError ? <p role="alert">{reconfigureError}</p> : null}
                        </div>
                      ) : null}
                      {historyNote && historyNote.templateId === template.id && discountTypes[template.id] === historyNote.type && discountValues[template.id] === historyNote.value ? (
                        <p role="status" className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900 lg:px-6">{historyNote.text}</p>
                      ) : null}
                      {!reconfigure && replay && replay.templateId === template.id ? (
                        <SetupReplayBanner
                          key={replay.key}
                          generatedSpecification={generatedFinalSpecification}
                          onApplyEditedText={(text) => {
                            setFinalSpecifications((current) => ({ ...current, [template.id]: text }));
                            setFinalSpecificationEditedByTemplate((current) => ({ ...current, [template.id]: true }));
                          }}
                          onDismiss={() => setReplay(null)}
                          onUseGeneratedText={() => {
                            setFinalSpecifications((current) => { const next = { ...current }; delete next[template.id]; return next; });
                            setFinalSpecificationEditedByTemplate((current) => ({ ...current, [template.id]: false }));
                          }}
                          problems={replay.problems}
                          setupName={replay.setupName}
                          specOverrides={replay.specOverrides}
                        />
                      ) : null}
                      <form
                        action={reconfigure ? undefined : addProductTemplateToQuotation}
                        onSubmit={reconfigure || blockServerFinishAdd ? (event) => event.preventDefault() : undefined}
                        className="grid gap-4 p-4 lg:p-6 xl:grid-cols-[minmax(0,1fr)_320px]"
                      >
                        <div className="min-w-0 space-y-4">
                          <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
                            <div className="grid gap-4 sm:grid-cols-[80px_minmax(0,1fr)]">
                              <div className="flex justify-center sm:justify-start">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const selectedIndex = availableProposedImages.findIndex((image) => image.path === selectedImage);
                                    if (selectedIndex >= 0) {
                                      setImagePreview({ templateId: template.id, imageIndex: selectedIndex });
                                    }
                                  }}
                                  className="rounded-md text-left transition hover:opacity-90"
                                  disabled={!selectedImage}
                                >
                                  <ProductThumbnail path={selectedImage || null} selected />
                                </button>
                              </div>
                              <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-zinc-950">
                            {templateSelectionName(template)}
                          </h3>
                          {template.internal_selection_name ? (
                            <span className="text-xs font-medium text-zinc-500">
                              Quote name: {template.template_name}
                            </span>
                          ) : null}
                          {template.item_code ? (
                            <span className="border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-semibold text-zinc-500">
                              {template.item_code}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-zinc-500">
                          {brandNameById.get(template.brand_id) ?? "Unknown brand"}
                          {mainCategory ? ` / ${mainCategory}` : ""}
                          {subCategory ? ` / ${subCategory}` : ""}
                        </p>
                        {canManageProductLibrary ? (
                          <div className="mt-2">
                            <button
                              type="button"
                              onClick={() => {
                                setTemplateActionMessageById((current) => ({
                                  ...current,
                                  [template.id]: "",
                                }));
                                setTemplateEditor({
                                  currentPreviewUnitPrice: effectiveQuoteUnitPrice,
                                  mode: "edit",
                                  templateId: template.id,
                                });
                              }}
                              className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-700 transition hover:border-emerald-500 hover:text-emerald-900"
                            >
                              Edit Template
                            </button>
                          </div>
                        ) : null}
                        <p className="mt-1 line-clamp-2 text-xs leading-5 text-zinc-600">
                          {template.default_specification ??
                            template.description ??
                            "No specification yet."}
                        </p>
                                {proposedImages.length ? (
                                  <div className="mt-3">
                                    <p className="text-[10px] font-bold uppercase text-zinc-500">
                                      Proposed Item Reference Images
                                    </p>
                                    <div className="mt-2 flex flex-wrap gap-2">
                              {proposedImages.map((imagePath, imageIndex) => (
                                <div key={`${imagePath}-${imageIndex}`} className="text-left">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSelectedImages((current) => ({
                                        ...current,
                                        [template.id]: imagePath,
                                      }))
                                    }
                                    className="block"
                                  >
                                    <ProductThumbnail
                                      label={`Image ${imageIndex + 1}`}
                                      path={imagePath}
                                      selected={selectedImage === imagePath}
                                    />
                                  </button>
                                  <span className="mt-1 block text-center text-[10px] font-semibold text-zinc-500">
                                    Image {imageIndex + 1}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setImagePreview({ templateId: template.id, imageIndex })}
                                    className="mt-1 block w-full text-center text-[10px] font-semibold text-emerald-900 transition hover:text-emerald-700"
                                  >
                                    View larger
                                  </button>
                                </div>
                              ))}
                                    </div>
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </section>
                          <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
                            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                                  Configuration
                                </p>
                                <p className="mt-1 text-xs leading-5 text-zinc-500">
                                  Configure size, pricing, accessories, linked items, and required selections.
                                </p>
                              </div>
                            </div>
                            <div className="space-y-4">
                        {usesWorkstationFlow ? (
                          <div className="mt-4 space-y-2">
                            <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                              1. Select workstation size / base price
                            </p>
                            <p className="text-xs leading-5 text-zinc-500">
                              This is the main workstation base price.
                            </p>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-zinc-500">
                                Workstation Size / Base Price
                              </span>
                              <select
                                value={selectedSizeRow?.id ?? ""}
                                onChange={(event) => {
                                  const nextRowId = event.target.value;
                                  const nextGroup = activeWorkstationGroups.find((group) => group.items.some((row) => row.id === nextRowId));
                                  setSelectedDeskingSizes((current) => ({
                                    ...current,
                                    [template.id]: nextRowId,
                                  }));
                                  setPricingAccessoryQuantities((current) => ({
                                    ...current,
                                    [template.id]: evaluateProductAccessorySelection({
                                      accessoryGroups: allAccessoryGroups,
                                      selectedModelTarget: nextGroup?.id && nextRowId ? { kind: "workstation", group_id: nextGroup.id, row_id: nextRowId } : null,
                                      selectedQuantities: current[template.id] ?? {},
                                    }).activeQuantities,
                                  }));
                                }}
                                className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                              >
                                {sizePricingRows.map((row, index) => (
                                  <option key={row.id ?? index} value={row.id ?? `size-${index}`}>
                                    {row.label ?? `${row.length} x ${row.depth} x ${row.height}`} - {formatMoney(row.currency ?? template.currency, numberValue(row.default_price))}
                                  </option>
                                ))}
                              </select>
                            </label>
                            {selectedSizeRow ? (
                              <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs leading-5 text-zinc-700">
                                <p>Layout type: {selectedWorkstationLayout || selectedSizeRow.layout_type || "Linear"}</p>
                                <p>
                                  Base price: {formatMoney(selectedSizeRow.currency ?? template.currency, numberValue(selectedSizeRow.default_price))}
                                </p>
                                {selectedSizeRow.base_supplier_price_list_code || selectedSizeRow.supplier_price_list_code ? (
                                  <p>Base supplier code: {selectedSizeRow.base_supplier_price_list_code || selectedSizeRow.supplier_price_list_code}</p>
                                ) : null}
                                <p>
                                  Additional CL2 price: {formatMoney(selectedSizeRow.currency ?? template.currency, numberValue(selectedSizeRow.additional_price))}
                                </p>
                                {selectedSizeRow.additional_supplier_price_list_code ? (
                                  <p>Additional supplier code: {selectedSizeRow.additional_supplier_price_list_code}</p>
                                ) : null}
                                {selectedSizeRow.specification ? <p>{selectedSizeRow.specification}</p> : null}
                                <ImportantRequirementsBlock requirements={selectedSizeRow.importantRequirements} />
                                {selectedSizeRow.default_dimension ? <p>Default dimension: {selectedSizeRow.default_dimension}</p> : null}
                              </div>
                            ) : null}
                            {hasMixedWorkstationCurrencies ? (
                              <p className="text-xs leading-5 text-amber-700">
                                Mixed currencies detected. Review conversion before adding.
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                        {usesWorkstationFlow && selectedSizeRow ? (
                          <div className="mt-4 grid gap-3 md:grid-cols-2">
                            {selectedSizeRow.layout_type === "Both" ? (
                              <label className="block">
                                <span className="text-[10px] font-bold uppercase text-zinc-500">Layout Type</span>
                                <select
                                  value={selectedWorkstationLayout}
                                  onChange={(event) => setSelectedWorkstationLayouts((current) => ({ ...current, [template.id]: event.target.value }))}
                                  className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                >
                                  <option value="Linear">Linear</option>
                                  <option value="Cluster">Cluster</option>
                                </select>
                              </label>
                            ) : (
                              <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs leading-5 text-zinc-600">
                                <p className="font-semibold text-zinc-900">Layout Type</p>
                                <p>{selectedWorkstationLayout}</p>
                              </div>
                            )}
                            <label className="block md:col-span-2">
                              <span className="text-[10px] font-bold uppercase text-zinc-500">Workstation Specification</span>
                              <textarea
                                value={configuredSpecification}
                                onChange={(event) => setConfiguredSpecifications((current) => ({ ...current, [template.id]: event.target.value }))}
                                rows={4}
                                className="mt-1 w-full border border-zinc-300 bg-white px-2 py-2 text-xs outline-none focus:border-emerald-800"
                              />
                            </label>
                          </div>
                        ) : null}
                        {usesWorkstationFlow ? (
                          <div className="mt-4 space-y-2">
                            <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                              2. Additional CL2 quantity
                            </p>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-zinc-500">
                                Additional CL2 Quantity
                              </span>
                              <input
                                type="number"
                                min={0}
                                step={1}
                                value={additionalClusterQty}
                                onChange={(event) =>
                                  setAdditionalClusterQuantities((current) => ({
                                    ...current,
                                    [template.id]: Math.max(
                                      0,
                                      Math.trunc(Number(event.target.value) || 0),
                                    ),
                                  }))
                                }
                                className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                              />
                            </label>
                            {selectedSizeRow ? (
                              <p className="text-xs leading-5 text-zinc-500">
                                {formatMoney(selectedSizeRow.currency ?? template.currency, numberValue(selectedSizeRow.default_price))}
                                {" + ("}
                                {formatMoney(selectedSizeRow.currency ?? template.currency, numberValue(selectedSizeRow.additional_price))}
                                {" x "}
                                {additionalClusterQty}
                                {`) = ${formatMoney(selectedSizeRow.currency ?? template.currency, numberValue(selectedSizeRow.default_price) + numberValue(selectedSizeRow.additional_price) * additionalClusterQty)}`}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                        {mixedFamilies ? (
                          <label className="mt-3 block">
                            <span className="text-[10px] font-bold uppercase text-zinc-500">Choose Product Family</span>
                            <select
                              value={selectedFamily?.key ?? ""}
                              onChange={(event) => { const option = familyOptions.find((candidate) => candidate.key === event.target.value); if (option) changeFamily(option); }}
                              className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                            >
                              {familyOptions.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
                            </select>
                          </label>
                        ) : null}
                        {usesCategoryPricing ? (
                          <>
                          {priceMatrixSectionDisabled ? (
                            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
                              <span>{pricingModes.reason}</span>
                              <button type="button" onClick={clearModularSelection} className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100">Clear selection</button>
                            </div>
                          ) : null}
                          <fieldset disabled={priceMatrixSectionDisabled} className={`m-0 mt-3 grid min-w-0 gap-2 border-0 p-0 md:grid-cols-2${priceMatrixSectionDisabled ? " opacity-60" : ""}`} hidden={mixedFamilies && !matrixFamilySelected}>
                            {selectedCategoryGroup && categoryGroups.length > 1 && !mixedFamilies ? (
                              <label className="block md:col-span-2">
                                <span className="text-[10px] font-bold uppercase text-zinc-500">Finish Pricing Group</span>
                                <select
                                  value={selectedCategoryGroup.id ?? ""}
                                  onChange={(event) => {
                                    const nextGroup = categoryGroups.find((group) => group.id === event.target.value);
                                    const nextRow = nextGroup?.items.find((row) => row.is_active !== false);
                                    setSelectedCategoryGroups((current) => ({ ...current, [template.id]: event.target.value }));
                                    setSelectedCategoryRows((current) => ({ ...current, [template.id]: nextRow?.id ?? "" }));
                                    if (pricingModes.exclusive && nextRow?.id) clearModularSelection();
                                    setPricingAccessoryQuantities((current) => ({ ...current, [template.id]: evaluateProductAccessorySelection({ accessoryGroups: allAccessoryGroups, selectedModelTarget: nextGroup?.id && nextRow?.id ? { kind: "price_matrix", group_id: nextGroup.id, row_id: nextRow.id } : null, selectedQuantities: current[template.id] ?? {} }).activeQuantities }));
                                  }}
                                  className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                >
                                  {categoryGroups.map((group, index) => (
                                    <option key={group.id ?? index} value={group.id ?? `category-group-${index}`}>
                                      {group.group_name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ) : null}
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-zinc-500">Variant</span>
                              <select
                                value={selectedCategoryRow?.id ?? ""}
                                onChange={(event) => {
                                  const nextRowId = event.target.value;
                                  setSelectedCategoryRows((current) => ({ ...current, [template.id]: nextRowId }));
                                  if (pricingModes.exclusive && nextRowId) clearModularSelection();
                                  setPricingAccessoryQuantities((current) => ({ ...current, [template.id]: evaluateProductAccessorySelection({ accessoryGroups: allAccessoryGroups, selectedModelTarget: selectedCategoryGroup?.id ? { kind: "price_matrix", group_id: selectedCategoryGroup.id, row_id: nextRowId } : null, selectedQuantities: current[template.id] ?? {} }).activeQuantities }));
                                }}
                                className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                              >
                                {!selectedCategoryRow ? <option value="">Choose a variant</option> : null}
                                {categoryRows.map((row, index) => (
                                  <option key={row.id ?? index} value={row.id ?? `category-${index}`}>
                                    {variantOptionLabel({ code: row.supplier_price_list_code, name: pricingDisplayName(row) || row.variant_name || "" })}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-zinc-500">{selectedCategoryGroup?.category_label ?? "Fabric / Leather Category"}</span>
                              <select
                                value={selectedFabricCategory}
                                onChange={(event) => setSelectedFabricCategories((current) => ({ ...current, [template.id]: event.target.value }))}
                                className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                              >
                                {availableCategoryColumns.map((category) => (
                                  <option key={category} value={category}>
                                    {category} {selectedCategoryRow ? `- ${formatMoney(selectedCategoryRow.currency ?? template.currency, numberValue(selectedCategoryRow.prices?.[category]))}` : ""}
                                  </option>
                                ))}
                              </select>
                            </label>
                            {selectedCategoryRow ? (
                              <div className="md:col-span-2 flex gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                                {selectedCategoryReference?.previewUrl ? <div className="shrink-0"><button type="button" onClick={() => setDiagramPreview({ label: "Product diagram", templateId: template.id, title: pricingDisplayName(selectedCategoryRow) || selectedCategoryRow.variant_name || templateSelectionName(template), url: selectedCategoryReference.previewUrl! })} className="block cursor-zoom-in rounded-md transition hover:opacity-80" aria-label="View larger product diagram">
                                  {/* eslint-disable-next-line @next/next/no-img-element -- resolved private preview URL */}
                                  <img src={selectedCategoryReference.previewUrl} alt="Model reference" className="h-16 w-16 rounded-md border border-zinc-200 bg-white object-contain" loading="lazy" />
                                </button><button type="button" onClick={() => setDiagramPreview({ label: "Product diagram", templateId: template.id, title: pricingDisplayName(selectedCategoryRow) || selectedCategoryRow.variant_name || templateSelectionName(template), url: selectedCategoryReference.previewUrl! })} className="mt-1 text-[10px] font-semibold text-emerald-900 hover:text-emerald-700">View larger</button></div> : null}
                                <div className="min-w-0">
                                <p className="text-xs font-semibold text-zinc-900">
                                  {pricingDisplayName(selectedCategoryRow) || selectedCategoryRow.variant_name}
                                </p>
                                <InternalMetaLine label="Dimension" value={selectedCategoryRow.dimension} />
                                <InternalMetaLine
                                  label="Price"
                                  value={formatMoney(selectedCategoryRow.currency ?? template.currency, numberValue(selectedCategoryRow.prices?.[selectedFabricCategory]))}
                                />
                                <InternalMetaLine
                                  label="Variant Code"
                                  value={selectedCategoryRow.variant_name && pricingDisplayName(selectedCategoryRow) !== selectedCategoryRow.variant_name ? selectedCategoryRow.variant_name : null}
                                />
                                <InternalMetaLine label="Supplier Code" value={selectedCategoryRow.supplier_price_list_code} />
                                <InternalMetaLine label="Group" value={selectedCategoryGroup?.group_name ?? null} />
                                <InternalMetaLine label="Specification" value={selectedCategoryRow.specification} />
                                <ImportantRequirementsBlock requirements={selectedCategoryRow.importantRequirements} />
                                </div>
                              </div>
                            ) : null}
                          </fieldset>
                          </>
                        ) : null}
                        {usesModularPricing ? (
                          <div className="mt-3 space-y-3">
                            <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                              Modular Configurator
                            </p>
                            {!usesDirectModularPricing ? <div className="grid gap-3 md:grid-cols-2">
                              <label className="block">
                                <span className="text-[10px] font-bold uppercase text-zinc-500">Fabric / Category</span>
                                <select
                                  value={selectedFabricCategory}
                                  onChange={(event) => setSelectedFabricCategories((current) => ({ ...current, [template.id]: event.target.value }))}
                                  className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                >
                                  {availableCategoryColumns.map((category) => (
                                    <option key={category} value={category}>{category}</option>
                                  ))}
                                </select>
                              </label>
                            </div> : null}
                            {/* Quotation specification is edited from Final Details -> Final Specification only, matching Direct Modular's existing presentation rule. */}
                            {modularSectionDisabled ? (
                              <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
                                <span>{excludesBaseModels ? MODULAR_DISABLED_NOTE : pricingModes.reason}</span>
                                <button type="button" onClick={clearBaseModelSelection} className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100">Clear selection</button>
                              </div>
                            ) : null}
                            <fieldset disabled={modularSectionDisabled} className={`m-0 min-w-0 space-y-2 border-0 p-0${modularSectionDisabled ? " opacity-60" : ""}`}>
                              {modularGroups.map((group) => {
                                const directModularGroupCard = isDirectModularPricingGroup(group);
                                const groupSelections = selectedModularItems.filter((line) => line.groupId === group.id);
                                const starterSelection = groupSelections.find((line) => line.role === "starter");
                                const addOnQty = groupSelections
                                  .filter((line) => line.role && line.role !== "starter")
                                  .reduce((total, line) => total + line.qty, 0);
                                const groupSelectionSummary = !groupSelections.length
                                  ? "Not selected"
                                  : [
                                      starterSelection ? `Starter ${pricingDisplayName(starterSelection.row) || starterSelection.row.variant_name || starterSelection.id}` : null,
                                      addOnQty > 0 ? `Add-ons ×${addOnQty}` : null,
                                    ].filter(Boolean).join(" · ") || `${groupSelections.reduce((total, line) => total + line.qty, 0)} selected`;
                                const groupExpanded = expandedModularGroupId === group.id;
                                return (
                                <div key={group.id} className="rounded-xl border border-zinc-200 bg-white p-3">
                                  <ModularGroupHeader
                                    expanded={groupExpanded}
                                    groupName={group.group_name || "Modular Items"}
                                    selectionSummary={groupSelectionSummary}
                                    onToggle={() => setExpandedModularGroupByTemplate((current) => ({
                                      ...current,
                                      [template.id]: expandedModularGroupId === group.id ? null : group.id,
                                    }))}
                                  />
                                  {groupExpanded ? (
                                    <p className="mt-1 text-[11px] text-zinc-600">
                                      {groupSelections.length
                                        ? groupSelections.map((line) => `${line.role ? `${line.role[0].toUpperCase()}${line.role.slice(1)} ` : ""}${pricingDisplayName(line.row) || line.row.variant_name || line.id} × ${line.qty}`).join(" + ")
                                        : "Select a starter module, then add intermediate modules."}
                                    </p>
                                  ) : null}
                                  {groupExpanded ? <div className="mt-3 space-y-3">
                                    {(["starter", "intermediate", "terminal", "none"] as const).map((role) => {
                                      const rows = group.items.filter((row) => (modularRowRole(row) ?? "none") === role);
                                      if (!rows.length) return null;
                                      const heading = role === "none" ? "Modules" : `${role[0].toUpperCase()}${role.slice(1)}${role === "intermediate" ? " Modules" : "s"}`;
                                      return <section key={role}><p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-zinc-500">{heading}</p>{role === "starter" && isSingleStarterModularGroup(group) ? <p className="mb-1 text-[11px] text-zinc-600">{SINGLE_STARTER_HINT}</p> : null}<div className="overflow-x-auto rounded-md border border-zinc-200"><table className="w-full min-w-[680px] text-left text-xs"><thead className="bg-zinc-50 text-[10px] font-bold uppercase text-zinc-500"><tr><th className="w-16 px-2 py-1.5"><span className="sr-only">Image</span></th><th className="px-2 py-1.5">Module</th><th className="px-2 py-1.5">Supplier Code</th><th className="px-2 py-1.5">Dimension</th><th className="px-2 py-1.5">Price</th><th className="w-20 px-2 py-1.5">Qty</th><th className="w-16 px-2 py-1.5" /></tr></thead><tbody>{rows.map((row) => { const modularRowId = row.id ?? row.variant_name ?? row.display_name ?? ""; const expanded = expandedDirectModularRow === `${template.id}:${modularRowId}`; const rowLabel = pricingDisplayName(row) || row.variant_name || "Modular item"; const rowReference = rowReferenceImages[productTemplateRowReferenceKey("modular", group.id ?? "", modularRowId)]; const rowUnitPrice = directModularGroupCard ? numberValue(row.price) : numberValue(row.prices?.[selectedFabricCategory]); const rowUnavailable = !directModularGroupCard && Boolean(row.unavailable_categories?.includes(selectedFabricCategory)); return <><tr key={modularRowId} className="border-t border-zinc-100"><td className="px-2 py-1.5">{rowReference?.previewUrl ? <button type="button" onClick={() => setDiagramPreview({ label: "Module diagram", templateId: template.id, title: rowLabel, url: rowReference.previewUrl! })} className="block h-12 w-12 overflow-hidden rounded-md border border-zinc-200 bg-white transition hover:opacity-80" aria-label={`View larger diagram for ${rowLabel}`}><img src={rowReference.previewUrl} alt="" className="h-full w-full object-contain" loading="lazy" decoding="async" /></button> : <span className="flex h-12 w-12 items-center justify-center rounded-md border border-dashed border-zinc-200 bg-zinc-50 text-center text-[9px] leading-tight text-zinc-400" aria-hidden="true">No image</span>}</td><td className="px-2 py-1.5 font-medium text-zinc-950">{rowLabel}</td><td className="px-2 py-1.5 text-zinc-600">{row.supplier_price_list_code || "—"}</td><td className="px-2 py-1.5 text-zinc-600">{row.dimension || "—"}</td><td className="px-2 py-1.5 font-semibold">{rowUnavailable ? "N/A" : formatMoney(row.currency ?? template.currency, rowUnitPrice)}</td><td className="px-2 py-1.5"><input aria-label={`Quantity for ${rowLabel}`} type="number" min={0} max={role === "starter" && isSingleStarterModularGroup(group) ? 1 : undefined} step={1} value={templateModularQuantities[modularRowId] ?? 0} onChange={(event) => setDirectModularRowQuantity(group.id ?? "", modularRowId, Math.max(0, Math.trunc(Number(event.target.value) || 0)))} className="h-7 w-16 border border-zinc-300 bg-white px-1 text-right outline-none focus:border-emerald-800" /></td><td className="px-2 py-1.5"><button type="button" onClick={() => setExpandedDirectModularRow(expanded ? null : `${template.id}:${modularRowId}`)} className="text-[11px] font-semibold text-emerald-900">Details</button></td></tr>{expanded ? <tr key={`${modularRowId}-details`} className="border-t border-zinc-100 bg-zinc-50"><td colSpan={7} className="px-2 py-2 text-xs text-zinc-700">{row.specification ? <p>{row.specification}</p> : null}<ImportantRequirementsBlock requirements={row.importantRequirements} /></td></tr> : null}</>; })}</tbody></table></div></section>;
                                    })}
                                  </div> : null}
                                </div>
                                );
                              })}
                            </fieldset>
                            {modularSelectionFamilyNotice ? (
                              <p className="text-xs leading-5 text-amber-700">{modularSelectionFamilyNotice}</p>
                            ) : null}
                          </div>
                        ) : null}
                        <StructuralSupportFields groups={allAccessoryGroups} evaluations={accessoryConfiguration.groups.filter((evaluation) => !ordinaryOptionGroupIds.has(evaluation.groupId))} quantities={templatePricingAccessoryQuantities} rowCurrency={rowCurrency} onQuantityChange={updateStructuralSupportQuantity} />
                        {usesVariantPricing ? (
                          <div className="mt-3 space-y-2">
                            {nativeSystem.active ? (
                              <div className="space-y-1 rounded-md border border-emerald-200 bg-emerald-50/50 p-2">
                                <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">System / Base</p>
                                {nativeSystem.options.length === 1 ? (
                                  <p className="rounded border border-zinc-200 bg-white px-2 py-2 text-xs">
                                    {systemBaseOptionLabel(nativeSystem.options[0].row, template.currency)}
                                  </p>
                                ) : (
                                  <select
                                    aria-label="System / Base"
                                    value={nativeSystem.selected?.row.id ?? ""}
                                    onChange={(event) => {
                                      const nextOption = nativeSystem.options.find((option) => option.row.id === event.target.value) ?? null;
                                      // A Main Product row from another System group is incompatible; clear it (never leave it hidden but selected).
                                      const keepMain = Boolean(nextOption && selectedVariantRow && nextOption.group.items.some((item) => item.id === selectedVariantRow.id));
                                      setSelectedSystemRows((current) => { const next = { ...current }; if (nextOption?.row.id) next[template.id] = nextOption.row.id; else delete next[template.id]; return next; });
                                      setSelectedSystemQuantities((current) => { const next = { ...current }; delete next[template.id]; return next; });
                                      if (!keepMain) setSelectedVariantRows((current) => { const next = { ...current }; delete next[template.id]; return next; });
                                      setPricingAccessoryQuantities((current) => ({ ...current, [template.id]: evaluateProductAccessorySelection({ accessoryGroups: allAccessoryGroups, baseModelGroupId: keepMain ? selectedVariantGroup?.id ?? null : null, baseModelRowId: keepMain ? selectedVariantRow?.id ?? null : null, selectedModelTargets: nativeBaseModelTargets({ mainGroupId: keepMain ? selectedVariantGroup?.id : null, mainRowId: keepMain ? selectedVariantRow?.id : null, systemGroupId: nextOption?.group.id, systemRowId: nextOption?.row.id }), selectedQuantities: current[template.id] ?? {} }).activeQuantities }));
                                    }}
                                    className="h-9 w-full border border-zinc-300 bg-white px-2 text-xs"
                                  >
                                    <option value="">Choose System / Base</option>
                                    {nativeSystem.options.map((option) => (
                                      <option key={option.row.id} value={option.row.id}>
                                        {nativeSystem.options.some((other) => other.group.id !== option.group.id) ? `${option.group.group_name} - ` : ""}
                                        {systemBaseOptionLabel(option.row, template.currency)}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            ) : null}
                            {nativeSystem.selected ? (() => {
                              const systemRow = nativeSystem.selected.row;
                              const systemReference = rowReferenceImages[productTemplateRowReferenceKey("base_model", nativeSystem.selected.group.id, systemRow.id ?? "")];
                              return (
                                <div className="rounded-md border border-zinc-200 bg-white p-2 text-xs">
                                  <div className="flex gap-3">
                                    {systemReference?.previewUrl ? (
                                      <button type="button" onClick={() => setDiagramPreview({ label: "Product diagram", templateId: template.id, title: pricingDisplayName(systemRow) || systemRow.variant_name || "System / Base", url: systemReference.previewUrl! })} className="block shrink-0 cursor-zoom-in" aria-label="View larger System / Base diagram">
                                        <img src={systemReference.previewUrl} alt="System / Base reference" className="h-20 w-20 rounded border border-zinc-200 object-contain" loading="lazy" />
                                      </button>
                                    ) : null}
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                      <p className="font-semibold text-zinc-950">{pricingDisplayName(systemRow) || systemRow.variant_name}</p>
                                      <InternalMetaLine label="Supplier Code" value={systemRow.supplier_price_list_code} />
                                      <InternalMetaLine label="Size" value={systemRow.dimension} />
                                      <InternalMetaLine label="Price" value={formatMoney(systemRow.currency ?? template.currency, numberValue(systemRow.price))} />
                                      <label className="mt-1 flex items-center gap-2">
                                        <span className="font-semibold text-zinc-700">Quantity</span>
                                        <input type="number" min={1} step={1} value={systemQuantity} aria-label="System / Base quantity" onChange={(event) => setSelectedSystemQuantities((current) => ({ ...current, [template.id]: normalizeSystemQuantity(event.target.value) }))} className="h-8 w-20 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                                      </label>
                                    </div>
                                  </div>
                                </div>
                              );
                            })() : null}
                            <p hidden={matrixFamilySelected} className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                              {nativeSystem.active ? "Main Product" : "Base Size / Main Price"}
                            </p>
                            {baseSectionDisabled ? (
                              <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
                                <span>{excludesBaseModels ? BASE_MODEL_DISABLED_NOTE : pricingModes.reason}</span>
                                <button type="button" onClick={clearModularSelection} className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100">Clear selection</button>
                              </div>
                            ) : null}
                            <fieldset disabled={baseSectionDisabled} hidden={matrixFamilySelected} className={`m-0 min-w-0 border-0 p-0${baseSectionDisabled ? " opacity-60" : ""}`}>
                            <Fragment key={mixedFamilies ? selectedFamily?.id ?? "" : ""}><BaseModelHierarchySelector key={`${nativeSystem.selected?.row.id ?? "no-system"}:${replay?.key ?? 0}`} currency={template.currency} groups={mixedFamilies && selectedFamily?.kind === "base_model" ? filteredVariantGroups.filter((group) => group.id === selectedFamily.id) : filteredVariantGroups} rowReferences={rowReferenceImages} subgroupReferences={subgroupReferenceImages} selectedRowId={selectedVariantRow?.id ?? null} onSelect={(nextRowId) => { const nextGroupId = variantGroups.find((group) => group.items.some((row) => row.id === nextRowId))?.id ?? null; if (pricingModes.exclusive) clearModularSelection(); setSelectedVariantRows((current) => ({ ...current, [template.id]: nextRowId })); setPricingAccessoryQuantities((current) => ({ ...current, [template.id]: evaluateProductAccessorySelection({ accessoryGroups: allAccessoryGroups, baseModelGroupId: nextGroupId, baseModelRowId: nextRowId, ...(nativeSystem.selected ? { selectedModelTargets: nativeBaseModelTargets({ mainGroupId: nextGroupId, mainRowId: nextRowId, systemGroupId: nativeSystem.selected.group.id, systemRowId: nativeSystem.selected.row.id }) } : {}), selectedQuantities: current[template.id] ?? {} }).activeQuantities })); }} /></Fragment>
                            </fieldset>
                            <div>
                              {selectedVariantRow ? (
                                <div className="mt-2 flex gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                                  {selectedVariantReference?.previewUrl ? <div className="shrink-0"><button type="button" onClick={() => setDiagramPreview({ label: "Product diagram", templateId: template.id, title: pricingDisplayName(selectedVariantRow) || selectedVariantRow.variant_name || templateSelectionName(template), url: selectedVariantReference.previewUrl! })} className="block cursor-zoom-in rounded-md transition hover:opacity-80" aria-label="View larger product diagram">
                                    {/* eslint-disable-next-line @next/next/no-img-element -- resolved private preview URL */}
                                    <img src={selectedVariantReference.previewUrl} alt="Model reference" className="h-16 w-16 rounded-md border border-zinc-200 bg-white object-contain" loading="lazy" />
                                  </button><button type="button" onClick={() => setDiagramPreview({ label: "Product diagram", templateId: template.id, title: pricingDisplayName(selectedVariantRow) || selectedVariantRow.variant_name || templateSelectionName(template), url: selectedVariantReference.previewUrl! })} className="mt-1 text-[10px] font-semibold text-emerald-900 hover:text-emerald-700">View larger</button></div> : null}
                                  <div className="min-w-0">
                                  <p className="text-xs font-semibold text-zinc-900">
                                    {pricingDisplayName(selectedVariantRow) || selectedVariantRow.variant_name}
                                  </p>
                                  <InternalMetaLine label="Dimension" value={selectedVariantRow.dimension} />
                                  <InternalMetaLine
                                    label="Price"
                                    value={formatMoney(selectedVariantRow.currency ?? template.currency, numberValue(selectedVariantRow.price))}
                                  />
                                  <InternalMetaLine
                                    label="Variant Code"
                                    value={selectedVariantRow.variant_name && pricingDisplayName(selectedVariantRow) !== selectedVariantRow.variant_name ? selectedVariantRow.variant_name : null}
                                  />
                                  <InternalMetaLine label="Supplier Code" value={selectedVariantRow.supplier_price_list_code} />
                                  <InternalMetaLine label="Specification" value={selectedVariantRow.specification} />
                                  <ImportantRequirementsBlock requirements={selectedVariantRow.importantRequirements} />
                                  </div>
                                </div>
                              ) : null}
                            </div>
                          </div>
                        ) : null}
                        {ownAccessoryGroupStates.length ? (
                          <div className="mt-4">
                            <AccessoryGroupsToolbar groups={ownAccessoryGroupStates} allExpanded={ownAccessoryGroupStates.every((group) => expandedAccessoryGroups[accessoryGroupExpansionKey(template.id, group.id)])} onSetAll={setAllOwnAccessoryGroups} />
                          </div>
                        ) : null}
                        <SuggestedQuantityRefresh
                          quantities={templatePricingAccessoryQuantities}
                          fills={suggestedAccessoryFills[template.id] ?? {}}
                          suggestions={accessorySuggestedQuantities(accessoryConfiguration.groups)}
                          onRefresh={(quantities, fills) => {
                            setPricingAccessoryQuantities((current) => ({ ...current, [template.id]: quantities }));
                            setSuggestedAccessoryFills((current) => ({ ...current, [template.id]: fills }));
                          }}
                        />
                        <AccessoryConfigurationFields
                          evaluations={conditionalFieldEvaluations}
                          ordinaryOptionGroupIds={ordinaryOptionGroupIds}
                          groups={allAccessoryGroups}
                          categoryChoice={accessoryCategoryChoice}
                          mainCategory={mainAccessoryCategory}
                          onCategoryChange={setAccessoryCategoryChoice}
                          quantities={templatePricingAccessoryQuantities}
                          rowCurrency={rowCurrency}
                          rowReferences={rowReferenceImages}
                          onViewDiagram={(item, url) => setDiagramPreview({ label: "Accessory diagram", templateId: template.id, title: [item.item_name || "Accessory", item.supplier_price_list_code, item.dimension].filter(Boolean).join(" — "), url })}
                          isGroupExpanded={(groupId, defaultExpanded) => expandedAccessoryGroups[accessoryGroupExpansionKey(template.id, groupId)] ?? defaultExpanded}
                          onGroupExpandedChange={(groupId, expanded) => setExpandedAccessoryGroups((current) => ({ ...current, [accessoryGroupExpansionKey(template.id, groupId)]: expanded }))}
                          onResetRequired={(itemId) => setRequiredOverrides((current) => ({ ...current, [template.id]: withoutRequiredOverride(current[template.id] ?? {}, itemId) }))}
                          onQuantityChange={(groupItemIds, itemId, quantity, replaceGroup, fromSuggestion = false) => {
                            setSuggestedAccessoryFills((current) => ({ ...current, [template.id]: nextSuggestedQuantityFills(current[template.id] ?? {}, groupItemIds, itemId, quantity, replaceGroup, fromSuggestion) }));
                            if (!replaceGroup && requiredCompanionItems(accessoryConfiguration.groups).some((entry) => entry.itemId === itemId)) {
                              setRequiredOverrides((current) => ({ ...current, [template.id]: withRequiredOverride(current[template.id] ?? {}, itemId, quantity, ordinaryOptionDependentItemIds.has(itemId) ? optionItemRequiredTrigger : requiredComponentTrigger) }));
                              return;
                            }
                            setPricingAccessoryQuantities((current) => {
                              const next = { ...(current[template.id] ?? {}) };
                              if (replaceGroup) groupItemIds.forEach((id) => { delete next[id]; });
                              if (itemId) {
                                if (quantity > 0) next[itemId] = quantity;
                                else delete next[itemId];
                              }
                              return { ...current, [template.id]: next };
                            });
                          }}
                        />
                        {usesWorkstationFlow && (variantRows.length || accessoryGroups.length) ? (
                          <div className="mt-4 space-y-2">
                            <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                              3. Accessories / Optional Items
                            </p>
                            {variantRows.length ? (
                              <label className="block">
                                <span className="text-[10px] font-bold uppercase text-zinc-500">
                                  Optional Item / Variant Pricing
                                </span>
                                <select
                                  value={selectedWorkstationVariantRow?.id ?? ""}
                                  onChange={(event) =>
                                    setSelectedVariantRows((current) => ({
                                      ...current,
                                      [template.id]: event.target.value,
                                    }))
                                  }
                                  className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                >
                                  <option value="">No optional item</option>
                                  {variantRows.map((row, index) => (
                                    <option key={row.id ?? index} value={row.id ?? `workstation-variant-${index}`}>
                                      {pricingOptionLabel({
                                        currency: row.currency ?? template.currency,
                                        dimension: row.dimension,
                                        displayName: pricingDisplayName(row),
                                        price: numberValue(row.price),
                                      })}
                                    </option>
                                  ))}
                                </select>
                                <span className="mt-1 block text-xs leading-5 text-zinc-500">
                                  Optional workstation add-ons stay separate from the base workstation size.
                                </span>
                                {selectedWorkstationVariantRow ? (
                                  <div className="mt-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                                    <p className="text-xs font-semibold text-zinc-900">
                                      {pricingDisplayName(selectedWorkstationVariantRow) || selectedWorkstationVariantRow.variant_name}
                                    </p>
                                    <InternalMetaLine label="Dimension" value={selectedWorkstationVariantRow.dimension} />
                                    <InternalMetaLine
                                      label="Price"
                                      value={formatMoney(selectedWorkstationVariantRow.currency ?? template.currency, numberValue(selectedWorkstationVariantRow.price))}
                                    />
                                    <InternalMetaLine
                                      label="Variant Code"
                                      value={selectedWorkstationVariantRow.variant_name && pricingDisplayName(selectedWorkstationVariantRow) !== selectedWorkstationVariantRow.variant_name ? selectedWorkstationVariantRow.variant_name : null}
                                    />
                                    <InternalMetaLine label="Supplier Code" value={selectedWorkstationVariantRow.supplier_price_list_code} />
                                    <InternalMetaLine label="Specification" value={selectedWorkstationVariantRow.specification} />
                                  </div>
                                ) : null}
                              </label>
                            ) : null}
                            {accessoryGroups.length ? (
                              <div className="space-y-2">
                                {accessoryGroups.map((group) => {
                                  const groupHasNoSelection = group.group_is_required === true &&
                                    group.items.every((item) => (templatePricingAccessoryQuantities[item.id ?? item.item_name ?? ""] ?? 0) === 0);
                                  const selectedCount = group.items.filter((item) => (templatePricingAccessoryQuantities[item.id ?? item.item_name ?? ""] ?? 0) > 0).length;
                                  const expanded = expandedAccessoryGroups[accessoryGroupExpansionKey(template.id, group.id)] ?? false;

                                  return (
                                  <fieldset key={group.id} data-accessory-group={group.id} className="border border-zinc-200 bg-zinc-50 p-2">
                                    <AccessoryGroupHeader expanded={expanded} groupName={group.group_name} itemCount={group.items.length} required={group.group_is_required} selectedCount={selectedCount} onToggle={() => setExpandedAccessoryGroups((current) => ({ ...current, [accessoryGroupExpansionKey(template.id, group.id)]: !expanded }))} />
                                    {expanded ? <div className="mt-1 space-y-2">
                                      {group.items.map((accessory, accessoryIndex) => {
                                        const id = accessory.id ?? accessory.item_name ?? "";
                                        const qty = templatePricingAccessoryQuantities[id] ?? 0;
                                        const subgroup = group.subgroups.find((entry) => accessory.id && entry.row_ids.includes(accessory.id));
                                        const showSubgroupHeader = subgroup && group.items.findIndex((item) => item.id && subgroup.row_ids.includes(item.id)) === accessoryIndex;

                                        return (
                                          <Fragment key={id}>
                                          {showSubgroupHeader ? <div className="rounded-md border border-zinc-200 bg-white p-2"><div className="flex items-center gap-2">{subgroupReferenceImages[baseModelSubgroupReferenceKey("accessory", group.id, subgroup.id)]?.previewUrl ? <img src={subgroupReferenceImages[baseModelSubgroupReferenceKey("accessory", group.id, subgroup.id)]!.previewUrl!} alt={`${subgroup.subgroup_name} reference`} className="h-14 w-14 shrink-0 rounded border border-zinc-200 object-contain" loading="lazy" decoding="async" /> : null}<p className="text-xs font-semibold text-zinc-900">{subgroup.subgroup_name}</p></div></div> : null}
                                          <label key={id} className="grid gap-2 text-xs text-zinc-700 sm:grid-cols-[1fr_auto_80px] sm:items-center">
                                            <span className="min-w-0">
                                              <input
                                                type="checkbox"
                                                checked={qty > 0}
                                                onChange={(event) =>
                                                  setPricingAccessoryQuantities((current) => ({
                                                    ...current,
                                                    [template.id]: {
                                                      ...(current[template.id] ?? {}),
                                                      [id]: event.target.checked ? Math.max(1, qty || 1) : 0,
                                                    },
                                                  }))
                                                }
                                                className="mr-2 h-4 w-4 rounded border-zinc-300 align-middle"
                                              />
                                              <span className="font-medium text-zinc-900">{accessory.item_name}</span>
                                              <AccessoryCategoryPriceSelector group={group} item={accessory} currency={rowCurrency} value={accessoryCategoryChoice(group.id, id)} mainCategory={mainAccessoryCategory} onChange={(categoryId) => setAccessoryCategoryChoice(group.id, id, categoryId)} />
                                              {accessory.supplier_price_list_code ? (
                                                <span className="mt-1 block text-[11px] text-zinc-500">
                                                  <span className="font-semibold text-zinc-700">Supplier Code:</span> {accessory.supplier_price_list_code}<AccessoryItemMetadata groupId={group.id} item={accessory} rowReferences={rowReferenceImages} onViewDiagram={(item, url) => setDiagramPreview({ label: "Accessory diagram", templateId: template.id, title: [item.item_name || "Accessory", item.supplier_price_list_code, item.dimension].filter(Boolean).join(" — "), url })} />
                                                </span>
                                              ) : null}
                                            </span>
                                            <span className="font-semibold">
                                              {formatMoney(accessory.currency ?? rowCurrency, accessoryDisplayPrice(group, accessory, accessoryCategoryChoice(group.id, id), mainAccessoryCategory))}
                                            </span>
                                            <input
                                              type="number"
                                              min={1}
                                              step={1}
                                              value={qty || 1}
                                              disabled={qty <= 0}
                                              onChange={(event) =>
                                                setPricingAccessoryQuantities((current) => ({
                                                  ...current,
                                                  [template.id]: {
                                                    ...(current[template.id] ?? {}),
                                                    [id]: Math.max(1, Math.trunc(Number(event.target.value) || 1)),
                                                  },
                                                }))
                                              }
                                              className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800 disabled:bg-zinc-100"
                                            />
                                          </label></Fragment>
                                        );
                                      })}
                                    </div> : null}
                                    {expanded && groupHasNoSelection ? (
                                      <p className="mt-1 text-[10px] text-amber-700">
                                        Select at least one item from this group to continue.
                                      </p>
                                    ) : null}
                                  </fieldset>
                                  );
                                })}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                        {!usesWorkstationFlow && accessoryGroups.length ? (
                          <div className="mt-4 space-y-2">
                            <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                              Accessories / Optional Items
                            </p>
                            {accessoryGroups.map((group) => {
                              const groupHasNoSelection = group.group_is_required === true &&
                                group.items.every((item) => (templatePricingAccessoryQuantities[item.id ?? item.item_name ?? ""] ?? 0) === 0);
                              const selectedCount = group.items.filter((item) => (templatePricingAccessoryQuantities[item.id ?? item.item_name ?? ""] ?? 0) > 0).length;
                              const expanded = expandedAccessoryGroups[accessoryGroupExpansionKey(template.id, group.id)] ?? false;

                              return (
                              <fieldset key={group.id} data-accessory-group={group.id} className="border border-zinc-200 bg-zinc-50 p-2">
                                <AccessoryGroupHeader expanded={expanded} groupName={group.group_name} itemCount={group.items.length} required={group.group_is_required} selectedCount={selectedCount} onToggle={() => setExpandedAccessoryGroups((current) => ({ ...current, [accessoryGroupExpansionKey(template.id, group.id)]: !expanded }))} />
                                {expanded ? <div className="mt-1 space-y-2">
                                  {group.items.map((accessory, accessoryIndex) => {
                                    const id = accessory.id ?? accessory.item_name ?? "";
                                    const qty = templatePricingAccessoryQuantities[id] ?? 0;
                                    const subgroup = group.subgroups.find((entry) => accessory.id && entry.row_ids.includes(accessory.id));
                                    const showSubgroupHeader = subgroup && group.items.findIndex((item) => item.id && subgroup.row_ids.includes(item.id)) === accessoryIndex;

                                    return (
                                      <Fragment key={id}>
                                      {showSubgroupHeader ? <div className="rounded-md border border-zinc-200 bg-white p-2"><div className="flex items-center gap-2">{subgroupReferenceImages[baseModelSubgroupReferenceKey("accessory", group.id, subgroup.id)]?.previewUrl ? <img src={subgroupReferenceImages[baseModelSubgroupReferenceKey("accessory", group.id, subgroup.id)]!.previewUrl!} alt={`${subgroup.subgroup_name} reference`} className="h-14 w-14 shrink-0 rounded border border-zinc-200 object-contain" loading="lazy" decoding="async" /> : null}<p className="text-xs font-semibold text-zinc-900">{subgroup.subgroup_name}</p></div></div> : null}
                                      <label key={id} className="grid gap-2 text-xs text-zinc-700 sm:grid-cols-[1fr_auto_80px] sm:items-center">
                                        <span className="min-w-0">
                                          <input
                                            type="checkbox"
                                            checked={qty > 0}
                                            onChange={(event) =>
                                              setPricingAccessoryQuantities((current) => ({
                                                ...current,
                                                [template.id]: {
                                                  ...(current[template.id] ?? {}),
                                                  [id]: event.target.checked ? Math.max(1, qty || 1) : 0,
                                                },
                                              }))
                                            }
                                            className="mr-2 h-4 w-4 rounded border-zinc-300 align-middle"
                                          />
                                          <span className="font-medium text-zinc-900">{accessory.item_name}</span>
                                          <AccessoryCategoryPriceSelector group={group} item={accessory} currency={rowCurrency} value={accessoryCategoryChoice(group.id, id)} mainCategory={mainAccessoryCategory} onChange={(categoryId) => setAccessoryCategoryChoice(group.id, id, categoryId)} />
                                          {accessory.supplier_price_list_code ? (
                                            <span className="mt-1 block text-[11px] text-zinc-500">
                                              <span className="font-semibold text-zinc-700">Supplier Code:</span> {accessory.supplier_price_list_code}<AccessoryItemMetadata groupId={group.id} item={accessory} rowReferences={rowReferenceImages} onViewDiagram={(item, url) => setDiagramPreview({ label: "Accessory diagram", templateId: template.id, title: [item.item_name || "Accessory", item.supplier_price_list_code, item.dimension].filter(Boolean).join(" — "), url })} />
                                            </span>
                                          ) : null}
                                        </span>
                                        <span className="font-semibold">
                                          {formatMoney(accessory.currency ?? rowCurrency, accessoryDisplayPrice(group, accessory, accessoryCategoryChoice(group.id, id), mainAccessoryCategory))}
                                        </span>
                                        <input
                                          type="number"
                                          min={1}
                                          step={1}
                                          value={qty || 1}
                                          disabled={qty <= 0}
                                          onChange={(event) =>
                                            setPricingAccessoryQuantities((current) => ({
                                              ...current,
                                              [template.id]: {
                                                ...(current[template.id] ?? {}),
                                                [id]: Math.max(1, Math.trunc(Number(event.target.value) || 1)),
                                              },
                                            }))
                                          }
                                          className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800 disabled:bg-zinc-100"
                                        />
                                      </label></Fragment>
                                    );
                                  })}
                                </div> : null}
                                {expanded && groupHasNoSelection ? (
                                  <p className="mt-1 text-[10px] text-amber-700">
                                    Select at least one item from this group to continue.
                                  </p>
                                ) : null}
                              </fieldset>
                              );
                            })}
                          </div>
                        ) : null}
                        {selectedLinkedProducts.length ? (
                          <details className="group/linked-families mt-4 space-y-2">
                            <summary className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 border border-zinc-200 bg-zinc-50 p-2">
                              <span className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                                {usesWorkstationFlow ? "4. Linked Product Families / Screens & Add-ons" : "Linked Product Families / Screens & Add-ons"}
                              </span>
                              <span className="ml-auto flex items-center gap-2 text-[11px] font-medium text-zinc-600">
                                {hasRequiredLinkedProduct ? <span className="font-semibold text-amber-700">Required</span> : null}
                                <span>{selectedLinkedProductCount ? `${selectedLinkedProductCount} selected` : "None selected"}</span>
                                <span aria-hidden="true" className="transition-transform group-open/linked-families:rotate-90">›</span>
                              </span>
                            </summary>
                            {selectedLinkedProducts.map((line, lineIndex) => {
                              const label = linkedLabel(line);
                              const added = line.qty > 0;
                              const expanded = expandedLinkedInstances[line.instanceKey] ?? line.link.is_required;
                              const linkLines = selectedLinkedProducts.filter((candidate) => candidate.link.id === line.link.id);
                              const indexInLink = linkLines.indexOf(line);
                              const showAddAnother = line.link.allow_multiple
                                && selectedLinkedProducts[lineIndex + 1]?.link.id !== line.link.id
                                && linkLines.some((candidate) => candidate.qty > 0);
                              const canRemove = added || (line.link.allow_multiple && linkLines.length > 1);
                              const variantName = line.childCategoryRow
                                ? `${pricingDisplayName(line.childCategoryRow) || line.childCategoryRow.variant_name || ""} / ${line.childCategory}`
                                : pricingDisplayName(line.childVariantRow) || line.childVariantRow?.variant_name || line.childTemplate.template_name;
                              const variantDetail = (line.childCategoryRow ?? line.childVariantRow)?.dimension;
                              const addAnother = showAddAnother ? (
                                <button
                                  type="button"
                                  onClick={() => addAnotherLinked(line)}
                                  className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                                >
                                  {linkedAddAnotherLabel(label)}
                                </button>
                              ) : null;
                              if (!expanded && !added) {
                                const fromPrice = lowestLinkedPrice(line.childAllVariantRows, line.childCategoryGroups, line.childTemplate.currency);
                                // Template pictures are storage paths, not URLs: ProductThumbnail signs them (and shows "No image" when missing).
                                const imagePath = line.childTemplate.proposed_image_url_1 ?? line.childTemplate.default_image_url ?? line.childTemplate.reference_image_url ?? null;
                                return (
                                  <Fragment key={line.instanceKey}>
                                    <div className="flex items-center gap-3 border border-zinc-200 bg-white p-2">
                                      <ProductThumbnail path={imagePath} label={line.childTemplate.template_name} sizeClassName="h-12 w-12" />
                                      <div className="min-w-0 flex-1">
                                        <p className="text-[10px] font-bold uppercase text-zinc-500">{label}{line.link.is_required ? " (Required)" : ""}</p>
                                        <p className="break-words text-xs font-semibold text-zinc-900">{line.childTemplate.template_name}</p>
                                        {fromPrice ? <p className="text-[11px] text-zinc-600">from {formatMoney(fromPrice.currency, fromPrice.amount)}</p> : null}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => applyLinkedAdd(line, line.instanceKey, linkedStored(line.instanceKey))}
                                        className="shrink-0 rounded-md border border-emerald-900 bg-emerald-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-800"
                                      >
                                        + Add {label}
                                      </button>
                                    </div>
                                    {addAnother}
                                  </Fragment>
                                );
                              }
                              if (!expanded) {
                                return (
                                  <Fragment key={line.instanceKey}>
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border border-emerald-200 bg-white p-2">
                                      <div className="min-w-0 flex-1">
                                        <p className="text-[10px] font-bold uppercase text-zinc-500">
                                          {label}{line.instance.label.trim() ? ` · ${line.instance.label.trim()}` : ""}{line.link.is_required ? " (Required)" : ""}
                                        </p>
                                        <p className="break-words text-xs font-semibold text-zinc-900">
                                          {variantName}{variantDetail ? <span className="font-normal text-zinc-500"> · {variantDetail}</span> : null}
                                        </p>
                                        <p className="text-[11px] text-zinc-600">
                                          Qty {line.qty} · {formatMoney(line.currency, line.baseLineTotal + line.matchingAccessoryTotal)}
                                          {line.selectedAccessories.length ? ` · ${line.selectedAccessories.length} accessor${line.selectedAccessories.length === 1 ? "y" : "ies"}` : ""}
                                        </p>
                                        {line.missingRequiredAccessories.map((missing) => (
                                          <p key={missing.groupId} role="status" className="text-[11px] font-semibold text-amber-700">{missing.message}</p>
                                        ))}
                                      </div>
                                      <div className="flex shrink-0 items-center gap-2">
                                        <button
                                          type="button"
                                          onClick={() => setExpandedLinkedInstances((current) => ({ ...current, [line.instanceKey]: true }))}
                                          className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:border-emerald-900 hover:text-emerald-900"
                                        >
                                          Edit
                                        </button>
                                        <button type="button" onClick={() => removeLinkedLine(line)} className="text-[11px] font-semibold text-red-700 hover:text-red-800">
                                          Remove
                                        </button>
                                      </div>
                                    </div>
                                    {addAnother}
                                  </Fragment>
                                );
                              }
                              return (
                              <Fragment key={line.instanceKey}>
                              <fieldset className="border border-zinc-200 bg-zinc-50 p-2">
                                <legend className="px-1 text-[10px] font-bold uppercase text-zinc-500">
                                  {label}
                                  {line.link.is_required ? " (Required)" : ""}
                                </legend>
                                <p className="text-xs font-semibold text-zinc-900">
                                  {line.childTemplate.template_name}
                                </p>
                                {line.link.allow_multiple ? (
                                  <label className="mt-2 block">
                                    <span className="text-[10px] font-bold uppercase text-zinc-500">Position (optional)</span>
                                    <input
                                      type="text"
                                      value={line.instance.label}
                                      onChange={(event) => setLinkedProductInstancesByLinkId((current) => ({
                                        ...current,
                                        [line.link.id]: linkedInstancesForLink(line.link).map((instance) =>
                                          instance.id === line.instance.id ? { ...instance, label: event.target.value } : instance
                                        ),
                                      }))}
                                      placeholder={linkedPositionPlaceholder(line.link.label, line.childTemplate.template_name, indexInLink)}
                                      className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                    />
                                  </label>
                                ) : null}
                                {line.family.mixed ? (
                                  <label className="mt-2 block">
                                    <span className="text-[10px] font-bold uppercase text-zinc-500">Choose Product Family</span>
                                    <select
                                      value={line.family.selected?.key ?? ""}
                                      onChange={(event) => {
                                        const option = line.family.options.find((candidate) => candidate.key === event.target.value);
                                        if (!option) return;
                                        const next = linkedProductFamilyChange(option, { variantGroups: line.childVariantGroups, categoryGroups: line.childCategoryGroups, variantRows: line.childAllVariantRows });
                                        // The user chose a family, not a size: start on the size matching the main product (if any).
                                        const sizeMatch = option.kind === "price_matrix"
                                          ? widthMatchedRow((line.childCategoryGroups.find((group) => group.id === option.id)?.items ?? []).filter((row) => row.is_active !== false), linkedMainWidth)
                                          : widthMatchedRow(line.childAllVariantRows.filter((row) => line.childVariantGroups.find((group) => group.id === option.id)?.items.some((item) => item.id === row.id)), linkedMainWidth);
                                        if (sizeMatch?.id) {
                                          if (option.kind === "price_matrix") next.categoryId = sizeMatch.id;
                                          else next.variantRowId = sizeMatch.id;
                                        }
                                        const replace = (value: string | undefined) => (current: Record<string, string>) => {
                                          const copy = { ...current };
                                          if (value) copy[line.instanceKey] = value; else delete copy[line.instanceKey];
                                          return copy;
                                        };
                                        setSelectedLinkedVariants(replace(next.variantRowId));
                                        setSelectedLinkedCategoryGroups(replace(next.categoryGroupId));
                                        setSelectedLinkedCategories(replace(next.categoryId));
                                        setSelectedLinkedFabricCategories(replace(next.fabricCategory));
                                      }}
                                      className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                    >
                                      {line.family.options.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
                                    </select>
                                  </label>
                                ) : null}
                                <div className="flex min-w-0 items-start gap-3">
                                  <LinkedScreenDiagram
                                    row={linkedAccessoryRow(line)}
                                    references={linkedRowReferencesByTemplate[line.childTemplate.id]?.images}
                                    onView={(url) => {
                                      const row = line.childCategoryRow ?? line.childVariantRow;
                                      setDiagramPreview({
                                        label: "Product diagram",
                                        templateId: line.childTemplate.id,
                                        linkedInstanceKey: line.instanceKey,
                                        linkedPanel: true,
                                        title: pricingDisplayName(row) || row?.variant_name || templateSelectionName(line.childTemplate),
                                        url,
                                      });
                                    }}
                                  />
                                  <div className="min-w-0 flex-1">
                                {line.childCategoryRow ? (
                                  <div className="mt-2 grid gap-2 md:grid-cols-2">
                                    {!line.family.mixed && line.selectedChildCategoryGroup && line.childCategoryGroups.length > 1 ? (
                                      <label className="block md:col-span-2">
                                        <span className="text-[10px] font-bold uppercase text-zinc-500">Finish Pricing Group</span>
                                        <select
                                          value={line.selectedChildCategoryGroup.id ?? ""}
                                          onChange={(event) => {
                                            setSelectedLinkedCategoryGroups((current) => ({ ...current, [line.instanceKey]: event.target.value }));
                                            setSelectedLinkedCategories((current) => ({ ...current, [line.instanceKey]: "" }));
                                            setSelectedLinkedFabricCategories((current) => ({ ...current, [line.instanceKey]: "" }));
                                          }}
                                          className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                        >
                                          {line.childCategoryGroups.map((group, index) => (
                                            <option key={group.id ?? index} value={group.id ?? `linked-category-group-${index}`}>
                                              {group.group_name}
                                            </option>
                                          ))}
                                        </select>
                                      </label>
                                    ) : null}
                                    <label className="block md:col-span-2">
                                      <span className="text-[10px] font-bold uppercase text-zinc-500">Variant</span>
                                      <select
                                        value={line.childCategoryRow.id ?? ""}
                                        onChange={(event) => setSelectedLinkedCategories((current) => ({ ...current, [line.instanceKey]: event.target.value }))}
                                        className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                      >
                                        {linkedRowOptions(line.childCategoryRows, (row, index) => (
                                          <option key={row.id ?? index} value={row.id ?? `linked-category-${index}`}>
                                            {pricingOptionLabel({
                                              currency: row.currency ?? line.childTemplate.currency,
                                              dimension: row.dimension,
                                              displayName: pricingDisplayName(row),
                                            })}
                                          </option>
                                        ))}
                                      </select>
                                      <span className="mt-1 block break-words text-[11px] leading-4 text-zinc-700">
                                        {[pricingDisplayName(line.childCategoryRow) || line.childCategoryRow.variant_name, line.childCategoryRow.dimension].filter(Boolean).join(" · ")}
                                      </span>
                                    </label>
                                    <label className="block">
                                      <span className="text-[10px] font-bold uppercase text-zinc-500">Category</span>
                                      <select
                                        value={line.childCategory}
                                        onChange={(event) => setSelectedLinkedFabricCategories((current) => ({ ...current, [line.instanceKey]: event.target.value }))}
                                        className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                      >
                                        {line.childCategoryColumns.map((category) => (
                                          <option key={category} value={category}>
                                            {category} - {formatMoney(line.childCategoryRow?.currency ?? line.childTemplate.currency, numberValue(line.childCategoryRow?.prices?.[category]))}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  </div>
                                ) : activeVariantRows(line.childTemplate.variant_pricing).length ? (
                                  <label className="mt-2 block">
                                    <span className="text-[10px] font-bold uppercase text-zinc-500">Variant</span>
                                    <select
                                      value={line.childVariantRow?.id ?? ""}
                                      onChange={(event) => setSelectedLinkedVariants((current) => ({ ...current, [line.instanceKey]: event.target.value }))}
                                      className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                    >
                                      {linkedRowOptions(line.childVariantRows, (row, index) => (
                                        <option key={row.id ?? index} value={row.id ?? `linked-variant-${index}`}>
                                          {pricingOptionLabel({
                                            currency: row.currency ?? line.childTemplate.currency,
                                            dimension: row.dimension,
                                            displayName: pricingDisplayName(row),
                                            price: numberValue(row.price),
                                          })}
                                        </option>
                                      ))}
                                    </select>
                                    {line.childVariantRow ? (
                                      <span className="mt-1 block break-words text-[11px] leading-4 text-zinc-700">
                                        {[pricingDisplayName(line.childVariantRow) || line.childVariantRow.variant_name, line.childVariantRow.dimension, formatMoney(line.childVariantRow.currency ?? line.childTemplate.currency, numberValue(line.childVariantRow.price))].filter(Boolean).join(" · ")}
                                      </span>
                                    ) : null}
                                  </label>
                                ) : null}
                                  </div>
                                </div>
                                <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_90px] sm:items-end">
                                  <p className="text-xs text-zinc-600">
                                    Price: {formatMoney(line.currency, line.unitPrice)}
                                  </p>
                                  <label className="block">
                                    <span className="text-[10px] font-bold uppercase text-zinc-500">Qty</span>
                                    <input
                                      type="number"
                                      min={0}
                                      step={1}
                                      value={line.qty}
                                      onChange={(event) => setLinkedProductQuantities((current) => ({ ...current, [line.instanceKey]: Math.max(0, Math.trunc(Number(event.target.value) || 0)) }))}
                                      className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                    />
                                  </label>
                                </div>
                                {(() => {
                                  const warning = linkedFinishQtyWarning(line.qty, linkedFinishesByInstance[line.instanceKey]?.length ?? 0);
                                  return warning ? <p role="status" className="mt-2 text-xs font-semibold text-amber-700">{warning}</p> : null;
                                })()}
                                {(() => {
                                  const links = templateMaterialGroups.filter((link) => link.product_template_id === line.childTemplate.id);
                                  if (!links.length) return null;
                                  const linkIds = new Set(links.map((link) => link.id));
                                  const choices = linkedFinishesByInstance[line.instanceKey] ?? [];
                                  const names = choices.slice(0, 2).map(([, id]) => {
                                    const material = finishMaterialsById.get(id);
                                    return material ? [material.material_code, material.material_name].filter(Boolean).join(" ") : "Unavailable finish";
                                  });
                                  if (choices.length > 2) names.push(`+${choices.length - 2} more`);
                                  return (
                                    <LinkedFinishSection key={replay?.key ?? 0} summary={names.join(", ")}>
                                      <LinkedFinishSelectionsEditor
                                        brands={finishBrands}
                                        initialBrandId={line.childTemplate.brand_id}
                                        choices={choices}
                                        materialGroups={materialGroups}
                                        materials={materials}
                                        quotationId={quotationId}
                                        templateMaterialGroups={links}
                                        templateMaterialGroupItems={templateMaterialGroupItems.filter((item) => linkIds.has(item.product_template_material_group_id))}
                                        onChange={(rows) => {
                                          const next = rows.flatMap((row): LinkedFinishChoice[] =>
                                            row.product_template_material_group_id && row.brand_material_id
                                              ? [[row.product_template_material_group_id, row.brand_material_id]]
                                              : [],
                                          );
                                          setLinkedFinishesByInstance((current) => ({ ...current, [line.instanceKey]: next }));
                                        }}
                                      />
                                    </LinkedFinishSection>
                                  );
                                })()}
                                {line.childAccessoryGroups.length ? (
                                  <div className="mt-3 space-y-2 border-t border-zinc-200 pt-3">
                                    {!linkedAccessoryPopupBlockReason(line.childAccessoryGroups) ? (() => {
                                      // The popup starts from the picks plus the defaults the screen already got (shown in the summary).
                                      const kept = linkedAccessoriesToKeep(linkedAccessoryQuantities[line.instanceKey], linkedPerScreenFixedQuantities[line.instanceKey], line.autoAccessoryQuantities);
                                      const savedQuantities = kept.accessoryQuantities;
                                      const loadedLinkedRowReferences = linkedRowReferencesByTemplate[line.childTemplate.id];
                                      const selected = line.selectedAccessories.map(({ accessory, qty }) => ({ name: linkedAccessoryName(accessory), quantity: qty }));
                                      return <>
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <p className="min-w-0 break-words text-xs font-bold uppercase tracking-wide text-zinc-700">{line.childTemplate.template_name} Accessories / Optional Items</p>
                                          <button type="button" onClick={() => {
                                            setDiagramPreview(null);
                                            setLinkedAccessoryPopupKey(line.instanceKey);
                                          }} className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:border-emerald-900 hover:text-emerald-900">Edit accessories</button>
                                        </div>
                                        <p className="break-words text-xs text-zinc-600">{linkedAccessorySummaryText(selected)}</p>
                                        {line.qty > 0 ? line.missingRequiredAccessories.map((missing) => (
                                          <p key={missing.groupId} role="status" className="text-xs font-semibold text-amber-700">{missing.message}. Use Edit accessories.</p>
                                        )) : null}
                                        {linkedAccessoryPopupKey === line.instanceKey ? (
                                          <LinkedAccessoryPopup
                                            title={line.instance.label.trim() || line.link.label || line.childTemplate.template_name}
                                            groups={line.childAccessoryGroups}
                                            row={linkedAccessoryRow(line)}
                                            instanceQuantity={line.qty}
                                            perScreenFixedQuantities={kept.perScreenFixedQuantities}
                                            savedQuantities={savedQuantities}
                                            savedCategories={linkedAccessoryCategories[line.instanceKey]}
                                            money={(amount) => formatMoney(line.currency, amount)}
                                            renderFields={(props) => <AccessoryConfigurationFields {...props}
                                              groups={line.childAccessoryGroups}
                                              categoryChoice={(_groupId, itemId) => props.categories[itemId]}
                                              onCategoryChange={(_groupId, itemId, categoryId) => props.onCategoryChange(itemId, categoryId)}
                                              rowCurrency={line.currency}
                                              rowReferences={loadedLinkedRowReferences?.templateId === line.childTemplate.id ? loadedLinkedRowReferences.images : {}}
                                              onViewDiagram={(item, url) => setDiagramPreview({
                                                label: "Accessory diagram",
                                                templateId: line.childTemplate.id,
                                                linkedInstanceKey: line.instanceKey,
                                                title: [item.item_name || "Accessory", item.supplier_price_list_code, item.dimension].filter(Boolean).join(" — "),
                                                url,
                                              })}
                                              onResetRequired={() => {}}
                                            />}
                                            onClose={() => setLinkedAccessoryPopupKey(null)}
                                            onApply={(accessoryQuantities, categories, perScreenFixedQuantities) => {
                                              setLinkedPerScreenFixedQuantities((current) => ({ ...current, [line.instanceKey]: perScreenFixedQuantities }));
                                              setLinkedAccessoryCategories((current) => ({ ...current, [line.instanceKey]: categories }));
                                              setLinkedAccessoryQuantities((current) => ({ ...current, [line.instanceKey]: accessoryQuantities }));
                                              setLinkedAccessoryPopupKey(null);
                                            }}
                                          />
                                        ) : null}
                                      </>;
                                    })() : <>
                                    <p className="text-[11px] text-zinc-500">Classic accessory list: {linkedAccessoryPopupBlockReason(line.childAccessoryGroups)}</p>
                                    <LinkedAccessoryList
                                      key={line.instanceKey}
                                      title={`${line.childTemplate.template_name} Accessories / Optional Items`}
                                      groups={line.childAccessoryGroups}
                                      quantities={linkedAccessoryQuantities[line.instanceKey] ?? {}}
                                      selectedRow={line.childCategoryRow?.id
                                        ? { kind: "price_matrix", rowId: line.childCategoryRow.id }
                                        : line.childVariantRow?.id ? { kind: "base_model", rowId: line.childVariantRow.id } : null}
                                      ownRowIds={[...line.childCategoryGroups.flatMap((group) => group.items ?? []), ...line.childAllVariantRows].flatMap((row) => row.id ?? [])}
                                      priceLabel={(accessory) => formatMoney(accessory.currency ?? line.currency, numberValue(accessory.price))}
                                      GroupHeader={AccessoryGroupHeader}
                                      onQuantityChange={(id, quantity) =>
                                        setLinkedAccessoryQuantities((current) => ({
                                          ...current,
                                          [line.instanceKey]: { ...(current[line.instanceKey] ?? {}), [id]: quantity },
                                        }))
                                      }
                                    />
                                    </>}
                                    {line.qty > 0 ? (
                                      <div className="rounded-md border border-zinc-200 bg-white p-2 text-xs leading-5 text-zinc-600">
                                        <p>Linked screen total: {formatMoney(line.currency, line.baseLineTotal)}</p>
                                        <p>Accessories: {formatMoney(line.currency, line.matchingAccessoryTotal)}</p>
                                        <p className="font-semibold text-zinc-900">
                                          Total: {formatMoney(line.currency, line.baseLineTotal + line.matchingAccessoryTotal)}
                                        </p>
                                        {line.hasMixedAccessoryCurrencies ? (
                                          <p className="text-amber-700">
                                            Mixed currencies detected in linked accessories. Review conversion before adding.
                                          </p>
                                        ) : null}
                                      </div>
                                    ) : null}
                                  </div>
                                ) : null}
                                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                  {added ? (
                                    <button
                                      type="button"
                                      onClick={() => setExpandedLinkedInstances((current) => ({ ...current, [line.instanceKey]: false }))}
                                      className="rounded-md border border-emerald-900 bg-emerald-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-800"
                                    >
                                      Done
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => applyLinkedAdd(line, line.instanceKey, linkedStored(line.instanceKey))}
                                      className="rounded-md border border-emerald-900 bg-emerald-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-800"
                                    >
                                      + Add {label}
                                    </button>
                                  )}
                                  {canRemove ? (
                                    <button type="button" onClick={() => removeLinkedLine(line)} className="text-[11px] font-semibold text-red-700 hover:text-red-800">
                                      Remove
                                    </button>
                                  ) : null}
                                </div>
                              </fieldset>
                              {addAnother}
                              </Fragment>
                              );
                            })}
                          </details>
                        ) : null}
                        {groupedOptions.size ? (
                          <div className="mt-3 grid gap-2 md:grid-cols-2">
                            {Array.from(groupedOptions.entries())
                              .sort(([leftKey], [rightKey]) => {
                                const [leftType] = leftKey.split(":");
                                const [rightType] = rightKey.split(":");

                                return (
                                  optionTypeOrder.indexOf(leftType) -
                                  optionTypeOrder.indexOf(rightType)
                                );
                              })
                              .map(([groupKey, groupOptions]) => {
                                const [optionType, componentGroup] = groupKey.split(":");
                                const selectedValue = templateSelections[groupKey];
                                const accessoryOptions = groupOptions.filter(
                                  (option) =>
                                    deskingRole(option) === "accessory" ||
                                    (isDesking && option.option_type === "linked_addon"),
                                );
                                const selectableOptions = groupOptions.filter(
                                  (option) =>
                                    deskingRole(option) !== "accessory" &&
                                    !(isDesking && option.option_type === "linked_addon"),
                                );

                                if (isDesking && accessoryOptions.length) {
                                  return (
                                    <fieldset
                                      key={groupKey}
                                      className="border border-zinc-200 bg-zinc-50 p-2"
                                    >
                                      <legend className="px-1 text-[10px] font-bold uppercase text-zinc-500">
                                        Accessories: {componentGroup}
                                      </legend>
                                      {selectableOptions.length ? (
                                        <label className="mt-1 block">
                                          <span className="text-[10px] font-bold uppercase text-zinc-500">
                                            Base selection
                                          </span>
                                          <select
                                            value={
                                              typeof selectedValue === "string"
                                                ? selectedValue
                                                : selectableOptions.find((option) => option.is_default_selected)?.id ??
                                                  selectableOptions[0]?.id ??
                                                  ""
                                            }
                                            onChange={(event) =>
                                              setSelectedOptions((current) => ({
                                                ...current,
                                                [template.id]: {
                                                  ...(current[template.id] ?? {}),
                                                  [groupKey]: event.target.value,
                                                },
                                              }))
                                            }
                                            className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                          >
                                            <option value="">No selection</option>
                                            {selectableOptions.map((option) => (
                                              <option key={option.id} value={option.id}>
                                                {option.component_name}
                                                {option.unit_price > 0
                                                  ? ` (+${formatMoney(option.currency, option.unit_price)})`
                                                  : ""}
                                              </option>
                                            ))}
                                          </select>
                                        </label>
                                      ) : null}
                                      <div className="mt-2 space-y-2">
                                        {accessoryOptions.map((option) => (
                                          <label
                                            key={option.id}
                                            className="block text-xs text-zinc-700"
                                          >
                                            <span className="font-medium">
                                              {option.component_name}
                                              {option.unit_price > 0
                                                ? ` (+${formatMoney(option.currency, option.unit_price)} each)`
                                                : ""}
                                            </span>
                                            <input
                                              type="number"
                                              min={0}
                                              step={1}
                                              value={templateAccessoryQuantities[option.id] ?? 0}
                                              onChange={(event) =>
                                                setAccessoryQuantities((current) => ({
                                                  ...current,
                                                  [template.id]: {
                                                    ...(current[template.id] ?? {}),
                                                    [option.id]: Math.max(
                                                      0,
                                                      Math.trunc(Number(event.target.value) || 0),
                                                    ),
                                                  },
                                                }))
                                              }
                                              className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                            />
                                          </label>
                                        ))}
                                      </div>
                                    </fieldset>
                                  );
                                }

                                if (optionType === "linked_addon") {
                                  const checkedIds = Array.isArray(selectedValue)
                                    ? selectedValue
                                    : groupOptions
                                        .filter((option) => option.is_default_selected)
                                        .map((option) => option.id);

                                  return (
                                    <fieldset
                                      key={groupKey}
                                      className="border border-zinc-200 bg-zinc-50 p-2"
                                    >
                                      <legend className="px-1 text-[10px] font-bold uppercase text-zinc-500">
                                        {optionTypeLabels.get(optionType) ?? "Option"}: {componentGroup}
                                      </legend>
                                      <div className="mt-1 space-y-1">
                                        {groupOptions.map((option) => (
                                          <label
                                            key={option.id}
                                            className="flex items-start gap-2 text-xs text-zinc-700"
                                          >
                                            <input
                                              type="checkbox"
                                              checked={checkedIds.includes(option.id)}
                                              onChange={(event) => {
                                                const nextIds = event.target.checked
                                                  ? [...checkedIds, option.id]
                                                  : checkedIds.filter((id) => id !== option.id);

                                                setSelectedOptions((current) => ({
                                                  ...current,
                                                  [template.id]: {
                                                    ...(current[template.id] ?? {}),
                                                    [groupKey]: nextIds,
                                                  },
                                                }));
                                              }}
                                              className="mt-0.5 h-4 w-4 rounded border-zinc-300"
                                            />
                                            <span>
                                              {option.component_name}
                                              {option.unit_price > 0
                                                ? ` (+${formatMoney(option.currency, option.unit_price)})`
                                                : ""}
                                            </span>
                                          </label>
                                        ))}
                                      </div>
                                    </fieldset>
                                  );
                                }

                                return (
                                  <label key={groupKey} className="block">
                                    <span className="text-[10px] font-bold uppercase text-zinc-500">
                                      {groupOptions.some((option) => deskingRole(option) === "base_size")
                                        ? "Size"
                                        : groupOptions.some((option) => deskingRole(option) === "cluster_type")
                                          ? "Workstation Type"
                                          : `${optionTypeLabels.get(optionType) ?? "Option"}: ${componentGroup}`}
                                    </span>
                                    <select
                                      value={
                                        typeof selectedValue === "string"
                                          ? selectedValue
                                          : groupOptions.find((option) => option.is_default_selected)?.id ??
                                            (isDesking &&
                                            groupOptions.some((option) =>
                                              ["base_size", "cluster_type"].includes(deskingRole(option)),
                                            )
                                              ? groupOptions[0]?.id ?? ""
                                              : "")
                                      }
                                      onChange={(event) =>
                                        setSelectedOptions((current) => ({
                                          ...current,
                                          [template.id]: {
                                            ...(current[template.id] ?? {}),
                                            [groupKey]: event.target.value,
                                          },
                                        }))
                                      }
                                      className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                    >
                                      <option value="">No selection</option>
                                      {groupOptions.map((option) => (
                                        <option key={option.id} value={option.id}>
                                          {option.component_name}
                                          {option.unit_price > 0
                                            ? ` (+${formatMoney(option.currency, option.unit_price)})`
                                            : ""}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                );
                              })}
                          </div>
                        ) : null}
                            </div>
                          </section>
                          <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
                            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                                  Pricing and details
                                </p>
                              </div>
                            </div>
                            <div className="grid gap-4 lg:grid-cols-2">
                              <div className="min-w-0 space-y-3">
                                <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-600">Price</p>
                        {hasMixedAccessoryCurrencies ? (
                          <p className="text-xs leading-5 text-amber-700">
                            Mixed-currency add-ons use the conversion rates below.
                          </p>
                        ) : null}
                            {hasMixedLinkedProductCurrencies ? (
                              <p className="text-xs leading-5 text-amber-700">
                                Mixed-currency linked products use the conversion rates below.
                              </p>
                            ) : null}
                            <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-left text-xs leading-5 text-zinc-700">
                              <p className="font-bold uppercase text-zinc-500">Source Currency Total</p>
                              <p className="text-[10px] font-normal normal-case text-zinc-500">Exact configured unit in source currency, before conversion and quotation rounding.</p>
                              {sourceTotalsList.map((line) => (
                                <p key={line.currency}>
                                  {line.currency} subtotal: {formatMoney(line.currency, line.amount)}
                                </p>
                              ))}
                            </div>
                            {nonAedCurrencies.length ? (
                              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-xs leading-5 text-amber-900">
                                <p className="font-bold uppercase">
                                  {usesWorkstationFlow ? "5. Currency conversion" : "Currency Conversion"}
                                </p>
                            {Array.from(originalCurrencyTotals.entries()).map(([currency, amount]) => (
                              <p key={currency}>
                                {currency} total: {formatMoney(currency, amount)}
                              </p>
                            ))}
                            {nonAedCurrencies.map((currency) => (
                              <div key={currency}>
                                <label className="block">
                                  <span className="text-[10px] font-bold uppercase">
                                    {currency} to AED rate
                                  </span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.0001"
                                    placeholder={currency === "USD" ? "3.67" : currency === "EUR" ? "4.10" : ""}
                                    value={templateExchangeRates[currency] ?? ""}
                                    aria-describedby={defaultedCurrencies.has(currency) ? `${exchangeRateHelpId}-${currency}` : undefined}
                                    onChange={(event) =>
                                      setExchangeRates((current) => ({
                                        ...current,
                                        [template.id]: {
                                          ...(current[template.id] ?? {}),
                                          [currency]: event.target.value,
                                        },
                                      }))
                                    }
                                    className="mt-1 h-8 w-full border border-amber-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                  />
                                </label>
                                {defaultedCurrencies.has(currency) ? (
                                  <p id={`${exchangeRateHelpId}-${currency}`}>Default rate from settings</p>
                                ) : null}
                              </div>
                            ))}
                            {missingExchangeRate ? (
                              <p>Enter an exchange rate for {missingExchangeRateCurrencyList.join(", ")} to calculate the AED total.</p>
                            ) : (
                              <p className="font-semibold">
                                Converted final: {formatRuleMoney(pricingRule, "AED", convertedPreviewTotal)}
                              </p>
                            )}
                          </div>
                        ) : null}
                        <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-left text-xs leading-5 text-zinc-700">
                          <p className="font-bold uppercase text-zinc-500">
                            {usesWorkstationFlow ? "6. Pricing / Discount" : "Pricing / Discount"}
                          </p>
                          <AnnouncedPriceTick announcement={activeAnnouncement} checked={Boolean(announcedChange)} upliftedTotals={announcedChange?.uplifted} blockedReason={announcedBlocked ? "You kept the current quote price, so the announced change is not added." : null} formatAmount={(currency, amount) => formatMoney(currency, amount)} onChange={(checked) => setAnnouncedTicks((current) => ({ ...current, [template.id]: checked }))} />
                          {announcedChange && activeAnnouncement ? <input type="hidden" name="announced_notice_id" value={activeAnnouncement.id} /> : null}
                          <p>{missingExchangeRate && (!reconfigure || useCandidatePrice) ? "Quotation unit price: awaiting exchange rate" : "U.Price: " + formatPreviewAmount(reconfiguredPricing?.unitPrice ?? effectiveQuoteUnitPrice)}</p>
                          {needsUpdatedPriceDecision ? (
                            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                              <p className="font-semibold">
                                Price updated. Apply updated price to this selected quotation item?
                              </p>
                              <p className="mt-1">
                                Current quote price: {formatRuleMoney(pricingRule, previewCurrency, previousQuotedPrice ?? effectiveQuoteUnitPrice)}
                              </p>
                              <p>
                                Updated source price: {formatRuleMoney(pricingRule, previewCurrency, pendingUpdatedPrice)}
                              </p>
                              <div className="mt-2 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTemplatePriceOverrides((current) => ({
                                      ...current,
                                      [template.id]: undefined,
                                    }));
                                    setPendingPriceUpdateChoice(null);
                                  }}
                                  className="rounded-md border border-emerald-700 bg-emerald-900 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-emerald-800"
                                >
                                  Apply Updated Price
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTemplatePriceOverrides((current) => ({
                                      ...current,
                                      [template.id]: previousQuotedPrice ?? effectiveQuoteUnitPrice,
                                    }));
                                    setPendingPriceUpdateChoice(null);
                                  }}
                                  className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-700 transition hover:border-zinc-400"
                                >
                                  Keep Current Quote Price
                                </button>
                              </div>
                            </div>
                          ) : null}
                          <label className="block">
                            <span className="text-[10px] font-bold uppercase text-zinc-500">Discount Type</span>
                            <select
                              value={selectedDiscountType}
                              disabled={Boolean(reconfigure)}
                              onChange={(event) =>
                                setDiscountTypes((current) => ({
                                  ...current,
                                  [template.id]: event.target.value,
                                }))
                              }
                              className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                            >
                              <option value="none">None</option>
                              <option value="amount">Amount</option>
                              <option value="percent">Percent</option>
                            </select>
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-bold uppercase text-zinc-500">Discount</span>
                            <input
                              type="number"
                              min={0}
                              max={selectedDiscountType === "percent" ? 100 : undefined}
                              step="0.01"
                              disabled={Boolean(reconfigure) || selectedDiscountType === "none"}
                              value={selectedDiscountType === "none" ? "" : discountValues[template.id] ?? ""}
                              onChange={(event) =>
                                setDiscountValues((current) => ({
                                  ...current,
                                  [template.id]: event.target.value,
                                }))
                              }
                              className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800 disabled:bg-zinc-100"
                            />
                          </label>
                          <p>
                            Discount: {selectedDiscountType === "percent" ? `${selectedDiscountValue}% / ` : ""}
                            {formatPreviewAmount(reconfiguredPricing?.discountAmount ?? unitDiscountAmount)}
                          </p>
                          <p>Net Price: {formatPreviewAmount(reconfiguredPricing?.netPrice ?? netPricePreview)}</p>
                          <p>Net Total: {formatPreviewAmount(reconfiguredPricing?.netTotal ?? netTotalPreview)}</p>
                        </div>
                              </div>
                              <div className="min-w-0 space-y-3">
                                <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-600">Product details</p>
                              <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-left text-xs leading-5 text-zinc-700">
                                <label className="block">
                                  <span className="text-[10px] font-bold uppercase text-zinc-500">Dimensions</span>
                                  <input value={configuredDimensions[template.id] ?? localDimension ?? ""} onFocus={() => setDimensionBeforeEditing({ templateId: template.id, value: configuredDimensionEditedByTemplate[template.id] ? configuredDimensions[template.id] : undefined })} onChange={(event) => { setConfiguredDimensions((current) => ({ ...current, [template.id]: event.target.value })); setConfiguredDimensionEditedByTemplate((current) => ({ ...current, [template.id]: true })); }} onBlur={() => { const previous = dimensionBeforeEditing; setConfiguredDimensions((current) => { if (current[template.id]?.trim()) return current; const next = { ...current }; if (previous?.templateId === template.id && previous.value?.trim()) next[template.id] = previous.value; else delete next[template.id]; return next; }); }} placeholder="e.g. 240x120x75 cmH" className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                                  <button type="button" onClick={() => { setConfiguredDimensions((current) => { const next = { ...current }; delete next[template.id]; return next; }); setConfiguredDimensionEditedByTemplate((current) => ({ ...current, [template.id]: false })); }} className="mt-1 font-semibold text-emerald-900">Reset to product default</button>
                                </label>
                                <label className="block">
                                  <span className="text-[10px] font-bold uppercase text-zinc-500">Brand</span>
                                  <input value={quotationBrands[template.id] ?? brandNameById.get(template.brand_id) ?? ""} onChange={(event) => setQuotationBrands((current) => ({ ...current, [template.id]: event.target.value }))} onBlur={() => setQuotationBrands((current) => current[template.id]?.trim() ? current : { ...current, [template.id]: brandNameById.get(template.brand_id) ?? "" })} className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                                </label>
                                <label className="block">
                                  <span className="text-[10px] font-bold uppercase text-zinc-500">Country of Origin</span>
                                  <input value={quotationOrigins[template.id] ?? originSnapshot ?? ""} onChange={(event) => setQuotationOrigins((current) => ({ ...current, [template.id]: event.target.value }))} onBlur={() => setQuotationOrigins((current) => current[template.id]?.trim() ? current : { ...current, [template.id]: originSnapshot ?? "" })} className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                                </label>
                              </div>
                              <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-left text-xs leading-5 text-zinc-700">
                                <p className="font-bold uppercase text-zinc-500">Final Details</p>
                                <p className="font-bold uppercase text-zinc-500">Final Specification</p>
                                <div className="space-y-1 rounded-lg border border-zinc-200 bg-white p-3">
                                  <p className="font-semibold text-zinc-950">{templateSelectionName(template)}</p>
                                  {template.internal_selection_name ? (
                                    <p className="text-zinc-500">Quote name: {template.template_name}</p>
                                  ) : null}
                                  <textarea
                                    name="final_specification_override"
                                    value={finalSpecification ?? ""}
                                    onChange={(event) => {
                                      setFinalSpecifications((current) => ({
                                        ...current,
                                        [template.id]: event.target.value,
                                      }));
                                      setFinalSpecificationEditedByTemplate((current) => ({
                                        ...current,
                                        [template.id]: true,
                                      }));
                                    }}
                                    placeholder="Enter final specification for this quotation item"
                                    rows={8}
                                    className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs leading-5 text-zinc-700 outline-none focus:border-emerald-800"
                                  />
                                  {finalSpecificationWasEdited ? (
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-700">
                                      <p>Specification was manually edited. Review if selections changed.</p>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setFinalSpecifications((current) => ({
                                            ...current,
                                            [template.id]: generatedFinalSpecification,
                                          }));
                                          setFinalSpecificationEditedByTemplate((current) => ({
                                            ...current,
                                            [template.id]: false,
                                          }));
                                        }}
                                        className="font-semibold text-emerald-900 transition hover:text-emerald-700"
                                      >
                                        Reset to generated specification
                                      </button>
                                    </div>
                                  ) : (
                                    <p className="text-[11px] text-zinc-500">
                                      This only updates the current quotation item. Template specification stays unchanged.
                                    </p>
                                  )}
                                  <FinalSpecificationAiControl
                                    check={{
                                      brand: brandNameById.get(template.brand_id),
                                      origin: originSnapshot,
                                      finishTerms: selectedFinishes.flatMap((finish) => [finish.finish_code, finish.finish_name]).filter((term): term is string => Boolean(term)),
                                    }}
                                    request={finalSpecificationAiRequest}
                                    onUseSuggestion={(specification) => {
                                      setFinalSpecifications((current) => ({
                                        ...current,
                                        [template.id]: keepDimensionLine(finalSpecification ?? null, specification),
                                      }));
                                      setFinalSpecificationEditedByTemplate((current) => ({
                                        ...current,
                                        [template.id]: true,
                                      }));
                                    }}
                                  />
                                </div>
                              </div>
                              </div>
                            </div>
                          </section>
                        </div>
                        <aside className="xl:sticky xl:top-24 xl:self-start">
                          <div className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
                            <div className="grid gap-1">
                              <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                                Quotation Preview / Summary
                              </p>
                              <p className="text-xs leading-5 text-zinc-500">
                                Review the exact selected items, source totals, conversion, discount, and specification before adding.
                              </p>
                            </div>
                            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                              <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-600">
                                Selected items
                              </p>
                              {nativeSystem.selected ? (
                                <div className="rounded-lg border border-zinc-200 bg-white p-3 text-xs leading-5 text-zinc-700">
                                  <p className="text-[10px] font-bold uppercase tracking-wide text-zinc-500">System / Base</p>
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                      <p className="font-semibold text-zinc-950">{pricingDisplayName(nativeSystem.selected.row) || nativeSystem.selected.row.variant_name}</p>
                                      {nativeSystem.selected.row.supplier_price_list_code ? <p className="text-zinc-500">Supplier Code: {nativeSystem.selected.row.supplier_price_list_code}</p> : null}
                                      {nativeSystem.selected.row.dimension ? <p className="text-zinc-500">Dimension: {nativeSystem.selected.row.dimension}</p> : null}
                                    </div>
                                    <div className="shrink-0 text-right">
                                      <p>{formatMoney(nativeSystem.selected.row.currency ?? rowCurrency, systemContribution.unitPrice)} x {systemQuantity}</p>
                                      <p className="font-semibold text-zinc-950">{formatMoney(nativeSystem.selected.row.currency ?? rowCurrency, systemContribution.amount)}</p>
                                    </div>
                                  </div>
                                </div>
                              ) : null}
                              {nativeSystem.active ? <p className="text-[10px] font-bold uppercase tracking-wide text-zinc-500">Main Product</p> : null}
                              <div className="rounded-lg border border-zinc-200 bg-white p-3 text-xs leading-5 text-zinc-700">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                    <p className="font-semibold text-zinc-950">{templateSelectionName(template)}</p>
                                    {template.internal_selection_name ? (
                                      <p className="text-zinc-500">Quote name: {template.template_name}</p>
                                    ) : null}
                                    <p>{mainItemLabel}</p>
                                    {mainItemDimension ? (
                                      <p className="text-zinc-500">Dimension: {mainItemDimension}</p>
                                    ) : null}
                                  </div>
                                  <div className="shrink-0 text-right">
                                    <p>{formatMoney(mainItemCurrency, mainItemUnitPrice)} x 1</p>
                                    <p className="font-semibold text-zinc-950">
                                      {formatMoney(mainItemCurrency, mainItemUnitPrice)}
                                    </p>
                                  </div>
                                </div>
                              </div>
                              {additionalClusterLine ? (
                                <div className="rounded-lg border border-zinc-200 bg-white p-3 text-xs leading-5 text-zinc-700">
                                  <div className="flex items-start justify-between gap-3">
                                    <div>
                                      <p className="font-semibold text-zinc-950">{additionalClusterLine.label}</p>
                                      <p>Qty: {additionalClusterLine.qty}</p>
                                    </div>
                                    <div className="shrink-0 text-right">
                                      <p>{formatMoney(additionalClusterLine.currency, additionalClusterLine.unitPrice)} each</p>
                                      <p className="font-semibold text-zinc-950">
                                        {formatMoney(additionalClusterLine.currency, additionalClusterLine.total)}
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              ) : null}
                              {workstationOptionalLine ? (
                                <div className="rounded-lg border border-zinc-200 bg-white p-3 text-xs leading-5 text-zinc-700">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                      <p className="font-semibold text-zinc-950">Optional item</p>
                                      <p>{workstationOptionalLine.label}</p>
                                      {workstationOptionalLine.supplierCode ? (
                                        <p className="text-zinc-500">
                                          <span className="font-semibold text-zinc-700">Supplier Code:</span> {workstationOptionalLine.supplierCode}
                                        </p>
                                      ) : null}
                                      {workstationOptionalLine.detail ? (
                                        <p className="text-zinc-500">{workstationOptionalLine.detail}</p>
                                      ) : null}
                                    </div>
                                    <div className="shrink-0 text-right">
                                      <p>{formatMoney(workstationOptionalLine.currency, workstationOptionalLine.unitPrice)} x 1</p>
                                      <p className="font-semibold text-zinc-950">
                                        {formatMoney(workstationOptionalLine.currency, workstationOptionalLine.total)}
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              ) : null}
                              {overriddenRequiredComponents.length ? <p className="text-[10px] font-semibold text-amber-700">Required component overridden</p> : null}
                              {[{ title: "Required Components", lines: pricingAccessorySummary.filter((line) => line.required) }, { title: "Accessories / Optional Items", lines: pricingAccessorySummary.filter((line) => !line.required) }].map((section) => section.lines.length ? (
                                <div key={section.title} className="space-y-2">
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                                    {section.title}
                                  </p>
                                  {section.lines.map((line) => (
                                    <div
                                      key={`${line.label}-${line.detail}-${line.qty}`}
                                      className="rounded-lg border border-zinc-200 bg-white p-3 text-xs leading-5 text-zinc-700"
                                    >
                                      <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                          <p className="font-semibold text-zinc-950">{line.label}</p>
                                          {line.supplierCode ? (
                                            <p className="text-zinc-500">
                                              <span className="font-semibold text-zinc-700">Supplier Code:</span> {line.supplierCode}
                                            </p>
                                          ) : null}
                                          {line.dimension ? <p className="text-zinc-500"><span className="font-semibold text-zinc-700">Size:</span> {line.dimension}</p> : null}
                                          {line.detail ? <p className="text-zinc-500">{line.detail}</p> : null}
                                        </div>
                                        <div className="shrink-0 text-right">
                                          <p>{formatMoney(line.currency, line.unitPrice)} x {line.qty}</p>
                                          <p className="font-semibold text-zinc-950">
                                            {formatMoney(line.currency, line.total)}
                                          </p>
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : null)}
                              {linkedProductSummary.length ? (
                                <div className="space-y-2">
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                                    Linked Products / Screens
                                  </p>
                                  {linkedProductSummary.map((line) => (
                                    <div
                                      key={`${line.label}-${line.detail}-${line.qty}`}
                                      className="rounded-lg border border-zinc-200 bg-white p-3 text-xs leading-5 text-zinc-700"
                                    >
                                      <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                          <p className="font-semibold text-zinc-950">{line.label}</p>
                                          {line.supplierCode ? (
                                            <p className="text-zinc-500">
                                              <span className="font-semibold text-zinc-700">Supplier Code:</span> {line.supplierCode}
                                            </p>
                                          ) : null}
                                          {line.detail ? <p className="text-zinc-500">{line.detail}</p> : null}
                                        </div>
                                        <div className="shrink-0 text-right">
                                          <p>{formatMoney(line.currency, line.unitPrice)} x {line.qty}</p>
                                          <p className="font-semibold text-zinc-950">
                                            {formatMoney(line.currency, line.total)}
                                          </p>
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : null}
                              {linkedAccessorySummary.length ? (
                                <div className="space-y-2">
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                                    Linked Product Accessories
                                  </p>
                                  {linkedAccessorySummary.map((line) => (
                                    <div
                                      key={`${line.detail}-${line.label}-${line.qty}`}
                                      className="rounded-lg border border-zinc-200 bg-white p-3 text-xs leading-5 text-zinc-700"
                                    >
                                      <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                          <p className="font-semibold text-zinc-950">{line.label}</p>
                                          {line.supplierCode ? (
                                            <p className="text-zinc-500">
                                              <span className="font-semibold text-zinc-700">Supplier Code:</span> {line.supplierCode}
                                            </p>
                                          ) : null}
                                          {line.detail ? <p className="text-zinc-500">{line.detail}</p> : null}
                                        </div>
                                        <div className="shrink-0 text-right">
                                          <p>{formatMoney(line.currency, line.unitPrice)} x {line.qty}</p>
                                          <p className="font-semibold text-zinc-950">
                                            {formatMoney(line.currency, line.total)}
                                          </p>
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : null}
                              {selectedFinishSummary.length ? (
                                <details className="space-y-2">
                                  <summary className="cursor-pointer text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                                    Materials / Finishes ({selectedFinishSummary.length} selected)
                                  </summary>
                                  <div className="mt-2 rounded-lg border border-zinc-200 bg-white p-3 text-xs leading-5 text-zinc-700">
                                    {selectedFinishSummary.map((line) => (
                                      <p key={line}>{line}</p>
                                    ))}
                                  </div>
                                </details>
                              ) : null}
                            </div>
                            <div className="grid gap-1">
                              <p className="text-sm font-semibold text-zinc-950">
                                {formatRuleMoney(pricingRule, previewCurrency, effectiveQuoteUnitPrice)}
                              </p>
                              <PriceCheckBadge template={template} onSupplierStatus={updateSupplierStatus} />
                              <AnnouncedPriceBadge announcement={template.announced_price_change} />
                              {!template.supplier_family_price_loading && (!template.supplier_family_price_presentation || Boolean(template.supplier_family_price_presentation.actionHref)) && priceCheckState(template).tone === "warning" ? (
                                <>
                                  <p className="max-w-52 text-[11px] leading-4 text-amber-700">
                                    Please verify source price before finalizing quotation.
                                  </p>
                                  {/* Legacy manual price actions apply only to brands with no Supplier price list (no supplier presentation). */}
                                  {!template.supplier_family_price_presentation ? (
                                  <div className="mt-2 flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTemplateActionMessageById((current) => ({
                                          ...current,
                                          [template.id]: "",
                                        }));
                                        setTemplateEditor({
                                          currentPreviewUnitPrice: effectiveQuoteUnitPrice,
                                          mode: "price_check",
                                          templateId: template.id,
                                        });
                                      }}
                                      className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-amber-900 transition hover:border-amber-500"
                                    >
                                      Check / Update Price
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        startTemplateActionTransition(async () => {
                                          const formData = new FormData();
                                          formData.set("id", template.id);
                                          formData.set("price_check_note", "");
                                          const result = await markTemplatePriceCheckedForQuotationModal(formData);

                                          if (!result.ok || !result.template) {
                                            setTemplateActionMessageById((current) => ({
                                              ...current,
                                              [template.id]: result.message,
                                            }));
                                            return;
                                          }

                                          updateTemplateRecord(result.template as ProductLibraryTemplate);
                                        });
                                      }}
                                      disabled={isTemplateActionPending}
                                      className="rounded-md border border-emerald-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-emerald-900 transition hover:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                                    >
                                      {isTemplateActionPending ? "Saving..." : "Mark as Checked"}
                                    </button>
                                  </div>
                                  ) : null}
                                  {templateActionMessageById[template.id] ? (
                                    <p className="max-w-64 text-[11px] leading-4 text-red-700">
                                      {templateActionMessageById[template.id]}
                                    </p>
                                  ) : null}
                                </>
                              ) : null}
                            </div>
                            {derivedDesking ? (
                              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs leading-5 text-zinc-600">
                            {derivedDesking.clusterLabel ? (
                              <p>Selected size: {derivedDesking.sizeLabel}</p>
                            ) : null}
                            {derivedDesking.clusterLabel ? (
                              <p className="font-semibold text-zinc-950">
                                Cluster: {derivedDesking.clusterLabel}
                              </p>
                            ) : null}
                            {derivedDesking.layoutType ? (
                              <p>Layout: {derivedDesking.layoutType}</p>
                            ) : null}
                            {derivedDesking.dimension ? (
                              <p>Dimension: {derivedDesking.dimension}</p>
                            ) : null}
                            {configuredSpecification ? (
                              <p className="whitespace-pre-wrap">Specification: {configuredSpecification}</p>
                            ) : null}
                            <p>Price: {formatMoney(derivedDesking.mainCurrency, derivedDesking.unitPrice)}</p>
                            <p>Formula: {derivedDesking.formula}</p>
                            {derivedDesking.baseSupplierPriceListCode ? (
                              <p>Base supplier code: {derivedDesking.baseSupplierPriceListCode}</p>
                            ) : null}
                            {derivedDesking.additionalSupplierPriceListCode ? (
                              <p>Additional supplier code: {derivedDesking.additionalSupplierPriceListCode}</p>
                            ) : null}
                            {derivedDesking.finishNames.length ? (
                              <p>Finish: {derivedDesking.finishNames.join(", ")}</p>
                            ) : null}
                          </div>
                        ) : null}
                        {usesVariantPricing && selectedVariantRow ? (
                          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs leading-5 text-zinc-600">
                            <p className="font-semibold text-zinc-950">
                              Model: {pricingDisplayName(selectedVariantRow) || selectedVariantRow.variant_name}
                            </p>
                            {selectedVariantRow.variant_name && pricingDisplayName(selectedVariantRow) !== selectedVariantRow.variant_name ? (
                              <p>Variant Code: {selectedVariantRow.variant_name}</p>
                            ) : null}
                            {selectedVariantRow.supplier_price_list_code ? (
                              <p>Supplier Code: {selectedVariantRow.supplier_price_list_code}</p>
                            ) : null}
                            {selectedVariantRow.dimension ? (
                              <p>Dimension: {selectedVariantRow.dimension}</p>
                            ) : null}
                            <p>
                              Price: {formatMoney(selectedVariantRow.currency ?? template.currency, numberValue(selectedVariantRow.price))}
                            </p>
                            {selectedVariantRow.specification ? (
                              <p className="line-clamp-3">{selectedVariantRow.specification}</p>
                            ) : null}
                          </div>
                        ) : null}
                        {modularInUse ? (
                          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs leading-5 text-zinc-600">
                            <p className="font-semibold text-zinc-950">Modular configuration</p>
                            {!usesDirectModularPricing ? <p>Fabric / Category: {selectedFabricCategory}</p> : null}
                            {localDimension ? <p>Configured Dimension: {localDimension}</p> : null}
                            {configuredSpecification ? (
                              <p className="whitespace-pre-wrap">Specification: {configuredSpecification}</p>
                            ) : null}
                            {modularSummary.length ? (
                              <div className="mt-2 space-y-1">
                                {modularSummary.map((line) => (
                                  <p key={`${line.label}-${line.qty}-${line.supplierCode ?? ""}`}>
                                    {line.label} x{line.qty} - {formatMoney(line.currency, line.total)}
                                    {line.supplierCode ? ` (${line.supplierCode})` : ""}
                                  </p>
                                ))}
                              </div>
                            ) : (
                              <p className="mt-1 text-zinc-500">Select one or more modular items.</p>
                            )}
                          </div>
                        ) : null}
                        {usesWorkstationFlow && selectedWorkstationVariantRow ? (
                          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs leading-5 text-zinc-600">
                            <p className="font-semibold text-zinc-950">
                              Optional item: {pricingDisplayName(selectedWorkstationVariantRow) || selectedWorkstationVariantRow.variant_name}
                            </p>
                            {selectedWorkstationVariantRow.variant_name && pricingDisplayName(selectedWorkstationVariantRow) !== selectedWorkstationVariantRow.variant_name ? (
                              <p>Variant Code: {selectedWorkstationVariantRow.variant_name}</p>
                            ) : null}
                            {selectedWorkstationVariantRow.supplier_price_list_code ? (
                              <p>Supplier Code: {selectedWorkstationVariantRow.supplier_price_list_code}</p>
                            ) : null}
                            {selectedWorkstationVariantRow.dimension ? (
                              <p>Dimension: {selectedWorkstationVariantRow.dimension}</p>
                            ) : null}
                            <p>
                              Price: {formatMoney(selectedWorkstationVariantRow.currency ?? template.currency, numberValue(selectedWorkstationVariantRow.price))}
                            </p>
                            {selectedWorkstationVariantRow.specification ? (
                              <p className="line-clamp-3">{selectedWorkstationVariantRow.specification}</p>
                            ) : null}
                          </div>
                        ) : null}
                        {isDesking && !usesWorkstationFlow && !usesModularPricing ? (
                          <label className="block">
                            <span className="text-[10px] font-bold uppercase text-zinc-500">
                              Additional {derivedDesking?.clusterName ?? "CL2"} Quantity
                            </span>
                            <input
                              type="number"
                              min={0}
                              step={1}
                              value={additionalClusterQty}
                              onChange={(event) =>
                                setAdditionalClusterQuantities((current) => ({
                                  ...current,
                                  [template.id]: Math.max(
                                    0,
                                    Math.trunc(Number(event.target.value) || 0),
                                  ),
                                }))
                              }
                              className="mt-1 h-8 w-full border border-zinc-300 bg-white px-2 text-right text-xs outline-none focus:border-emerald-800"
                            />
                          </label>
                        ) : null}
                        {effectiveSelectedNames.length ? (
                          <p className="text-xs leading-5 text-zinc-500">
                            Selected: {effectiveSelectedNames.join(", ")}
                          </p>
                        ) : null}
                        {missingRequiredModularSelection ? (
                          <p className="text-xs leading-5 text-amber-700">
                            {modularCompositionIssue?.message ?? "Select at least one modular item to add this product."}
                          </p>
                        ) : null}
                        {!accessoryConfiguration.valid ? <AccessoryBlockedList entries={accessoryBlockedEntries(accessoryConfiguration.blockingRequirements, allAccessoryGroups, accessoryConfiguration.groups)} onOpen={openBlockedAccessoryGroup} /> : null}
                        {linkedMissingMessages.map((message) => <p key={message} role="status" className="text-xs font-semibold leading-5 text-amber-700">{message}</p>)}
                        {blockServerFinishAdd ? <p className="text-xs leading-5 text-amber-700">Use the local quotation builder to add linked screens with finishes.</p> : null}
                        {hasUnavailableSelectedPrice ? <p className="text-xs leading-5 text-amber-700">The selected category is unavailable for one or more selected modular items.</p> : null}
                        {missingConditionalModelSelection ? (
                          <p className="text-xs leading-5 text-amber-700">
                            {usesModularPricing ? "Select a modular item to configure required components and options." : usesWorkstationFlow ? "Select a workstation configuration to configure required components and options." : mixedFamilies ? (matrixFamilySelected ? MATRIX_FAMILY_MISSING_MESSAGE : "Select a valid Base/Model to configure required components and options.") : usesCategoryPricing ? "Select a valid Category / Matrix row to configure required components and options." : "Select a valid Base/Model to configure required components and options."}
                          </p>
                        ) : null}
                        {hasMixedOptionCurrencies ? (
                          <p className="text-xs leading-5 text-amber-700">
                            Mixed-currency advanced options should be reviewed manually.
                          </p>
                        ) : null}
                            <div className="sticky bottom-0 -mx-4 -mb-4 mt-1 border-t border-zinc-200 bg-white px-4 py-4">
                              {reconfigure && target && savedLine ? (
                                <button
                                  type="button"
                                  disabled={reconfigureBlocked}
                                  onClick={() => {
                                    if (reconfigureBlocked) return;
                                    if (!hasReconfigurationChanges) { closeSelector(); return; }
                                    const draft = reconfigurationDraft(target, {
                                      ...localProductItem,
                                      unit_price: reconfiguredUnitPrice,
                                      currency: reconfiguredCurrency,
                                      specification_snapshot: finalSpecificationWasEdited && savedFinalSpecification === reconfigureBaseline?.displayedSpec
                                        ? savedLine.specification_snapshot : localProductItem.specification_snapshot,
                                    }, changes);
                                    if (reconfigure.onUpdate(savedLine.id, draft, changes)) closeSelector();
                                    else setReconfigureError("This line changed or is no longer editable. Close and reopen it before saving.");
                                  }}
                                  className="h-10 w-full bg-emerald-900 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
                                >
                                  Update item
                                </button>
                              ) : isLocalMode ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                  onAddLocalItem?.(localProductItem);
                                  setHistoryClientFacing(null);
                                  setIsOpen(false);
                                }}
                                  disabled={missingExchangeRate || missingRequiredWorkstationSelection || missingRequiredSystemSelection || missingRequiredModularSelection || missingRequiredAccessorySelection || missingRequiredLinkedAccessory || needsUpdatedPriceDecision || hasUnavailableSelectedPrice}
                                  className="h-10 w-full bg-emerald-900 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
                                >
                                  Add to Local Workspace
                                </button>
                              ) : (
                                <button
                                  type="submit"
                                  disabled={missingExchangeRate || missingRequiredWorkstationSelection || missingRequiredSystemSelection || missingRequiredModularSelection || missingRequiredAccessorySelection || missingRequiredLinkedAccessory || needsUpdatedPriceDecision || hasUnavailableSelectedPrice || blockServerFinishAdd}
                                  className="h-10 w-full bg-emerald-900 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
                                >
                                  Add
                                </button>
                              )}
                              {!reconfigure ? <SaveToMyCollectionButton
                                defaultName={defaultSetupName({ mainCode: savedSetupState.mainCode, templateName: template.template_name })}
                                state={savedSetupState}
                                templateId={template.id}
                                blockedReason={missingRequiredLinkedAccessory ? linkedMissingMessages[0] : null}
                              /> : null}
                            </div>
                          </div>
                        </aside>
                        <div className="min-w-0 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
                          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                                Materials & Finishes
                              </p>
                              <p className="mt-1 text-xs leading-5 text-zinc-500">
                                {selectedFinishes.length
                                  ? "Review linked finishes, recommendations, and custom finish selections."
                                  : "No finishes selected yet. Use the compact selector below to add recommendations, browse materials, or set a custom finish."}
                              </p>
                            </div>
                          </div>
                          <input type="hidden" name="quotation_brand_override" value={quotationBrand ?? ""} />
                          <input type="hidden" name="quotation_origin_override" value={quotationOrigin ?? ""} />
                          <input type="hidden" name="quotation_dimension_override" value={hasConfiguredDimensionOverride ? configuredDimensions[template.id]?.trim() || "" : ""} />
                          <input type="hidden" name="quotation_id" value={quotationId} />
                          <input type="hidden" name="section_id" value={sectionId} />
                          <input type="hidden" name="template_id" value={template.id} />
                          {!isLocalMode ? (
                            <input type="hidden" name={LINE_RECIPE_FORM_FIELD} value={JSON.stringify(buildLineConfigurationRecipe(savedSetupState))} />
                          ) : null}
                          <input
                            type="hidden"
                            name="final_specification_was_edited"
                            value={finalSpecificationWasEdited ? "true" : "false"}
                          />
                          <input
                            type="hidden"
                            name="selected_template_image_path"
                            value={selectedImage}
                          />
                          <input type="hidden" name="return_to" value={returnTo} />
                          {effectiveSelectedIds.map((id) => (
                            <input
                              key={id}
                              type="hidden"
                              name="selected_component_id"
                              value={id}
                            />
                          ))}
                          {isDesking ? (
                            <input
                              type="hidden"
                              name="desking_additional_cluster_qty"
                              value={additionalClusterQty}
                            />
                          ) : null}
                          {derivedDesking && selectedSizeRow ? (
                            <>
                              <input type="hidden" name="desking_size_id" value={selectedSizeRow.id ?? ""} />
                              <input type="hidden" name="workstation_pricing_group_id" value={selectedWorkstationGroup?.id ?? ""} />
                            </>
                          ) : null}
                          {usesWorkstationFlow && selectedSizeRow ? (
                            <>
                              <input type="hidden" name="configured_dimension" value={configuredDimension} />
                              <input type="hidden" name="configured_specification" value={configuredSpecification} />
                              <input type="hidden" name="workstation_layout_type" value={selectedWorkstationLayout} />
                            </>
                          ) : null}
                          {usesCategoryPricing && selectedCategoryRow ? (
                            <>
                              <input type="hidden" name="category_pricing_group_id" value={selectedCategoryGroup?.id ?? ""} />
                              <input type="hidden" name="category_pricing_row_id" value={selectedCategoryRow.id ?? ""} />
                              <input type="hidden" name="category_pricing_category" value={selectedFabricCategory} />
                            </>
                          ) : null}
                          {modularInUse ? (
                            <>
                              <input type="hidden" name="modular_pricing_category" value={selectedFabricCategory} />
                              <input type="hidden" name="configured_dimension" value={configuredDimension} />
                              <input type="hidden" name="configured_specification" value={configuredSpecification} />
                              {selectedModularItems.map((line) => (
                                <input
                                  key={line.id}
                                  type="hidden"
                                  name="modular_item_selection"
                                  value={`${line.groupId}:${line.id}:${line.qty}`}
                                />
                              ))}
                            </>
                          ) : null}
                          {usesVariantPricing && nativeSystem.selected ? (<>
                            <input type="hidden" name="system_base_row_id" value={nativeSystem.selected.row.id ?? ""} />
                            <input type="hidden" name="system_base_quantity" value={systemQuantity} />
                          </>) : null}
                          {usesVariantPricing && selectedVariantRow ? (
                            <>
                              <input type="hidden" name="variant_pricing_group_id" value={selectedVariantGroup?.id ?? ""} />
                              <input type="hidden" name="variant_pricing_row_id" value={selectedVariantRow.id ?? ""} />
                            </>
                          ) : null}
                          {usesWorkstationFlow && selectedWorkstationVariantRow ? (
                            <input
                              type="hidden"
                              name="workstation_variant_pricing_row_id"
                              value={selectedWorkstationVariantRow.id ?? ""}
                            />
                          ) : null}
                          {selectedPricingAccessories.map((line) => (
                            <Fragment key={line.accessory.id ?? line.accessory.item_name}>
                              <input type="hidden" name="accessory_pricing_qty" value={`${line.accessory.id ?? line.accessory.item_name ?? ""}:${line.qty}`} />
                              {line.selectedCategory ? <input type="hidden" name="accessory_pricing_category" value={`${line.accessory.id ?? ""}:${line.selectedCategory.id}`} /> : null}
                            </Fragment>
                          ))}
                          {selectedLinkedProducts.map((line) => (
                            line.qty > 0 ? (
                              <span key={line.instanceKey} className="contents">
                                <input
                                  type="hidden"
                                  name="linked_product_selection"
                                  value={JSON.stringify({
                                    category: line.childCategoryRow ? line.childCategory : "",
                                    categoryRowId: line.childCategoryRow?.id ?? "",
                                    instanceId: line.instance.id,
                                    label: line.instance.label.trim(),
                                    linkId: line.link.id,
                                    qty: line.qty,
                                    variantRowId: line.childVariantRow?.id ?? "",
                                  })}
                                />
                                {line.selectedAccessories.map((accessoryLine) => (
                                  <input
                                    key={`${line.instanceKey}-${accessoryLine.id}`}
                                    type="hidden"
                                    name="linked_product_accessory_qty"
                                    value={JSON.stringify({
                                      accessoryId: accessoryLine.id,
                                      instanceId: line.instance.id,
                                      linkId: line.link.id,
                                      qty: accessoryLine.qty,
                                    })}
                                  />
                                ))}
                              </span>
                            ) : null
                          ))}
                          {nonAedCurrencies.map((currency) => (
                            <input
                              key={currency}
                              type="hidden"
                              name="currency_exchange_rate"
                              value={`${currency}:${templateExchangeRates[currency] ?? ""}`}
                            />
                          ))}
                          <input
                            type="hidden"
                            name="product_library_discount_type"
                            value={selectedDiscountType}
                          />
                          <input
                            type="hidden"
                            name="product_library_discount_value"
                            value={selectedDiscountValue}
                          />
                          {Object.entries(templateAccessoryQuantities).map(([id, qty]) =>
                            qty > 0 ? (
                              <input
                                key={id}
                                type="hidden"
                                name="accessory_qty"
                                value={`${id}:${qty}`}
                              />
                            ) : null,
                          )}
                          <div className="max-h-[32rem] overflow-y-auto pr-1 text-left">
                            <ManufacturerFinishGuidancePanel guidance={normalizeManufacturerFinishGuidance(template.material_suggestions)} />
                            <FinishSelectionsEditor
                              key={`finishes-${replay?.key ?? 0}`}
                              brands={finishBrands}
                              initialBrandId={template.brand_id}
                              initialFinishes={selectedFinishes}
                              hiddenTemplateMaterialGroupIds={hiddenMaterialLinkIds}
                              linkMaterialGroup={canManageProductLibrary && onMaterialGroupLinked ? { productTemplateId: template.id, brandId: template.brand_id, save: linkProductTemplateMaterialGroup, onLinked: onMaterialGroupLinked } : undefined}
                              materialGroups={materialGroups}
                              materials={materials}
                              onChange={(nextFinishes) =>
                                setSelectedFinishesByTemplate((current) => ({
                                  ...current,
                                  [template.id]: nextFinishes,
                                }))
                              }
                              quotationId={quotationId}
                              templateMaterialGroupItems={templateMaterialItems}
                              templateMaterialGroups={templateMaterialLinks}
                            />
                          </div>
                        </div>
                      </form>
                      {imagePreview?.templateId === template.id ? (
                        <ProductImagePreviewDialog
                          currentIndex={imagePreview.imageIndex}
                          images={availableProposedImages.map((image) => ({ label: image.label, path: image.path }))}
                          onClose={() => setImagePreview(null)}
                          onNavigate={(nextIndex) => {
                            if (nextIndex < 0 || nextIndex >= availableProposedImages.length) return;
                            setImagePreview({ templateId: template.id, imageIndex: nextIndex });
                          }}
                          onSelect={(path) => {
                            setSelectedImages((current) => ({
                              ...current,
                              [template.id]: path,
                            }));
                            setImagePreview(null);
                          }}
                          templateName={templateSelectionName(template)}
                        />
                      ) : null}
                      {diagramPreview && (diagramPreview.linkedInstanceKey ? linkedDiagramPreviewActive : diagramPreview.templateId === template.id) ? (
                        <ProductImagePreviewDialog aboveLinkedPopup={linkedDiagramPreviewActive} currentIndex={0} images={[{ label: diagramPreview.label, previewUrl: diagramPreview.url }]} onClose={() => setDiagramPreview(null)} onNavigate={() => {}} templateName={diagramPreview.title} />
                      ) : null}
                    </article>
                  );
                }) : null}
              </section>
            </div>
          </div>
        </div>
      ) : null}
      {templateEditor ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-950/45 px-4 py-6">
          <div className="flex h-[92vh] w-[min(1180px,96vw)] flex-col overflow-hidden rounded-2xl border border-zinc-300 bg-zinc-50 shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-zinc-200 bg-white px-5 py-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Product Library</p>
                <h3 className="text-sm font-semibold text-zinc-950">
                  {templateEditor.mode === "create"
                    ? "Add New Product"
                    : templateEditor.mode === "price_check"
                      ? "Check / Update Price"
                      : "Edit Template"}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeTemplateEditor}
                className="text-xs font-semibold text-zinc-500 transition hover:text-zinc-950"
              >
                Close
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {templateEditor.mode === "create" ? (
                <ProductTemplateForm
                  brands={brands}
                  categories={categories}
                  compactAccordionMode
                  defaultBrandId={templateEditor.defaultBrandId}
                  onCancel={closeTemplateEditor}
                  onSubmitAction={async (formData) => {
                    const result = await createProductTemplateForQuotationModal(formData);

                    if (!result.ok || !result.template) {
                      return;
                    }

                    const newTemplate = result.template as ProductLibraryTemplate;
                    addTemplateRecord(newTemplate);
                    setTemplateEditor({
                      currentPreviewUnitPrice: 0,
                      mode: "edit",
                      templateId: newTemplate.id,
                    });
                  }}
                  returnTo={returnTo}
                />
              ) : templateById.get(templateEditor.templateId) ? (
                <ProductTemplateForm
                  brands={brands}
                  categories={categories}
                  compactAccordionMode={templateEditor.mode === "edit"}
                  extraHiddenFields={templateEditor.mode === "price_check"
                    ? (
                        <>
                          <input type="hidden" name="price_check_mode" value="review_on_save" />
                          <input type="hidden" name="price_check_note" value="" />
                        </>
                      )
                    : undefined}
                  focusSection={templateEditor.mode === "price_check" ? "pricing" : "details"}
                  initialMessage={templateActionMessageById[templateEditor.templateId]}
                  mode="update"
                  onCancel={closeTemplateEditor}
                  onSubmitAction={async (formData) => {
                    const result = await updateProductTemplateForQuotationModal(formData);

                    if (!result.ok || !result.template) {
                      setTemplateActionMessageById((current) => ({
                        ...current,
                        [templateEditor.templateId]: result.message,
                      }));
                      return { ok: false, message: result.message };
                    }

                    updateTemplateRecord(result.template as ProductLibraryTemplate);
                    if (templateEditor.mode === "price_check") {
                      setPendingPriceUpdateChoice({
                        previousUnitPrice: templateEditor.currentPreviewUnitPrice,
                        templateId: templateEditor.templateId,
                      });
                    }
                    closeTemplateEditor();
                  }}
                  returnTo={returnTo}
                  template={templateById.get(templateEditor.templateId) as ProductLibraryTemplate}
                />
              ) : (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
                  Product template could not be loaded in the quotation popup.
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
