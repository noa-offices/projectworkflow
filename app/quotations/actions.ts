"use server";

import { revalidatePath } from "next/cache";
import { prepareSharedSnapshotImages } from "@/lib/quotation-shared-image";
import { redirect } from "next/navigation";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { formatSafeActionError, logServerActionError } from "@/lib/action-errors";
import {
  requireActiveUser,
  redirectWarehouseStaff,
  requireProductLibraryManager,
  requireQuotationActionUser,
  requireQuotationManager as requireRecordsManager,
} from "@/lib/auth";
import { createAuditLog } from "@/lib/audit-log";
import { nextClientNumber } from "@/lib/clients/client-numbering";
import { defaultCurrency, normalizeCurrency } from "@/lib/currencies";
import { expectedPricingVersion, pricingConflictMessage, requireProductPricingCurrency } from "@/lib/products/pricing-write-version";
import {
  flattenStandardCategoryPricingRows,
  groupedStandardCategoryPricingRows,
  standardCategoryPriceColumns as groupedCategoryPriceColumns,
} from "@/lib/products/category-pricing-groups";
import {
  baseModelPricingGroups,
  flattenBaseModelPricingRows,
  normalizeBaseModelPricing,
  serializeBaseModelPricingGroups,
} from "@/lib/products/base-model-pricing-groups";
import type { AccessoryConditionalConfiguration } from "@/lib/products/accessory-conditional-configuration";
import { evaluateProductAccessorySelection, parseSubmittedAccessoryQuantities } from "@/lib/quotations/product-accessory-configuration";
import { baseModelPriceOrDefault, sameCurrencyUnitSum } from "@/lib/quotations/source-price-components";
import { requiredComponentOverrideReport } from "@/lib/quotations/required-component-overrides";
import { rowOverlayFromCustomItem } from "@/lib/products/saved-setups/custom-item-line";
import { addCustomItemPictureToQuoteRow, loadCustomItemForUser, markCustomItemUsedForUser } from "@/lib/products/saved-setups/saved-custom-items-service";
import { clientHistoryMessage, historyCustomLine } from "@/lib/quotations/client-history/client-history";
import { addHistoryPictureToQuoteRow, getClientHistoryItemForAdd } from "@/lib/quotations/client-history/client-history-service";
import { LINE_RECIPE_FORM_FIELD, LINE_RECIPE_KEY, parseLineConfigurationRecipe } from "@/lib/products/saved-setups/line-recipe";
import { announcedQuotationDelta, announcedSnapshot, announcedTotals, loadBrandPriceAnnouncements } from "@/lib/products/price-announcements";
import { activeBaseModelPricingGroups, composeSystemAndMainSpecification, currentSystemPricing, isSystemBaseRow, nativeBaseModelTargets, nativeSystemState, remapBaseModelTargetsToOwnerGroups, strictSystemQuantity, systemPriceContribution, systemPricingSnapshot, systemSelectedOptionSnapshot } from "@/lib/quotations/native-system-base";
import {
  isDirectModularPricingGroup,
  modularItemPricingGroups,
  modularItemPricingRows,
  modularPricingDefaultsFromRows,
  modularRowRole,
} from "@/lib/products/modular-pricing";
import { modularMissingMessage, pricingModesProblem } from "@/lib/quotations/configurator-choosers";
import { validateModularBaseModelExclusivity, validateModularCompositionGroups } from "@/lib/products/modular-composition";
import { resolveMainAccessoryTargets } from "@/lib/products/main-accessory-targets";
import { evaluateWithOptionItemPass, type OptionItemPassGroup } from "@/lib/products/option-item-targets";
import { resolvedMatrixModularPricingCategory } from "@/lib/quotations/modular-pricing-category";
import { accessoryApplicabilityTargetKey } from "@/lib/products/accessory-conditional-configuration";
import { findWorkstationPricingRow, flattenWorkstationPricingRows, workstationPricingGroups } from "@/lib/products/workstation-pricing-groups";
import {
  nextQuotationOptionSequence,
  quotationOptionFolderRoot,
  quotationOptionNoFromQuotationNo,
  quotationRootBaseNo,
} from "@/lib/quotation-options";
import {
  clientSequenceFromNumber,
  formatClientApprovalNumber,
  formatConfirmedOrderNumber,
  formatOpportunityNumber,
  formatQuotationFolderNumber,
  formatQuotationNumber,
} from "@/lib/projectworkflow-numbering";
import { allowedQuotationStatuses, quotationStatusLabel } from "@/lib/quotation-status";
import { NEW_QUOTATION_PRICING_RULE, LEGACY_PRICING_RULE, quotationLinePricing, quotationMoneyValue, readPricingRule, ruleConvertedPrice, ruleExactAmount, wholeAedTotals, withPricingRule, type PricingRule } from "@/lib/quotation-pricing";
import { branchLayoutSettings, newEnquiryCopyLayoutSettings } from "@/lib/quotations/quotation-layout-copy";
import { isLockedQuotationUpdateAllowed, isQuotationLocked, lockedSourceCopySettings, quotationLockReason } from "@/lib/quotations/quotation-lock";
import { quotationWriteLockReason } from "@/lib/quotations/quotation-write-lock";
import { projectSnapshotNotice, saveProjectSnapshot } from "@/lib/quotations/project-snapshot";
import {
  folderProjectOrderNo,
  formatVariationNumber,
  applyVariationErrorMessage,
  noSnapshotMessage,
  revisionRefusal,
  variationCreationDecision,
  variationLayoutSettings,
  variationLinkFromLayoutSettings,
  variationNoFromQuotationNo,
  variationRowsFromSnapshot,
  withoutVariationLink,
  type ExistingVariation,
  type SnapshotItemRow,
  type SnapshotSectionRow,
  type VariationLink,
} from "@/lib/quotations/project-variation";
import {
  clientApprovalDraftFromLayoutSettings,
  isCancelledClientApprovalStatus,
  isActiveClientApprovalStatus,
  mergeClientApprovalDraftIntoLayoutSettings,
  type ClientApprovalStatus,
  type ClientApprovalDraft,
} from "@/lib/quotations/client-approval-draft";
import {
  defaultDocumentVisibility,
  documentSetupRecord,
  mergeDocumentSetupIntoLayoutSettings,
} from "@/lib/quotations/document-setup";
import { documentSetupFormChanges, type DocumentSetupQuotationFields } from "@/lib/quotations/document-setup-form";
import {
  allSpecificationVisibilityOffMessage,
  documentVisibilityFieldMarker,
  mergeSubmittedDocumentVisibility,
  specificationVisibilityFieldName,
} from "@/lib/quotations/document-visibility-form";
import {
  mergeProjectFileIntoLayoutSettings,
  projectFileFromLayoutSettings,
  type ProjectFileRecord,
} from "@/lib/quotations/project-file";
import { quotationSalesFolderKey } from "@/lib/quotations/sales-attribution";
import {
  buildCompanyStyleProductSpecification,
  buildModularCompositionSpecification,
  buildModularWorkstationSummary,
  isWorkstationCategory,
  resolveProductDimensionSnapshot,
  resolveFinalProductSpecification,
  resolveProductOriginSnapshot,
  resolveProductSpecificationSnapshot,
} from "@/lib/quotations/product-template-snapshot";
import { createAdminClient } from "@/lib/supabase/admin";
import { persistedPriceComponents } from "@/lib/products/price-components";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";
import { finishRowsForVisibleLinks, materialGroupVisibilitySelections } from "@/lib/products/material-group-visibility";

const quotationStatuses = allowedQuotationStatuses;
const discountTypes = new Set(["amount", "percent"]);
const mergeModes = new Set(["none", "merge_specification", "merge_full_row"]);
const itemTypes = new Set(["product", "custom", "note", "blank", "subtotal"]);
const layoutModes = new Set([
  "simple_proposal",
  "standard_proposal",
  "comparison",
  "boq_schedule",
  "internal_costing",
]);
const sectionTypes = new Set(["option", "floor", "room", "category", "section"]);
const sectionKinds = new Set(["main", "sub"]);
const titleAlignments = new Set(["left", "center", "right"]);
const titleBackgrounds = new Set(["light_grey", "white", "dark_grey"]);
const titleSizes = new Set(["normal", "large"]);
const cellStyleKeys = new Set(["specification", "full_row"]);

async function isActiveSalespersonProfile(profileId: string) {
  const adminResult = createAdminClient();

  if (!adminResult.client) {
    return false;
  }

  const { data: salesperson, error } = await adminResult.client
    .from("profiles")
    .select("id")
    .eq("id", profileId)
    .eq("role", "sales_designer")
    .eq("account_status", "active")
    .maybeSingle<{ id: string }>();

  return !error && Boolean(salesperson);
}
const fontSizes = new Set(["8", "9", "10", "11", "12", "14", "16", "18", "20", "24", "28", "32"]);
const fontWeights = new Set(["400", "700"]);
const fontStyles = new Set(["normal", "italic"]);
const textDecorations = new Set(["none", "underline"]);
const textAlignments = new Set(["left", "center", "right"]);
const manualConversionCurrencies = new Set(["AED", "EUR", "USD"]);
const lineStyles = new Set([
  "normal",
  "optional",
  "rate_only",
  "no_quote",
  "note",
  "heading",
]);
const excludedTotalLineStyles = new Set(["rate_only", "no_quote", "note", "heading"]);
const imageFields = new Set([
  "specified_image_url_snapshot",
  "proposed_image_url_snapshot",
]);
const imageFits = new Set(["contain", "cover"]);
const specificationImageSizes = new Set(["small", "medium", "current"]);
const specificationTextDensities = new Set(["compact", "standard"]);
const layoutColumnKeys = [
  "s_no",
  "code",
  "specified_image",
  "proposed_image",
  "reference_image",
  "specification",
  "description",
  "room",
  "model",
  "finish",
  "size",
  "origin",
  "warranty",
  "qty",
  "unit_price",
  "discount",
  "discount_value",
  "discount_percentage",
  "discount_amount",
  "net_price",
  "net_total",
  "edit",
  "internal_cost",
  "margin",
  "supplier_notes",
  "supplier_name",
  "manual_serial",
] as const;

function textValue(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function optionalTextValue(formData: FormData, name: string) {
  const value = textValue(formData, name);
  return value || null;
}

function optionalTextFromUnknown(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function boolValue(formData: FormData, name: string) {
  return formData.get(name) === "on";
}

function numberValue(formData: FormData, name: string, fallback: number) {
  const value = Number.parseFloat(textValue(formData, name));
  return Number.isFinite(value) ? value : fallback;
}

function integerValue(formData: FormData, name: string, fallback: number) {
  const value = Number.parseInt(textValue(formData, name), 10);
  return Number.isFinite(value) ? value : fallback;
}

function optionalIntegerInRange(formData: FormData, name: string, min: number, max: number) {
  const rawValue = textValue(formData, name);
  if (!rawValue) return null;

  const value = Number.parseInt(rawValue, 10);
  if (!Number.isFinite(value)) return null;

  return Math.min(Math.max(value, min), max);
}

function money(value: number) {
  return Math.round(value * 100) / 100;
}

function roundedLinePricing(unitPriceValue: number, discountType: string, discountValueInput: number, qty = 1, pricingRule: PricingRule = LEGACY_PRICING_RULE) {
  return quotationLinePricing(pricingRule, unitPriceValue, discountType, discountValueInput, qty);
}

/** The pricing rule stored on a quotation. A quotation without one, or one that cannot be read, is legacy. */
async function quotationPricingRule(supabase: Awaited<ReturnType<typeof createSupabaseClient>>, quotationId: string): Promise<PricingRule> {
  if (!quotationId) return LEGACY_PRICING_RULE;
  const { data, error } = await supabase.from("quotations").select("layout_settings").eq("id", quotationId).maybeSingle<{ layout_settings: unknown }>();
  if (error) console.error("QUOTATION PRICING RULE READ ERROR", error.message);
  return readPricingRule(data?.layout_settings);
}

async function quotationFormLockReason(formData: FormData, target: "quotation" | "item" | "section" | "destination" = "quotation") {
  const supabase = await createSupabaseClient();
  const quotationId = textValue(formData, target === "destination" ? "destination_quotation_id" : "quotation_id");
  const targets = [
    ...(quotationId ? [{ quotationId }] : []),
    ...(target === "quotation" && textValue(formData, "id") ? [{ quotationId: textValue(formData, "id") }] : []),
    ...(target === "item" ? ["id", "quotation_item_id"].flatMap((key) => textValue(formData, key) ? [{ itemId: textValue(formData, key) }] : []) : []),
    ...(target === "section" ? ["id", "quotation_section_id", "section_id"].flatMap((key) => textValue(formData, key) ? [{ sectionId: textValue(formData, key) }] : []) : []),
  ];
  if (!targets.length) return "Quotation is required.";
  for (const row of targets) {
    const reason = await quotationWriteLockReason(supabase, row);
    if (reason) return reason;
  }
  return null;
}

async function requireEditableQuotationForm(formData: FormData, target: "quotation" | "item" | "section" | "destination" = "quotation") {
  const reason = await quotationFormLockReason(formData, target);
  if (reason) redirectWithMessage(returnPath(formData, "/quotations"), reason);
}

function splitRelativePath(path: string) {
  const hashIndex = path.indexOf("#");
  const hash = hashIndex >= 0 ? path.slice(hashIndex) : "";
  const pathWithoutHash = hashIndex >= 0 ? path.slice(0, hashIndex) : path;
  const queryIndex = pathWithoutHash.indexOf("?");
  const pathname = queryIndex >= 0 ? pathWithoutHash.slice(0, queryIndex) : pathWithoutHash;
  const queryString = queryIndex >= 0 ? pathWithoutHash.slice(queryIndex + 1) : "";

  return { hash, pathname, queryString };
}

function redirectWithMessage(path: string, message: string): never {
  redirect(pathWithParams(path, { message }));
}

function actionErrorMessage(actionLabel: string, error: unknown, fallbackMessage?: string) {
  return formatSafeActionError(actionLabel, error, fallbackMessage);
}

function pathWithParams(path: string, params: Record<string, string | null | undefined>) {
  const { hash, pathname, queryString } = splitRelativePath(path);
  const searchParams = new URLSearchParams(queryString);

  for (const [key, value] of Object.entries(params)) {
    if (value) {
      searchParams.set(key, value);
    } else {
      searchParams.delete(key);
    }
  }

  const nextQuery = searchParams.toString();
  const nextPath = nextQuery ? `${pathname}?${nextQuery}` : pathname;
  return `${nextPath}${hash}`;
}

function redirectWithMessageAndParams(
  path: string,
  message: string,
  params: Record<string, string | null | undefined>,
): never {
  redirectWithMessage(pathWithParams(path, params), message);
}

function returnPath(formData: FormData, fallback: string) {
  const value = textValue(formData, "return_to");

  return value === "/quotations" || value === "/sales/quotations" || value === "/sales/approvals" || value.startsWith("/quotations/") || value.startsWith("/clients/projects/")
    ? value
    : fallback;
}

function allowedText(formData: FormData, name: string, allowed: Set<string>, fallback: string) {
  const value = textValue(formData, name);

  return allowed.has(value) ? value : fallback;
}

function quotationLabel(title: string | null | undefined, quotationNo?: string | null) {
  return quotationNo?.trim() || title?.trim() || "Quotation";
}

function quotationItemAuditLabel(itemName: string | null | undefined) {
  return itemName?.trim() || "Quotation row";
}

function quotationSectionAuditLabel(sectionTitle: string | null | undefined) {
  return sectionTitle?.trim() || "Quotation section";
}

type QuotationStatusState = {
  id: string;
  project_id: string;
  quotation_no: string | null;
  status: string;
  title: string;
};

type CellLayoutPayload = {
  mergeMode: string;
  cells?: Record<string, {
    fontSize: number;
    fontWeight: string;
    fontStyle: string;
    textDecoration: string;
    textAlign: string;
    wrapText: boolean;
  }>;
  images?: Record<string, ImageDisplaySettings>;
};

type ImageDisplaySettings = {
  fit: "contain" | "cover";
  zoom: number;
  positionX: number;
  positionY: number;
};

function isCellLayoutPayload(value: unknown): value is CellLayoutPayload {
  return typeof value === "object" && value !== null;
}

function isDirectImagePath(value: string) {
  return /^(https?:|blob:|data:|\/)/i.test(value);
}

function isQuoteStoragePath(value: string) {
  return value.startsWith("quotation-items/") || value.startsWith("quotation-finishes/");
}

function isProductStoragePath(value: string) {
  return value.startsWith("product-templates/") || value.startsWith("brand-materials/");
}

function productImageSnapshotPath(value: string | null) {
  if (!value || isDirectImagePath(value) || value.startsWith("product-images:")) {
    return value;
  }

  return `product-images:${value}`;
}

type ProductLibraryImageReference =
  | { kind: "empty"; value: null }
  | { kind: "direct"; value: string }
  | { kind: "product"; path: string }
  | { kind: "quote"; path: string };

function parseProductLibraryImageReference(value: string | null): ProductLibraryImageReference {
  if (!value) {
    return { kind: "empty", value: null };
  }

  if (isDirectImagePath(value)) {
    return { kind: "direct", value };
  }

  if (value.startsWith("product-images:")) {
    return { kind: "product", path: value.slice("product-images:".length) };
  }

  if (value.startsWith("quote-images:")) {
    return { kind: "quote", path: value.slice("quote-images:".length) };
  }

  if (isQuoteStoragePath(value)) {
    return { kind: "quote", path: value };
  }

  if (isProductStoragePath(value)) {
    return { kind: "product", path: value };
  }

  return { kind: "product", path: value };
}

function safeStorageFilename(path: string) {
  const rawFilename = path.split("/").at(-1) ?? "image";
  const dotIndex = rawFilename.lastIndexOf(".");
  const extension = dotIndex >= 0 ? rawFilename.slice(dotIndex + 1).toLowerCase() : "";
  const basename = (dotIndex >= 0 ? rawFilename.slice(0, dotIndex) : rawFilename)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

  return extension ? `${basename || "image"}.${extension}` : basename || "image";
}

function contentTypeFromPath(path: string) {
  const extension = path.split(".").pop()?.toLowerCase();

  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";

  return undefined;
}

async function copyQuoteImageToProductImages({
  sourcePath,
  supabase,
  templateId,
}: {
  sourcePath: string;
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>;
  templateId: string;
}) {
  const { data, error } = await supabase.storage.from("quote-images").download(sourcePath);

  if (error || !data) {
    throw new Error(error?.message || "Source image could not be downloaded.");
  }

  const targetPath = `product-templates/${templateId}/${Date.now()}-${safeStorageFilename(sourcePath)}`;
  const body = new Uint8Array(await data.arrayBuffer());
  const contentType = data.type || contentTypeFromPath(sourcePath);
  const { data: uploadData, error: uploadError } = await supabase.storage
    .from("product-images")
    .upload(targetPath, body, {
      cacheControl: "3600",
      contentType,
      upsert: false,
    });

  if (uploadError || !uploadData?.path) {
    throw new Error(uploadError?.message || "Image could not be uploaded.");
  }

  return uploadData.path;
}

function calculationNumber(value: unknown, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function optionalNumericValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function preciseDecimalValue(value: unknown, precision = 4) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;

  const factor = 10 ** precision;
  return Math.round(number * factor) / factor;
}

function deskingRole(option: ProductComponentSnapshotSource) {
  return option.calculation_data?.desking_role ?? "";
}

function accessoryQuantities(formData: FormData) {
  const quantities = new Map<string, number>();

  for (const value of formData.getAll("accessory_qty")) {
    if (typeof value !== "string") continue;

    const [id, rawQty] = value.split(":");
    const qty = Math.max(0, Math.trunc(Number(rawQty) || 0));

    if (id && qty > 0) {
      quantities.set(id, qty);
    }
  }

  return quantities;
}

function modularItemQuantities(formData: FormData) {
  const quantities = new Map<string, number>();

  for (const value of formData.getAll("modular_item_selection")) {
    if (typeof value !== "string") continue;

    const parts = value.split(":");
    const [groupId, id, rawQty] = parts.length === 3 ? parts : [null, parts[0], parts[1]];
    const qty = Math.max(0, Math.trunc(Number(rawQty) || 0));

    if (id && qty > 0) {
      quantities.set(groupId ? `${groupId}\u0000${id}` : id, qty);
    }
  }

  return quantities;
}

type LinkedProductSelectionInput = {
  category: string;
  categoryRowId: string;
  instanceId: string;
  label: string;
  linkId: string;
  qty: number;
  variantRowId: string;
};

type LinkedProductAccessorySelectionInput = {
  accessoryId: string;
  instanceId: string;
  linkId: string;
  qty: number;
};

function linkedProductSelections(formData: FormData) {
  return formData
    .getAll("linked_product_selection")
    .filter((value): value is string => typeof value === "string")
    .map((value): LinkedProductSelectionInput | null => {
      const trimmed = value.trim();
      if (trimmed.startsWith("{")) {
        try {
          const parsed = JSON.parse(trimmed) as Partial<LinkedProductSelectionInput>;
          const qty = Math.max(0, Math.trunc(Number(parsed.qty) || 0));

          return parsed.linkId && parsed.instanceId && qty > 0
            ? {
                category: parsed.category ?? "",
                categoryRowId: parsed.categoryRowId ?? "",
                instanceId: parsed.instanceId,
                label: parsed.label ?? "",
                linkId: parsed.linkId,
                qty,
                variantRowId: parsed.variantRowId ?? "",
              }
            : null;
        } catch {
          return null;
        }
      }

      const [linkId, rawQty, categoryRowId = "", category = "", variantRowId = ""] = value.split(":");
      const qty = Math.max(0, Math.trunc(Number(rawQty) || 0));

      return linkId && qty > 0
        ? { category, categoryRowId, instanceId: `${linkId}-default`, label: "", linkId, qty, variantRowId }
        : null;
    })
    .filter((value): value is LinkedProductSelectionInput => Boolean(value));
}

function linkedProductAccessorySelections(formData: FormData) {
  return formData
    .getAll("linked_product_accessory_qty")
    .filter((value): value is string => typeof value === "string")
    .map((value): LinkedProductAccessorySelectionInput | null => {
      const trimmed = value.trim();
      if (trimmed.startsWith("{")) {
        try {
          const parsed = JSON.parse(trimmed) as Partial<LinkedProductAccessorySelectionInput>;
          const qty = Math.max(0, Math.trunc(Number(parsed.qty) || 0));

          return parsed.linkId && parsed.instanceId && parsed.accessoryId && qty > 0
            ? {
                accessoryId: parsed.accessoryId,
                instanceId: parsed.instanceId,
                linkId: parsed.linkId,
                qty,
              }
            : null;
        } catch {
          return null;
        }
      }

      const [linkId, accessoryId, rawQty] = value.split(":");
      const qty = Math.max(0, Math.trunc(Number(rawQty) || 0));

      return linkId && accessoryId && qty > 0
        ? { accessoryId, instanceId: `${linkId}-default`, linkId, qty }
        : null;
    })
    .filter((value): value is LinkedProductAccessorySelectionInput => Boolean(value));
}

function currencyExchangeRates(formData: FormData) {
  const rates = new Map<string, number>();

  for (const value of formData.getAll("currency_exchange_rate")) {
    if (typeof value !== "string") continue;

    const [currency, rawRate] = value.split(":");
    const normalizedCurrency = normalizeCurrency(currency || "");
    const rate = Number(rawRate);

    if (normalizedCurrency && Number.isFinite(rate) && rate > 0) {
      rates.set(normalizedCurrency, rate);
    }
  }

  return rates;
}

function deskingAdditionalClusterQty(formData: FormData) {
  return Math.max(0, Math.trunc(numberValue(formData, "desking_additional_cluster_qty", 0)));
}

function parseDeskingSizeLabel(label?: string | null) {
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

function normalizedDeskingSizeRow(row: DeskingSizePricingRow, index: number): DeskingSizePricingRow {
  const parsedLabel = parseDeskingSizeLabel(
    typeof row.default_dimension === "string" && row.default_dimension.trim()
      ? row.default_dimension
      : row.label,
  );
  const length = parsedLabel?.length ?? calculationNumber(row.length);
  const depth = parsedLabel?.depth ?? calculationNumber(row.depth);
  const height = parsedLabel?.height ?? calculationNumber(row.height);
  const baseSupplierPriceListCode = row.base_supplier_price_list_code?.trim() || row.supplier_price_list_code?.trim() || "";

  return {
    ...row,
    additional_supplier_price_list_code: row.additional_supplier_price_list_code?.trim() || "",
    base_supplier_price_list_code: baseSupplierPriceListCode,
    depth,
    height,
    default_dimension: row.default_dimension?.trim() || (length && depth && height ? `${length}x${depth}x${height}` : ""),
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

function activeDeskingSizeRows(rows: unknown) {
  return flattenWorkstationPricingRows<DeskingSizePricingRow>(Array.isArray(rows) ? rows : [], { activeGroupsOnly: true })
    .map((row, index) => normalizedDeskingSizeRow(row, index))
    .filter((row) => row.is_active !== false)
    .filter(
      (row) =>
        Boolean(
          row.label?.trim() ||
          row.default_dimension?.trim() ||
          calculationNumber(row.default_price) > 0 ||
          calculationNumber(row.additional_price) > 0,
        ),
    )
    .sort((left, right) => calculationNumber(left.sort_order) - calculationNumber(right.sort_order));
}

function selectedDeskingSize(formData: FormData, rows: unknown) {
  const selectedId = textValue(formData, "desking_size_id");
  const activeRows = activeDeskingSizeRows(rows);
  if (!selectedId) return activeRows[0] ?? null;
  const match = findWorkstationPricingRow<DeskingSizePricingRow>(rows, {
    groupId: textValue(formData, "workstation_pricing_group_id"),
    rowId: selectedId,
  });
  return match ? normalizedDeskingSizeRow(match.row, 0) : null;
}

function activeVariantRows(rows: unknown) {
  return flattenBaseModelPricingRows<VariantPricingRow>(Array.isArray(rows) ? rows : [], { activeGroupsOnly: true })
    .filter((row) => row.is_active !== false)
    .filter((row) => row.variant_name || row.dimension || calculationNumber(row.price) > 0)
    .sort((left, right) => calculationNumber(left.sort_order) - calculationNumber(right.sort_order));
}

function activeCategoryRows(rows?: CategoryPricingRow[] | null) {
  return flattenStandardCategoryPricingRows(rows)
    .filter((row) => row.is_active !== false)
    .filter((row) => row.variant_name || row.dimension || Object.values(row.prices ?? {}).some((price) => calculationNumber(price) > 0))
    .sort((left, right) => calculationNumber(left.sort_order) - calculationNumber(right.sort_order));
}

function activeModularRows(rows?: CategoryPricingRow[] | null) {
  return modularItemPricingRows(rows)
    .filter((row) => row.is_active !== false)
    .filter((row) => row.variant_name || row.dimension || Object.values(row.prices ?? {}).some((price) => calculationNumber(price) > 0))
    .sort((left, right) => calculationNumber(left.sort_order) - calculationNumber(right.sort_order));
}

function categoryPriceColumns(rows?: CategoryPricingRow[] | null) {
  return Array.from(new Set([
    ...groupedCategoryPriceColumns(rows),
    ...activeModularRows(rows).flatMap((row) => Object.keys(row.prices ?? {})),
  ]));
}

function activeAccessoryRows(rows?: AccessoryPricingRow[] | null): Array<AccessoryPricingRow & { id: string; group_name: string; group_is_required: boolean; is_active: boolean; sort_order: number; items: AccessoryPricingItem[] }> {
  const sourceRows = Array.isArray(rows) ? rows : [];
  const groups = sourceRows
    .filter((row) => row.group_name || row.items)
    .map((group, groupIndex) => ({
      id: group.id ?? `add-on-group-${groupIndex}`,
      group_name: group.group_name?.trim() || "Accessories",
      group_is_required: group.group_is_required === true,
      price_categories: group.price_categories,
      conditional_configuration: group.conditional_configuration,
      is_active: group.is_active !== false,
      sort_order: calculationNumber(group.sort_order, groupIndex),
      items: (group.items ?? [])
        .filter((item) => item.is_active !== false)
        .filter((item) => item.item_name || item.supplier_price_list_code || item.price !== null && item.price !== undefined || item.specification)
        .sort((left, right) => calculationNumber(left.sort_order) - calculationNumber(right.sort_order)),
    }))
    .filter((group) => group.is_active && group.items.length)
    .sort((left, right) => calculationNumber(left.sort_order) - calculationNumber(right.sort_order));
  const flatRows = sourceRows
    .filter((row) => !row.group_name && !row.items)
    .filter((row) => row.is_active !== false)
    .filter((row) => row.item_name || row.supplier_price_list_code || row.price !== null && row.price !== undefined || row.specification)
    .sort((left, right) => calculationNumber(left.sort_order) - calculationNumber(right.sort_order));

  return flatRows.length
    ? [
        ...groups,
        {
          id: "accessories",
          group_name: "Accessories",
          group_is_required: false,
          conditional_configuration: undefined,
          is_active: true,
          sort_order: groups.length,
          items: flatRows,
        },
      ]
    : groups;
}

function selectedVariantPricing(
  formData: FormData,
  rows: unknown,
  fieldName = "variant_pricing_row_id",
) {
  const selectedId = textValue(formData, fieldName);
  if (!selectedId) return null;
  const activeRows = activeVariantRows(rows);

  return activeRows.find((row) => row.id === selectedId) ?? null;
}

function selectedCategoryPricing(formData: FormData, rows?: CategoryPricingRow[] | null) {
  const selectedId = textValue(formData, "category_pricing_row_id");
  const activeRows = activeCategoryRows(rows);

  return activeRows.find((row) => row.id === selectedId) ?? activeRows[0] ?? null;
}

function deskingSizePricingSnapshot({
  accessoryQtyById,
  additionalClusterQty,
  baseText,
  configuredDimension,
  configuredSpecification,
  selectedLayoutType,
  selectedSize,
  selectedOptions,
  template,
}: {
  accessoryQtyById: Map<string, number>;
  additionalClusterQty: number;
  baseText: string;
  configuredDimension?: string | null;
  configuredSpecification?: string | null;
  selectedLayoutType?: string | null;
  selectedSize: DeskingSizePricingRow;
  selectedOptions: ProductComponentSnapshotSource[];
  template: ProductTemplateSnapshotSource;
}) {
  const accessoryLines = selectedOptions
    .filter((option) => option.option_type === "linked_addon" || deskingRole(option) === "accessory")
    .map((option) => ({ option, qty: accessoryQtyById.get(option.id) ?? 0 }))
    .filter((line) => line.qty > 0);
  const selectedCoreOptions = selectedOptions.filter(
    (option) => option.option_type !== "linked_addon" && deskingRole(option) !== "accessory",
  );
  const baseSeats = 2;
  const seatsPerCluster = 2;
  const modulesPerCluster = 1;
  const totalSeats = baseSeats + additionalClusterQty * seatsPerCluster;
  const totalModules = 1 + additionalClusterQty * modulesPerCluster;
  const moduleLength = calculationNumber(selectedSize.length);
  const depth = calculationNumber(selectedSize.depth);
  const height = calculationNumber(selectedSize.height);
  const dimensionUnit = selectedSize.dimension_unit ?? "cm";
  const calculatedDimensionValue =
    moduleLength && depth && height
      ? `${moduleLength * totalModules} x ${depth} x ${height}`
      : "";
  const calculatedDimension = calculatedDimensionValue ? `${calculatedDimensionValue} ${dimensionUnit}` : "";
  const dimension = configuredDimension?.trim() || selectedSize.default_dimension?.trim() || calculatedDimension;
  const clusterName = "CL2";
  const clusterLabel =
    additionalClusterQty > 0
      ? `${clusterName} + ${additionalClusterQty} additional / Cluster of ${totalSeats}`
      : `Cluster of ${totalSeats}`;
  const basePrice = calculationNumber(selectedSize.default_price, template.default_unit_price ?? 0);
  const additionalUnitPrice = calculationNumber(selectedSize.additional_price, basePrice);
  const additionalClusterPrice = money(additionalUnitPrice * additionalClusterQty);
  const accessoryPrice = money(
    accessoryLines.reduce(
      (total, line) => total + line.qty * calculationNumber(line.option.unit_price),
      0,
    ),
  );
  const unitPrice = money(basePrice + additionalClusterPrice + accessoryPrice);
  const selectedOptionNames = [
    ...selectedCoreOptions.map((option) => option.component_name),
    ...accessoryLines.map((line) => `${line.option.component_name} x${line.qty}`),
  ];
  const finishOptions = selectedCoreOptions
    .filter(
      (option) =>
        option.option_type === "material_finish" ||
        option.option_type === "fabric_category",
    )
    .map((option) => option.component_name);
  const specification = [configuredSpecification?.trim() || baseText, `Cluster of ${totalSeats}`]
    .filter(Boolean)
    .join(", ");

  return {
    accessoryPrice,
    additionalClusterPrice,
    additionalClusterQty,
    additionalUnitPrice,
    additionalSupplierPriceListCode: selectedSize.additional_supplier_price_list_code ?? null,
    baseClusterSeats: baseSeats,
    basePrice,
    baseSupplierPriceListCode: selectedSize.base_supplier_price_list_code ?? selectedSize.supplier_price_list_code ?? null,
    clusterLabel,
    clusterName,
    dimension,
    dimensionValue: configuredDimension?.trim() || selectedSize.default_dimension?.trim() || calculatedDimensionValue,
    finishOptions,
    layoutType: selectedLayoutType || selectedSize.layout_type || "Linear",
    mainCurrency: selectedSize.currency || template.currency || defaultCurrency,
    selectedOptionNames,
    selectedOptions: [
      ...selectedCoreOptions,
      ...accessoryLines.map((line) => ({
        ...line.option,
        selected_quantity: line.qty,
      })),
    ],
    sizeLabel: selectedSize.label ?? `${moduleLength} x ${depth} x ${height}`,
    specification,
    totalModules,
    totalSeats,
    unitPrice,
  };
}

function numberInRange(formData: FormData, name: string, fallback: number, min: number, max: number) {
  const value = numberValue(formData, name, fallback);

  return Math.min(Math.max(value, min), max);
}

function imageDisplaySettingsValue(formData: FormData): ImageDisplaySettings {
  const fit = allowedText(formData, "image_fit", imageFits, "contain");

  return {
    fit: fit === "cover" ? "cover" : "contain",
    zoom: numberInRange(formData, "image_zoom", 1, 1, 3),
    positionX: numberInRange(formData, "image_position_x", 50, 0, 100),
    positionY: numberInRange(formData, "image_position_y", 50, 0, 100),
  };
}

function cellLayoutWithImageSettings(currentLayout: unknown, field: string, settings: ImageDisplaySettings) {
  const current: Partial<CellLayoutPayload> = isCellLayoutPayload(currentLayout)
    ? currentLayout
    : {};

  return {
    ...current,
    mergeMode: current.mergeMode && mergeModes.has(current.mergeMode) ? current.mergeMode : "none",
    images: {
      ...(current.images ?? {}),
      [field]: settings,
    },
  };
}

function cellLayoutValue(formData: FormData, currentLayout?: unknown): CellLayoutPayload {
  const current: Partial<CellLayoutPayload> = isCellLayoutPayload(currentLayout) ? currentLayout : {};
  const layout: CellLayoutPayload = {
    ...current,
    mergeMode: formData.has("merge_mode")
      ? allowedText(formData, "merge_mode", mergeModes, "none")
      : current.mergeMode && mergeModes.has(current.mergeMode)
        ? current.mergeMode
        : "none",
  };

  const submittedCells = formData
    .getAll("cell_style_key")
    .filter((value): value is string => typeof value === "string" && cellStyleKeys.has(value));
  const cells: CellLayoutPayload["cells"] = { ...(current.cells ?? {}) };

  for (const cellKey of Array.from(new Set(submittedCells))) {
    cells[cellKey] = {
      fontSize: Number(allowedText(formData, `cell_style_${cellKey}_font_size`, fontSizes, "12")),
      fontWeight: allowedText(formData, `cell_style_${cellKey}_font_weight`, fontWeights, "400"),
      fontStyle: allowedText(formData, `cell_style_${cellKey}_font_style`, fontStyles, "normal"),
      textDecoration: allowedText(formData, `cell_style_${cellKey}_text_decoration`, textDecorations, "none"),
      textAlign: allowedText(formData, `cell_style_${cellKey}_text_align`, textAlignments, "left"),
      wrapText: textValue(formData, `cell_style_${cellKey}_wrap_text`) !== "false",
    };
  }

  if (Object.keys(cells).length) {
    layout.cells = cells;
  }

  return layout;
}

export async function updateQuotationItemImageSettings(formData: FormData) {
  await requireRecordsManager();
  const lockFailure = await quotationFormLockReason(formData, "item");
  if (lockFailure) return { ok: false as const, message: lockFailure };
  const id = textValue(formData, "id");
  const quotationId = textValue(formData, "quotation_id");
  const field = textValue(formData, "image_field");

  if (!id || !quotationId || !imageFields.has(field)) {
    return { ok: false, message: "Line item, quotation, and image field are required." };
  }

  const supabase = await createSupabaseClient();
  const { data: currentItem, error: readError } = await supabase
    .from("quotation_items")
    .select("cell_layout")
    .eq("id", id)
    .eq("quotation_id", quotationId)
    .single<{ cell_layout: CellLayoutPayload | null }>();

  if (readError || !currentItem) {
    console.error("QUOTATION IMAGE SETTINGS READ ERROR", readError?.message);
    return { ok: false, message: "Image settings could not be loaded." };
  }

  const cellLayout = cellLayoutWithImageSettings(
    currentItem.cell_layout,
    field,
    imageDisplaySettingsValue(formData),
  );

  const { error } = await supabase
    .from("quotation_items")
    .update({ cell_layout: cellLayout })
    .eq("id", id)
    .eq("quotation_id", quotationId);

  if (error) {
    console.error("QUOTATION IMAGE SETTINGS UPDATE ERROR", error.message);
    return { ok: false, message: "Image settings could not be saved." };
  }

  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(`/quotations/${quotationId}/builder`);
  return { ok: true };
}

function quotationPayload(formData: FormData, userId?: string) {
  const payload = {
    client_id: textValue(formData, "client_id"),
    project_id: textValue(formData, "project_id"),
    quotation_no: optionalTextValue(formData, "quotation_no"),
    legacy_reference: optionalTextValue(formData, "legacy_reference"),
    title: textValue(formData, "title"),
    quotation_date: textValue(formData, "quotation_date") || new Date().toISOString().slice(0, 10),
    status: textValue(formData, "status") || "draft",
    layout_mode: textValue(formData, "layout_mode") || "standard_proposal",
    // Quotation OUTPUT currency is fixed at AED (business rule) - submitted currency is
    // never trusted here. Source/product pricing currencies are untouched elsewhere.
    currency: defaultCurrency,
    vat_percent: numberValue(formData, "vat_percent", 5),
    overall_discount_type: allowedText(
      formData,
      "overall_discount_type",
      discountTypes,
      "amount",
    ),
    overall_discount_value: numberValue(formData, "overall_discount_value", 0),
    payment_terms: optionalTextValue(formData, "payment_terms"),
    validity: optionalTextValue(formData, "validity"),
    delivery_terms: optionalTextValue(formData, "delivery_terms"),
    warranty_terms: optionalTextValue(formData, "warranty_terms"),
    notes: optionalTextValue(formData, "notes"),
    is_active: boolValue(formData, "is_active"),
  };

  return userId ? { ...payload, created_by: userId } : payload;
}

function createQuotationDraftParams(formData: FormData) {
  return {
    currency: textValue(formData, "currency") || null,
    delivery_terms: textValue(formData, "delivery_terms") || null,
    layout_mode: textValue(formData, "layout_mode") || null,
    legacy_reference: textValue(formData, "legacy_reference") || null,
    newQuotation: "1",
    notes: textValue(formData, "notes") || null,
    payment_terms: textValue(formData, "payment_terms") || null,
    quotation_date: textValue(formData, "quotation_date") || null,
    quotation_no: textValue(formData, "quotation_no") || null,
    title: textValue(formData, "title") || null,
    validity: textValue(formData, "validity") || null,
    vat_percent: textValue(formData, "vat_percent") || null,
    warranty_terms: textValue(formData, "warranty_terms") || null,
  };
}

function redirectQuotationCreateError(formData: FormData, redirectPath: string, message: string): never {
  redirectWithMessageAndParams(redirectPath, message, createQuotationDraftParams(formData));
}

function clientSequencePrefix(clientSequence: number) {
  return String(clientSequence).padStart(4, "0");
}

async function nextDirectQuotationSequence(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  clientId: string,
  clientSequence: number,
) {
  const { data, error } = await supabase
    .from("quotations")
    .select("quotation_no")
    .eq("client_id", clientId)
    .returns<Array<{ quotation_no: string | null }>>();

  if (error) {
    logServerActionError("DIRECT QUOTATION SEQUENCE READ ERROR", error, {
      action: "createQuotation",
      clientId,
      table: "quotations",
    });
  }

  const prefix = clientSequencePrefix(clientSequence);
  const maxSequence = (data ?? []).reduce((max, quotation) => {
    const match = quotation.quotation_no?.trim().match(new RegExp(`^QN-${prefix}-(\\d{3})(?:-(?:R\\d+|OPT\\d+|V\\d+))*$`, "i"));
    if (!match) return max;

    const sequence = Number.parseInt(match[1], 10);
    return Number.isFinite(sequence) ? Math.max(max, sequence) : max;
  }, 0);

  return maxSequence + 1;
}

function documentSetupFromCreateForm({
  client,
  formData,
  payload,
}: {
  client: { client_number: string | null; company_name: string | null };
  formData: FormData;
  payload: ReturnType<typeof quotationPayload>;
}) {
  return {
    commercial: {
      currency: payload.currency,
      deliveryTerms: payload.delivery_terms ?? "",
      overallDiscountType: payload.overall_discount_type,
      overallDiscountValue: payload.overall_discount_value,
      paymentTerms: payload.payment_terms ?? "",
      validity: payload.validity ?? "",
      vatPercent: payload.vat_percent,
      warrantyTerms: payload.warranty_terms ?? "",
    },
    header: {
      clientDisplayName: client.company_name?.trim() || "Client",
      clientNo: client.client_number,
      contactEmail: optionalTextValue(formData, "contact_email") ?? "",
      contactName: optionalTextValue(formData, "contact_name") ?? "",
      contactPhone: optionalTextValue(formData, "contact_phone") ?? "",
      location: optionalTextValue(formData, "location") ?? "",
      poBox: optionalTextValue(formData, "po_box") ?? "",
      projectAddress: optionalTextValue(formData, "project_address") ?? "",
      quotationDate: payload.quotation_date,
      reference: payload.legacy_reference ?? payload.title ?? "Quotation reference",
      telephone: optionalTextValue(formData, "telephone") ?? "",
    },
    notes: {
      clientIntroNote: payload.notes ?? "",
      termsNote: "",
    },
    visibility: defaultDocumentVisibility,
  };
}

function safeQuotationCreateErrorMessage(error: {
  code?: string;
  details?: string;
  hint?: string;
  message?: string;
} | null | undefined) {
  if (!error) {
    return "Database error: quotation insert failed.";
  }

  if (error.code === "23505") {
    return "Could not create quotation because this quotation number already exists.";
  }

  if (error.code === "23503") {
    return "Project or client reference is no longer valid.";
  }

  if (error.code === "23502") {
    return "Quotation is missing a required value. Please check the title, client, and project.";
  }

  if (error.code === "23514") {
    return "Quotation settings are invalid. Please check the selected status and layout.";
  }

  if (error.code === "42501") {
    return "You do not have permission to create quotations.";
  }

  if (error.message && error.message.length <= 140) {
    return `Database error: ${error.message}`;
  }

  return "Database error: quotation insert failed.";
}

type QuotationCopyMode = "duplicate" | "revision" | "option";
type QuotationActionResult<T> =
  | { ok: true; data: T; message: string }
  | { ok: false; error: string };

type QuotationCopySource = {
  id: string;
  client_id: string;
  project_id: string | null;
  quotation_no: string | null;
  option_no: number;
  revision_no: number;
  salesperson_id: string | null;
  title: string;
  quotation_date: string;
  status: string;
  currency: string;
  vat_percent: number;
  payment_terms: string | null;
  validity: string | null;
  delivery_terms: string | null;
  warranty_terms: string | null;
  notes: string | null;
  layout_mode: string;
  layout_settings: Record<string, unknown> | null;
  overall_discount_type: string;
  overall_discount_value: number;
  grand_total: number | null;
  is_active: boolean;
};

type QuotationSectionCopySource = {
  id: string;
  section_title: string;
  section_notes: string | null;
  section_type: string;
  parent_section_id: string | null;
  section_kind: string;
  title_align: string;
  title_bold: boolean;
  title_bg: string;
  title_size: string;
  row_height: number | null;
  sort_order: number;
};

type QuotationItemCopySource = {
  id: string;
  quotation_id: string;
  section_id: string | null;
  item_type: string;
  source_template_id: string | null;
  source_component_data: unknown;
  manual_serial: string | null;
  item_code_snapshot: string | null;
  item_name_snapshot: string | null;
  brand_name_snapshot: string | null;
  category_name_snapshot: string | null;
  specified_image_url_snapshot: string | null;
  proposed_image_url_snapshot: string | null;
  specification_snapshot: string | null;
  finish_selections_snapshot: unknown;
  selected_options_snapshot: unknown;
  internal_components_snapshot: unknown;
  room_name_snapshot: string | null;
  model_snapshot: string | null;
  finish_snapshot: string | null;
  size_snapshot: string | null;
  origin_snapshot: string | null;
  warranty_snapshot: string | null;
  supplier_name_snapshot: string | null;
  supplier_notes_snapshot: string | null;
  qty: number;
  unit_label: string;
  unit_price: number;
  discount_type: string;
  discount_value: number;
  net_price: number;
  net_total: number;
  currency: string;
  sort_order: number;
  is_optional: boolean;
  parent_item_id: string | null;
  include_in_total: boolean;
  internal_cost: number;
  margin_type: string;
  margin_value: number;
  is_rate_only: boolean;
  line_style: string;
  row_height: number | null;
  cell_layout: unknown;
  notes: string | null;
};

type ProductTemplateSnapshotSource = {
  id: string;
  brand_id: string;
  main_category_id: string | null;
  sub_category_id: string | null;
  template_code: string | null;
  template_name: string;
  item_code: string | null;
  description: string | null;
  default_specification: string | null;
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
  image_settings: Record<string, ImageDisplaySettings> | null;
  desking_size_pricing: unknown;
  variant_pricing: unknown;
  category_pricing: CategoryPricingRow[] | null;
  accessory_pricing: AccessoryPricingRow[] | null;
  unit_label: string;
  currency: string;
  default_unit_price: number;
};

type LinkedProductFamilySource = {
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
  default_price?: number;
  additional_price?: number;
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
  /** Native System / Base row (Phase B); omitted for Main Product rows. */
  role?: "system_base";
  variant_name?: string;
  display_name?: string;
  supplier_price_list_code?: string;
  dimension?: string;
  price?: number;
  currency?: string;
  specification?: string;
  price_components?: unknown;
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
  prices?: Record<string, number>;
  /** Direct-priced modular rows carry one scalar price instead of category cells. */
  price?: number | null;
  price_components?: unknown;
  specification?: string;
  modular_default_dimension?: string | null;
  modular_default_specification?: string | null;
  modular_pricing_mode?: string | null;
  modular_composition?: { min_starters?: number | null; max_starters?: number | null } | null;
  modular_role?: string | null;
  /** Optional cross-group exclusivity marker: only one Direct Modular group sharing this value may hold a selection. */
  modular_selection_family?: string | null;
  is_active?: boolean;
  sort_order?: number;
};

type AccessoryPricingRow = {
  id?: string;
  group_name?: string;
  group_is_required?: boolean;
  price_categories?: Array<{ id: string; label: string }>;
  items?: AccessoryPricingItem[];
  item_name?: string;
  supplier_price_list_code?: string;
  price?: number | null;
  currency?: string;
  specification?: string;
  is_active?: boolean;
  sort_order?: number;
  conditional_configuration?: AccessoryConditionalConfiguration;
};

type AccessoryPricingItem = {
  id?: string;
  item_name?: string;
  supplier_price_list_code?: string;
  price?: number | null;
  prices?: Record<string, number | null>;
  unavailable_price_categories?: string[];
  currency?: string;
  dimension?: string;
  specification?: string;
  importantRequirements?: string[];
  /** Supplier lines the item's one price is built from (office documents list them; never on client documents). */
  price_components?: unknown;
  is_active?: boolean;
  sort_order?: number;
};

type ProductComponentSnapshotSource = {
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

type SourcePriceTemplate = {
  id: string;
  desking_size_pricing: unknown;
  variant_pricing: unknown;
  category_pricing: CategoryPricingRow[] | null;
  accessory_pricing: AccessoryPricingRow[] | null;
  currency: string;
  default_unit_price: number;
};

function recordValue(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function isRecord(value: Record<string, unknown> | null): value is Record<string, unknown> {
  return Boolean(value);
}

function arrayValue(value: unknown) {
  return Array.isArray(value) ? value : [];
}

function stringRecordValue(value: unknown) {
  return typeof value === "string" && value ? value : null;
}

function findRecordById(rows: unknown, id: string | null) {
  if (!id) return null;

  return arrayValue(rows)
    .map(recordValue)
    .find((row) => row?.id === id) ?? null;
}

function currentAccessorySourceTotal({
  baseCurrency,
  pricingRule,
  selectedAddOns,
  template,
}: {
  baseCurrency: string;
  pricingRule?: PricingRule;
  selectedAddOns: Record<string, unknown>;
  template: SourcePriceTemplate;
}) {
  let total = 0;

  for (const group of arrayValue(selectedAddOns.groups).map(recordValue).filter(isRecord)) {
    for (const item of arrayValue(group.items).map(recordValue).filter(isRecord)) {
      const selectedId = stringRecordValue(item.id);
      if (!selectedId) return null;

      const currentItem = arrayValue(template.accessory_pricing)
        .map(recordValue)
        .flatMap((accessoryGroup) => arrayValue(accessoryGroup?.items).map(recordValue))
        .find((candidate) => candidate?.id === selectedId);

      if (!currentItem) return null;

      const currency = normalizeCurrency(stringRecordValue(currentItem.currency) ?? baseCurrency);
      if (currency !== baseCurrency) return null;

      total += calculationNumber(item.qty, 1) * ruleExactAmount(pricingRule, calculationNumber(currentItem.price));
    }
  }

  return ruleExactAmount(pricingRule, total);
}

function currentComponentSourceTotal({
  baseCurrency,
  components,
  pricingRule,
  selectedOptions,
}: {
  baseCurrency: string;
  components: ProductComponentSnapshotSource[];
  pricingRule?: PricingRule;
  selectedOptions: unknown;
}) {
  let total = 0;

  for (const option of arrayValue(selectedOptions).map(recordValue).filter(isRecord)) {
    const optionId = stringRecordValue(option.id);
    const isAccessorySnapshot = Boolean(option.group_name && option.item_name && option.price !== undefined);
    if (
      !optionId ||
      isAccessorySnapshot ||
      ["variant_pricing", "category_pricing", "desking_size", "system_pricing"].includes(String(option.item_type))
    ) {
      continue;
    }

    const component = components.find((candidate) => candidate.id === optionId);
    if (!component) return null;

    const currency = normalizeCurrency(component.currency);
    if (currency !== baseCurrency) return null;

    total += ruleExactAmount(pricingRule, component.unit_price);
  }

  return ruleExactAmount(pricingRule, total);
}

function currentSourcePriceFromSnapshot({
  components,
  pricingRule,
  sourceData,
  template,
}: {
  components: ProductComponentSnapshotSource[];
  pricingRule?: PricingRule;
  sourceData: unknown;
  template: SourcePriceTemplate;
}) {
  const data = recordValue(sourceData);
  if (data?.currency_conversion || data?.linked_products) return null;

  let sourcePrice = ruleExactAmount(pricingRule, template.default_unit_price);
  let sourceCurrency = normalizeCurrency(template.currency);

  const variantData = recordValue(data?.variant_pricing);
  const variantId = stringRecordValue(variantData?.id);
  if (variantId) {
    const currentVariant = findRecordById(flattenBaseModelPricingRows(template.variant_pricing ?? []), variantId);
    if (!currentVariant) return null;

    sourcePrice = ruleExactAmount(pricingRule, calculationNumber(currentVariant.price));
    sourceCurrency = normalizeCurrency(stringRecordValue(currentVariant.currency) ?? template.currency);
  }

  const categoryData = recordValue(data?.category_pricing);
  const categoryRow = recordValue(categoryData?.selected_row);
  const categoryId = stringRecordValue(categoryRow?.id);
  const selectedCategory = stringRecordValue(categoryData?.selected_category);
  if (categoryId && selectedCategory) {
    const currentCategory = findRecordById(template.category_pricing, categoryId);
    const prices = recordValue(currentCategory?.prices);
    if (!currentCategory || !prices) return null;

    sourcePrice = ruleExactAmount(pricingRule, calculationNumber(prices[selectedCategory]));
    sourceCurrency = normalizeCurrency(stringRecordValue(currentCategory.currency) ?? template.currency);
  }

  const deskingData = recordValue(data?.desking);
  const workstationRowId = stringRecordValue(deskingData?.workstation_row_id);
  const deskingLabel = stringRecordValue(deskingData?.size_label);
  if (workstationRowId || deskingLabel) {
    if (calculationNumber(deskingData?.accessory_price) > 0) return null;
    const match = findWorkstationPricingRow(template.desking_size_pricing ?? [], {
      groupId: stringRecordValue(deskingData?.workstation_group_id),
      rowId: workstationRowId,
      legacyLabel: workstationRowId ? null : deskingLabel,
    });
    if (!match) return null;
    const currentSize = match.row;
    sourceCurrency = normalizeCurrency(stringRecordValue(currentSize.currency) ?? template.currency);
    sourcePrice = ruleExactAmount(pricingRule, 
      calculationNumber(currentSize.default_price) +
      calculationNumber(currentSize.additional_price) * calculationNumber(deskingData?.additional_qty),
    );
  }

  const componentTotal = currentComponentSourceTotal({
    baseCurrency: sourceCurrency,
    components,
    pricingRule,
    selectedOptions: data?.selected_options,
  });
  if (componentTotal === null) return null;

  const accessoryTotal = data?.add_ons
    ? currentAccessorySourceTotal({
        baseCurrency: sourceCurrency,
        pricingRule,
        selectedAddOns: recordValue(data.add_ons) ?? {},
        template,
      })
    : 0;
  if (accessoryTotal === null) return null;

  // Native System / Base is its own priced row (system_pricing); old snapshots without it are unchanged.
  const systemPricing = currentSystemPricing(data, flattenBaseModelPricingRows(template.variant_pricing ?? []));
  if (systemPricing.kind === "missing") return null;
  let systemTotal = 0;
  if (systemPricing.kind === "ok") {
    if (normalizeCurrency(systemPricing.currency ?? template.currency) !== sourceCurrency) return null;
    systemTotal = ruleExactAmount(pricingRule, systemPricing.total);
  }

  return {
    currency: sourceCurrency,
    price: ruleConvertedPrice(pricingRule, sourcePrice + systemTotal + componentTotal + accessoryTotal),
  };
}

type QuotationItemPriceState = {
  id: string;
  currency: string;
  discount_value: number;
  item_name_snapshot?: string | null;
  net_price: number;
  net_total: number;
  quotation_id: string;
  source_component_data?: unknown;
  source_template_id: string | null;
  unit_price: number;
};

/** The value compared and recorded in the price history and audit log. Legacy: rounded up to 5, as before. Whole AED: exact. */
function priceHistoryValue(pricingRule: PricingRule | undefined) {
  return (value: unknown) => ruleExactAmount(pricingRule, value);
}

function quotationItemPriceChanged(
  current: QuotationItemPriceState,
  next: Pick<QuotationItemPriceState, "currency" | "discount_value" | "net_price" | "net_total" | "unit_price">,
  pricingRule?: PricingRule,
) {
  // Whole AED compares exact numbers: 1,401 to 1,403 is a change. The legacy comparison is unchanged.
  const quotationMoneyValue = priceHistoryValue(pricingRule);
  return (
    Math.abs(quotationMoneyValue(current.unit_price) - quotationMoneyValue(next.unit_price)) >= 0.01 ||
    normalizeCurrency(current.currency) !== normalizeCurrency(next.currency) ||
    Math.abs(quotationMoneyValue(current.discount_value) - quotationMoneyValue(next.discount_value)) >= 0.01 ||
    Math.abs(quotationMoneyValue(current.net_price) - quotationMoneyValue(next.net_price)) >= 0.01 ||
    Math.abs(quotationMoneyValue(current.net_total) - quotationMoneyValue(next.net_total)) >= 0.01
  );
}

function sourceReferenceMetadata(sourceData: unknown) {
  const reference = recordValue(recordValue(sourceData)?.source_price_reference);

  return {
    sourcePriceLabel: stringRecordValue(reference?.source_price_label),
    sourcePriceType: stringRecordValue(reference?.source_price_type),
  };
}

function manualSourcePricingFromSourceData(sourceData: unknown) {
  const data = recordValue(sourceData);
  const reference = recordValue(data?.source_price_reference);
  const manualSourcePrice =
    optionalNumericValue(data?.manual_source_price) ??
    optionalNumericValue(reference?.original_source_price);
  const manualSourceCurrency = normalizeCurrency(
    stringRecordValue(data?.manual_source_currency) ??
    stringRecordValue(reference?.original_source_currency) ??
    defaultCurrency,
  );

  if (manualSourcePrice === null) return null;

  return {
    currency: manualSourceCurrency,
    price: preciseDecimalValue(manualSourcePrice, 2),
  };
}

function manualConversionSourceComponentData({
  convertedPrice,
  conversionRate,
  currentSourceData,
  pricingRule,
  sourceCurrency,
  sourcePrice,
}: {
  convertedPrice: number;
  conversionRate: number;
  currentSourceData: unknown;
  pricingRule?: PricingRule;
  sourceCurrency: string;
  sourcePrice: number;
}) {
  const currentData = recordValue(currentSourceData);
  const currentReference = recordValue(currentData?.source_price_reference);
  const normalizedSourceCurrency = normalizeCurrency(sourceCurrency);
  const normalizedSourcePrice = preciseDecimalValue(sourcePrice, 2);
  const normalizedRate = preciseDecimalValue(conversionRate, 4);
  const normalizedConvertedPrice = ruleExactAmount(pricingRule, convertedPrice);

  return {
    ...(currentData ?? {}),
    manual_source_price: normalizedSourcePrice,
    manual_source_currency: normalizedSourceCurrency,
    manual_conversion_rate: normalizedRate,
    manual_converted_currency: "AED",
    manual_converted_price: normalizedConvertedPrice,
    source_price_reference: {
      ...(currentReference ?? {}),
      original_source_price: normalizedSourcePrice,
      original_source_currency: normalizedSourceCurrency,
      original_source_totals: {
        [normalizedSourceCurrency]: normalizedSourcePrice,
      },
      source_price_type: "manual_currency_conversion",
      source_price_label: "Manual currency conversion",
      source_price_key: "manual_currency_conversion",
      converted_quotation_price: normalizedConvertedPrice,
      quotation_currency: "AED",
    },
    currency_conversion: {
      target_currency: "AED",
      original_totals: {
        [normalizedSourceCurrency]: normalizedSourcePrice,
      },
      rates: normalizedSourceCurrency === "AED"
        ? {}
        : {
            [normalizedSourceCurrency]: normalizedRate,
          },
      converted_total: normalizedConvertedPrice,
      rounded_converted_total: normalizedConvertedPrice,
    },
  };
}

async function insertQuotationItemPriceHistory({
  changeType,
  changedBy,
  actorName,
  current,
  newValues,
  note,
  pricingRule,
  supabase,
}: {
  changeType: "manual" | "use_current_source_price" | "revision_adjustment" | "other";
  changedBy: string;
  actorName?: string | null;
  current: QuotationItemPriceState;
  newValues: Pick<QuotationItemPriceState, "currency" | "discount_value" | "net_price" | "net_total" | "unit_price">;
  note: string | null;
  pricingRule?: PricingRule;
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>;
}) {
  const quotationMoneyValue = priceHistoryValue(pricingRule);
  if (!quotationItemPriceChanged(current, newValues, pricingRule)) {
    return;
  }

  const { sourcePriceLabel, sourcePriceType } = sourceReferenceMetadata(current.source_component_data);
  const { error } = await supabase.from("quotation_item_price_history").insert({
    change_type: changeType,
    changed_by: changedBy,
    new_currency: normalizeCurrency(newValues.currency),
    new_discount_value: quotationMoneyValue(newValues.discount_value),
    new_net_price: quotationMoneyValue(newValues.net_price),
    new_net_total: quotationMoneyValue(newValues.net_total),
    new_unit_price: quotationMoneyValue(newValues.unit_price),
    note,
    old_currency: normalizeCurrency(current.currency),
    old_discount_value: quotationMoneyValue(current.discount_value),
    old_net_price: quotationMoneyValue(current.net_price),
    old_net_total: quotationMoneyValue(current.net_total),
    old_unit_price: quotationMoneyValue(current.unit_price),
    quotation_id: current.quotation_id,
    quotation_item_id: current.id,
    source_price_label: sourcePriceLabel,
    source_price_type: sourcePriceType,
    source_template_id: current.source_template_id,
  });

  if (error) {
    console.error("QUOTATION ITEM PRICE HISTORY INSERT ERROR", error.message);
    return;
  }

  const oldCurrency = normalizeCurrency(current.currency);
  const newCurrency = normalizeCurrency(newValues.currency);
  const action = changeType === "use_current_source_price"
    ? "row_price_updated"
    : changeType === "revision_adjustment"
      ? "revision_adjustment"
      : "row_price_updated";
  const title = changeType === "use_current_source_price"
    ? "Use current source price"
    : "Row price updated";

  // N2B3.1: the SAME already-normalized values the existing metadata below already computes
  // (quotationMoneyValue() called again on the same inputs - never a new/second normalization
  // algorithm, per PART 4). `changes` is additive only - every existing metadata key below is
  // untouched. Only the two allow-listed high-value fields (PART 11) are ever considered, and
  // only when the normalized value actually differs - no fake zero-delta entries.
  const oldUnitPriceValue = quotationMoneyValue(current.unit_price);
  const newUnitPriceValue = quotationMoneyValue(newValues.unit_price);
  const oldDiscountValueValue = quotationMoneyValue(current.discount_value);
  const newDiscountValueValue = quotationMoneyValue(newValues.discount_value);
  const itemPriceChanges: Array<{ field: string; label: string; oldValue: number; newValue: number; currency?: string }> = [];
  if (oldUnitPriceValue !== newUnitPriceValue) {
    itemPriceChanges.push({ field: "unit_price", label: "Unit price", oldValue: oldUnitPriceValue, newValue: newUnitPriceValue, currency: newCurrency });
  }
  if (oldDiscountValueValue !== newDiscountValueValue) {
    itemPriceChanges.push({ field: "discount_value", label: "Discount", oldValue: oldDiscountValueValue, newValue: newDiscountValueValue });
  }

  await createAuditLog(supabase, {
    entityType: "quotation_item",
    entityId: current.id,
    parentEntityType: "quotation",
    parentEntityId: current.quotation_id,
    action,
    title,
    description: `${quotationItemAuditLabel(current.item_name_snapshot)} - ${oldCurrency} ${quotationMoneyValue(current.unit_price)} -> ${newCurrency} ${quotationMoneyValue(newValues.unit_price)}`,
    metadata: {
      changeType,
      newCurrency,
      newDiscountValue: quotationMoneyValue(newValues.discount_value),
      newNetPrice: quotationMoneyValue(newValues.net_price),
      newNetTotal: quotationMoneyValue(newValues.net_total),
      newUnitPrice: quotationMoneyValue(newValues.unit_price),
      note,
      oldCurrency,
      oldDiscountValue: quotationMoneyValue(current.discount_value),
      oldNetPrice: quotationMoneyValue(current.net_price),
      oldNetTotal: quotationMoneyValue(current.net_total),
      oldUnitPrice: quotationMoneyValue(current.unit_price),
      sourcePriceLabel,
      sourcePriceType,
      ...(itemPriceChanges.length > 0 ? { changes: itemPriceChanges } : {}),
    },
    actorName,
    createdBy: changedBy,
  });
}

const quotationCopySelect =
  "id,client_id,project_id,quotation_no,option_no,revision_no,salesperson_id,title,quotation_date,status,currency,vat_percent,payment_terms,validity,delivery_terms,warranty_terms,notes,layout_mode,layout_settings,overall_discount_type,overall_discount_value,grand_total,is_active";

const sectionCopySelect =
  "id,section_title,section_notes,section_type,parent_section_id,section_kind,title_align,title_bold,title_bg,title_size,row_height,sort_order";

const itemCopySelect =
  "id,quotation_id,section_id,item_type,source_template_id,source_component_data,manual_serial,item_code_snapshot,item_name_snapshot,brand_name_snapshot,category_name_snapshot,specified_image_url_snapshot,proposed_image_url_snapshot,specification_snapshot,finish_selections_snapshot,selected_options_snapshot,internal_components_snapshot,room_name_snapshot,model_snapshot,finish_snapshot,size_snapshot,origin_snapshot,warranty_snapshot,supplier_name_snapshot,supplier_notes_snapshot,allow_material_continuation_page,qty,unit_label,unit_price,discount_type,discount_value,net_price,net_total,currency,sort_order,is_optional,parent_item_id,include_in_total,internal_cost,margin_type,margin_value,is_rate_only,line_style,row_height,cell_layout,notes";

function finishSelectionsValue(formData: FormData) {
  const labels = formData.getAll("finish_group_label[]");
  const sourceTypes = formData.getAll("finish_source_type[]");
  const sourceScopes = formData.getAll("finish_source_scope[]");
  const brandMaterialIds = formData.getAll("finish_brand_material_id[]");
  const materialGroupIds = formData.getAll("finish_material_group_id[]");
  const templateMaterialGroupIds = formData.getAll("finish_product_template_material_group_id[]");
  const brandNames = formData.getAll("finish_brand_name[]");
  const groupSortOrders = formData.getAll("finish_group_sort_order[]");
  const materialCategories = formData.getAll("finish_material_category[]");
  const codes = formData.getAll("finish_code[]");
  const names = formData.getAll("finish_name[]");
  const descriptions = formData.getAll("finish_description[]");
  const imageUrls = formData.getAll("finish_image_url[]");
  const sortOrders = formData.getAll("finish_sort_order[]");
  const ids = formData.getAll("finish_id[]");
  const removed = new Set(
    formData
      .getAll("finish_remove[]")
      .map((value) => String(value)),
  );
  const maxRows = Math.max(
    labels.length,
    sourceTypes.length,
    sourceScopes.length,
    brandMaterialIds.length,
    materialGroupIds.length,
    templateMaterialGroupIds.length,
    brandNames.length,
    groupSortOrders.length,
    materialCategories.length,
    codes.length,
    names.length,
    descriptions.length,
    imageUrls.length,
    sortOrders.length,
    ids.length,
  );

  return Array.from({ length: maxRows })
    .map((_, index) => {
      const groupLabel = String(labels[index] ?? "").trim();
      const sourceType = String(sourceTypes[index] ?? "").trim() || "custom";
      const sourceScope = String(sourceScopes[index] ?? "").trim() || sourceType;
      const brandMaterialId = String(brandMaterialIds[index] ?? "").trim();
      const materialGroupId = String(materialGroupIds[index] ?? "").trim();
      const templateMaterialGroupId = String(templateMaterialGroupIds[index] ?? "").trim();
      const brandName = String(brandNames[index] ?? "").trim();
      const groupSortOrder = Number.parseInt(String(groupSortOrders[index] ?? ""), 10);
      const materialCategory = String(materialCategories[index] ?? "").trim();
      const finishCode = String(codes[index] ?? "").trim();
      const finishName = String(names[index] ?? "").trim();
      const finishDescription = String(descriptions[index] ?? "").trim();
      const finishImageUrl = String(imageUrls[index] ?? "").trim();
      const id = String(ids[index] ?? "").trim() || `finish-${index + 1}`;
      const sortOrder = Number.parseInt(String(sortOrders[index] ?? ""), 10);

      return {
        id,
        source_type: sourceType,
        source_scope: sourceScope,
        brand_material_id: brandMaterialId,
        material_group_id: materialGroupId,
        product_template_material_group_id: templateMaterialGroupId,
        brand_name: brandName,
        group_label: groupLabel,
        group_sort_order: Number.isFinite(groupSortOrder) ? groupSortOrder : undefined,
        material_category: materialCategory,
        finish_code: finishCode,
        finish_name: finishName,
        finish_description: finishDescription,
        finish_image_url: finishImageUrl,
        show_in_quotation: formData.get(`finish_show_in_quotation_${index}`) === "on",
        show_in_specification: formData.get(`finish_show_in_specification_${index}`) === "on",
        sort_order: Number.isFinite(sortOrder) ? sortOrder : index,
      };
    })
    .filter((finish, index) => {
      if (removed.has(String(index))) return false;

      return Boolean(
        finish.group_label ||
        finish.finish_code ||
        finish.finish_name ||
        finish.finish_description ||
        finish.finish_image_url,
      );
    });
}

type FinishSelectionSnapshotRow = ReturnType<typeof finishSelectionsValue>[number];

function finishSnapshotValue(
  finishes: FinishSelectionSnapshotRow[],
  fallback: string | null,
) {
  const visibleFinishes = finishes.filter((finish) => finish.show_in_quotation);

  if (!visibleFinishes.length) {
    return fallback;
  }

  const groups = new Map<string, {
    label: string;
    groupSortOrder: number;
    items: Array<{
      label: string;
      sortOrder: number;
    }>;
  }>();

  visibleFinishes.forEach((finish, index) => {
    const groupKey =
      finish.product_template_material_group_id ||
      finish.material_group_id ||
      finish.group_label ||
      `group-${index}`;
    const groupLabel = finish.group_label || "Finish";
    const groupSortOrder = Number.isFinite(finish.group_sort_order)
      ? Number(finish.group_sort_order)
      : Number.MAX_SAFE_INTEGER;
    const itemLabel = [finish.finish_code, finish.finish_name].filter(Boolean).join(" ").trim() ||
      finish.finish_description ||
      "Selected finish";
    const itemSortOrder = Number.isFinite(finish.sort_order) ? Number(finish.sort_order) : index;
    const existing = groups.get(groupKey);

    if (existing) {
      existing.groupSortOrder = Math.min(existing.groupSortOrder, groupSortOrder);
      existing.items.push({ label: itemLabel, sortOrder: itemSortOrder });
      return;
    }

    groups.set(groupKey, {
      label: groupLabel,
      groupSortOrder,
      items: [{ label: itemLabel, sortOrder: itemSortOrder }],
    });
  });

  const lines = Array.from(groups.values())
    .sort((left, right) => left.groupSortOrder - right.groupSortOrder || left.label.localeCompare(right.label))
    .map((group) => {
      const items = group.items
        .sort((left, right) => left.sortOrder - right.sortOrder || left.label.localeCompare(right.label))
        .map((item) => item.label);

      return `${group.label}: ${items.join(", ")}`;
    });

  return lines.length ? lines.join("\n") : fallback;
}

function itemPayload(formData: FormData, userId: string | undefined, pricingRule: PricingRule) {
  const qty = numberValue(formData, "qty", 1);
  const rawUnitPrice = numberValue(formData, "unit_price", 0);
  const discountType = textValue(formData, "discount_type") || "amount";
  const rawDiscountValue = numberValue(formData, "discount_value", 0);
  const linePricing = roundedLinePricing(rawUnitPrice, discountType, rawDiscountValue, qty, pricingRule);
  const payload = {
    quotation_id: textValue(formData, "quotation_id"),
    section_id: optionalTextValue(formData, "section_id"),
    item_type: textValue(formData, "item_type") || "custom",
    manual_serial: optionalTextValue(formData, "manual_serial"),
    item_code_snapshot: optionalTextValue(formData, "item_code_snapshot"),
    item_name_snapshot: optionalTextValue(formData, "item_name_snapshot"),
    specified_image_url_snapshot: optionalTextValue(
      formData,
      "specified_image_url_snapshot",
    ),
    proposed_image_url_snapshot: optionalTextValue(
      formData,
      "proposed_image_url_snapshot",
    ),
    specification_snapshot: optionalTextValue(formData, "specification_snapshot"),
    finish_selections_snapshot: finishSelectionsValue(formData),
    room_name_snapshot: optionalTextValue(formData, "room_name_snapshot"),
    model_snapshot: optionalTextValue(formData, "model_snapshot"),
    finish_snapshot: optionalTextValue(formData, "finish_snapshot"),
    size_snapshot: optionalTextValue(formData, "size_snapshot"),
    origin_snapshot: optionalTextValue(formData, "origin_snapshot"),
    warranty_snapshot: optionalTextValue(formData, "warranty_snapshot"),
    supplier_name_snapshot: optionalTextValue(formData, "supplier_name_snapshot"),
    supplier_notes_snapshot: optionalTextValue(formData, "supplier_notes_snapshot"),
    allow_material_continuation_page: boolValue(formData, "allow_material_continuation_page"),
    qty,
    unit_label: textValue(formData, "unit_label") || "Pc",
    unit_price: linePricing.unitPrice,
    discount_type: discountType,
    discount_value: linePricing.discountValue,
    net_price: linePricing.netPrice,
    net_total: linePricing.netTotal,
    currency: normalizeCurrency(textValue(formData, "currency") || defaultCurrency),
    sort_order: integerValue(formData, "sort_order", 0),
    is_optional: boolValue(formData, "is_optional"),
    parent_item_id: optionalTextValue(formData, "parent_item_id"),
    include_in_total: boolValue(formData, "is_optional") ? boolValue(formData, "include_in_total") : true,
    internal_cost: numberValue(formData, "internal_cost", 0),
    margin_type: textValue(formData, "margin_type") || "amount",
    margin_value: numberValue(formData, "margin_value", 0),
    is_rate_only: boolValue(formData, "is_rate_only"),
    line_style: textValue(formData, "line_style") || "normal",
    row_height: optionalIntegerInRange(formData, "row_height", 40, 600),
    cell_layout: cellLayoutValue(formData),
    is_active: boolValue(formData, "is_active"),
    notes: optionalTextValue(formData, "notes"),
  };

  return userId ? { ...payload, created_by: userId } : payload;
}

export async function recalculateQuotationTotals(quotationId: string) {
  await redirectWarehouseStaff();
  const supabase = await createSupabaseClient();
  const lockFailure = await quotationWriteLockReason(supabase, { quotationId });
  if (lockFailure) throw new Error(lockFailure);
  const { data: quotation, error: quotationError } = await supabase
    .from("quotations")
    .select("vat_percent,overall_discount_type,overall_discount_value,layout_settings")
    .eq("id", quotationId)
    .single<{
      layout_settings: unknown;
      vat_percent: number;
      overall_discount_type: string;
      overall_discount_value: number;
    }>();

  if (quotationError) {
    console.error("QUOTATION TOTAL READ ERROR", quotationError.message);
    return;
  }

  const { data: items, error: itemsError } = await supabase
    .from("quotation_items")
    .select("qty,unit_price,net_total,line_style,is_rate_only,item_type,is_optional,include_in_total")
    .eq("quotation_id", quotationId)
    .eq("is_active", true)
    .returns<
      Array<{
        qty: number;
        unit_price: number;
        net_total: number;
        line_style: string;
        is_rate_only: boolean;
        item_type: string;
        is_optional: boolean;
        include_in_total: boolean;
      }>
    >();

  if (itemsError) {
    console.error("QUOTATION ITEMS TOTAL ERROR", itemsError.message);
    return;
  }

  const pricedItems = (items ?? []).filter(
    (item) =>
      !item.is_rate_only &&
      (!item.is_optional || item.include_in_total === true) &&
      !excludedTotalLineStyles.has(item.line_style) &&
      !["note", "blank", "subtotal"].includes(item.item_type),
  );

  if (readPricingRule(quotation.layout_settings) === "whole_aed_v1") {
    const totals = wholeAedTotals({
      lines: pricedItems.map((item) => ({ qty: item.qty, unitPrice: item.unit_price, netTotal: item.net_total })),
      overallDiscountType: quotation.overall_discount_type, overallDiscountValue: quotation.overall_discount_value, vatPercent: quotation.vat_percent,
    });
    const { error } = await supabase.from("quotations").update({ subtotal: totals.subtotal, discount_total: totals.discount_total, vat_amount: totals.vat_amount, grand_total: totals.grand_total }).eq("id", quotationId);
    if (error) console.error("QUOTATION TOTAL UPDATE ERROR", error.message);
    return;
  }

  const subtotal = quotationMoneyValue(
    pricedItems.reduce((total, item) => total + quotationMoneyValue(item.qty * item.unit_price), 0),
  );
  const netTotal = quotationMoneyValue(
    pricedItems.reduce((total, item) => total + quotationMoneyValue(item.net_total), 0),
  );
  const discountTotal = quotationMoneyValue(Math.max(subtotal - netTotal, 0));
  const overallDiscountAmount = quotationMoneyValue(
    quotation.overall_discount_type === "percent"
      ? (netTotal * quotation.overall_discount_value) / 100
      : quotation.overall_discount_value,
  );
  const taxableTotal = quotationMoneyValue(Math.max(netTotal - overallDiscountAmount, 0));
  const vatAmount = quotationMoneyValue((taxableTotal * quotation.vat_percent) / 100);
  const grandTotal = quotationMoneyValue(taxableTotal + vatAmount);

  const { error } = await supabase
    .from("quotations")
    .update({
      subtotal,
      discount_total: discountTotal,
      vat_amount: vatAmount,
      grand_total: grandTotal,
    })
    .eq("id", quotationId);

  if (error) {
    console.error("QUOTATION TOTAL UPDATE ERROR", error.message);
  }
}

export async function createQuotation(formData: FormData) {
  const redirectPath = returnPath(formData, "/quotations");
  const { user, profile, displayName } = await requireActiveUser();
  const role = profile?.role;

  if (
    role !== "system_owner" &&
    role !== "admin_manager" &&
    role !== "procurement_manager" &&
    role !== "sales_designer" &&
    role !== "sales_coordinator" &&
    role !== "designer"
  ) {
    redirectQuotationCreateError(formData, redirectPath, "You do not have permission to create quotations.");
  }

  const payload = quotationPayload(formData, user.id);

  if (!payload.client_id) {
    redirectQuotationCreateError(formData, redirectPath, "Client is required.");
  }

  if (!payload.legacy_reference && !payload.title) {
    redirectQuotationCreateError(formData, redirectPath, "Reference / Project Name or title is required.");
  }

  if (!quotationStatuses.has(payload.status) || !layoutModes.has(payload.layout_mode)) {
    redirectQuotationCreateError(formData, redirectPath, "Select valid quotation settings.");
  }

  const salespersonId = optionalTextValue(formData, "salesperson_id");
  if (!salespersonId || !(await isActiveSalespersonProfile(salespersonId))) {
    redirectQuotationCreateError(formData, redirectPath, "Select a valid active Sales Manager.");
  }

  try {
    const supabase = await createSupabaseClient();
    const { data: client, error: clientError } = await supabase
      .from("clients")
      .select("id,company_name,client_number")
      .eq("id", payload.client_id)
      .maybeSingle<{ id: string; company_name: string | null; client_number: string | null }>();

    if (clientError) {
      console.error("QUOTATION CREATE CLIENT READ ERROR", {
        action: "createQuotation",
        client_id: payload.client_id,
        message: clientError.message,
      });
      redirectQuotationCreateError(formData, redirectPath, "Client could not be found.");
    }

    if (!client) {
      redirectQuotationCreateError(formData, redirectPath, "Client could not be found.");
    }

    let clientNumber = client.client_number;
    if (!clientSequenceFromNumber(clientNumber)) {
      try {
        clientNumber = await nextClientNumber(supabase);
        const { error: clientNumberUpdateError } = await supabase
          .from("clients")
          .update({ client_number: clientNumber })
          .eq("id", payload.client_id);

        if (clientNumberUpdateError) {
          console.error("QUOTATION CREATE CLIENT NUMBER UPDATE ERROR", {
            action: "createQuotation",
            client_id: payload.client_id,
            message: clientNumberUpdateError.message,
          });
          clientNumber = client.client_number;
        }
      } catch (numberError) {
        console.error("QUOTATION CREATE CLIENT NUMBER ASSIGN ERROR", {
          action: "createQuotation",
          client_id: payload.client_id,
          error: numberError,
        });
      }
    }

    const clientSequence = clientSequenceFromNumber(clientNumber);
    if (!clientSequence) {
      redirectQuotationCreateError(formData, redirectPath, "Client number is required before creating quotation numbers.");
    }

    payload.project_id = "";
    payload.legacy_reference = payload.legacy_reference || payload.title;
    payload.title = payload.title || payload.legacy_reference || "New quotation";
    payload.quotation_no = payload.quotation_no || formatQuotationNumber(
      clientSequence,
      await nextDirectQuotationSequence(supabase, payload.client_id, clientSequence),
    );

    if (payload.quotation_no) {
      const { data: duplicateQuotation, error: duplicateQuotationError } = await supabase
        .from("quotations")
        .select("id,client_id,project_id")
        .ilike("quotation_no", payload.quotation_no)
        .limit(1)
        .maybeSingle<{ id: string; client_id: string; project_id: string }>();

      if (duplicateQuotationError) {
        console.error("QUOTATION CREATE DUPLICATE CHECK ERROR", {
          action: "createQuotation",
          client_id: payload.client_id,
          project_id: payload.project_id,
          quotation_no: payload.quotation_no,
          message: duplicateQuotationError.message,
        });
      }

      if (duplicateQuotation) {
        const duplicateMessage =
          duplicateQuotation.client_id === payload.client_id &&
          duplicateQuotation.project_id === payload.project_id
            ? "This client already has this quotation number. Create a revision or option from the quotation folder."
            : "Could not create quotation because this quotation number already exists.";
        redirectQuotationCreateError(formData, redirectPath, duplicateMessage);
      }
    }

    const insertPayload = {
      ...payload,
      project_id: payload.project_id || null,
      salesperson_id: salespersonId || null,
      layout_settings: mergeDocumentSetupIntoLayoutSettings(
        withPricingRule({}, NEW_QUOTATION_PRICING_RULE),
        documentSetupFromCreateForm({ client: { ...client, client_number: clientNumber }, formData, payload }),
      ),
    };

    const { data, error } = await supabase
      .from("quotations")
      .insert(insertPayload)
      .select("id,title,quotation_no")
      .single<{ id: string; quotation_no: string | null; title: string }>();

    if (error || !data) {
      console.error("QUOTATION CREATE ERROR", {
        action: "createQuotation",
        client_id: payload.client_id,
        project_id: payload.project_id,
        quotation_no: payload.quotation_no,
        title: payload.title,
        code: error?.code,
        details: error?.details,
        hint: error?.hint,
        message: error?.message,
      });
      redirectQuotationCreateError(formData, redirectPath, safeQuotationCreateErrorMessage(error));
    }

    await createAuditLog(supabase, {
      entityType: "quotation",
      entityId: data.id,
      action: "quotation_created",
      title: "Quotation created",
      description: quotationLabel(data.title, data.quotation_no),
      metadata: {
        clientId: payload.client_id,
        projectId: payload.project_id,
        quotationLabel: quotationLabel(data.title, data.quotation_no),
        status: payload.status,
      },
      actorName: displayName,
      createdBy: user.id,
    });

    revalidatePath("/quotations");
    revalidatePath("/sales/quotations");
    revalidatePath(redirectPath);

    redirectWithMessage(`/quotations/${data.id}/local-builder`, "Quotation created.");
  } catch (error) {
    if (isRedirectError(error)) {
      throw error;
    }

    console.error("QUOTATION CREATE UNEXPECTED ERROR", {
      action: "createQuotation",
      client_id: payload.client_id,
      project_id: payload.project_id,
      quotation_no: payload.quotation_no,
      title: payload.title,
      error,
    });
    redirectQuotationCreateError(formData, redirectPath, "Database error: quotation insert failed.");
  }
}

export async function createQuotationClient(formData: FormData) {
  const { user } = await requireRecordsManager();
  const returnTo = textValue(formData, "return_to") || "/sales/quotations";
  const safeReturnTo = returnTo === "/sales/quotations" || returnTo === "/quotations"
    ? returnTo
    : "/sales/quotations";
  const companyName = textValue(formData, "company_name");

  if (!companyName) {
    redirectWithMessage(safeReturnTo, "Client/company name is required.");
  }

  const supabase = await createSupabaseClient();
  const { data: existingClient, error: existingClientError } = await supabase
    .from("clients")
    .select("id,company_name")
    .ilike("company_name", companyName)
    .limit(1)
    .maybeSingle<{ id: string; company_name: string | null }>();

  if (existingClientError) {
    logServerActionError("QUOTATION CLIENT DUPLICATE CHECK ERROR", existingClientError, {
      action: "createQuotationClient",
      table: "clients",
      companyName,
    });
    redirectWithMessage(safeReturnTo, actionErrorMessage("Client could not be checked", existingClientError));
  }

  if (existingClient) {
    redirect(
      pathWithParams(safeReturnTo, {
        client: existingClient.id,
        message: `${existingClient.company_name?.trim() || companyName} already exists and is selected.`,
      }),
    );
  }

  let clientNumber: string | null = null;
  try {
    clientNumber = await nextClientNumber(supabase);
  } catch (numberError) {
    logServerActionError("QUOTATION CLIENT NUMBER ASSIGN ERROR", numberError, {
      action: "createQuotationClient",
      table: "clients",
      companyName,
    });
  }

  const { data: client, error } = await supabase
    .from("clients")
    .insert({
      company_name: companyName,
      contact_person: optionalTextValue(formData, "contact_person"),
      email: optionalTextValue(formData, "email"),
      phone: optionalTextValue(formData, "phone"),
      address: optionalTextValue(formData, "address"),
      city: optionalTextValue(formData, "city"),
      country: textValue(formData, "country") || "UAE",
      trn: optionalTextValue(formData, "trn"),
      emirate_code: optionalTextValue(formData, "emirate_code"),
      legal_registration_type: optionalTextValue(formData, "legal_registration_type"),
      legal_registration_number: optionalTextValue(formData, "legal_registration_number"),
      legal_registration_authority: optionalTextValue(formData, "legal_registration_authority"),
      notes: optionalTextValue(formData, "notes"),
      is_active: true,
      created_by: user.id,
      ...(clientNumber ? { client_number: clientNumber } : {}),
    })
    .select("id")
    .single<{ id: string }>();

  if (error || !client) {
    logServerActionError("QUOTATION CLIENT CREATE ERROR", error, {
      action: "createQuotationClient",
      table: "clients",
      companyName,
    });
    redirectWithMessage(safeReturnTo, actionErrorMessage("Client could not be created", error));
  }

  revalidatePath("/clients");
  revalidatePath("/quotations");
  revalidatePath("/sales/quotations");
  redirect(pathWithParams(safeReturnTo, { client: client.id, message: "Client created and selected." }));
}

export async function saveQuotationItemToProductLibrary(formData: FormData) {
  const { user, displayName } = await requireProductLibraryManager();
  await requireEditableQuotationForm(formData, "item");
  const quotationItemId = textValue(formData, "quotation_item_id");
  const quotationId = textValue(formData, "quotation_id");
  const redirectPath = returnPath(
    formData,
    `/quotations/${quotationId}/builder#item-${quotationItemId}`,
  );
  const saveMode =
    textValue(formData, "save_mode") === "existing_family_variant"
      ? "existing_family_variant"
      : "new_family";
  const templateName = textValue(formData, "template_name");
  const brandId = textValue(formData, "brand_id");
  const mainCategoryId = optionalTextValue(formData, "main_category_id");
  const subCategoryId = optionalTextValue(formData, "sub_category_id");

  if (!quotationItemId || !quotationId) {
    redirectWithMessage(redirectPath, "Quotation row could not be identified.");
  }

  if (saveMode === "new_family" && (!templateName || !brandId)) {
    redirectWithMessage(redirectPath, "Template name and brand are required.");
  }

  const supabase = await createSupabaseClient();
  if (saveMode === "new_family") {
    const { data: brand, error: brandError } = await supabase
      .from("brands")
      .select("id")
      .eq("id", brandId)
      .eq("is_active", true)
      .maybeSingle<{ id: string }>();

    if (brandError || !brand) {
      console.error("SAVE QUOTATION ITEM TO LIBRARY BRAND ERROR", brandError?.message);
      redirectWithMessage(redirectPath, "Select a valid brand.");
    }
  }

  const { data: quotationItem, error: quotationItemError } = await supabase
    .from("quotation_items")
    .select(
      "id,quotation_id,source_template_id,source_component_data,item_type,item_code_snapshot,item_name_snapshot,specification_snapshot,model_snapshot,finish_snapshot,size_snapshot,origin_snapshot,supplier_name_snapshot,qty,unit_label,unit_price,currency,specified_image_url_snapshot,proposed_image_url_snapshot,notes,is_active",
    )
    .eq("id", quotationItemId)
    .eq("quotation_id", quotationId)
    .maybeSingle<{
      id: string;
      quotation_id: string;
      source_template_id: string | null;
      source_component_data: unknown;
      item_type: string;
      item_code_snapshot: string | null;
      item_name_snapshot: string | null;
      specification_snapshot: string | null;
      model_snapshot: string | null;
      finish_snapshot: string | null;
      size_snapshot: string | null;
      origin_snapshot: string | null;
      supplier_name_snapshot: string | null;
      qty: number;
      unit_label: string;
      unit_price: number;
      currency: string;
      specified_image_url_snapshot: string | null;
      proposed_image_url_snapshot: string | null;
      notes: string | null;
      is_active: boolean;
    }>();

  if (quotationItemError || !quotationItem || !quotationItem.is_active) {
    console.error("SAVE QUOTATION ITEM TO LIBRARY READ ERROR", quotationItemError?.message);
    redirectWithMessage(redirectPath, "Quotation row could not be loaded.");
  }

  if (quotationItem.source_template_id) {
    redirectWithMessage(redirectPath, "This row is already linked to the Product Library.");
  }

  const { data: quotation, error: quotationError } = await supabase
    .from("quotations")
    .select("id,project_id,title,quotation_no")
    .eq("id", quotationId)
    .maybeSingle<{ id: string; project_id: string | null; title: string; quotation_no: string | null }>();

  if (quotationError || !quotation) {
    console.error("SAVE QUOTATION ITEM TO LIBRARY QUOTATION ERROR", quotationError?.message);
    redirectWithMessage(redirectPath, "Quotation could not be loaded.");
  }

  if (mainCategoryId || subCategoryId) {
    const categoryIds = [mainCategoryId, subCategoryId].filter(Boolean) as string[];
    const { data: categories, error: categoriesError } = await supabase
      .from("product_categories")
      .select("id,brand_id,parent_id")
      .in("id", categoryIds)
      .returns<Array<{ id: string; brand_id: string; parent_id: string | null }>>();

    if (categoriesError) {
      console.error("SAVE QUOTATION ITEM TO LIBRARY CATEGORY ERROR", categoriesError.message);
      redirectWithMessage(redirectPath, "Category selection could not be validated.");
    }

    const categoryMap = new Map((categories ?? []).map((category) => [category.id, category]));
    if (mainCategoryId) {
      const mainCategory = categoryMap.get(mainCategoryId);
      if (!mainCategory || mainCategory.brand_id !== brandId || mainCategory.parent_id) {
        redirectWithMessage(redirectPath, "Select a valid main category for the chosen brand.");
      }
    }
    if (subCategoryId) {
      const subCategory = categoryMap.get(subCategoryId);
      if (!subCategory || subCategory.brand_id !== brandId || !subCategory.parent_id) {
        redirectWithMessage(redirectPath, "Select a valid subcategory for the chosen brand.");
      }
      if (!mainCategoryId || subCategory.parent_id !== mainCategoryId) {
        redirectWithMessage(redirectPath, "Selected subcategory does not belong to the chosen main category.");
      }
    }
  }

  if (saveMode === "existing_family_variant") {
    const existingTemplateId = textValue(formData, "existing_template_id");
    const variantName = textValue(formData, "variant_name");

    if (!existingTemplateId || !variantName) {
      redirectWithMessage(redirectPath, "Select a product family and variant label.");
    }

    const { data: existingTemplate, error: existingTemplateError } = await supabase
      .from("product_templates")
      .select("id,template_name,variant_pricing,is_active,pricing_version")
      .eq("id", existingTemplateId)
      .maybeSingle<{
        id: string;
        template_name: string;
        variant_pricing: unknown;
        is_active: boolean;
        pricing_version: number | string;
      }>();

    if (existingTemplateError || !existingTemplate || !existingTemplate.is_active) {
      console.error("SAVE QUOTATION ITEM TO EXISTING FAMILY READ ERROR", existingTemplateError?.message);
      redirectWithMessage(redirectPath, "Selected product family could not be loaded.");
    }

    const dimension = optionalTextValue(formData, "dimension");
    const expectedVersion = expectedPricingVersion(existingTemplate.pricing_version);
    if (expectedVersion === null) redirectWithMessage(redirectPath, pricingConflictMessage);
    const normalizedVariantPricing = normalizeBaseModelPricing<VariantPricingRow>(existingTemplate.variant_pricing ?? []);
    if (normalizedVariantPricing.issues.length) {
      redirectWithMessage(redirectPath, "Selected product family has invalid Base / Model pricing data.");
    }
    const variantRows = flattenBaseModelPricingRows<VariantPricingRow>(existingTemplate.variant_pricing ?? []);
    const duplicateVariant = variantRows.find((row) => {
      const sameName =
        (row.variant_name ?? "").trim().toLowerCase() === variantName.trim().toLowerCase();
      const sameDimension =
        (row.dimension ?? "").trim().toLowerCase() === (dimension ?? "").trim().toLowerCase();

      return row.is_active !== false && sameName && sameDimension;
    });

    if (duplicateVariant) {
      redirectWithMessage(
        redirectPath,
        "A similar variant already exists under the selected product family.",
      );
    }

    const variantItemCode = optionalTextValue(formData, "variant_item_code");
    const variantSpecification = [
      optionalTextValue(formData, "variant_specification"),
      variantItemCode ? `Item code: ${variantItemCode}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    const manualSourcePricing = manualSourcePricingFromSourceData(quotationItem.source_component_data);
    const nextVariantRow = {
        id: `variant-${Date.now()}`,
        variant_name: variantName,
        dimension: dimension ?? undefined,
        price: numberValue(formData, "variant_price", manualSourcePricing?.price ?? quotationItem.unit_price),
        currency: requireProductPricingCurrency(
          textValue(formData, "variant_currency") || manualSourcePricing?.currency || quotationItem.currency || defaultCurrency,
        ),
        specification: variantSpecification || undefined,
        sort_order: variantRows.length,
        is_active: true,
      };
    let nextVariantPricing: unknown = [...variantRows, nextVariantRow];
    if (normalizedVariantPricing.sourceKind === "grouped") {
      const groups = baseModelPricingGroups<VariantPricingRow>(existingTemplate.variant_pricing ?? []);
      if (groups.length !== 1) {
        redirectWithMessage(redirectPath, "Select a Base / Model group in the Product Template before adding this variant.");
      }
      nextVariantPricing = serializeBaseModelPricingGroups([{ ...groups[0], items: [...groups[0].items, nextVariantRow] }]);
    } else if (normalizedVariantPricing.sourceKind === "mixed") {
      redirectWithMessage(redirectPath, "Save and organize the Product Template Base / Model groups before adding this variant.");
    }

    const { data: savedTemplate, error: updateTemplateError } = await supabase
      .from("product_templates")
      .update({ variant_pricing: nextVariantPricing })
      .eq("id", existingTemplate.id)
      .eq("pricing_version", expectedVersion)
      .select("id,pricing_version")
      .maybeSingle();

    if (updateTemplateError) {
      console.error("SAVE QUOTATION ITEM TO EXISTING FAMILY UPDATE ERROR", updateTemplateError.message);
      redirectWithMessage(redirectPath, "Product variant could not be saved to the Product Library.");
    }
    if (!savedTemplate) redirectWithMessage(redirectPath, pricingConflictMessage);

    await createAuditLog(supabase, {
      entityType: "product_template",
      entityId: existingTemplate.id,
      parentEntityType: "quotation",
      parentEntityId: quotation.id,
      action: "product_template_variant_created_from_quote",
      title: "Product variant saved to library from quotation row",
      description: `${existingTemplate.template_name} / ${variantName}`,
      actorName: displayName,
      createdBy: user.id,
      metadata: {
        quotationItemId: quotationItem.id,
        quotationLabel: quotationLabel(quotation.title, quotation.quotation_no),
      },
    });

    revalidatePath("/products/templates");
    revalidatePath(`/quotations/${quotationId}`);
    revalidatePath(`/quotations/${quotationId}/builder`);
    redirect(
      pathWithParams(redirectPath, {
        message: "Item added under existing product family.",
        saved_template_id: existingTemplate.id,
        quote_library_brand_id: null,
        quote_library_image_notice: null,
        quote_library_item_id: quotationItem.id,
        quote_library_main_category_id: null,
        quote_library_saved_mode: "existing_family_variant",
        quote_library_sub_category_id: null,
      }),
    );
  }

  const description = optionalTextValue(formData, "description");
  const defaultSpecification = optionalTextValue(formData, "default_specification");
  const manualSourcePricing = manualSourcePricingFromSourceData(quotationItem.source_component_data);
  const requestedTemplateImage = parseProductLibraryImageReference(
    optionalTextValue(formData, "template_image_url"),
  );
  const requestedReferenceImage = parseProductLibraryImageReference(
    optionalTextValue(formData, "reference_image_url"),
  );
  const initialTemplateImageValue =
    requestedTemplateImage.kind === "direct"
      ? requestedTemplateImage.value
      : requestedTemplateImage.kind === "product"
        ? requestedTemplateImage.path
        : null;
  const initialReferenceImageValue =
    requestedReferenceImage.kind === "direct"
      ? requestedReferenceImage.value
      : requestedReferenceImage.kind === "product"
        ? requestedReferenceImage.path
        : null;
  const { data: productTemplate, error: productTemplateError } = await supabase
    .from("product_templates")
    .insert({
      brand_id: brandId,
      main_category_id: mainCategoryId,
      sub_category_id: subCategoryId,
      template_code: optionalTextValue(formData, "template_code"),
      template_name: templateName,
      item_code: optionalTextValue(formData, "item_code"),
      description,
      default_specification: defaultSpecification,
      origin: optionalTextValue(formData, "origin"),
      supplier_name: optionalTextValue(formData, "supplier_name"),
      default_image_url: initialTemplateImageValue,
      proposed_image_url_1: initialTemplateImageValue,
      reference_image_url: initialReferenceImageValue,
      unit_label: textValue(formData, "unit_label") || quotationItem.unit_label || "Pc",
      currency: requireProductPricingCurrency(
        textValue(formData, "currency") || manualSourcePricing?.currency || quotationItem.currency || defaultCurrency,
      ),
      default_unit_price: numberValue(
        formData,
        "default_unit_price",
        manualSourcePricing?.price ?? quotationItem.unit_price,
      ),
      is_active: true,
      created_by: user.id,
    })
    .select("id,template_name")
    .single<{ id: string; template_name: string }>();

  if (productTemplateError || !productTemplate) {
    console.error("SAVE QUOTATION ITEM TO LIBRARY INSERT ERROR", productTemplateError?.message);
    redirectWithMessage(redirectPath, "Product could not be saved to the Product Library.");
  }

  let imageNotice: string | null = null;
  const copiedImagePaths = new Map<string, string | null>();
  const resolveProductTemplateImage = async (reference: ProductLibraryImageReference) => {
    if (reference.kind === "empty") return null;
    if (reference.kind === "direct") return reference.value;
    if (reference.kind === "product") return reference.path;

    if (copiedImagePaths.has(reference.path)) {
      return copiedImagePaths.get(reference.path) ?? null;
    }

    try {
      const copiedPath = await copyQuoteImageToProductImages({
        sourcePath: reference.path,
        supabase,
        templateId: productTemplate.id,
      });
      copiedImagePaths.set(reference.path, copiedPath);
      return copiedPath;
    } catch (error) {
      console.error(
        "SAVE QUOTATION ITEM TO LIBRARY IMAGE COPY ERROR",
        error instanceof Error ? error.message : error,
      );
      imageNotice = "Image was not copied; please upload product image in Product Library.";
      copiedImagePaths.set(reference.path, null);
      return null;
    }
  };

  const finalTemplateImageValue = await resolveProductTemplateImage(requestedTemplateImage);
  const finalReferenceImageValue = await resolveProductTemplateImage(requestedReferenceImage);
  if (
    finalTemplateImageValue !== initialTemplateImageValue ||
    finalReferenceImageValue !== initialReferenceImageValue
  ) {
    const { error: imageUpdateError } = await supabase
      .from("product_templates")
      .update({
        default_image_url: finalTemplateImageValue,
        proposed_image_url_1: finalTemplateImageValue,
        reference_image_url: finalReferenceImageValue,
      })
      .eq("id", productTemplate.id);

    if (imageUpdateError) {
      console.error("SAVE QUOTATION ITEM TO LIBRARY IMAGE UPDATE ERROR", imageUpdateError.message);
      imageNotice = "Image was not copied; please upload product image in Product Library.";
    }
  }

  await createAuditLog(supabase, {
    entityType: "product_template",
    entityId: productTemplate.id,
    parentEntityType: "quotation",
    parentEntityId: quotation.id,
    action: "product_template_created_from_quote",
    title: "Product saved to library from quotation row",
    description: productTemplate.template_name,
    actorName: displayName,
    createdBy: user.id,
    metadata: {
      quotationItemId: quotationItem.id,
      quotationLabel: quotationLabel(quotation.title, quotation.quotation_no),
    },
  });

  revalidatePath("/products/templates");
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(`/quotations/${quotationId}/builder`);
  redirect(
    pathWithParams(redirectPath, {
      message: "Item saved as new product family.",
      saved_template_id: productTemplate.id,
      quote_library_brand_id: null,
      quote_library_image_notice: imageNotice,
      quote_library_item_id: quotationItem.id,
      quote_library_main_category_id: null,
      quote_library_saved_mode: "new_family",
      quote_library_sub_category_id: null,
    }),
  );
}

export async function createBrandMainCategoryFromQuoteForm(formData: FormData) {
  const { user } = await requireProductLibraryManager();
  const brandId = textValue(formData, "brand_id");
  const quotationId = textValue(formData, "quotation_id");
  const quotationItemId = textValue(formData, "quotation_item_id");
  const name = textValue(formData, "name");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder#item-${quotationItemId}`);

  if (!brandId || !quotationId || !quotationItemId || !name) {
    redirectWithMessage(redirectPath, "Brand and main category name are required.");
  }

  const supabase = await createSupabaseClient();
  const { data: brand, error: brandError } = await supabase
    .from("brands")
    .select("id")
    .eq("id", brandId)
    .eq("is_active", true)
    .maybeSingle<{ id: string }>();

  if (brandError || !brand) {
    console.error("QUOTE FORM MAIN CATEGORY BRAND ERROR", brandError?.message);
    redirectWithMessage(redirectPath, "Select a valid brand before creating a category.");
  }

  const { data: duplicate, error: duplicateError } = await supabase
    .from("product_categories")
    .select("id")
    .eq("brand_id", brandId)
    .is("parent_id", null)
    .ilike("name", name)
    .limit(1);

  if (duplicateError) {
    console.error("QUOTE FORM MAIN CATEGORY DUPLICATE ERROR", duplicateError.message);
    redirectWithMessage(redirectPath, "Main category could not be validated.");
  }

  if (duplicate?.length) {
    redirect(
      pathWithParams(redirectPath, {
        message: "A main category with that name already exists.",
        quote_library_brand_id: brandId,
        quote_library_item_id: quotationItemId,
      }),
    );
  }

  const { data: category, error: insertError } = await supabase
    .from("product_categories")
    .insert({
      brand_id: brandId,
      parent_id: null,
      name,
      is_active: true,
      sort_order: integerValue(formData, "sort_order", 0),
      created_by: user.id,
    })
    .select("id")
    .single<{ id: string }>();

  if (insertError || !category) {
    console.error("QUOTE FORM MAIN CATEGORY CREATE ERROR", insertError?.message);
    redirectWithMessage(redirectPath, "Main category could not be created.");
  }

  revalidatePath("/products/templates");
  revalidatePath("/products/brands");
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(`/quotations/${quotationId}/builder`);
  redirect(
    pathWithParams(redirectPath, {
      message: "Main category created.",
      quote_library_brand_id: brandId,
      quote_library_item_id: quotationItemId,
      quote_library_main_category_id: category.id,
      quote_library_sub_category_id: null,
    }),
  );
}

export async function createBrandSubcategoryFromQuoteForm(formData: FormData) {
  const { user } = await requireProductLibraryManager();
  const brandId = textValue(formData, "brand_id");
  const parentId = textValue(formData, "parent_id");
  const quotationId = textValue(formData, "quotation_id");
  const quotationItemId = textValue(formData, "quotation_item_id");
  const name = textValue(formData, "name");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder#item-${quotationItemId}`);

  if (!brandId || !parentId || !quotationId || !quotationItemId || !name) {
    redirectWithMessage(redirectPath, "Brand, main category, and subcategory name are required.");
  }

  const supabase = await createSupabaseClient();
  const { data: parentCategory, error: parentError } = await supabase
    .from("product_categories")
    .select("id,brand_id,parent_id")
    .eq("id", parentId)
    .maybeSingle<{ id: string; brand_id: string; parent_id: string | null }>();

  if (parentError || !parentCategory || parentCategory.brand_id !== brandId || parentCategory.parent_id) {
    console.error("QUOTE FORM SUBCATEGORY PARENT ERROR", parentError?.message);
    redirectWithMessage(redirectPath, "Select a valid main category before creating a subcategory.");
  }

  const { data: duplicate, error: duplicateError } = await supabase
    .from("product_categories")
    .select("id")
    .eq("brand_id", brandId)
    .eq("parent_id", parentId)
    .ilike("name", name)
    .limit(1);

  if (duplicateError) {
    console.error("QUOTE FORM SUBCATEGORY DUPLICATE ERROR", duplicateError.message);
    redirectWithMessage(redirectPath, "Subcategory could not be validated.");
  }

  if (duplicate?.length) {
    redirect(
      pathWithParams(redirectPath, {
        message: "A subcategory with that name already exists.",
        quote_library_brand_id: brandId,
        quote_library_item_id: quotationItemId,
        quote_library_main_category_id: parentId,
      }),
    );
  }

  const { data: category, error: insertError } = await supabase
    .from("product_categories")
    .insert({
      brand_id: brandId,
      parent_id: parentId,
      name,
      is_active: true,
      sort_order: integerValue(formData, "sort_order", 0),
      created_by: user.id,
    })
    .select("id")
    .single<{ id: string }>();

  if (insertError || !category) {
    console.error("QUOTE FORM SUBCATEGORY CREATE ERROR", insertError?.message);
    redirectWithMessage(redirectPath, "Subcategory could not be created.");
  }

  revalidatePath("/products/templates");
  revalidatePath("/products/brands");
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(`/quotations/${quotationId}/builder`);
  redirect(
    pathWithParams(redirectPath, {
      message: "Subcategory created.",
      quote_library_brand_id: brandId,
      quote_library_item_id: quotationItemId,
      quote_library_main_category_id: parentId,
      quote_library_sub_category_id: category.id,
    }),
  );
}

function actionQuotationId(formData: FormData) {
  return textValue(formData, "quotation_id");
}

function validUuidOrNull(value: string | null | undefined) {
  const trimmed = value?.trim();

  return trimmed && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmed)
    ? trimmed
    : null;
}

function projectWorkflowQuotationPathParts(quotationNo: string | null | undefined) {
  const match = quotationNo?.trim().match(/^QN-(\d{4})-(\d{3})((?:-(?:R\d+|OPT\d+|V\d+))*)$/i);
  if (!match) return null;

  return {
    baseNo: formatQuotationNumber(Number(match[1]), Number(match[2])),
    clientSequence: Number(match[1]),
    opportunitySequence: Number(match[2]),
    suffixPath: match[3] ?? "",
  };
}

function baseQuotationNo(quotationNo: string | null) {
  return projectWorkflowQuotationPathParts(quotationNo)?.baseNo ?? quotationRootBaseNo(quotationNo);
}

function normalizedQuotationPath(quotationNo: string | null | undefined) {
  return quotationNo?.trim().toUpperCase() || null;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function directChildSequence(quotationNo: string | null | undefined, parentQuotationNo: string, type: "revision" | "option") {
  const suffix = type === "revision" ? "R" : "OPT";
  const match = normalizedQuotationPath(quotationNo)?.match(new RegExp(`^${escapeRegExp(parentQuotationNo)}-${suffix}(\\d+)$`, "i"));
  return match ? Number.parseInt(match[1], 10) : null;
}

type QuotationFolderRedirectCandidate = {
  id: string;
  quotation_no: string | null;
  revision_no: number | null;
  option_no: number | null;
  is_active: boolean;
  status: string;
  quotation_date: string;
};

function isOriginalQuotationCandidate(quotation: Pick<QuotationFolderRedirectCandidate, "quotation_no" | "revision_no" | "option_no">) {
  return (
    !quotationBranchTokensForAction(quotation.quotation_no).length &&
    (quotation.revision_no ?? 0) <= 0 &&
    Math.max(quotation.option_no ?? 1, 1) <= 1 &&
    !/-OPT\d+$/i.test(quotation.quotation_no ?? "")
  );
}

function quotationBranchTokensForAction(quotationNo: string | null | undefined) {
  return Array.from(quotationNo?.trim().matchAll(/-(R|OPT|V)(\d+)/gi) ?? []);
}

function latestQuotationCandidate(left: QuotationFolderRedirectCandidate, right: QuotationFolderRedirectCandidate) {
  const leftTime = new Date(left.quotation_date).getTime();
  const rightTime = new Date(right.quotation_date).getTime();
  return rightTime > leftTime ? right : left;
}

function safeQuotationDeleteRedirectPath({
  deletedQuotationId,
  folderSiblings,
  preferredQuotationId,
}: {
  deletedQuotationId: string;
  folderSiblings: QuotationFolderRedirectCandidate[];
  preferredQuotationId?: string | null;
}) {
  const remainingSiblings = folderSiblings.filter((candidate) => candidate.id !== deletedQuotationId);
  const preferredQuotation = preferredQuotationId
    ? remainingSiblings.find((candidate) => (
        candidate.id === preferredQuotationId &&
        candidate.is_active &&
        candidate.status !== "archived"
      ))
    : null;

  if (preferredQuotation) {
    return `/quotations/${preferredQuotation.id}`;
  }

  const originalQuotation = remainingSiblings.find((candidate) => (
    candidate.is_active &&
    candidate.status !== "archived" &&
    isOriginalQuotationCandidate(candidate)
  ));

  if (originalQuotation) {
    return `/quotations/${originalQuotation.id}`;
  }

  const activeQuotation = remainingSiblings
    .filter((candidate) => candidate.is_active && candidate.status !== "archived")
    .reduce<QuotationFolderRedirectCandidate | null>(
      (latest, candidate) => latest ? latestQuotationCandidate(latest, candidate) : candidate,
      null,
    );

  if (activeQuotation) {
    return `/quotations/${activeQuotation.id}`;
  }

  const archivedQuotation = remainingSiblings
    .reduce<QuotationFolderRedirectCandidate | null>(
      (latest, candidate) => latest ? latestQuotationCandidate(latest, candidate) : candidate,
      null,
    );

  return archivedQuotation ? `/quotations/${archivedQuotation.id}` : "/quotations";
}

function quotationIdFromQuotationPath(path: string) {
  const match = path.match(/^\/quotations\/([^/?#]+)/);
  return match?.[1] ?? null;
}

function nextDirectChildSequence(
  quotations: Array<{ quotation_no: string | null }>,
  parentQuotationNo: string,
  type: "revision" | "option",
) {
  return Math.max(
    0,
    ...quotations
      .map((quotation) => directChildSequence(quotation.quotation_no, parentQuotationNo, type))
      .filter((value): value is number => value !== null && Number.isFinite(value)),
  ) + 1;
}

function baseRevisionTitle(title: string) {
  return title.replace(/(?:\s+Rev\s+\d+)+$/i, "");
}

function baseOptionTitle(title: string) {
  return baseRevisionTitle(title).replace(/\s+-\s+Option\s+[A-Z0-9]+$/i, "").trim();
}

async function copyQuotation(
  formData: FormData,
  mode: QuotationCopyMode,
  message: string,
) {
  const { user, displayName } = await requireQuotationActionUser();
  const quotationId = actionQuotationId(formData);
  const redirectPath = returnPath(formData, "/quotations");
  const resultMode = textValue(formData, "result_mode") === "optimistic";
  const fail = (error: string): QuotationActionResult<never> => ({ ok: false, error });

  if (!quotationId) {
    if (resultMode) return fail("Quotation is required.");
    redirectWithMessage(redirectPath, "Quotation is required.");
  }

  const supabase = await createSupabaseClient();
  const { data: source, error: sourceError } = await supabase
    .from("quotations")
    .select(quotationCopySelect)
    .eq("id", quotationId)
    .single<QuotationCopySource>();

  if (sourceError || !source) {
    console.error("QUOTATION COPY READ ERROR", sourceError?.message);
    if (resultMode) return fail("Quotation could not be copied.");
    redirectWithMessage(redirectPath, "Quotation could not be copied.");
  }

  if (mode === "revision") {
    const { data: folderRows, error: folderRowsError } = await supabase
      .from("quotations")
      .select("id,quotation_no,layout_settings")
      .eq("client_id", source.client_id)
      .returns<Array<{ id: string; quotation_no: string | null; layout_settings: unknown }>>();
    if (folderRowsError) console.error("QUOTATION REVISION FOLDER READ ERROR", folderRowsError.message);
    const refusal = folderRowsError
      ? "Could not create revision. The parent quotation was not changed."
      : revisionRefusal(source, folderProjectOrderNo(folderRows ?? [], source.quotation_no));
    if (refusal) {
      if (resultMode) return fail(refusal);
      redirectWithMessage(redirectPath, refusal);
    }
  }
  if (mode === "option" && variationLinkFromLayoutSettings(source.layout_settings)) {
    const refusal = "A variation cannot have options. Create the option from the original quotation.";
    if (resultMode) return fail(refusal);
    redirectWithMessage(redirectPath, refusal);
  }

  const parentQuotationNo = normalizedQuotationPath(source.quotation_no);
  const duplicateDestinationMode = textValue(formData, "duplicate_destination_mode") === "create_new_enquiry"
    ? "create_new_enquiry"
    : "existing_enquiry";

  let title = `${source.title} - Copy`;
  let quotationNo: string | null = null;
  let optionNo = Math.max(source.option_no || 1, 1);
  let revisionNo = 0;
  let parentBranchMetadata: Record<string, unknown> = {};
  let clientId = source.client_id;
  let projectId = validUuidOrNull(source.project_id);
  let salespersonId = source.salesperson_id;
  let successRedirectPath = redirectPath;
  let successMessage = message;

  if (mode === "duplicate" && duplicateDestinationMode === "create_new_enquiry") {
    const { data: client, error: clientError } = await supabase
      .from("clients")
      .select("id,client_number")
      .eq("id", source.client_id)
      .maybeSingle<{ id: string; client_number: string | null }>();

    if (clientError || !client) {
      console.error("QUOTATION COPY CLIENT READ ERROR", clientError?.message);
      if (resultMode) return fail("Client could not be found.");
      redirectWithMessage(redirectPath, "Client could not be found.");
    }

    let clientNumber = client.client_number;
    if (!clientSequenceFromNumber(clientNumber)) {
      try {
        clientNumber = await nextClientNumber(supabase);
        const { error: clientNumberUpdateError } = await supabase
          .from("clients")
          .update({ client_number: clientNumber })
          .eq("id", source.client_id);

        if (clientNumberUpdateError) {
          console.error("QUOTATION COPY CLIENT NUMBER UPDATE ERROR", clientNumberUpdateError.message);
          clientNumber = client.client_number;
        }
      } catch (numberError) {
        console.error("QUOTATION COPY CLIENT NUMBER ASSIGN ERROR", numberError);
      }
    }

    const clientSequence = clientSequenceFromNumber(clientNumber);
    if (!clientSequence) {
      if (resultMode) return fail("Client number is required before creating quotation numbers.");
      redirectWithMessage(redirectPath, "Client number is required before creating quotation numbers.");
    }

    title = source.title;
    quotationNo = formatQuotationNumber(
      clientSequence,
      await nextDirectQuotationSequence(supabase, source.client_id, clientSequence),
    );
    optionNo = 1;
    revisionNo = 0;
    projectId = null;
    successMessage = "New enquiry created from quotation.";
  }

  if (mode === "duplicate" && duplicateDestinationMode === "existing_enquiry") {
    const destinationQuotationId = textValue(formData, "destination_quotation_id");
    if (!destinationQuotationId) {
      if (resultMode) return fail("Choose a destination folder before copying the quotation.");
      redirectWithMessage(redirectPath, "Choose a destination folder before copying the quotation.");
    }

    if (destinationQuotationId === source.id) {
      if (resultMode) return fail("Choose a different destination folder before copying the quotation.");
      redirectWithMessage(redirectPath, "Choose a different destination folder before copying the quotation.");
    }

    const { data: destination, error: destinationError } = await supabase
      .from("quotations")
      .select(quotationCopySelect)
      .eq("id", destinationQuotationId)
      .single<QuotationCopySource>();

    if (destinationError || !destination) {
      console.error("QUOTATION COPY DESTINATION READ ERROR", destinationError?.message);
      if (resultMode) return fail("Destination folder could not be found.");
      redirectWithMessage(redirectPath, "Destination folder could not be found.");
    }

    if (destination.is_active === false || destination.status === "archived") {
      if (resultMode) return fail("Choose an active destination folder before copying the quotation.");
      redirectWithMessage(redirectPath, "Choose an active destination folder before copying the quotation.");
    }

    const destinationParentQuotationNo = quotationOptionFolderRoot(destination.quotation_no)
      ?? normalizedQuotationPath(destination.quotation_no);
    clientId = destination.client_id;
    projectId = validUuidOrNull(destination.project_id);
    salespersonId = destination.salesperson_id;
    revisionNo = 0;

    if (destinationParentQuotationNo) {
      const { data: siblingQuotations, error: siblingQuotationsError } = await supabase
        .from("quotations")
        .select("id,quotation_no")
        .eq("client_id", destination.client_id)
        .returns<Array<{ id: string; quotation_no: string | null }>>();

      if (siblingQuotationsError) {
        console.error("QUOTATION COPY DESTINATION SIBLINGS READ ERROR", siblingQuotationsError.message);
        if (resultMode) return fail("Could not copy quotation to the selected folder.");
        redirectWithMessage(redirectPath, "Could not copy quotation to the selected folder.");
      }

      optionNo = nextQuotationOptionSequence(siblingQuotations ?? [], destinationParentQuotationNo);
      quotationNo = `${destinationParentQuotationNo}-OPT${optionNo}`;
    } else if (projectId) {
      const { data: projectFolderQuotations, error: projectFolderQuotationsError } = await supabase
        .from("quotations")
        .select("id,option_no")
        .eq("project_id", projectId)
        .returns<Array<{ id: string; option_no: number }>>();

      if (projectFolderQuotationsError) {
        console.error("QUOTATION COPY DESTINATION PROJECT READ ERROR", projectFolderQuotationsError.message);
        if (resultMode) return fail("Could not copy quotation to the selected folder.");
        redirectWithMessage(redirectPath, "Could not copy quotation to the selected folder.");
      }

      optionNo = Math.max(1, ...(projectFolderQuotations ?? []).map((entry) => entry.option_no ?? 1)) + 1;
      quotationNo = null;
    } else {
      optionNo = Math.max(destination.option_no || 1, 1) + 1;
      quotationNo = null;
    }

    title = `${baseOptionTitle(source.title)} - Option ${optionNo}`;
    successRedirectPath = `/quotations/${destination.id}`;
    successMessage = "Quotation copied to selected folder.";
  }

  if (mode === "revision") {
    if (!parentQuotationNo) {
      const nextRevisionNo = Math.max(source.revision_no ?? 0, 0) + 1;
      title = `${baseRevisionTitle(source.title)} Rev ${nextRevisionNo}`;
      quotationNo = null;
      optionNo = Math.max(source.option_no || 1, 1);
      revisionNo = nextRevisionNo;
      parentBranchMetadata = {
        parentQuotationId: source.id,
        parentQuotationNo: source.quotation_no,
        quotationType: "revision",
        branchPath: null,
        sequence: nextRevisionNo,
      };
    } else {
      const { data: siblingQuotations, error: siblingQuotationsError } = await supabase
        .from("quotations")
        .select("id,quotation_no")
        .eq("client_id", source.client_id)
        .returns<Array<{ id: string; quotation_no: string | null }>>();

      if (siblingQuotationsError) {
        console.error("QUOTATION REVISION SIBLINGS READ ERROR", siblingQuotationsError.message);
        if (resultMode) return fail("Could not create revision. The parent quotation was not changed.");
        redirectWithMessage(redirectPath, "Could not create revision. The parent quotation was not changed.");
      }

      const nextRevisionNo = nextDirectChildSequence(siblingQuotations ?? [], parentQuotationNo, "revision");
      title = `${baseRevisionTitle(source.title)} Rev ${nextRevisionNo}`;
      quotationNo = `${parentQuotationNo}-R${nextRevisionNo}`;
      optionNo = Math.max(source.option_no || quotationOptionNoFromQuotationNo(source.quotation_no) || 1, 1);
      revisionNo = nextRevisionNo;
      parentBranchMetadata = {
        parentQuotationId: source.id,
        parentQuotationNo,
        quotationType: "revision",
        branchPath: quotationNo,
        sequence: nextRevisionNo,
      };
    }
  }

  if (mode === "option") {
    if (!parentQuotationNo) {
      optionNo = Math.max(source.option_no ?? 1, 1) + 1;
      quotationNo = null;
      title = `${baseOptionTitle(source.title)} - Option ${optionNo}`;
      parentBranchMetadata = {
        parentQuotationId: source.id,
        parentQuotationNo: source.quotation_no,
        quotationType: "option",
        branchPath: null,
        sequence: optionNo,
      };
    } else {
      const { data: siblingQuotations, error: siblingQuotationsError } = await supabase
        .from("quotations")
        .select("id,quotation_no")
        .eq("client_id", source.client_id)
        .returns<Array<{ id: string; quotation_no: string | null }>>();

      if (siblingQuotationsError) {
        console.error("QUOTATION OPTION SIBLINGS READ ERROR", siblingQuotationsError.message);
        if (resultMode) return fail("Could not create option. The parent quotation was not changed.");
        redirectWithMessage(redirectPath, "Could not create option. The parent quotation was not changed.");
      }

      optionNo = nextQuotationOptionSequence(siblingQuotations ?? [], parentQuotationNo);
      quotationNo = `${parentQuotationNo}-OPT${optionNo}`;
      title = `${baseOptionTitle(source.title)} - Option ${optionNo}`;
      parentBranchMetadata = {
        parentQuotationId: source.id,
        parentQuotationNo,
        quotationType: "option",
        branchPath: quotationNo,
        sequence: optionNo,
      };
    }
  }

  const { data: newQuotation, error: insertError } = await supabase
    .from("quotations")
    .insert({
      client_id: clientId,
      project_id: projectId,
      quotation_no: quotationNo,
      option_no: optionNo,
      revision_no: revisionNo,
      salesperson_id: salespersonId,
      title,
      quotation_date: new Date().toISOString().slice(0, 10),
      status: "draft",
      currency: source.currency,
      vat_percent: source.vat_percent,
      payment_terms: source.payment_terms,
      validity: source.validity,
      delivery_terms: source.delivery_terms,
      warranty_terms: source.warranty_terms,
      notes: source.notes,
      layout_mode: source.layout_mode,
      // A locked source keeps its Project File only on itself: the new row starts unlocked, with the same pricing rule.
      layout_settings: withoutVariationLink(lockedSourceCopySettings(source, mode === "duplicate" && duplicateDestinationMode === "create_new_enquiry"
        ? newEnquiryCopyLayoutSettings(source.layout_settings)
        : mode === "revision" || mode === "option"
          ? branchLayoutSettings(source.layout_settings, parentBranchMetadata)
          : source.layout_settings ?? {})),
      overall_discount_type: source.overall_discount_type,
      overall_discount_value: source.overall_discount_value,
      is_active: true,
      created_by: user.id,
    })
    .select("id,quotation_no,option_no,title")
    .single<{ id: string; quotation_no: string | null; option_no: number; title: string }>();

  if (insertError || !newQuotation) {
    console.error("QUOTATION COPY CREATE ERROR", insertError?.message);
    if (resultMode) {
      return fail(
        mode === "revision"
          ? "Could not create revision. The original quotation was not changed."
          : mode === "option"
            ? "Could not create option. The original quotation was not changed."
            : "Quotation could not be copied.",
      );
    }
    redirectWithMessage(
      redirectPath,
      mode === "revision"
        ? "Could not create revision. The original quotation was not changed."
        : mode === "option"
          ? "Could not create option. The original quotation was not changed."
          : "Quotation could not be copied.",
    );
  }

  const { data: sections, error: sectionsError } = await supabase
    .from("quotation_sections")
    .select(sectionCopySelect)
    .eq("quotation_id", source.id)
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .returns<QuotationSectionCopySource[]>();

  if (sectionsError) {
    console.error("QUOTATION COPY SECTIONS READ ERROR", sectionsError.message);
    if (resultMode) return fail("Quotation sections could not be copied.");
    redirectWithMessage(redirectPath, "Quotation sections could not be copied.");
  }

  const pendingSectionParents: Array<{ id: string; parentSectionId: string | null }> = [];
  const sectionIdMap = new Map<string, string>();
  for (const section of sections ?? []) {
    const { id: _oldId, parent_section_id: parentSectionId, ...sectionPayload } = section;
    const { data: newSection, error: sectionInsertError } = await supabase
      .from("quotation_sections")
      .insert({
        ...sectionPayload,
        quotation_id: newQuotation.id,
        parent_section_id: null,
        is_active: true,
        created_by: user.id,
      })
      .select("id")
      .single<{ id: string }>();

    if (sectionInsertError || !newSection) {
      console.error("QUOTATION COPY SECTION CREATE ERROR", sectionInsertError?.message);
      if (resultMode) return fail("Quotation sections could not be copied.");
      redirectWithMessage(redirectPath, "Quotation sections could not be copied.");
    }

    sectionIdMap.set(_oldId, newSection.id);
    pendingSectionParents.push({ id: newSection.id, parentSectionId });
  }

  for (const section of pendingSectionParents) {
    const newParentId = section.parentSectionId
      ? sectionIdMap.get(section.parentSectionId) ?? null
      : null;

    if (!newParentId) continue;

    const { error } = await supabase
      .from("quotation_sections")
      .update({ parent_section_id: newParentId })
      .eq("id", section.id);

    if (error) {
      console.error("QUOTATION COPY SECTION PARENT UPDATE ERROR", error.message);
      if (resultMode) return fail("Quotation section hierarchy could not be copied.");
      redirectWithMessage(redirectPath, "Quotation section hierarchy could not be copied.");
    }
  }

  const { data: items, error: itemsError } = await supabase
    .from("quotation_items")
    .select(itemCopySelect)
    .eq("quotation_id", source.id)
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .returns<QuotationItemCopySource[]>();

  if (itemsError) {
    console.error("QUOTATION COPY ITEMS READ ERROR", itemsError.message);
    if (resultMode) return fail("Quotation items could not be copied.");
    redirectWithMessage(redirectPath, "Quotation items could not be copied.");
  }

  const itemPayloads = (items ?? []).map((item) => {
    const { id, section_id: sectionId, ...itemPayload } = item;
    void id;

    return {
      ...itemPayload,
      quotation_id: newQuotation.id,
      section_id: sectionId ? sectionIdMap.get(sectionId) ?? null : null,
      is_active: true,
      created_by: user.id,
    };
  });

  if (itemPayloads.length) {
    await prepareSharedSnapshotImages(supabase, itemPayloads);
    const { error: itemInsertError } = await supabase
      .from("quotation_items")
      .insert(itemPayloads);

    if (itemInsertError) {
      console.error("QUOTATION COPY ITEM CREATE ERROR", itemInsertError.message);
      if (resultMode) return fail("Quotation items could not be copied.");
      redirectWithMessage(redirectPath, "Quotation items could not be copied.");
    }
  }

  await recalculateQuotationTotals(newQuotation.id);
  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: newQuotation.id,
    action:
      mode === "revision"
        ? "revision_created"
        : mode === "option"
          ? "quotation_option_created"
          : "quotation_created",
    title: mode === "revision"
      ? "Revision created"
      : mode === "option"
        ? "Quotation option created"
      : "Quotation created",
    description: mode === "revision"
      ? quotationLabel(title, quotationNo)
      : mode === "option"
        ? quotationLabel(newQuotation.title, newQuotation.quotation_no)
        : `${quotationLabel(title, quotationNo)} duplicated`,
    metadata: {
      mode,
      optionNo,
      quotationLabel: quotationLabel(newQuotation.title, newQuotation.quotation_no),
      newRevisionNo: revisionNo,
      sourceQuotationId: source.id,
      sourceQuotationNo: source.quotation_no,
      sourceOptionNo: source.option_no,
      sourceRevisionNo: source.revision_no,
      sourceTitle: source.title,
    },
    actorName: displayName,
    createdBy: user.id,
  });
  revalidatePath("/quotations");
  revalidatePath(`/quotations/${newQuotation.id}`);
  revalidatePath(redirectPath);
  if ((mode === "duplicate" && duplicateDestinationMode === "create_new_enquiry") || isQuotationLocked(source)) {
    successRedirectPath = `/quotations/${newQuotation.id}`;
  }
  if (resultMode) {
    return {
      ok: true,
      data: {
        currency: source.currency,
        grand_total: source.grand_total ?? 0,
        id: newQuotation.id,
        option_no: optionNo,
        quotation_date: new Date().toISOString().slice(0, 10),
        quotation_no: newQuotation.quotation_no,
        revision_no: revisionNo,
        status: "draft",
        title: newQuotation.title,
      },
      message: successMessage,
    } satisfies QuotationActionResult<{
      currency: string;
      grand_total: number;
      id: string;
      option_no: number;
      quotation_date: string;
      quotation_no: string | null;
      revision_no: number;
      status: string;
      title: string;
    }>;
  }
  redirectWithMessage(successRedirectPath, successMessage);
}

export async function duplicateQuotation(formData: FormData) {
  await copyQuotation(formData, "duplicate", "Quotation duplicated.");
}

export async function createQuotationRevision(formData: FormData) {
  await copyQuotation(formData, "revision", "Revision created.");
}

export async function createQuotationOption(formData: FormData) {
  await copyQuotation(formData, "option", "Option created.");
}

export async function createQuotationRevisionOptimistic(formData: FormData) {
  formData.set("result_mode", "optimistic");
  return await copyQuotation(formData, "revision", "Revision created.");
}

export async function createQuotationOptionOptimistic(formData: FormData) {
  formData.set("result_mode", "optimistic");
  return await copyQuotation(formData, "option", "Option created.");
}

export async function createProjectVariation(formData: FormData) {
  const { user, displayName } = await requireQuotationActionUser();
  const quotationId = actionQuotationId(formData);
  const redirectPath = returnPath(formData, "/quotations");
  if (!quotationId) redirectWithMessage(redirectPath, "Quotation is required.");

  const supabase = await createSupabaseClient();
  const { data: source, error: sourceError } = await supabase
    .from("quotations")
    .select("id,client_id,project_id,quotation_no,salesperson_id,layout_settings")
    .eq("id", quotationId)
    .maybeSingle<{ id: string; client_id: string; project_id: string | null; quotation_no: string | null; salesperson_id: string | null; layout_settings: unknown }>();
  if (sourceError || !source) {
    console.error("VARIATION SOURCE READ ERROR", sourceError?.message);
    redirectWithMessage(redirectPath, "Variation could not be created.");
  }

  const projectFile = projectFileFromLayoutSettings(source.layout_settings);
  if (!projectFile || projectFile.quotationId !== source.id) {
    redirectWithMessage(redirectPath, "A variation can only be created from a Project's own quotation.");
  }
  if (typeof (source.layout_settings as { projectCancelledAt?: unknown } | null)?.projectCancelledAt === "string") {
    redirectWithMessage(redirectPath, "This Project is cancelled, so a variation cannot be created.");
  }
  const workflowParts = projectWorkflowQuotationPathParts(source.quotation_no);
  // The database numbering trigger rewrites quotation_no on any row with a project_id, so -V<n> can only live on a row without one.
  if (!workflowParts || validUuidOrNull(source.project_id)) {
    redirectWithMessage(redirectPath, "This Project uses an older quotation number, so a variation cannot be created yet.");
  }

  const { data: snapshot, error: snapshotError } = await supabase
    .from("project_snapshots")
    .select("id,order_no,revision_no,currency,vat_percent,subtotal,discount_total,overall_discount_type,overall_discount_value,vat_amount,grand_total,quotation_title,payment_terms,validity,delivery_terms,warranty_terms,notes,legacy_reference,layout_mode,layout_settings")
    .eq("quotation_id", source.id)
    .maybeSingle<{
      id: string; order_no: string; revision_no: number; currency: string; vat_percent: number; subtotal: number; discount_total: number;
      overall_discount_type: string | null; overall_discount_value: number; vat_amount: number; grand_total: number; quotation_title: string | null;
      payment_terms: string | null; validity: string | null; delivery_terms: string | null; warranty_terms: string | null; notes: string | null;
      legacy_reference: string | null; layout_mode: string | null; layout_settings: unknown;
    }>();
  if (snapshotError) {
    console.error("VARIATION SNAPSHOT READ ERROR", snapshotError.message);
    redirectWithMessage(redirectPath, "The Project's frozen copy could not be read. Nothing was created.");
  }
  if (!snapshot) redirectWithMessage(redirectPath, noSnapshotMessage);

  const { data: existing, error: existingError } = await supabase
    .from("quotations")
    .select("quotation_no,status,is_active,layout_settings")
    .eq("client_id", source.client_id)
    .ilike("quotation_no", `${workflowParts.baseNo}-V%`)
    .returns<ExistingVariation[]>();
  if (existingError) {
    console.error("VARIATION LIST READ ERROR", existingError.message);
    redirectWithMessage(redirectPath, "Variation could not be created.");
  }
  const decision = variationCreationDecision(existing ?? []);
  if (!decision.ok) redirectWithMessage(redirectPath, decision.message);

  // A new variation starts from the current scope: the latest applied variation when there is one, otherwise the original frozen copy.
  const { data: latestApplied, error: latestAppliedError } = await supabase
    .from("project_variations")
    .select("id,currency,vat_percent,subtotal,discount_total,overall_discount_type,overall_discount_value,vat_amount,grand_total,layout_settings,quotation_data")
    .eq("snapshot_id", snapshot.id)
    .order("variation_no", { ascending: false })
    .limit(1)
    .maybeSingle<{
      id: string; currency: string; vat_percent: number; subtotal: number; discount_total: number; overall_discount_type: string | null; overall_discount_value: number;
      vat_amount: number; grand_total: number; layout_settings: unknown; quotation_data: { payment_terms?: string | null; validity?: string | null; delivery_terms?: string | null; warranty_terms?: string | null; notes?: string | null; legacy_reference?: string | null; layout_mode?: string | null };
    }>();
  // The table is missing only before the migration is applied; then no variation has been applied either.
  if (latestAppliedError && latestAppliedError.code !== "42P01" && latestAppliedError.code !== "PGRST205") {
    console.error("VARIATION CURRENT SCOPE READ ERROR", latestAppliedError.message);
    redirectWithMessage(redirectPath, "The Project's frozen copy could not be read. Nothing was created.");
  }
  const scopeSource = latestApplied
    ? { ...latestApplied.quotation_data, ...latestApplied, order_no: snapshot.order_no, revision_no: snapshot.revision_no, quotation_title: snapshot.quotation_title }
    : snapshot;
  const [{ data: sections, error: sectionsError, count: sectionCount }, { data: items, error: itemsError, count: itemCount }] = await Promise.all([
    latestApplied
      ? supabase.from("project_variation_sections").select("original_section_id:variation_section_id,sort_order,data", { count: "exact" }).eq("variation_id", latestApplied.id).order("sort_order", { ascending: true }).returns<SnapshotSectionRow[]>()
      : supabase.from("project_snapshot_sections").select("original_section_id,sort_order,data", { count: "exact" }).eq("snapshot_id", snapshot.id).order("sort_order", { ascending: true }).returns<SnapshotSectionRow[]>(),
    latestApplied
      ? supabase.from("project_variation_items").select("original_item_id:variation_item_id,sort_order,data", { count: "exact" }).eq("variation_id", latestApplied.id).order("sort_order", { ascending: true }).returns<SnapshotItemRow[]>()
      : supabase.from("project_snapshot_items").select("original_item_id,sort_order,data", { count: "exact" }).eq("snapshot_id", snapshot.id).order("sort_order", { ascending: true }).returns<SnapshotItemRow[]>(),
  ]);
  // A partial read would silently drop approved scope.
  if (sectionsError || itemsError || !sections || !items || sectionCount !== sections.length || itemCount !== items.length) {
    console.error("VARIATION SNAPSHOT ROWS READ ERROR", sectionsError?.message ?? itemsError?.message);
    redirectWithMessage(redirectPath, "The Project's frozen copy could not be read. Nothing was created.");
  }

  const newQuotationId = crypto.randomUUID();
  const quotationNo = formatVariationNumber(workflowParts.baseNo, decision.variationNo);
  const link: VariationLink = { orderNo: snapshot.order_no, projectQuotationId: source.id, snapshotId: snapshot.id, variationNo: decision.variationNo, baseRevisionNo: snapshot.revision_no };
  const rows = variationRowsFromSnapshot({ quotationId: newQuotationId, userId: user.id, sections, items, newId: () => crypto.randomUUID() });

  const { data: created, error: insertError } = await supabase
    .from("quotations")
    .insert({
      id: newQuotationId,
      client_id: source.client_id,
      project_id: null,
      quotation_no: quotationNo,
      // revision_no and option_no stay plain: the base revision is in variationOf, and these drive the folder's latest revision.
      option_no: 1,
      revision_no: 0,
      salesperson_id: source.salesperson_id,
      title: `${snapshot.quotation_title ?? snapshot.order_no} - Variation ${decision.variationNo}`,
      quotation_date: new Date().toISOString().slice(0, 10),
      status: "draft",
      currency: scopeSource.currency ?? null,
      vat_percent: scopeSource.vat_percent ?? null,
      payment_terms: scopeSource.payment_terms ?? null,
      validity: scopeSource.validity ?? null,
      delivery_terms: scopeSource.delivery_terms ?? null,
      warranty_terms: scopeSource.warranty_terms ?? null,
      notes: scopeSource.notes ?? null,
      legacy_reference: scopeSource.legacy_reference ?? null,
      layout_mode: scopeSource.layout_mode ?? null,
      layout_settings: variationLayoutSettings(scopeSource.layout_settings, link, rows.idMap),
      overall_discount_type: scopeSource.overall_discount_type ?? null,
      overall_discount_value: scopeSource.overall_discount_value ?? null,
      // Starts at the approved totals, not recalculated. The first edit recalculates under the Project's pricing rule.
      subtotal: scopeSource.subtotal ?? null,
      discount_total: scopeSource.discount_total ?? null,
      vat_amount: scopeSource.vat_amount ?? null,
      grand_total: scopeSource.grand_total ?? null,
      is_active: true,
      created_by: user.id,
    })
    .select("id,quotation_no")
    .single<{ id: string; quotation_no: string | null }>();
  if (insertError || !created) {
    console.error("VARIATION CREATE ERROR", insertError?.message);
    redirectWithMessage(redirectPath, "Variation could not be created. If another person just created one, reload and try again.");
  }

  // Nothing half-made is left behind: rows go with the quotation.
  const undo = async (message: string, detail?: string) => {
    console.error("VARIATION CREATE ROLLBACK", detail);
    const { error } = await supabase.from("quotations").delete().eq("id", newQuotationId);
    if (error) console.error("VARIATION ROLLBACK ERROR", error.message);
    redirectWithMessage(redirectPath, message);
  };
  if (created.quotation_no !== quotationNo) await undo("This Project uses an older quotation number, so a variation cannot be created yet.", created.quotation_no ?? "no number");
  if (rows.sections.length) {
    const { error } = await supabase.from("quotation_sections").insert(rows.sections);
    if (error) await undo("Variation could not be created. Nothing was saved.", error.message);
  }
  if (rows.items.length) {
    await prepareSharedSnapshotImages(supabase, rows.items);
    const { error } = await supabase.from("quotation_items").insert(rows.items);
    if (error) await undo("Variation could not be created. Nothing was saved.", error.message);
  }

  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: newQuotationId,
    action: "project_variation_created",
    title: "Variation created",
    description: `${quotationNo} for Project ${snapshot.order_no}`,
    metadata: { orderNo: snapshot.order_no, projectQuotationId: source.id, snapshotId: snapshot.id, variationNo: decision.variationNo, baseRevisionNo: snapshot.revision_no },
    actorName: displayName,
    createdBy: user.id,
  });
  revalidatePath("/quotations");
  revalidatePath(`/quotations/${source.id}`);
  revalidatePath(`/projects/orders/${snapshot.order_no}`);
  redirectWithMessage(`/quotations/${newQuotationId}`, `Variation V${decision.variationNo} created.`);
}

/** Update Project File: the database applies the confirmed variation to its Project, all or nothing. */
export async function applyProjectVariation(formData: FormData) {
  await requireRecordsManager();
  const variationQuotationId = actionQuotationId(formData);
  const redirectPath = returnPath(formData, "/quotations");
  if (!variationQuotationId) redirectWithMessage(redirectPath, "Quotation is required.");

  const supabase = await createSupabaseClient();
  const { error } = await supabase.rpc("apply_project_variation", { p_variation_quotation_id: variationQuotationId });
  if (error) {
    console.error("APPLY VARIATION ERROR", { variationQuotationId, code: error.code, message: error.message });
    redirectWithMessage(redirectPath, applyVariationErrorMessage(error));
  }

  const { data: quotation } = await supabase.from("quotations").select("layout_settings").eq("id", variationQuotationId).maybeSingle<{ layout_settings: unknown }>();
  const link = variationLinkFromLayoutSettings(quotation?.layout_settings);
  revalidatePath("/quotations");
  revalidatePath(`/quotations/${variationQuotationId}`);
  revalidatePath("/projects/orders");
  revalidatePath("/projects/completed");
  revalidatePath("/procurement/orders");
  revalidatePath("/procurement/completed");
  if (link) {
    revalidatePath(`/quotations/${link.projectQuotationId}`);
    revalidatePath(`/projects/orders/${link.orderNo}`);
    revalidatePath(`/procurement/orders/${link.orderNo}`);
    revalidatePath(`/procurement/completed/${link.orderNo}`);
  }
  redirectWithMessage(link ? `/projects/orders/${link.orderNo}` : redirectPath, link ? `Project File ${link.orderNo} updated with variation V${link.variationNo}.` : "Project File updated.");
}

export async function deactivateQuotation(formData: FormData) {
  await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const quotationId = actionQuotationId(formData);
  const redirectPath = returnPath(formData, "/quotations");

  if (!quotationId) {
    redirectWithMessage(redirectPath, "Quotation is required.");
  }

  const supabase = await createSupabaseClient();
  const { error } = await supabase
    .from("quotations")
    .update({ is_active: false })
    .eq("id", quotationId);

  if (error) {
    console.error("QUOTATION DEACTIVATE ERROR", error.message);
    redirectWithMessage(redirectPath, "Quotation could not be deactivated.");
  }

  revalidatePath("/quotations");
  revalidatePath(redirectPath);
  redirectWithMessage(redirectPath, "Quotation moved to Archive.");
}

export async function archiveFolderQuotation(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  const lockFailure = await quotationFormLockReason(formData, "quotation");
  if (lockFailure) {
    if (textValue(formData, "result_mode") === "optimistic") return { ok: false as const, error: lockFailure };
    redirectWithMessage(returnPath(formData, "/quotations"), lockFailure);
  }
  const quotationId = actionQuotationId(formData);
  const redirectPath = returnPath(formData, "/quotations");
  const resultMode = textValue(formData, "result_mode") === "optimistic";
  const fail = (error: string): QuotationActionResult<never> => ({ ok: false, error });

  if (!quotationId) {
    if (resultMode) return fail("Quotation is required.");
    redirectWithMessage(redirectPath, "Quotation is required.");
  }

  const supabase = await createSupabaseClient();
  const { data: quotation, error: quotationError } = await supabase
    .from("quotations")
    .select("id,client_id,project_id,quotation_no,revision_no,option_no,title,status,is_active")
    .eq("id", quotationId)
    .maybeSingle<{
      id: string;
      client_id: string;
      project_id: string | null;
      quotation_no: string | null;
      revision_no: number | null;
      option_no: number | null;
      title: string;
      status: string;
      is_active: boolean;
    }>();

  if (quotationError || !quotation) {
    console.error("QUOTATION FOLDER ARCHIVE READ ERROR", quotationError?.message);
    if (resultMode) return fail("Quotation could not be archived.");
    redirectWithMessage(redirectPath, "Quotation could not be archived.");
  }

  const baseNo = baseQuotationNo(quotation.quotation_no);
  const { data: siblings, error: siblingsError } = await supabase
    .from("quotations")
    .select("id,quotation_no,revision_no,option_no,is_active")
    .eq("client_id", quotation.client_id)
    .returns<Array<{ id: string; quotation_no: string | null; revision_no: number | null; option_no: number | null; is_active: boolean }>>();

  if (siblingsError) {
    console.error("QUOTATION FOLDER ARCHIVE SIBLINGS ERROR", siblingsError.message);
    if (resultMode) return fail("Quotation could not be archived.");
    redirectWithMessage(redirectPath, "Quotation could not be archived.");
  }

  const activeFolderSiblings = (siblings ?? [])
    .filter((candidate) => candidate.is_active)
    .filter((candidate) => baseNo ? baseQuotationNo(candidate.quotation_no) === baseNo : candidate.id === quotation.id);

  if (activeFolderSiblings.length <= 1) {
    if (resultMode) return fail("Keep at least one active quotation in this folder.");
    redirectWithMessage(redirectPath, "Keep at least one active quotation in this folder.");
  }

  const { error: updateError } = await supabase
    .from("quotations")
    .update({
      is_active: false,
      status: "archived",
      status_note: "Archived from quotation folder.",
      status_updated_at: new Date().toISOString(),
      status_updated_by: user.id,
    })
    .eq("id", quotation.id);

  if (updateError) {
    console.error("QUOTATION FOLDER ARCHIVE UPDATE ERROR", updateError.message);
    if (resultMode) return fail("Quotation could not be archived.");
    redirectWithMessage(redirectPath, "Quotation could not be archived.");
  }

  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: quotation.id,
    action: "quotation_archived",
    title: "Quotation archived",
    description: quotationLabel(quotation.title, quotation.quotation_no),
    metadata: {
      old_status: quotation.status,
      quotationLabel: quotationLabel(quotation.title, quotation.quotation_no),
    },
    actorName: displayName,
    createdBy: user.id,
  });

  const fallbackQuotation = activeFolderSiblings.find((candidate) => candidate.id !== quotation.id);
  const nextPath = redirectPath === `/quotations/${quotation.id}` && fallbackQuotation
    ? `/quotations/${fallbackQuotation.id}`
    : redirectPath;

  revalidatePath("/quotations");
  revalidatePath(`/quotations/${quotation.id}`);
  if (fallbackQuotation) revalidatePath(`/quotations/${fallbackQuotation.id}`);
  revalidatePath(nextPath);
  if (resultMode) {
    return { ok: true, data: { id: quotation.id }, message: "Quotation archived." } satisfies QuotationActionResult<{ id: string }>;
  }
  redirectWithMessage(nextPath, "Quotation archived.");
}

export async function restoreQuotation(formData: FormData) {
  const { user } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const quotationId = actionQuotationId(formData);
  const redirectPath = returnPath(formData, "/quotations");

  if (!quotationId) {
    redirectWithMessage(redirectPath, "Quotation is required.");
  }

  const supabase = await createSupabaseClient();
  const { error } = await supabase
    .from("quotations")
    .update({
      is_active: true,
      status: "draft",
      status_note: "Restored from archive.",
      status_updated_at: new Date().toISOString(),
      status_updated_by: user.id,
    })
    .eq("id", quotationId)
    .eq("is_active", false);

  if (error) {
    console.error("QUOTATION RESTORE ERROR", error.message);
    redirectWithMessage(redirectPath, "Quotation could not be restored.");
  }

  revalidatePath("/quotations");
  revalidatePath(redirectPath);
  redirectWithMessage(redirectPath, "Quotation restored.");
}

export async function permanentlyDeleteQuotation(formData: FormData) {
  const { profile } = await requireActiveUser();
  await requireEditableQuotationForm(formData, "quotation");
  const quotationId = actionQuotationId(formData);
  const redirectPath = returnPath(formData, "/quotations");
  const confirmText = textValue(formData, "confirmText");

  if (!quotationId) {
    redirectWithMessage(redirectPath, "Quotation is required.");
  }

  const canManageRecords =
    profile?.role === "system_owner" ||
    profile?.role === "admin_manager" ||
    profile?.role === "procurement_manager" ||
    profile?.role === "sales_designer" ||
    profile?.role === "sales_coordinator" ||
    profile?.role === "designer";

  if (!canManageRecords) {
    redirectWithMessage(
      redirectPath,
      "You do not have permission to permanently delete quotations.",
    );
  }

  if (confirmText !== "DELETE") {
    redirectWithMessage(redirectPath, "Type DELETE to confirm permanent deletion.");
  }

  const supabase = await createSupabaseClient();
  const { data: quotation, error: quotationError } = await supabase
    .from("quotations")
    .select("id,client_id,project_id,quotation_no,revision_no,option_no,is_active,status,quotation_date")
    .eq("id", quotationId)
    .maybeSingle<{
      id: string;
      client_id: string;
      project_id: string | null;
      quotation_no: string | null;
      revision_no: number | null;
      option_no: number | null;
      is_active: boolean;
      status: string;
      quotation_date: string;
    }>();

  if (quotationError) {
    console.error("QUOTATION PERMANENT DELETE READ ERROR", quotationError.message);
    redirectWithMessage(redirectPath, "Quotation could not be loaded.");
  }

  if (!quotation) {
    redirectWithMessage(redirectPath, "Quotation could not be deleted because it was not found.");
  }

  if (quotation.is_active) {
    redirectWithMessage(redirectPath, "Archive this quotation before permanent deletion.");
  }

  const baseNo = baseQuotationNo(quotation.quotation_no);
  const { data: siblings, error: siblingsError } = await supabase
    .from("quotations")
    .select("id,quotation_no,revision_no,option_no,is_active,status,quotation_date")
    .eq("client_id", quotation.client_id)
    .returns<Array<{
      id: string;
      quotation_no: string | null;
      revision_no: number | null;
      option_no: number | null;
      is_active: boolean;
      status: string;
      quotation_date: string;
    }>>();

  if (siblingsError) {
    console.error("QUOTATION PERMANENT DELETE SIBLINGS ERROR", siblingsError.message);
    redirectWithMessage(redirectPath, "Quotation folder safety could not be verified.");
  }

  const folderSiblings = (siblings ?? [])
    .filter((candidate) => baseNo ? baseQuotationNo(candidate.quotation_no) === baseNo : candidate.id === quotation.id);
  const successRedirectPath = baseNo
    ? safeQuotationDeleteRedirectPath({
        deletedQuotationId: quotation.id,
        folderSiblings,
        preferredQuotationId: quotationIdFromQuotationPath(redirectPath),
      })
    : "/quotations";

  const { data: sections, error: sectionsReadError } = await supabase
    .from("quotation_sections")
    .select("id")
    .eq("quotation_id", quotationId)
    .returns<Array<{ id: string }>>();

  if (sectionsReadError) {
    console.error("QUOTATION SECTIONS PERMANENT DELETE READ ERROR", sectionsReadError.message);
    redirectWithMessage(
      redirectPath,
      `Quotation sections could not be loaded: ${sectionsReadError.message}`,
    );
  }

  const sectionIds = (sections ?? []).map((section) => section.id);

  if (sectionIds.length) {
    const { error: sectionItemsError } = await supabase
      .from("quotation_items")
      .delete()
      .in("section_id", sectionIds);

    if (sectionItemsError) {
      console.error("QUOTATION SECTION ITEMS PERMANENT DELETE ERROR", sectionItemsError.message);
      redirectWithMessage(
        redirectPath,
        `Quotation line items could not be permanently deleted: ${sectionItemsError.message}`,
      );
    }
  }

  const { error: unsectionedItemsError } = await supabase
    .from("quotation_items")
    .delete()
    .eq("quotation_id", quotationId)
    .is("section_id", null);

  if (unsectionedItemsError) {
    console.error("QUOTATION UNSECTIONED ITEMS PERMANENT DELETE ERROR", unsectionedItemsError.message);
    redirectWithMessage(
      redirectPath,
      `Quotation line items could not be permanently deleted: ${unsectionedItemsError.message}`,
    );
  }

  const { error: sectionsError } = await supabase
    .from("quotation_sections")
    .delete()
    .eq("quotation_id", quotationId);

  if (sectionsError) {
    console.error("QUOTATION SECTIONS PERMANENT DELETE ERROR", sectionsError.message);
    redirectWithMessage(
      redirectPath,
      `Quotation sections could not be permanently deleted: ${sectionsError.message}`,
    );
  }

  const { error: deleteError } = await supabase
    .from("quotations")
    .delete()
    .eq("id", quotationId)
    .eq("is_active", false);

  if (deleteError) {
    console.error("QUOTATION PERMANENT DELETE ERROR", deleteError.message);
    redirectWithMessage(
      redirectPath,
      `Quotation could not be permanently deleted: ${deleteError.message}`,
    );
  }

  revalidatePath("/quotations");
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(`/quotations/${quotationId}/builder`);
  revalidatePath(successRedirectPath);
  if (quotation.project_id) {
    revalidatePath(`/clients/projects/${quotation.project_id}`);
  }
  revalidatePath(redirectPath);
  redirectWithMessage(successRedirectPath, "Quotation permanently deleted.");
}

export async function createClientApprovalDraft(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const quotationId = actionQuotationId(formData);
  const redirectPath = returnPath(formData, quotationId ? `/quotations/${quotationId}` : "/quotations");

  if (!quotationId) {
    redirectWithMessage("/quotations", "Quotation is required.");
  }

  const supabase = await createSupabaseClient();
  const { data: quotation, error: quotationError } = await supabase
    .from("quotations")
    .select("id,client_id,project_id,quotation_no,title,legacy_reference,quotation_date,status,is_active,grand_total,vat_amount,currency,layout_settings")
    .eq("id", quotationId)
    .maybeSingle<{
      id: string;
      client_id: string | null;
      project_id: string | null;
      quotation_no: string | null;
      title: string | null;
      legacy_reference: string | null;
      quotation_date: string | null;
      status: string;
      is_active: boolean;
      grand_total: number | null;
      vat_amount: number | null;
      currency: string | null;
      layout_settings: unknown;
    }>();

  if (quotationError || !quotation) {
    logServerActionError("CLIENT APPROVAL QUOTATION READ ERROR", quotationError, {
      action: "createClientApprovalDraft",
      recordId: quotationId,
      table: "quotations",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Quotation could not be loaded", quotationError));
  }

  if (!quotation.is_active || quotation.status === "archived") {
    redirectWithMessage(redirectPath, "Archived quotations cannot be submitted to the client.");
  }

  if (quotation.status === "cancelled") {
    redirectWithMessage(redirectPath, "Cancelled quotations cannot be submitted to the client.");
  }

  if (!["ready_to_send", "ready_for_review"].includes(quotation.status)) {
    redirectWithMessage(
      redirectPath,
      "Mark this quotation as Ready to Send before submitting it to the client.",
    );
  }

  const workflowParts = projectWorkflowQuotationPathParts(quotation.quotation_no);
  if (!workflowParts || !quotation.quotation_no) {
    redirectWithMessage(redirectPath, "This older quotation needs to be prepared before it can be submitted to the client.");
  }
  // The client response number is per folder, so a variation's would collide with the Project's own.
  if (variationNoFromQuotationNo(quotation.quotation_no)) {
    redirectWithMessage(redirectPath, "Set this variation's status to Client Confirmed when the client agrees.");
  }

  if (!quotation.client_id) {
    redirectWithMessage(redirectPath, "Select a client before submitting this quotation.");
  }

  const existingDraft = clientApprovalDraftFromLayoutSettings(quotation.layout_settings);
  if (existingDraft?.quotationId === quotation.id) {
    redirectWithMessage(
      redirectPath,
      isCancelledClientApprovalStatus(existingDraft.approvalStatus)
        ? "A cancelled client response exists. Create/reactivate response workflow will be handled in a future phase."
        : "Client response record already exists for this quotation.",
    );
  }

  const { data: client, error: clientError } = await supabase
    .from("clients")
    .select("id,company_name")
    .eq("id", quotation.client_id)
    .maybeSingle<{ id: string; company_name: string | null }>();

  if (clientError || !client) {
    logServerActionError("CLIENT APPROVAL CLIENT READ ERROR", clientError, {
      action: "createClientApprovalDraft",
      recordId: quotation.client_id,
      table: "clients",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Client could not be loaded", clientError));
  }

  const safeProjectId = validUuidOrNull(quotation.project_id);
  const { data: project, error: projectError } = safeProjectId
    ? await supabase
        .from("projects")
        .select("id,project_name")
        .eq("id", safeProjectId)
        .maybeSingle<{ id: string; project_name: string | null }>()
    : { data: null, error: null };

  if (projectError) {
    logServerActionError("CLIENT APPROVAL PROJECT READ ERROR", projectError, {
      action: "createClientApprovalDraft",
      recordId: safeProjectId,
      table: "projects",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Project reference could not be loaded", projectError));
  }

  const documentSetup = documentSetupRecord(quotation.layout_settings);
  const documentHeader = recordValue(documentSetup.header);
  const reference =
    optionalTextFromUnknown(documentHeader?.reference) ??
    project?.project_name?.trim() ??
    quotation.legacy_reference?.trim() ??
    quotation.title?.trim() ??
    quotation.quotation_no;
  const now = new Date().toISOString();
  const approvalDraft: ClientApprovalDraft = {
    approvalNo: formatClientApprovalNumber(workflowParts.clientSequence, workflowParts.opportunitySequence),
    quotationId: quotation.id,
    quotationNo: quotation.quotation_no,
    folderNo: formatQuotationFolderNumber(workflowParts.clientSequence, workflowParts.opportunitySequence),
    opportunityNo: formatOpportunityNumber(workflowParts.clientSequence, workflowParts.opportunitySequence),
    clientId: client.id,
    clientName: client.company_name?.trim() || "Client",
    reference,
    projectName: project?.project_name?.trim() || null,
    // Whole AED stores the exact total. Legacy keeps the round up to 5.
    total: ruleExactAmount(readPricingRule(quotation.layout_settings), quotation.grand_total ?? 0),
    vatAmount: quotation.vat_amount ?? 0,
    currency: normalizeCurrency(quotation.currency),
    quotationFolderKey: quotationSalesFolderKey(quotation),
    quotationStatus: "sent_to_client",
    approvalStatus: "Pending Client Approval",
    createdAt: now,
    createdBy: user.id,
    documentSetupReference: optionalTextFromUnknown(documentHeader?.reference),
    source: "quotation_layout_settings",
  };

  const { error: updateError } = await supabase
    .from("quotations")
    .update({
      layout_settings: mergeClientApprovalDraftIntoLayoutSettings(quotation.layout_settings, approvalDraft),
      status: "sent_to_client",
      status_note: "Submitted to client. Waiting client decision.",
      status_updated_at: now,
      status_updated_by: user.id,
    })
    .eq("id", quotation.id);

  if (updateError) {
    logServerActionError("CLIENT APPROVAL QUOTATION UPDATE ERROR", updateError, {
      action: "createClientApprovalDraft",
      recordId: quotation.id,
      table: "quotations",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Submit to Client could not be completed", updateError));
  }

  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: quotation.id,
    action: "client_approval_prepared",
    title: "Client decision record prepared",
    description: `${approvalDraft.approvalNo} prepared for ${approvalDraft.quotationNo}`,
    metadata: {
      approvalNo: approvalDraft.approvalNo,
      approvalStatus: approvalDraft.approvalStatus,
      quotationLabel: quotationLabel(quotation.title, quotation.quotation_no),
    },
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath("/quotations");
  revalidatePath(`/quotations/${quotation.id}`);
  revalidatePath("/sales/quotations");
  revalidatePath("/sales/approvals");
  if (quotation.project_id) {
    revalidatePath(`/clients/projects/${quotation.project_id}`);
  }
  redirectWithMessage(redirectPath, "Quotation submitted to client. Waiting client decision.");
}

type ClientApprovalDecisionValue = "approve" | "reject" | "revision" | "cancel";

const clientApprovalDecisionValues = new Set<ClientApprovalDecisionValue>([
  "approve",
  "reject",
  "revision",
  "cancel",
]);

function approvalDecisionReturnPath(formData: FormData, fallback: string) {
  const value = textValue(formData, "return_to");

  return value.startsWith("/sales/approvals/") ||
    value.startsWith("/quotations/") ||
    value.startsWith("/projects/orders/")
    ? value
    : fallback;
}

function approvalDecisionStatus(decision: ClientApprovalDecisionValue): {
  approvalStatus: ClientApprovalStatus;
  quotationStatus: string;
  successMessage: string;
  statusNote: string;
} {
  switch (decision) {
    case "approve":
      return {
        approvalStatus: "Approved by Client",
        quotationStatus: "client_confirmed",
        successMessage: "Client response recorded. Create Project File from the quotation folder.",
        statusNote: "Client approved quotation. Project File can be created from the quotation folder.",
      };
    case "reject":
      return {
        approvalStatus: "Rejected by Client",
        quotationStatus: "cancelled",
        successMessage: "Client rejection recorded.",
        statusNote: "Rejected by Client.",
      };
    case "revision":
      return {
        approvalStatus: "Revision Requested",
        quotationStatus: "revision_required",
        successMessage: "Client revision request recorded.",
        statusNote: "Client requested changes.",
      };
    case "cancel":
      return {
        approvalStatus: "Cancelled",
        quotationStatus: "cancelled",
        successMessage: "Client decision record cancelled.",
        statusNote: "Client decision record cancelled.",
      };
  }
}

export async function recordClientApprovalDecision(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  const approvalNo = textValue(formData, "approval_no");
  const rawDecision = textValue(formData, "decision") as ClientApprovalDecisionValue;
  const decisionNote = optionalTextValue(formData, "decision_note");
  const redirectPath = approvalDecisionReturnPath(
    formData,
    approvalNo ? `/sales/approvals/${encodeURIComponent(approvalNo)}` : "/sales/approvals",
  );

  if (!approvalNo) {
    redirectWithMessage("/sales/approvals", "Client response number is required.");
  }

  if (!clientApprovalDecisionValues.has(rawDecision)) {
    redirectWithMessage(redirectPath, "Select a valid client decision.");
  }

  const supabase = await createSupabaseClient();
  const { data: quotations, error: quotationsError } = await supabase
    .from("quotations")
    .select("id,project_id,title,quotation_no,status,layout_settings")
    .returns<Array<{
      id: string;
      project_id: string | null;
      title: string | null;
      quotation_no: string | null;
      status: string;
      layout_settings: unknown;
    }>>();

  if (quotationsError) {
    logServerActionError("CLIENT APPROVAL DECISION LIST ERROR", quotationsError, {
      action: "recordClientApprovalDecision",
      table: "quotations",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Client decision could not be loaded", quotationsError));
  }

  const approvalEntry = (quotations ?? [])
    .map((quotation) => {
      const draft = clientApprovalDraftFromLayoutSettings(quotation.layout_settings);
      return draft?.approvalNo === approvalNo ? { quotation, draft } : null;
    })
    .find((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  if (!approvalEntry) {
    redirectWithMessage("/sales/approvals", "Client response could not be found.");
  }

  if (!isLockedQuotationUpdateAllowed(approvalEntry.quotation, { status: approvalDecisionStatus(rawDecision).quotationStatus })) {
    redirectWithMessage(redirectPath, quotationLockReason(approvalEntry.quotation)!);
  }

  if (!isActiveClientApprovalStatus(approvalEntry.draft.approvalStatus)) {
    redirectWithMessage(
      redirectPath,
      "Client response has already been recorded. Reopening/changing responses will be handled in a future phase.",
    );
  }

  const decision = approvalDecisionStatus(rawDecision);
  const now = new Date().toISOString();
  const nextDraft: ClientApprovalDraft = {
    ...approvalEntry.draft,
    approvalStatus: decision.approvalStatus,
    quotationStatus: decision.quotationStatus,
    decidedAt: now,
    decidedBy: user.id,
    decisionNote,
    previousApprovalStatus: approvalEntry.draft.approvalStatus,
    cancelledAt: decision.approvalStatus === "Cancelled" ? now : approvalEntry.draft.cancelledAt ?? null,
    cancelledReason: decision.approvalStatus === "Cancelled"
      ? decisionNote ?? "Client decision record was cancelled."
      : approvalEntry.draft.cancelledReason ?? null,
  };
  const statusNote = decisionNote
    ? `${decision.statusNote} ${decisionNote}`
    : decision.statusNote;

  const { error: updateError } = await supabase
    .from("quotations")
    .update({
      layout_settings: mergeClientApprovalDraftIntoLayoutSettings(
        approvalEntry.quotation.layout_settings,
        nextDraft,
      ),
      status: decision.quotationStatus,
      status_note: statusNote,
      status_updated_at: now,
      status_updated_by: user.id,
    })
    .eq("id", approvalEntry.quotation.id);

  if (updateError) {
    logServerActionError("CLIENT APPROVAL DECISION UPDATE ERROR", updateError, {
      action: "recordClientApprovalDecision",
      recordId: approvalEntry.quotation.id,
      table: "quotations",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Client decision could not be recorded", updateError));
  }

  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: approvalEntry.quotation.id,
    action: "client_approval_decision_recorded",
    title: "Client decision recorded",
    description: `${approvalNo} marked ${decision.approvalStatus}`,
    metadata: {
      approvalNo,
      approvalStatus: decision.approvalStatus,
      decisionNote,
      oldApprovalStatus: approvalEntry.draft.approvalStatus,
      oldQuotationStatus: approvalEntry.quotation.status,
      newQuotationStatus: decision.quotationStatus,
      quotationLabel: quotationLabel(approvalEntry.quotation.title, approvalEntry.quotation.quotation_no),
    },
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath("/sales/approvals");
  revalidatePath(`/sales/approvals/${approvalNo}`);
  revalidatePath(`/quotations/${approvalEntry.quotation.id}`);
  revalidatePath("/quotations");
  if (approvalEntry.quotation.project_id) {
    revalidatePath(`/clients/projects/${approvalEntry.quotation.project_id}`);
  }
  redirectWithMessage(redirectPath, decision.successMessage);
}

function confirmedOrderNumberFromApproval(approvalNo: string) {
  const match = approvalNo.trim().match(/^CP-(\d{4})-(\d{3})$/i);
  if (!match) return null;

  return formatConfirmedOrderNumber(Number(match[1]), Number(match[2]));
}

export async function createConfirmedOrderFromApproval(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  const approvalNo = textValue(formData, "approval_no");
  const redirectPath = approvalDecisionReturnPath(
    formData,
    approvalNo ? `/sales/approvals/${encodeURIComponent(approvalNo)}` : "/sales/approvals",
  );

  if (!approvalNo) {
    redirectWithMessage("/sales/approvals", "Client response number is required.");
  }

  const orderNo = confirmedOrderNumberFromApproval(approvalNo);
  if (!orderNo) {
    redirectWithMessage(redirectPath, "Project File number could not be generated.");
  }

  const supabase = await createSupabaseClient();
  const { data: quotations, error: quotationsError } = await supabase
    .from("quotations")
    .select("id,client_id,project_id,title,quotation_no,salesperson_id,status,is_active,layout_settings")
    .returns<Array<{
      id: string;
      client_id: string | null;
      project_id: string | null;
      title: string | null;
      quotation_no: string | null;
      salesperson_id: string | null;
      status: string;
      is_active: boolean;
      layout_settings: unknown;
    }>>();

  if (quotationsError) {
    logServerActionError("CONFIRMED ORDER APPROVAL LIST ERROR", quotationsError, {
      action: "createConfirmedOrderFromApproval",
      table: "quotations",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Project File could not be loaded", quotationsError));
  }

  const approvalEntry = (quotations ?? [])
    .map((quotation) => {
      const draft = clientApprovalDraftFromLayoutSettings(quotation.layout_settings);
      return draft?.approvalNo === approvalNo ? { quotation, draft } : null;
    })
    .find((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  if (!approvalEntry) {
    redirectWithMessage("/sales/approvals", "Client response could not be found.");
  }

  if (approvalEntry.draft.quotationId !== approvalEntry.quotation.id) {
    redirectWithMessage(redirectPath, "Client response source does not match the selected quotation.");
  }

  if (approvalEntry.draft.approvalStatus !== "Approved by Client") {
    redirectWithMessage(redirectPath, "Client response must be approved before creating a Project File.");
  }

  if (!approvalEntry.quotation.is_active || approvalEntry.quotation.status !== "client_confirmed") {
    redirectWithMessage(redirectPath, "Linked quotation must be approved and active before creating a Project File.");
  }

  if (!approvalEntry.quotation.salesperson_id) {
    redirectWithMessage(redirectPath, "Assign a Sales Manager before creating a Project File.");
  }

  if (approvalEntry.draft.confirmedOrder) {
    redirectWithMessage(
      redirectPath,
      `Project File ${approvalEntry.draft.confirmedOrder.orderNo} already exists for this client response.`,
    );
  }

  const now = new Date().toISOString();
  const confirmedOrder = {
    orderNo,
    approvalNo: approvalEntry.draft.approvalNo,
    quotationId: approvalEntry.draft.quotationId,
    quotationNo: approvalEntry.draft.quotationNo,
    folderNo: approvalEntry.draft.folderNo,
    opportunityNo: approvalEntry.draft.opportunityNo,
    clientId: approvalEntry.draft.clientId,
    clientName: approvalEntry.draft.clientName,
    reference: approvalEntry.draft.reference,
    total: approvalEntry.draft.total,
    vatAmount: approvalEntry.draft.vatAmount ?? null,
    currency: approvalEntry.draft.currency,
    quotationFolderKey:
      approvalEntry.draft.quotationFolderKey ??
      quotationSalesFolderKey(approvalEntry.quotation),
    status: "Confirmed" as const,
    createdAt: now,
    createdBy: user.id,
    source: "quotation_layout_settings" as const,
  };
  const nextDraft = {
    ...approvalEntry.draft,
    confirmedOrder,
  };

  const { error: updateError } = await supabase
    .from("quotations")
    .update({
      layout_settings: mergeClientApprovalDraftIntoLayoutSettings(
        approvalEntry.quotation.layout_settings,
        nextDraft,
      ),
      approved_salesperson_id: approvalEntry.quotation.salesperson_id,
      status_note: `Project File ${orderNo} created from approved quotation.`,
      status_updated_at: now,
      status_updated_by: user.id,
    })
    .eq("id", approvalEntry.quotation.id);

  if (updateError) {
    logServerActionError("CONFIRMED ORDER METADATA UPDATE ERROR", updateError, {
      action: "createConfirmedOrderFromApproval",
      recordId: approvalEntry.quotation.id,
      table: "quotations",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Project File could not be created", updateError));
  }

  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: approvalEntry.quotation.id,
    action: "confirmed_order_project_created",
    title: "Project File created",
    description: `${orderNo} created from ${approvalEntry.draft.quotationNo}`,
    metadata: {
      approvalNo,
      orderNo,
      quotationLabel: quotationLabel(approvalEntry.quotation.title, approvalEntry.quotation.quotation_no),
    },
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath("/sales/approvals");
  revalidatePath(`/sales/approvals/${approvalNo}`);
  revalidatePath(`/quotations/${approvalEntry.quotation.id}`);
  revalidatePath(`/projects/orders/${orderNo}`);
  revalidatePath("/quotations");
  revalidatePath("/insights/sales-report");
  revalidatePath("/settings/profile");
  if (approvalEntry.quotation.project_id) {
    revalidatePath(`/clients/projects/${approvalEntry.quotation.project_id}`);
  }
  redirectWithMessage(
    `/projects/orders/${orderNo}`,
    `Project File ${orderNo} created.`,
  );
}

function confirmedOrderNumberFromQuotationNo(quotationNo: string | null | undefined) {
  const workflowParts = projectWorkflowQuotationPathParts(quotationNo);
  if (!workflowParts) return null;

  return formatConfirmedOrderNumber(workflowParts.clientSequence, workflowParts.opportunitySequence);
}

export async function createProjectFileFromQuotation(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  const quotationId = actionQuotationId(formData);
  const redirectPath = returnPath(formData, quotationId ? `/quotations/${quotationId}` : "/quotations");

  if (!quotationId) {
    redirectWithMessage("/quotations", "Quotation is required.");
  }

  const supabase = await createSupabaseClient();
  const { data: quotation, error: quotationError } = await supabase
    .from("quotations")
    .select("id,client_id,project_id,title,legacy_reference,quotation_no,salesperson_id,status,is_active,grand_total,vat_amount,currency,layout_settings")
    .eq("id", quotationId)
    .maybeSingle<{
      id: string;
      client_id: string | null;
      project_id: string | null;
      title: string | null;
      legacy_reference: string | null;
      quotation_no: string | null;
      salesperson_id: string | null;
      status: string;
      is_active: boolean;
      grand_total: number | null;
      vat_amount: number | null;
      currency: string | null;
      layout_settings: unknown;
    }>();

  if (quotationError || !quotation) {
    logServerActionError("PROJECT FILE QUOTATION READ ERROR", quotationError, {
      action: "createProjectFileFromQuotation",
      recordId: quotationId,
      table: "quotations",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Quotation could not be loaded", quotationError));
  }

  if (!quotation.is_active || quotation.status === "archived") {
    redirectWithMessage(redirectPath, "Archived quotations cannot create a Project File.");
  }

  if (quotation.status !== "client_confirmed") {
    redirectWithMessage(redirectPath, "Set the quotation status to Client Approved before creating a Project File.");
  }

  if (!quotation.salesperson_id) {
    redirectWithMessage(redirectPath, "Assign a Sales Manager before creating a Project File.");
  }

  if (!quotation.client_id) {
    redirectWithMessage(redirectPath, "Add client before creating a Project File.");
  }

  const workflowParts = projectWorkflowQuotationPathParts(quotation.quotation_no);
  const orderNo = confirmedOrderNumberFromQuotationNo(quotation.quotation_no);
  if (!workflowParts || !quotation.quotation_no || !orderNo) {
    redirectWithMessage(redirectPath, "Prepare this older quotation before creating a Project File.");
  }

  const existingProjectFile = projectFileFromLayoutSettings(quotation.layout_settings);
  const existingApprovalDraft = clientApprovalDraftFromLayoutSettings(quotation.layout_settings);
  const existingOrder = existingProjectFile ?? existingApprovalDraft?.confirmedOrder ?? null;
  if (existingOrder) {
    redirectWithMessage(
      `/projects/orders/${existingOrder.orderNo}`,
      `Project File ${existingOrder.orderNo} already exists for this quotation.`,
    );
  }

  const { data: allQuotations, error: allQuotationsError } = await supabase
    .from("quotations")
    .select("id,layout_settings")
    .returns<Array<{ id: string; layout_settings: unknown }>>();

  if (allQuotationsError) {
    logServerActionError("PROJECT FILE DUPLICATE CHECK ERROR", allQuotationsError, {
      action: "createProjectFileFromQuotation",
      table: "quotations",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Project File could not be checked", allQuotationsError));
  }

  const duplicateOrder = (allQuotations ?? [])
    .filter((candidate) => candidate.id !== quotation.id)
    .map((candidate) => (
      projectFileFromLayoutSettings(candidate.layout_settings) ??
      clientApprovalDraftFromLayoutSettings(candidate.layout_settings)?.confirmedOrder ??
      null
    ))
    .find((candidate) => candidate?.orderNo === orderNo);

  if (duplicateOrder) {
    redirectWithMessage(`/projects/orders/${duplicateOrder.orderNo}`, `Project File ${duplicateOrder.orderNo} already exists.`);
  }

  const { data: client, error: clientError } = await supabase
    .from("clients")
    .select("id,company_name")
    .eq("id", quotation.client_id)
    .maybeSingle<{ id: string; company_name: string | null }>();

  if (clientError || !client) {
    logServerActionError("PROJECT FILE CLIENT READ ERROR", clientError, {
      action: "createProjectFileFromQuotation",
      recordId: quotation.client_id,
      table: "clients",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Client could not be loaded", clientError));
  }

  const safeProjectId = validUuidOrNull(quotation.project_id);
  const { data: project, error: projectError } = safeProjectId
    ? await supabase
        .from("projects")
        .select("id,project_name")
        .eq("id", safeProjectId)
        .maybeSingle<{ id: string; project_name: string | null }>()
    : { data: null, error: null };

  if (projectError) {
    logServerActionError("PROJECT FILE PROJECT READ ERROR", projectError, {
      action: "createProjectFileFromQuotation",
      recordId: safeProjectId,
      table: "projects",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Project reference could not be loaded", projectError));
  }

  const documentSetup = documentSetupRecord(quotation.layout_settings);
  const documentHeader = recordValue(documentSetup.header);
  const reference =
    optionalTextFromUnknown(documentHeader?.reference) ??
    project?.project_name?.trim() ??
    quotation.legacy_reference?.trim() ??
    quotation.title?.trim() ??
    quotation.quotation_no;
  const now = new Date().toISOString();
  const projectFile: ProjectFileRecord = {
    orderNo,
    approvalNo: existingApprovalDraft?.approvalNo ?? null,
    quotationId: quotation.id,
    quotationNo: quotation.quotation_no,
    folderNo: formatQuotationFolderNumber(workflowParts.clientSequence, workflowParts.opportunitySequence),
    opportunityNo: formatOpportunityNumber(workflowParts.clientSequence, workflowParts.opportunitySequence),
    clientId: client.id,
    clientName: client.company_name?.trim() || "Client",
    reference,
    // Whole AED stores the exact total. Legacy keeps the round up to 5.
    total: ruleExactAmount(readPricingRule(quotation.layout_settings), quotation.grand_total ?? 0),
    vatAmount: quotation.vat_amount ?? 0,
    currency: normalizeCurrency(quotation.currency),
    quotationFolderKey: quotationSalesFolderKey(quotation),
    status: "Confirmed",
    createdAt: now,
    createdBy: user.id,
    source: "direct_quotation_status",
  };

  const { error: updateError } = await supabase
    .from("quotations")
    .update({
      layout_settings: mergeProjectFileIntoLayoutSettings(quotation.layout_settings, projectFile),
      approved_salesperson_id: quotation.salesperson_id,
      status_note: `Project File ${orderNo} created from approved quotation.`,
      status_updated_at: now,
      status_updated_by: user.id,
    })
    .eq("id", quotation.id);

  if (updateError) {
    logServerActionError("PROJECT FILE METADATA UPDATE ERROR", updateError, {
      action: "createProjectFileFromQuotation",
      recordId: quotation.id,
      table: "quotations",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Project File could not be created", updateError));
  }

  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: quotation.id,
    action: "project_file_created",
    title: "Project File created",
    description: `${orderNo} created from ${quotation.quotation_no}`,
    metadata: {
      orderNo,
      quotationLabel: quotationLabel(quotation.title, quotation.quotation_no),
    },
    actorName: displayName,
    createdBy: user.id,
  });

  // The Project File is saved. Its frozen copy must never block or undo that: a miss is logged and picked up by backfill.
  const snapshotAttempt = await saveProjectSnapshot(supabase, quotation.id);

  revalidatePath("/quotations");
  revalidatePath(`/quotations/${quotation.id}`);
  revalidatePath(`/projects/orders/${orderNo}`);
  revalidatePath("/insights/sales-report");
  revalidatePath("/settings/profile");
  if (quotation.project_id) {
    revalidatePath(`/clients/projects/${quotation.project_id}`);
  }
  redirectWithMessage(`/projects/orders/${orderNo}`, `Project File ${orderNo} created.${projectSnapshotNotice(snapshotAttempt)}`);
}

export async function updateQuotation(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const id = textValue(formData, "id");
  const payload = quotationPayload(formData);
  const auditScope = textValue(formData, "audit_scope");

  if (!id || !payload.client_id || !payload.project_id || !payload.title) {
    redirectWithMessage("/quotations", "Quotation, client, project, and title are required.");
  }

  if (!quotationStatuses.has(payload.status) || !layoutModes.has(payload.layout_mode)) {
    redirectWithMessage(`/quotations/${id}`, "Select valid quotation settings.");
  }

  const supabase = await createSupabaseClient();
  const { data: currentQuotation, error: currentQuotationError } = await supabase
    .from("quotations")
    .select("id,title,quotation_no")
    .eq("id", id)
    .maybeSingle<{ id: string; quotation_no: string | null; title: string }>();

  if (currentQuotationError || !currentQuotation) {
    logServerActionError("QUOTATION UPDATE READ ERROR", currentQuotationError, {
      action: "updateQuotation",
      recordId: id,
      table: "quotations",
    });
    redirectWithMessage(`/quotations/${id}`, actionErrorMessage("Quotation could not be updated", currentQuotationError));
  }

  // This form writes quotation_no and project_id; the numbering trigger would then erase a variation's -V<n>.
  if (variationNoFromQuotationNo(currentQuotation.quotation_no)) {
    redirectWithMessage(`/quotations/${id}`, "A variation keeps its number and its Project.");
  }

  const { error } = await supabase.from("quotations").update(payload).eq("id", id);

  if (error) {
    logServerActionError("QUOTATION UPDATE ERROR", error, {
      action: "updateQuotation",
      recordId: id,
      table: "quotations",
    });
    redirectWithMessage(`/quotations/${id}`, actionErrorMessage("Quotation could not be updated", error));
  }

  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: currentQuotation.id,
    action: auditScope === "terms" ? "commercial_terms_updated" : "quotation_updated",
    title: auditScope === "terms" ? "Commercial terms updated" : "Quote details updated",
    description: quotationLabel(payload.title, payload.quotation_no),
    metadata: {
      layoutMode: payload.layout_mode,
      quotationLabel: quotationLabel(payload.title, payload.quotation_no),
      status: payload.status,
    },
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(id);
  revalidatePath("/quotations");
  revalidatePath(`/quotations/${id}`);
  redirectWithMessage(`/quotations/${id}`, "Quotation updated.");
}

export async function updateQuotationEnquiryDetails(formData: FormData) {
  const { user, displayName } = await requireQuotationActionUser();
  await requireEditableQuotationForm(formData, "quotation");
  const id = textValue(formData, "id");
  const payload = quotationPayload(formData);
  const salespersonId = optionalTextValue(formData, "salesperson_id");
  payload.legacy_reference = payload.legacy_reference || payload.title;
  payload.title = payload.title || payload.legacy_reference || "New quotation";

  if (!id || !payload.client_id || !payload.title) {
    redirectWithMessage(id ? `/quotations/${id}` : "/quotations", "Quotation and reference are required.");
  }

  if (!layoutModes.has(payload.layout_mode)) {
    redirectWithMessage(`/quotations/${id}`, "Select valid quotation settings.");
  }

  const supabase = await createSupabaseClient();
  const { data: currentQuotation, error: currentQuotationError } = await supabase
    .from("quotations")
    .select("id,title,quotation_no,layout_settings")
    .eq("id", id)
    .maybeSingle<{ id: string; layout_settings: Record<string, unknown> | null; quotation_no: string | null; title: string }>();

  if (currentQuotationError || !currentQuotation) {
    logServerActionError("QUOTATION ENQUIRY DETAILS READ ERROR", currentQuotationError, {
      action: "updateQuotationEnquiryDetails",
      recordId: id,
      table: "quotations",
    });
    redirectWithMessage(`/quotations/${id}`, actionErrorMessage("Enquiry details could not be updated", currentQuotationError));
  }

  const { data: client, error: clientError } = await supabase
    .from("clients")
    .select("id,company_name,client_number")
    .eq("id", payload.client_id)
    .maybeSingle<{ id: string; company_name: string | null; client_number: string | null }>();

  if (clientError || !client) {
    redirectWithMessage(`/quotations/${id}`, "Client could not be found.");
  }

  if (salespersonId) {
    if (!(await isActiveSalespersonProfile(salespersonId))) {
      redirectWithMessage(`/quotations/${id}`, "Select a valid active sales person.");
    }
  }

  const { error } = await supabase
    .from("quotations")
    .update({
      client_id: payload.client_id,
      currency: payload.currency,
      delivery_terms: payload.delivery_terms,
      layout_mode: payload.layout_mode,
      layout_settings: mergeDocumentSetupIntoLayoutSettings(
        currentQuotation.layout_settings,
        documentSetupFromCreateForm({ client, formData, payload }),
      ),
      legacy_reference: payload.legacy_reference,
      notes: payload.notes,
      payment_terms: payload.payment_terms,
      quotation_date: payload.quotation_date,
      salesperson_id: salespersonId,
      title: payload.title,
      validity: payload.validity,
      vat_percent: payload.vat_percent,
      warranty_terms: payload.warranty_terms,
    } as never)
    .eq("id", id);

  if (error) {
    logServerActionError("QUOTATION ENQUIRY DETAILS UPDATE ERROR", error, {
      action: "updateQuotationEnquiryDetails",
      recordId: id,
      table: "quotations",
    });
    redirectWithMessage(`/quotations/${id}`, actionErrorMessage("Enquiry details could not be updated", error));
  }

  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: currentQuotation.id,
    action: "enquiry_details_updated",
    title: "Enquiry details updated",
    description: quotationLabel(payload.title, currentQuotation.quotation_no),
    metadata: {
      clientId: payload.client_id,
      layoutMode: payload.layout_mode,
      quotationLabel: quotationLabel(payload.title, currentQuotation.quotation_no),
      salespersonId,
    },
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(id);
  revalidatePath("/quotations");
  revalidatePath(`/quotations/${id}`);
  redirectWithMessage(`/quotations/${id}`, "Enquiry details updated.");
}

function documentSetupBooleanGroup(formData: FormData, prefix: keyof typeof defaultDocumentVisibility, saved: unknown) {
  return mergeSubmittedDocumentVisibility(
    formData,
    recordValue(saved) ?? {},
    defaultDocumentVisibility[prefix],
    (key) => `${prefix}.${key}`,
    prefix === "specification",
  );
}

function specificationItemImageOverridesValue(formData: FormData, quotationId: string) {
  const rawValue = formData.get("item_image_overrides");
  if (typeof rawValue !== "string") return {};

  try {
    const parsed = recordValue(JSON.parse(rawValue));
    if (!parsed) return {};

    return Object.fromEntries(
      Object.entries(parsed).flatMap(([itemId, rawSettings]) => {
        if (!validUuidOrNull(itemId)) return [];

        const settings = recordValue(rawSettings);
        if (!settings) return [];

        const size = settings.size === "small" || settings.size === "medium" ? settings.size : "current";
        const fit = settings.fit === "cover" ? "cover" : "contain";
        const zoom = Math.min(Math.max(Number(settings.zoom) || 1, 0.5), 3);
        const positionX = Math.min(Math.max(Number(settings.positionX) || 50, 0), 100);
        const positionY = Math.min(Math.max(Number(settings.positionY) || 50, 0), 100);
        const replacementImageUrl = typeof settings.replacementImageUrl === "string" && settings.replacementImageUrl.startsWith(`quote-images:quotation-specifications/${quotationId}/${itemId}/`)
          ? settings.replacementImageUrl
          : null;

        return [[itemId, {
          fit,
          positionX,
          positionY,
          ...(replacementImageUrl ? { replacementImageUrl } : {}),
          size,
          zoom,
        }]];
      }),
    );
  } catch {
    return {};
  }
}

export async function updateSpecificationSettings(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const quotationId = textValue(formData, "quotation_id");
  const redirectPath = returnPath(
    formData,
    quotationId ? `/quotations/${quotationId}/specification` : "/quotations",
  );

  if (!quotationId) {
    redirectWithMessage(redirectPath, "Specification settings could not be saved.");
  }

  const supabase = await createSupabaseClient();
  const { data: quotation, error: quotationError } = await supabase
    .from("quotations")
    .select("id,title,quotation_no,layout_settings")
    .eq("id", quotationId)
    .maybeSingle<{
      id: string;
      title: string;
      quotation_no: string | null;
      layout_settings: Record<string, unknown> | null;
    }>();

  if (quotationError || !quotation) {
    console.error("SPECIFICATION SETTINGS READ ERROR", quotationError?.message);
    redirectWithMessage(redirectPath, "Specification settings could not be saved.");
  }

  const existingSetup = documentSetupRecord(quotation.layout_settings);
  const existingVisibility = recordValue(existingSetup.visibility) ?? {};
  const existingSpecification = recordValue(existingVisibility.specification) ?? {};
  const specificationVisibility = mergeSubmittedDocumentVisibility(
    formData,
    existingSpecification,
    defaultDocumentVisibility.specification,
    specificationVisibilityFieldName,
    true,
  );
  const { mergeHiddenSpecificationSectionPages } = await import("@/lib/quotations/specification-section-pages");
  const hiddenSectionPages = mergeHiddenSpecificationSectionPages(formData, existingSpecification.hiddenSectionPages);
  const nextDocumentSetup = {
    ...existingSetup,
    visibility: {
      ...existingVisibility,
      specification: {
        ...specificationVisibility.values,
        ...(hiddenSectionPages.length || "hiddenSectionPages" in existingSpecification
          ? { hiddenSectionPages }
          : {}),
        ...(formData.has("item_image_overrides") && {
          itemImageOverrides: specificationItemImageOverridesValue(formData, quotationId),
        }),
        ...(formData.has("product_image_fit") && {
          productImageFit: allowedText(formData, "product_image_fit", imageFits, "contain"),
        }),
        ...(formData.has("product_image_size") && {
          productImageSize: allowedText(formData, "product_image_size", specificationImageSizes, "current"),
        }),
        ...(formData.has("text_density") && {
          textDensity: allowedText(formData, "text_density", specificationTextDensities, "standard"),
        }),
      },
    },
  };
  const { error: updateError } = await supabase
    .from("quotations")
    .update({
      layout_settings: mergeDocumentSetupIntoLayoutSettings(
        quotation.layout_settings,
        nextDocumentSetup,
      ),
    })
    .eq("id", quotationId);

  if (updateError) {
    console.error("SPECIFICATION SETTINGS UPDATE ERROR", updateError.message);
    redirectWithMessage(redirectPath, "Specification settings could not be saved.");
  }

  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: quotation.id,
    action: "specification_settings_updated",
    title: "Specification settings updated",
    description: quotationLabel(quotation.title, quotation.quotation_no),
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath(`/quotations/${quotationId}/specification`);
  redirectWithMessage(redirectPath, specificationVisibility.allOffRejected
    ? allSpecificationVisibilityOffMessage
    : "Specification settings saved.");
}

export async function updateQuotationDocumentSetup(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const quotationId = textValue(formData, "quotation_id");
  const clientId = textValue(formData, "client_id");
  const projectId = validUuidOrNull(textValue(formData, "project_id"));
  const redirectPath = returnPath(formData, quotationId ? `/quotations/${quotationId}` : "/quotations");

  if (!quotationId || !clientId) {
    redirectWithMessage(redirectPath, "Document setup could not be saved. Quotation items were not changed.");
  }

  const supabase = await createSupabaseClient();
  const { data: quotation, error: quotationError } = await supabase
    .from("quotations")
    .select("id,title,quotation_no,layout_settings,delivery_terms,notes,overall_discount_type,overall_discount_value,payment_terms,quotation_date,validity,vat_percent,warranty_terms,legacy_reference")
    .eq("id", quotationId)
    .eq("client_id", clientId)
    .maybeSingle<DocumentSetupQuotationFields & { id: string; quotation_no: string | null; layout_settings: unknown }>();

  if (quotationError || !quotation) {
    console.error("QUOTATION DOCUMENT SETUP READ ERROR", quotationError?.message);
    redirectWithMessage(redirectPath, "Document setup could not be saved. Quotation items were not changed.");
  }

  const existingSetup = documentSetupRecord(quotation.layout_settings);
  const changes = documentSetupFormChanges(formData, quotation, existingSetup, {
    discountTypes,
    today: new Date().toISOString().slice(0, 10),
  });
  const hasVisibilityFields = formData.has(documentVisibilityFieldMarker);
  if (!hasVisibilityFields && !Object.keys(changes.setup).length && !Object.keys(changes.quotation).length) {
    redirectWithMessage(redirectPath, "Document setup saved.");
  }

  const quotationPayload = {
    // Quotation OUTPUT currency is fixed at AED (business rule) - submitted currency is
    // never trusted here. Source/product pricing currencies are untouched elsewhere.
    currency: defaultCurrency,
    ...changes.quotation,
  };
  const existingVisibility = recordValue(existingSetup.visibility) ?? {};
  const specificationVisibility = documentSetupBooleanGroup(formData, "specification", existingVisibility.specification);
  const nextDocumentSetup = {
    ...existingSetup,
    ...changes.setup,
    ...(changes.setup.commercial && {
      commercial: { ...changes.setup.commercial, currency: quotationPayload.currency },
    }),
    ...(hasVisibilityFields && {
      visibility: {
        ...existingVisibility,
        quotation: documentSetupBooleanGroup(formData, "quotation", existingVisibility.quotation).values,
        specification: specificationVisibility.values,
        presentation: documentSetupBooleanGroup(formData, "presentation", existingVisibility.presentation).values,
      },
    }),
  };
  const { error: quotationUpdateError } = await supabase
    .from("quotations")
    .update({
      ...quotationPayload,
      layout_settings: mergeDocumentSetupIntoLayoutSettings(quotation.layout_settings, nextDocumentSetup),
    })
    .eq("id", quotationId);

  if (quotationUpdateError) {
    console.error("QUOTATION DOCUMENT SETUP UPDATE ERROR", quotationUpdateError.message);
    redirectWithMessage(redirectPath, "Document setup could not be saved. Quotation items were not changed.");
  }

  if (projectId && Object.keys(changes.project).length) {
    const { error: projectUpdateError } = await supabase
      .from("projects")
      .update(changes.project)
      .eq("id", projectId);

    if (projectUpdateError) {
      console.error("QUOTATION DOCUMENT SETUP PROJECT UPDATE ERROR", projectUpdateError.message);
      redirectWithMessage(redirectPath, "Document setup could not be saved. Quotation items were not changed.");
    }
  }

  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: quotation.id,
    action: "document_setup_updated",
    title: "Document setup updated",
    description: quotationLabel(quotationPayload.title ?? quotation.title, quotation.quotation_no),
    metadata: {
      quotationLabel: quotationLabel(quotationPayload.title ?? quotation.title, quotation.quotation_no),
    },
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(quotationId);
  revalidatePath("/quotations");
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(`/quotations/${quotationId}/local-builder`);
  revalidatePath(`/quotations/${quotationId}/pdf`);
  revalidatePath(`/quotations/${quotationId}/specification`);
  revalidatePath(`/quotations/${quotationId}/presentation`);
  redirectWithMessage(redirectPath, specificationVisibility.allOffRejected
    ? allSpecificationVisibilityOffMessage
    : "Document setup saved.");
}

export async function updateQuotationExtraDiscount(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const id = textValue(formData, "id");
  const redirectPath = returnPath(formData, `/quotations/${id}`);
  const overallDiscountType = allowedText(
    formData,
    "overall_discount_type",
    discountTypes,
    "amount",
  );
  const overallDiscountValue = Math.max(numberValue(formData, "overall_discount_value", 0), 0);

  if (!id) {
    redirectWithMessage("/quotations", "Quotation is required.");
  }

  const supabase = await createSupabaseClient();
  const { data: currentQuotation, error: currentQuotationError } = await supabase
    .from("quotations")
    .select("id,title,quotation_no")
    .eq("id", id)
    .maybeSingle<{ id: string; quotation_no: string | null; title: string }>();

  if (currentQuotationError || !currentQuotation) {
    logServerActionError("QUOTATION EXTRA DISCOUNT READ ERROR", currentQuotationError, {
      action: "updateQuotationExtraDiscount",
      recordId: id,
      table: "quotations",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Extra discount could not be updated", currentQuotationError));
  }

  const { error } = await supabase
    .from("quotations")
    .update({
      overall_discount_type: overallDiscountType,
      overall_discount_value: overallDiscountValue,
    })
    .eq("id", id);

  if (error) {
    logServerActionError("QUOTATION EXTRA DISCOUNT UPDATE ERROR", error, {
      action: "updateQuotationExtraDiscount",
      recordId: id,
      table: "quotations",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Extra discount could not be updated", error));
  }

  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: currentQuotation.id,
    action: "extra_discount_updated",
    title: "Extra discount updated",
    description: quotationLabel(currentQuotation.title, currentQuotation.quotation_no),
    metadata: {
      overallDiscountType,
      overallDiscountValue,
      quotationLabel: quotationLabel(currentQuotation.title, currentQuotation.quotation_no),
    },
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(id);
  revalidatePath("/quotations");
  revalidatePath(`/quotations/${id}`);
  revalidatePath(`/quotations/${id}/builder`);
  redirectWithMessage(redirectPath, "Extra discount updated.");
}

export async function updateQuotationStatus(formData: FormData) {
  const { user, displayName } = await requireQuotationActionUser();
  const quotationId = textValue(formData, "quotation_id");
  const nextStatus = textValue(formData, "status");
  const statusNote = optionalTextValue(formData, "status_note");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}`);
  const resultMode = textValue(formData, "result_mode") === "optimistic";
  const fail = (error: string): QuotationActionResult<never> => ({ ok: false, error });

  if (!quotationId) {
    if (resultMode) return fail("Quotation is required.");
    redirectWithMessage("/quotations", "Quotation is required.");
  }

  if (!quotationStatuses.has(nextStatus)) {
    if (resultMode) return fail("Select a valid quotation status.");
    redirectWithMessage(redirectPath, "Select a valid quotation status.");
  }

  const supabase = await createSupabaseClient();
  const { data: quotation, error: quotationError } = await supabase
    .from("quotations")
    .select("id,project_id,title,quotation_no,status,layout_settings")
    .eq("id", quotationId)
    .maybeSingle<QuotationStatusState & { layout_settings: unknown }>();

  if (quotationError || !quotation) {
    logServerActionError("QUOTATION STATUS READ ERROR", quotationError, {
      action: "updateQuotationStatus",
      recordId: quotationId,
      table: "quotations",
    });
    const error = actionErrorMessage("Quotation status could not be updated", quotationError);
    if (resultMode) return fail(error);
    redirectWithMessage(redirectPath, error);
  }

  const existingApprovalDraft = clientApprovalDraftFromLayoutSettings(quotation.layout_settings);
  const cancelledApprovalDraft = nextStatus === "cancelled" && existingApprovalDraft?.quotationId === quotation.id
    ? {
        ...existingApprovalDraft,
        approvalStatus: "Cancelled" as const,
        quotationStatus: "cancelled",
        cancelledAt: new Date().toISOString(),
        cancelledReason: "Linked quotation was cancelled.",
      }
    : null;
  const updatePayload: Record<string, unknown> = {
    status: nextStatus,
    status_note: statusNote,
    status_updated_at: new Date().toISOString(),
    status_updated_by: user.id,
  };

  if (cancelledApprovalDraft) {
    updatePayload.layout_settings = mergeClientApprovalDraftIntoLayoutSettings(
      quotation.layout_settings,
      cancelledApprovalDraft,
    );
  }

  if (!isLockedQuotationUpdateAllowed(quotation, updatePayload)) {
    const reason = quotationLockReason(quotation)!;
    if (resultMode) return fail(reason);
    redirectWithMessage(redirectPath, reason);
  }

  const { error: updateError } = await supabase
    .from("quotations")
    .update(updatePayload)
    .eq("id", quotationId);

  if (updateError) {
    logServerActionError("QUOTATION STATUS UPDATE ERROR", updateError, {
      action: "updateQuotationStatus",
      recordId: quotationId,
      table: "quotations",
    });
    const error = actionErrorMessage("Quotation status could not be updated", updateError);
    if (resultMode) return fail(error);
    redirectWithMessage(redirectPath, error);
  }

  await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: quotation.id,
    action: "quotation_status_updated",
    title: "Quotation status updated",
    description: `Status changed to ${quotationStatusLabel(nextStatus)}`,
    metadata: {
      new_status: nextStatus,
      note: statusNote,
      old_status: quotation.status,
      approvalStatus: cancelledApprovalDraft?.approvalStatus,
      approvalNo: cancelledApprovalDraft?.approvalNo,
      quotationLabel: quotationLabel(quotation.title, quotation.quotation_no),
      // N2B3.1: additive structured change, alongside the existing old_status/new_status keys
      // above (never a replacement for them) - only added when the status actually differs,
      // using the exact same authoritative values already in this function.
      ...(quotation.status !== nextStatus
        ? { changes: [{ field: "status", label: "Status", oldValue: quotation.status, newValue: nextStatus }] }
        : {}),
    },
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath("/quotations");
  revalidatePath(`/quotations/${quotationId}`);
  if (cancelledApprovalDraft) {
    revalidatePath("/sales/approvals");
    revalidatePath(`/sales/approvals/${cancelledApprovalDraft.approvalNo}`);
  }
  if (quotation.project_id) {
    revalidatePath(`/clients/projects/${quotation.project_id}`);
  }
  if (resultMode) {
    return {
      ok: true,
      data: { id: quotationId, status: nextStatus, status_note: statusNote },
      message: "Status updated.",
    } satisfies QuotationActionResult<{ id: string; status: string; status_note: string | null }>;
  }
  redirectWithMessage(redirectPath, "Quotation status updated.");
}

export async function updateQuotationLayoutSettings(formData: FormData) {
  await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const quotationId = textValue(formData, "quotation_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}`);

  if (!quotationId) {
    redirectWithMessage("/quotations", "Quotation is required.");
  }

  const submittedKeys = formData
    .getAll("column_key")
    .filter((value): value is string => typeof value === "string" && layoutColumnKeys.includes(value as (typeof layoutColumnKeys)[number]));
  const keys = Array.from(new Set(submittedKeys));
  const columns = keys.map((key) => {
    const width = optionalIntegerInRange(formData, `width_${key}`, 40, 800) ?? 120;

    return {
      key,
      visible: boolValue(formData, `visible_${key}`),
      width,
    };
  });

  const layoutSettings = {
    columns,
    specificationMetadata: {
      title: boolValue(formData, "show_spec_title"),
      model: boolValue(formData, "show_spec_model"),
      size: boolValue(formData, "show_spec_size"),
      finish: boolValue(formData, "show_spec_finish"),
      warranty: boolValue(formData, "show_spec_warranty"),
    },
  };
  const supabase = await createSupabaseClient();
  const { error } = await supabase
    .from("quotations")
    .update({ layout_settings: layoutSettings })
    .eq("id", quotationId);

  if (error) {
    logServerActionError("QUOTATION LAYOUT SETTINGS UPDATE ERROR", error, {
      action: "updateQuotationLayoutSettings",
      recordId: quotationId,
      field: "layout_settings",
      table: "quotations",
    });
    redirectWithMessage(redirectPath, actionErrorMessage("Column settings could not be saved", error));
  }

  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(redirectPath);
  redirectWithMessage(redirectPath, "Column settings saved.");
}

export async function updateQuotationColumnWidth(formData: FormData) {
  await requireRecordsManager();
  const lockFailure = await quotationFormLockReason(formData, "quotation");
  if (lockFailure) return { ok: false as const, message: lockFailure };
  const quotationId = textValue(formData, "quotation_id");
  const columnKey = textValue(formData, "column_key");
  const width = optionalIntegerInRange(formData, "width", 40, 800);

  if (!quotationId || !layoutColumnKeys.includes(columnKey as (typeof layoutColumnKeys)[number]) || width === null) {
    return { ok: false, message: "Invalid column width." };
  }

  const supabase = await createSupabaseClient();
  const { data: quotation, error: readError } = await supabase
    .from("quotations")
    .select("layout_settings")
    .eq("id", quotationId)
    .single<{ layout_settings: { columns?: Array<{ key?: string; visible?: boolean; width?: number }> } | null }>();

  if (readError || !quotation) {
    console.error("QUOTATION LAYOUT SETTINGS READ ERROR", readError?.message);
    return { ok: false, message: "Column settings could not be read." };
  }

  const currentColumns = Array.isArray(quotation.layout_settings?.columns)
    ? quotation.layout_settings.columns
    : [];
  let found = false;
  const columns = currentColumns
    .filter((column) => typeof column.key === "string")
    .map((column) => {
      if (column.key !== columnKey) return column;

      found = true;
      return { ...column, width };
    });

  if (!found) {
    columns.push({ key: columnKey, visible: true, width });
  }

  const { error } = await supabase
    .from("quotations")
    .update({ layout_settings: { ...(quotation.layout_settings ?? {}), columns } })
    .eq("id", quotationId);

  if (error) {
    console.error("QUOTATION COLUMN WIDTH UPDATE ERROR", error.message);
    return { ok: false, message: "Column width could not be saved." };
  }

  revalidatePath(`/quotations/${quotationId}`);
  return { ok: true };
}

export async function updateQuotationItemRowHeight(formData: FormData) {
  await requireRecordsManager();
  const lockFailure = await quotationFormLockReason(formData, "item");
  if (lockFailure) return { ok: false as const, message: lockFailure };
  const id = textValue(formData, "id");
  const quotationId = textValue(formData, "quotation_id");
  const rowHeight = optionalIntegerInRange(formData, "row_height", 40, 600);

  if (!id || !quotationId || rowHeight === null) {
    return { ok: false, message: "Invalid row height." };
  }

  const supabase = await createSupabaseClient();
  const { error } = await supabase
    .from("quotation_items")
    .update({ row_height: rowHeight })
    .eq("id", id)
    .eq("quotation_id", quotationId);

  if (error) {
    console.error("QUOTATION ITEM ROW HEIGHT UPDATE ERROR", error.message);
    return { ok: false, message: "Row height could not be saved." };
  }

  revalidatePath(`/quotations/${quotationId}`);
  return { ok: true };
}

export async function updateQuotationSectionRowHeight(formData: FormData) {
  await requireRecordsManager();
  const lockFailure = await quotationFormLockReason(formData, "section");
  if (lockFailure) return { ok: false as const, message: lockFailure };
  const id = textValue(formData, "id");
  const quotationId = textValue(formData, "quotation_id");
  const rowHeight = optionalIntegerInRange(formData, "row_height", 40, 600);

  if (!id || !quotationId || rowHeight === null) {
    return { ok: false, message: "Invalid section height." };
  }

  const supabase = await createSupabaseClient();
  const { error } = await supabase
    .from("quotation_sections")
    .update({ row_height: rowHeight })
    .eq("id", id)
    .eq("quotation_id", quotationId);

  if (error) {
    console.error("QUOTATION SECTION ROW HEIGHT UPDATE ERROR", error.message);
    return { ok: false, message: "Section height could not be saved." };
  }

  revalidatePath(`/quotations/${quotationId}`);
  return { ok: true };
}

type OrderedSection = {
  id: string;
  sort_order: number;
  created_at: string;
};

async function sectionInsertSortOrder(
  quotationId: string,
  insertAfterSectionId: string | null,
) {
  const supabase = await createSupabaseClient();
  const { data, error } = await supabase
    .from("quotation_sections")
    .select("id,sort_order,created_at")
    .eq("quotation_id", quotationId)
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .returns<OrderedSection[]>();

  if (error) {
    console.error("QUOTATION SECTION SORT READ ERROR", error.message);
    return 10;
  }

  const orderedSections = data ?? [];
  const insertAfterIndex = insertAfterSectionId
    ? orderedSections.findIndex((section) => section.id === insertAfterSectionId)
    : orderedSections.length - 1;
  const insertIndex = insertAfterSectionId === "__start"
    ? 0
    : insertAfterIndex >= 0
      ? insertAfterIndex + 1
      : orderedSections.length;

  for (const [index, section] of orderedSections.slice(insertIndex).entries()) {
    const { error: updateError } = await supabase
      .from("quotation_sections")
      .update({ sort_order: (insertIndex + index + 2) * 10 })
      .eq("id", section.id);

    if (updateError) {
      console.error("QUOTATION SECTION SORT UPDATE ERROR", updateError.message);
      return ((orderedSections.at(-1)?.sort_order ?? 0) + 10);
    }
  }

  return (insertIndex + 1) * 10;
}

async function validParentSectionId(
  quotationId: string,
  parentSectionId: string | null,
) {
  if (!parentSectionId) return null;

  const supabase = await createSupabaseClient();
  const { data, error } = await supabase
    .from("quotation_sections")
    .select("id,section_kind")
    .eq("id", parentSectionId)
    .eq("quotation_id", quotationId)
    .eq("is_active", true)
    .maybeSingle<{ id: string; section_kind: string }>();

  if (error) {
    console.error("QUOTATION SECTION PARENT READ ERROR", error.message);
    return null;
  }

  return data?.section_kind === "main" ? data.id : null;
}

export async function createQuotationSection(formData: FormData) {
  const { user } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const quotationId = textValue(formData, "quotation_id");
  const sectionTitle = textValue(formData, "section_title");
  const sectionKind = allowedText(formData, "section_kind", sectionKinds, "sub");
  const requestedParentSectionId = sectionKind === "sub"
    ? optionalTextValue(formData, "parent_section_id")
    : null;
  const insertAfterSectionId = optionalTextValue(formData, "insert_after_section_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}`);

  if (!quotationId) {
    redirectWithMessage("/quotations", "Quotation is required.");
  }

  const supabase = await createSupabaseClient();
  const { error } = await supabase.from("quotation_sections").insert({
    quotation_id: quotationId,
    section_title: sectionTitle,
    section_notes: optionalTextValue(formData, "section_notes"),
    section_type: allowedText(formData, "section_type", sectionTypes, "section"),
    parent_section_id: await validParentSectionId(quotationId, requestedParentSectionId),
    section_kind: sectionKind,
    title_align: allowedText(formData, "title_align", titleAlignments, "center"),
    title_bold: formData.has("title_bold") ? boolValue(formData, "title_bold") : true,
    title_bg: allowedText(
      formData,
      "title_bg",
      titleBackgrounds,
      sectionKind === "main" ? "dark_grey" : "light_grey",
    ),
    title_size: allowedText(
      formData,
      "title_size",
      titleSizes,
      sectionKind === "main" ? "large" : "normal",
    ),
    row_height: optionalIntegerInRange(formData, "row_height", 40, 600),
    sort_order: insertAfterSectionId
      ? await sectionInsertSortOrder(quotationId, insertAfterSectionId)
      : formData.has("sort_order")
        ? integerValue(formData, "sort_order", 0)
        : await sectionInsertSortOrder(quotationId, null),
    is_active: boolValue(formData, "is_active"),
    created_by: user.id,
  });

  if (error) {
    console.error("QUOTATION SECTION CREATE ERROR", error.message);
    redirectWithMessage(redirectPath, "Section could not be created.");
  }

  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(redirectPath);
  redirectWithMessage(redirectPath, "Section created.");
}

export async function updateQuotationSection(formData: FormData) {
  await requireRecordsManager();
  await requireEditableQuotationForm(formData, "section");
  const id = textValue(formData, "id");
  const quotationId = textValue(formData, "quotation_id");
  const sectionTitle = textValue(formData, "section_title");
  const sectionKind = allowedText(formData, "section_kind", sectionKinds, "sub");
  const requestedParentSectionId = sectionKind === "sub"
    ? optionalTextValue(formData, "parent_section_id")
    : null;
  const redirectPath = returnPath(formData, `/quotations/${quotationId}`);

  if (!id || !quotationId) {
    redirectWithMessage("/quotations", "Section id and quotation are required.");
  }

  const supabase = await createSupabaseClient();
  const { error } = await supabase
    .from("quotation_sections")
    .update({
      section_title: sectionTitle,
      section_notes: optionalTextValue(formData, "section_notes"),
      section_type: allowedText(formData, "section_type", sectionTypes, "section"),
      parent_section_id: await validParentSectionId(quotationId, requestedParentSectionId),
      section_kind: sectionKind,
      title_align: allowedText(formData, "title_align", titleAlignments, "center"),
      title_bold: boolValue(formData, "title_bold"),
      title_bg: allowedText(formData, "title_bg", titleBackgrounds, "light_grey"),
      title_size: allowedText(formData, "title_size", titleSizes, "normal"),
      row_height: optionalIntegerInRange(formData, "row_height", 40, 600),
      sort_order: integerValue(formData, "sort_order", 0),
      is_active: boolValue(formData, "is_active"),
    })
    .eq("id", id);

  if (error) {
    console.error("QUOTATION SECTION UPDATE ERROR", error.message);
    redirectWithMessage(redirectPath, "Section could not be updated.");
  }

  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(redirectPath);
  redirectWithMessage(redirectPath, "Section updated.");
}

export async function deactivateQuotationSection(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "section");
  const id = textValue(formData, "id");
  const quotationId = textValue(formData, "quotation_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder`);

  if (!id || !quotationId) {
    redirectWithMessage("/quotations", "Section id and quotation are required.");
  }

  const supabase = await createSupabaseClient();
  const { data: section, error: sectionReadError } = await supabase
    .from("quotation_sections")
    .select("id,section_title")
    .eq("id", id)
    .eq("quotation_id", quotationId)
    .maybeSingle<{ id: string; section_title: string | null }>();

  if (sectionReadError || !section) {
    console.error("QUOTATION SECTION DEACTIVATE READ ERROR", sectionReadError?.message);
    redirectWithMessage(redirectPath, "Section could not be deactivated.");
  }

  const { error } = await supabase
    .from("quotation_sections")
    .update({ is_active: false })
    .eq("id", id);

  if (error) {
    console.error("QUOTATION SECTION DEACTIVATE ERROR", error.message);
    redirectWithMessage(redirectPath, "Section could not be deactivated.");
  }

  await createAuditLog(supabase, {
    entityType: "quotation_section",
    entityId: section.id,
    parentEntityType: "quotation",
    parentEntityId: quotationId,
    action: "deleted",
    title: "Section removed",
    description: quotationSectionAuditLabel(section.section_title),
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessageAndParams(redirectPath, "Section deactivated.", {
    undo_kind: "section",
    undo_section_id: section.id,
  });
}

export async function createQuotationItem(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const payload = itemPayload(formData, user.id, await quotationPricingRule(await createSupabaseClient(), textValue(formData, "quotation_id")));
  payload.currency = "AED";
  const redirectPath = returnPath(formData, `/quotations/${payload.quotation_id}`);

  if (!payload.quotation_id) {
    redirectWithMessage("/quotations", "Quotation is required.");
  }

  if (
    !itemTypes.has(payload.item_type) ||
    !discountTypes.has(payload.discount_type) ||
    !discountTypes.has(payload.margin_type) ||
    !lineStyles.has(payload.line_style)
  ) {
    redirectWithMessage(redirectPath, "Select valid item settings.");
  }

  const supabase = await createSupabaseClient();
  await prepareSharedSnapshotImages(supabase, [payload]);
  const { data: createdItem, error } = await supabase
    .from("quotation_items")
    .insert(payload)
    .select("id,item_name_snapshot")
    .single<{ id: string; item_name_snapshot: string | null }>();

  if (error || !createdItem) {
    console.error("QUOTATION ITEM CREATE ERROR", error.message);
    redirectWithMessage(redirectPath, "Line item could not be created.");
  }

  await createAuditLog(supabase, {
    entityType: "quotation_item",
    entityId: createdItem.id,
    parentEntityType: "quotation",
    parentEntityId: payload.quotation_id,
    action: "quotation_item_added",
    title: "Item added",
    description: quotationItemAuditLabel(createdItem.item_name_snapshot),
    metadata: {
      itemName: createdItem.item_name_snapshot,
    },
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(payload.quotation_id);
  revalidatePath(`/quotations/${payload.quotation_id}`);
  revalidatePath(redirectPath);
  redirectWithMessage(redirectPath, "Line item created.");
}

export async function createBlankQuotationItem(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const quotationId = textValue(formData, "quotation_id");
  const sectionId = optionalTextValue(formData, "section_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder`);

  if (!quotationId) {
    redirectWithMessage("/quotations", "Quotation is required.");
  }

  const result = await createBlankQuotationItemRecord({
    displayName,
    formData,
    quotationId,
    sectionId,
    userId: user.id,
  });

  if (!result.ok) {
    redirectWithMessage(redirectPath, result.message);
  }

  await recalculateQuotationTotals(quotationId);
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(redirectPath);
  redirect(pathWithParams(redirectPath, {
    message: "Blank row added.",
  }) + `#item-${result.itemId}`);
}

async function createBlankQuotationItemRecord({
  displayName,
  formData,
  overlay,
  quotationId,
  sectionId,
  userId,
}: {
  displayName: string;
  formData: FormData;
  /** My Collection custom item: the only fields laid over the ordinary blank-row payload. */
  overlay?: Record<string, unknown>;
  quotationId: string;
  sectionId: string | null;
  userId: string;
}) {
  if (sectionId && !(await sectionBelongsToQuotation(sectionId, quotationId))) {
    return { ok: false as const, message: "Destination section was not found." };
  }

  const supabase = await createSupabaseClient();
  const payload = {
    quotation_id: quotationId,
    section_id: sectionId,
    item_type: "custom",
    manual_serial: null,
    item_code_snapshot: null,
    item_name_snapshot: null,
    specified_image_url_snapshot: null,
    proposed_image_url_snapshot: null,
    specification_snapshot: null,
    finish_selections_snapshot: [],
    room_name_snapshot: null,
    model_snapshot: null,
    finish_snapshot: null,
    size_snapshot: null,
    origin_snapshot: null,
    warranty_snapshot: null,
    supplier_name_snapshot: null,
    supplier_notes_snapshot: null,
    allow_material_continuation_page: false,
    qty: 1,
    unit_label: "Pc",
    unit_price: 0,
    discount_type: "amount",
    discount_value: 0,
    net_price: 0,
    net_total: 0,
    currency: "AED",
    sort_order: await nextSortOrder(quotationId, sectionId),
    is_optional: false,
    parent_item_id: null,
    include_in_total: true,
    internal_cost: 0,
    margin_type: "amount",
    margin_value: 0,
    is_rate_only: false,
    line_style: "normal",
    row_height: null,
    cell_layout: cellLayoutValue(formData),
    is_active: true,
    notes: null,
    created_by: userId,
  };

  const { data: createdItem, error } = await supabase
    .from("quotation_items")
    .insert(overlay ? { ...payload, ...overlay } : payload)
    .select("id,item_name_snapshot")
    .single<{ id: string; item_name_snapshot: string | null }>();

  if (error || !createdItem) {
    console.error("BLANK QUOTATION ITEM CREATE ERROR", error?.message);
    return { ok: false as const, message: "Blank row could not be created." };
  }

  await createAuditLog(supabase, {
    entityType: "quotation_item",
    entityId: createdItem.id,
    parentEntityType: "quotation",
    parentEntityId: quotationId,
    action: "quotation_item_added",
    title: "Item added",
    description: quotationItemAuditLabel(createdItem.item_name_snapshot),
    metadata: {
      itemName: createdItem.item_name_snapshot,
      source: "blank_manual_row",
    },
    actorName: displayName,
    createdBy: userId,
  });

  return { ok: true as const, itemId: createdItem.id };
}

export async function createBlankQuotationItemOptimistic(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  const lockFailure = await quotationFormLockReason(formData, "quotation");
  if (lockFailure) return { ok: false as const, message: lockFailure };
  const quotationId = textValue(formData, "quotation_id");
  const sectionId = optionalTextValue(formData, "section_id");

  if (!quotationId) {
    return { ok: false as const, message: "Quotation is required." };
  }

  const result = await createBlankQuotationItemRecord({
    displayName,
    formData,
    quotationId,
    sectionId,
    userId: user.id,
  });

  if (!result.ok) {
    return result;
  }

  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(`/quotations/${quotationId}/builder`);

  return {
    ok: true as const,
    itemId: result.itemId,
    message: "Blank row added.",
  };
}


/**
 * My Collection custom item -> an ORDINARY manual row (same payload as the blank row, plus only the overlay from
 * rowOverlayFromCustomItem). Same permission and lock checks as the blank-row path. The item is loaded under the
 * caller's own session, so another user's item is "not found". Marking it used is best effort.
 */
export async function addCustomItemToQuotation(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  const lockFailure = await quotationFormLockReason(formData, "quotation");
  if (lockFailure) return { ok: false as const, message: lockFailure };
  const quotationId = textValue(formData, "quotation_id");
  const sectionId = optionalTextValue(formData, "section_id");
  const customItemId = textValue(formData, "custom_item_id");

  if (!quotationId) return { ok: false as const, message: "Quotation is required." };

  const supabase = await createSupabaseClient();
  const loaded = await loadCustomItemForUser(supabase, user.id, customItemId);
  if (!loaded.ok) return { ok: false as const, message: "This custom item was not found." };

  const { data: quotation } = await supabase
    .from("quotations")
    .select("currency")
    .eq("id", quotationId)
    .maybeSingle<{ currency: string | null }>();
  const overlay = rowOverlayFromCustomItem(loaded.item, quotation?.currency ?? defaultCurrency);
  const pricingRule = await quotationPricingRule(supabase, quotationId);
  const linePricing = roundedLinePricing(overlay.unit_price, "amount", 0, 1, pricingRule);
  const { conversionNote, ...fields } = overlay;

  const result = await createBlankQuotationItemRecord({
    displayName,
    formData,
    overlay: {
      ...fields,
      unit_price: linePricing.unitPrice,
      discount_value: linePricing.discountValue,
      net_price: linePricing.netPrice,
      net_total: linePricing.netTotal,
    },
    quotationId,
    sectionId,
    userId: user.id,
  });
  if (!result.ok) return result;

  await recalculateQuotationTotals(quotationId);
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(`/quotations/${quotationId}/builder`);
  // Best effort: a failure here never blocks the add.
  await markCustomItemUsedForUser(supabase, user.id, customItemId).catch(() => undefined);

  // The item's picture is COPIED into quote-images under the new row's own path (never a My Collection path).
  // If the copy fails the row stays without a picture and the user is told.
  const picture = await addCustomItemPictureToQuoteRow(supabase, user.id, {
    imagePath: loaded.item.imagePath,
    quotationId,
    rowId: result.itemId,
  });
  if (picture.ok && picture.attached) {
    revalidatePath(`/quotations/${quotationId}`);
    revalidatePath(`/quotations/${quotationId}/builder`);
  }
  const note = [conversionNote, picture.ok ? null : picture.note].filter(Boolean).join(" ") || null;

  return { ok: true as const, itemId: result.itemId, message: "Custom item added.", note };
}

/**
 * Client history (a MANUAL item quoted before for this client) -> an ORDINARY manual row: the same payload and currency rule as
 * addCustomItemToQuotation (a different currency than the quote = price 0 plus the existing manual-source keys). The history row
 * must belong to the quotation's own client (read from the quotation, never from the browser). The old picture is copied under the
 * NEW row's own quote-images path; if it is gone or cannot be copied the row is still added and a note says so.
 * Configured and library rows are not added here: they go through the existing Product Library replay in the browser.
 */
export async function addHistoryItemToQuotation(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  const lockFailure = await quotationFormLockReason(formData, "quotation");
  if (lockFailure) return { ok: false as const, message: lockFailure };
  const quotationId = textValue(formData, "quotation_id");
  const sectionId = optionalTextValue(formData, "section_id");
  const historyId = textValue(formData, "history_id");
  if (!quotationId) return { ok: false as const, message: "Quotation is required." };

  const supabase = await createSupabaseClient();
  const { data: quotation } = await supabase
    .from("quotations")
    .select("client_id,currency")
    .eq("id", quotationId)
    .maybeSingle<{ client_id: string | null; currency: string | null }>();
  if (!quotation?.client_id) return { ok: false as const, message: clientHistoryMessage("invalid_request") };

  const loaded = await getClientHistoryItemForAdd(supabase, { id: historyId, clientId: quotation.client_id });
  if (!loaded.ok) return { ok: false as const, message: clientHistoryMessage(loaded.kind) };
  if (loaded.item.kind !== "custom") return { ok: false as const, message: clientHistoryMessage("not_a_custom_item") };
  const item = loaded.item;

  // The SAME line as before: list price + the same discount + the last quantity, priced by the existing helper and this quote's rule.
  // A different currency gives price 0 and no discount (see historyCustomLine), so no wrong numbers.
  const line = historyCustomLine(item, quotation.currency ?? defaultCurrency);
  const overlay = rowOverlayFromCustomItem(
    { brandName: item.brand, itemName: item.itemName, itemCode: item.itemCode, specification: item.specification, unitLabel: item.unitLabel, sellingPrice: line.sellingPrice, currency: item.currency },
    quotation.currency ?? defaultCurrency,
  );
  const pricingRule = await quotationPricingRule(supabase, quotationId);
  const linePricing = roundedLinePricing(overlay.unit_price, line.discountType, line.discountValue, line.qty, pricingRule);
  const { conversionNote, ...fields } = overlay;

  const result = await createBlankQuotationItemRecord({
    displayName,
    formData,
    overlay: {
      ...fields,
      qty: line.qty,
      unit_price: linePricing.unitPrice,
      discount_type: line.discountType,
      discount_value: linePricing.discountValue,
      net_price: linePricing.netPrice,
      net_total: linePricing.netTotal,
    },
    quotationId,
    sectionId,
    userId: user.id,
  });
  if (!result.ok) return result;

  await recalculateQuotationTotals(quotationId);
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(`/quotations/${quotationId}/builder`);

  const picture = await addHistoryPictureToQuoteRow(supabase, { pictureRef: item.pictureRef, quotationId, rowId: result.itemId });
  if (picture.ok && picture.attached) {
    revalidatePath(`/quotations/${quotationId}`);
    revalidatePath(`/quotations/${quotationId}/builder`);
  }
  const note = [conversionNote, picture.ok ? null : clientHistoryMessage(picture.kind)].filter(Boolean).join(" ") || null;

  return { ok: true as const, itemId: result.itemId, message: "History item added.", note };
}

export async function addProductTemplateToQuotation(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const quotationId = textValue(formData, "quotation_id");
  const sectionId = textValue(formData, "section_id");
  const templateId = textValue(formData, "template_id");
  const selectedTemplateImagePath = optionalTextValue(formData, "selected_template_image_path");
  const accessoryQtyById = accessoryQuantities(formData);
  const accessoryPricingSelection = parseSubmittedAccessoryQuantities(formData.getAll("accessory_pricing_qty"));
  const submittedAccessoryCategoryById = new Map(formData.getAll("accessory_pricing_category").flatMap((value) => {
    if (typeof value !== "string") return [];
    const separator = value.indexOf(":");
    return separator > 0 && value.slice(separator + 1) ? [[value.slice(0, separator), value.slice(separator + 1)] as const] : [];
  }));
  const submittedAccessoryPricingQtyById = new Map(Object.entries(accessoryPricingSelection.quantities));
  const modularQtyById = modularItemQuantities(formData);
  const linkedProductSelectionInputs = linkedProductSelections(formData);
  const linkedProductAccessorySelectionInputs = linkedProductAccessorySelections(formData);
  const exchangeRateByCurrency = currencyExchangeRates(formData);
  const additionalClusterQty = deskingAdditionalClusterQty(formData);
  const selectedComponentIds = Array.from(
    new Set(
      formData
        .getAll("selected_component_id")
        .filter((value): value is string => typeof value === "string" && Boolean(value)),
    ),
  );
  const redirectPath = returnPath(formData, `/quotations/${quotationId}`);

  if (!quotationId || !sectionId || !templateId) {
    redirectWithMessage(redirectPath, "Quotation, section, and product are required.");
  }
  if (accessoryPricingSelection.errors.length) {
    redirectWithMessage(redirectPath, accessoryPricingSelection.errors[0]);
  }

  const supabase = await createSupabaseClient();
  const { data: section, error: sectionError } = await supabase
    .from("quotation_sections")
    .select("id")
    .eq("id", sectionId)
    .eq("quotation_id", quotationId)
    .eq("is_active", true)
    .maybeSingle<{ id: string }>();

  if (sectionError || !section) {
    console.error("PRODUCT TEMPLATE ADD SECTION ERROR", sectionError?.message);
    redirectWithMessage(redirectPath, "Section could not be loaded.");
  }

  const { data: template, error: templateError } = await supabase
    .from("product_templates")
    .select(
      "id,brand_id,main_category_id,sub_category_id,template_code,template_name,item_code,description,default_specification,origin,supplier_name,default_image_url,reference_image_url,proposed_image_url_1,proposed_image_url_2,proposed_image_url_3,proposed_image_url_4,proposed_image_url_5,proposed_image_url_6,proposed_image_url_7,proposed_image_url_8,proposed_image_url_9,proposed_image_url_10,proposed_image_url_11,proposed_image_url_12,proposed_image_url_13,proposed_image_url_14,proposed_image_url_15,proposed_image_url_16,proposed_image_url_17,proposed_image_url_18,proposed_image_url_19,proposed_image_url_20,desking_size_pricing,variant_pricing,category_pricing,accessory_pricing,image_settings,unit_label,currency,default_unit_price",
    )
    .eq("id", templateId)
    .eq("is_active", true)
    .eq("lifecycle_status", "active")
    .single<ProductTemplateSnapshotSource>();

  if (templateError || !template) {
    console.error("PRODUCT TEMPLATE ADD READ ERROR", templateError?.message);
    redirectWithMessage(redirectPath, "Product template could not be loaded.");
  }

  const { data: brand } = await supabase
    .from("brands")
    .select("name,origin")
    .eq("id", template.brand_id)
    .eq("is_active", true)
    .maybeSingle<{ name: string; origin: string | null }>();

  const categoryIds = [template.main_category_id, template.sub_category_id].filter(
    (value): value is string => Boolean(value),
  );
  const { data: categories } = categoryIds.length
    ? await supabase
        .from("product_categories")
        .select("id,name")
        .eq("is_active", true)
        .in("id", categoryIds)
        .returns<Array<{ id: string; name: string }>>()
    : { data: [] };
  const categoryNameById = new Map((categories ?? []).map((category) => [category.id, category.name]));
  const categoryName = [
    template.main_category_id ? categoryNameById.get(template.main_category_id) : null,
    template.sub_category_id ? categoryNameById.get(template.sub_category_id) : null,
  ].filter(Boolean).join(" / ");
  const { data: selectedComponents, error: selectedComponentsError } = selectedComponentIds.length
    ? await supabase
        .from("product_components")
        .select("id,template_id,option_type,component_group,component_code,component_name,description,qty,unit_label,unit_price,currency,calculation_data")
        .eq("template_id", templateId)
        .eq("is_active", true)
        .in("id", selectedComponentIds)
        .returns<ProductComponentSnapshotSource[]>()
    : { data: [], error: null };

  if (selectedComponentsError) {
    console.error("PRODUCT TEMPLATE ADD OPTIONS ERROR", selectedComponentsError.message);
    redirectWithMessage(redirectPath, "Product options could not be loaded.");
  }

  const selectedLinkedIds = linkedProductSelectionInputs.map((selection) => selection.linkId);
  const { data: linkedFamilies, error: linkedFamiliesError } = selectedLinkedIds.length
    ? await supabase
        .from("product_template_linked_families")
        .select("id,parent_template_id,linked_template_id,label,is_required,allow_multiple,add_to_parent_price,append_to_specification,default_qty,sort_order,is_active")
        .eq("parent_template_id", templateId)
        .eq("is_active", true)
        .in("id", selectedLinkedIds)
        .returns<LinkedProductFamilySource[]>()
    : { data: [], error: null };

  if (linkedFamiliesError) {
    console.error("PRODUCT TEMPLATE ADD LINKED FAMILIES ERROR", linkedFamiliesError.message);
    redirectWithMessage(redirectPath, "Linked product families could not be loaded.");
  }

  const linkedTemplateIds = Array.from(new Set((linkedFamilies ?? []).map((link) => link.linked_template_id)));
  const { data: linkedTemplates, error: linkedTemplatesError } = linkedTemplateIds.length
    ? await supabase
        .from("product_templates")
        .select(
          "id,brand_id,main_category_id,sub_category_id,template_code,template_name,item_code,description,default_specification,origin,supplier_name,default_image_url,reference_image_url,proposed_image_url_1,proposed_image_url_2,proposed_image_url_3,proposed_image_url_4,proposed_image_url_5,proposed_image_url_6,proposed_image_url_7,proposed_image_url_8,proposed_image_url_9,proposed_image_url_10,proposed_image_url_11,proposed_image_url_12,proposed_image_url_13,proposed_image_url_14,proposed_image_url_15,proposed_image_url_16,proposed_image_url_17,proposed_image_url_18,proposed_image_url_19,proposed_image_url_20,desking_size_pricing,variant_pricing,category_pricing,accessory_pricing,image_settings,unit_label,currency,default_unit_price",
        )
        .eq("is_active", true)
        .eq("lifecycle_status", "active")
        .in("id", linkedTemplateIds)
        .returns<ProductTemplateSnapshotSource[]>()
    : { data: [], error: null };

  if (linkedTemplatesError) {
    console.error("PRODUCT TEMPLATE ADD LINKED TEMPLATES ERROR", linkedTemplatesError.message);
    redirectWithMessage(redirectPath, "Linked product templates could not be loaded.");
  }

  const selectedOptions = selectedComponents ?? [];
  const originSnapshot = resolveProductOriginSnapshot(template.origin, brand?.origin ?? null);
  const supplierNameSnapshot = template.supplier_name ?? brand?.name ?? null;
  const selectedVariantPricingRow = selectedVariantPricing(formData, template.variant_pricing);
  const activeBaseModelGroups = activeBaseModelPricingGroups<VariantPricingRow>(template.variant_pricing);
  const submittedVariantGroupId = textValue(formData, "variant_pricing_group_id");
  const matchingVariantGroups = selectedVariantPricingRow
    ? activeBaseModelGroups.filter((group) => group.items.some((row) => row.id === selectedVariantPricingRow.id))
    : [];
  const selectedVariantGroup = submittedVariantGroupId
    ? matchingVariantGroups.find((group) => group.id === submittedVariantGroupId) ?? null
    : matchingVariantGroups.length === 1 ? matchingVariantGroups[0] : null;
  // Native System templates: stale Base/Model rule targets (older extractions) are re-pointed to the group that owns the row.
  const authoritativeAccessoryGroups = nativeSystemState(activeBaseModelGroups).active
    ? remapBaseModelTargetsToOwnerGroups(activeAccessoryRows(template.accessory_pricing), activeBaseModelGroups)
    : activeAccessoryRows(template.accessory_pricing);
  const hasConditionalAccessoryConfiguration = authoritativeAccessoryGroups.some((group) => Boolean(group.conditional_configuration));
  if (selectedVariantPricingRow && submittedVariantGroupId && !selectedVariantGroup) {
    redirectWithMessage(redirectPath, "The selected Base/Model group and model do not match.");
  }
  // Native System / Base (Phase B): an independent priced Base/Model selection whose group owns the Main Product.
  const submittedSystemRowId = textValue(formData, "system_base_row_id");
  const nativeSystemOption = submittedSystemRowId
    ? nativeSystemState(activeBaseModelGroups).options.find((option) => option.row.id === submittedSystemRowId) ?? null
    : null;
  if (submittedSystemRowId && !nativeSystemOption) {
    redirectWithMessage(redirectPath, "The selected System / Base is no longer available.");
  }
  if (selectedVariantPricingRow && isSystemBaseRow(selectedVariantPricingRow)) {
    redirectWithMessage(redirectPath, "A System / Base row cannot be used as the Main Product.");
  }
  // System / Base units per item: whole number >= 1 (server-validated; the client price is never trusted).
  const submittedSystemQuantity = strictSystemQuantity(textValue(formData, "system_base_quantity"));
  if (nativeSystemOption && submittedSystemQuantity === null) {
    redirectWithMessage(redirectPath, "System / Base quantity must be a whole number of at least 1.");
  }
  const systemQuantity = submittedSystemQuantity ?? 1;
  if (nativeSystemOption && selectedVariantPricingRow && selectedVariantGroup?.id !== nativeSystemOption.group.id) {
    redirectWithMessage(redirectPath, "The selected System / Base and Main Product do not belong to the same System group.");
  }
  if (nativeSystemOption && !selectedVariantPricingRow && nativeSystemOption.group.items.some((row) => !isSystemBaseRow(row))) {
    redirectWithMessage(redirectPath, "Select a Main Product model for the chosen System / Base.");
  }
  if (!nativeSystemOption && selectedVariantGroup?.items.some(isSystemBaseRow)) {
    redirectWithMessage(redirectPath, "Select a System / Base before adding this product.");
  }
  const selectedCategoryPricingRow = selectedVariantPricingRow
    ? null
    : selectedCategoryPricing(formData, template.category_pricing);
  const submittedCategoryGroupId = textValue(formData, "category_pricing_group_id");
  const activeCategoryGroups = groupedStandardCategoryPricingRows<CategoryPricingRow>(template.category_pricing)
    .filter((group) => group.is_active !== false)
    .map((group) => ({ ...group, items: (group.items ?? []).filter((row) => row.is_active !== false) }));
  const matchingCategoryGroups = selectedCategoryPricingRow
    ? activeCategoryGroups.filter((group) => group.items.some((row) => row.id === selectedCategoryPricingRow.id))
    : [];
  const selectedCategoryGroup = submittedCategoryGroupId
    ? matchingCategoryGroups.find((group) => group.id === submittedCategoryGroupId) ?? null
    : matchingCategoryGroups.length === 1 ? matchingCategoryGroups[0] : null;
  if (selectedCategoryPricingRow && submittedCategoryGroupId && !selectedCategoryGroup) {
    redirectWithMessage(redirectPath, "The selected Category/Matrix group and row do not match.");
  }
  const selectedSizePricing = selectedVariantPricingRow || selectedCategoryPricingRow
    ? null
    : selectedDeskingSize(formData, template.desking_size_pricing);
  const submittedDeskingSizeId = textValue(formData, "desking_size_id");
  const submittedWorkstationGroupId = textValue(formData, "workstation_pricing_group_id");
  if (submittedDeskingSizeId && !selectedSizePricing) {
    redirectWithMessage(redirectPath, "The selected workstation row is no longer available.");
  }
  const activeWorkstationGroups = workstationPricingGroups<DeskingSizePricingRow>(template.desking_size_pricing)
    .filter((group) => group.is_active)
    .map((group) => ({ ...group, items: group.items.map((row, index) => ({ ...row, id: row.id || `${group.id}-size-${index}` })).filter((row) => row.is_active !== false) }));
  const selectedWorkstationGroup = selectedSizePricing
    ? activeWorkstationGroups.find((group) => (!submittedWorkstationGroupId || group.id === submittedWorkstationGroupId) && group.items.some((row) => row.id === selectedSizePricing.id)) ?? null
    : null;
  if (selectedSizePricing && !selectedWorkstationGroup) {
    redirectWithMessage(redirectPath, "The selected workstation group and row do not match.");
  }
  const selectedWorkstationVariantPricingRow = selectedSizePricing
    ? selectedVariantPricing(formData, template.variant_pricing, "workstation_variant_pricing_row_id")
    : null;
  const modularGroups = modularItemPricingGroups<CategoryPricingRow>(template.category_pricing)
    .filter((group) => group.is_active !== false)
    .map((group) => ({ ...group, items: (group.items ?? []).filter((row) => row.is_active !== false) }));
  const modularRows = modularGroups.flatMap((group) => group.items)
    .filter((row) => row.variant_name || row.dimension || calculationNumber(row.price) > 0 || Object.values(row.prices ?? {}).some((price) => calculationNumber(price) > 0))
    .sort((left, right) => calculationNumber(left.sort_order) - calculationNumber(right.sort_order));
  const modularDefaults = modularPricingDefaultsFromRows(template.category_pricing);
  const usesModularPricing = modularRows.length > 0;
  const usesDirectModularPricing = usesModularPricing && modularGroups.some((group) => isDirectModularPricingGroup(group));
  const usesMatrixModularPricing = usesModularPricing && modularGroups.some((group) => !isDirectModularPricingGroup(group));
  // One pricing mode per line: modular items (or a workstation size) OR a Base / Model row / Price Matrix choice. Modular pricing applies only
  // when a modular item has a quantity above 0; a template that offers only one mode is never constrained. (Same condition as the selector
  // preview and the configuration engine.)
  const modularInUse = usesModularPricing && modularGroups.some((group) => group.items.some((row) => {
    const rowId = row.id ?? row.variant_name ?? row.display_name ?? "";
    return (modularQtyById.get(`${group.id}\u0000${rowId}`) ?? modularQtyById.get(rowId) ?? 0) > 0;
  }));
  const offersBaseMode = (!activeWorkstationGroups.some((group) => group.items.length > 0) && activeBaseModelGroups.some((group) => group.items.some((row) => !isSystemBaseRow(row)))) || activeCategoryGroups.some((group) => group.items.length > 0);
  const offersModularMode = usesModularPricing || activeWorkstationGroups.some((group) => group.items.length > 0);
  const configuredDimensionInput = optionalTextValue(formData, "configured_dimension");
  const configuredSpecificationInput = optionalTextValue(formData, "configured_specification");
  const finalSpecificationWasEdited = optionalTextValue(formData, "final_specification_was_edited") === "true";
  const finalSpecificationOverrideInput = optionalTextValue(formData, "final_specification_override");
  const workstationLayoutTypeInput = optionalTextValue(formData, "workstation_layout_type");
  const submittedModularCategory = textValue(formData, "modular_pricing_category");
  const selectedMatrixModularCategory = resolvedMatrixModularPricingCategory(modularGroups, submittedModularCategory);
  if (usesMatrixModularPricing && modularInUse && !selectedMatrixModularCategory) {
    redirectWithMessage(redirectPath, "Select a valid pricing category before saving this modular configuration.");
  }
  const selectedCategory: string = usesMatrixModularPricing && modularInUse
    ? selectedMatrixModularCategory!
    : usesDirectModularPricing && modularInUse
      ? ""
      : textValue(formData, "category_pricing_category") ||
      categoryPriceColumns(template.category_pricing)[0] ||
      "Cat A";
  const configuredDimension = configuredDimensionInput ??
    (selectedSizePricing?.default_dimension?.trim() || null) ??
    modularDefaults.defaultDimension;
  const configuredWorkstationSpecification = configuredSpecificationInput ??
    (selectedSizePricing?.specification?.trim() || null) ??
    template.default_specification ??
    template.description ??
    null;
  const configuredModularSpecification = configuredSpecificationInput ??
    modularDefaults.defaultSpecification ??
    template.default_specification ??
    template.description ??
    null;
  const selectedWorkstationLayoutType = selectedSizePricing
    ? (selectedSizePricing.layout_type === "Both"
        ? workstationLayoutTypeInput ?? "Linear"
        : selectedSizePricing.layout_type ?? "Linear")
    : null;
  const selectedModularItems = modularGroups
    .flatMap((group) => group.items.map((row) => {
      const id = row.id ?? row.variant_name ?? row.display_name ?? "";
      const qty = modularQtyById.get(`${group.id}\u0000${id}`) ?? modularQtyById.get(id) ?? 0;
      // The template's own stored price is authoritative in both modes; submitted prices are never trusted.
      const unitPrice = money(calculationNumber(isDirectModularPricingGroup(group) ? row.price : row.prices?.[selectedCategory]));

      return {
        currency: normalizeCurrency(row.currency ?? template.currency ?? defaultCurrency),
        dimension: row.dimension ?? null,
        display_name: row.display_name ?? null,
        group_id: group.id,
        id,
        item_name: row.display_name || row.variant_name || "Modular item",
        importantRequirements: (row as { importantRequirements?: string[] }).importantRequirements ?? [],
        modular_role: modularRowRole(row),
        pricing_mode: isDirectModularPricingGroup(group) ? "direct" as const : "matrix" as const,
        qty,
        specification: row.specification ?? "",
        supplier_price_list_code: row.supplier_price_list_code ?? null,
        ...persistedPriceComponents(isDirectModularPricingGroup(group) ? row.price_components : undefined),
        total: money(unitPrice * qty),
        unit_price: unitPrice,
        variant_name: row.variant_name ?? null,
      };
    }))
    .filter((line) => line.qty > 0);
  // Neither mode used: a modular template needs a modular item, or (when it also offers Base / Model or Price Matrix) a model / size.
  if (usesModularPricing && !selectedModularItems.length && !(selectedVariantPricingRow || selectedCategoryPricingRow)) {
    redirectWithMessage(redirectPath, modularMissingMessage(offersBaseMode));
  }
  // Both modes with positive values are rejected, never silently resolved on the server.
  const pricingModesIssue = pricingModesProblem({
    exclusive: offersModularMode && offersBaseMode,
    modularSelected: selectedModularItems.length > 0,
    workstationSelected: Boolean(submittedDeskingSizeId),
    baseSelected: Boolean(selectedVariantPricingRow || selectedCategoryPricingRow),
  });
  if (pricingModesIssue) {
    redirectWithMessage(redirectPath, pricingModesIssue);
  }
  const modularCompositionIssue = validateModularCompositionGroups(
    modularGroups,
    (groupId, rowId) => modularQtyById.get(`${groupId}\u0000${rowId}`) ?? modularQtyById.get(rowId) ?? 0,
  );
  if (modularInUse && modularCompositionIssue) {
    redirectWithMessage(redirectPath, modularCompositionIssue.message);
  }
  // Opt-in one-way-only (modular_excludes_base_models): never trust the client to keep the two ways apart.
  const modularBaseModelExclusivityIssue = usesModularPricing
    ? validateModularBaseModelExclusivity(
        modularGroups,
        (groupId, rowId) => modularQtyById.get(`${groupId}\u0000${rowId}`) ?? modularQtyById.get(rowId) ?? 0,
        Boolean(selectedVariantPricingRow),
      )
    : null;
  if (modularBaseModelExclusivityIssue) {
    redirectWithMessage(redirectPath, modularBaseModelExclusivityIssue.message);
  }
  // Same priority as the quotation selector (shared helper): workstation, modular, Base / Model, Price Matrix.
  const selectedAccessoryModelTargets = resolveMainAccessoryTargets({
    workstation: selectedSizePricing?.id && selectedWorkstationGroup
      ? [{ kind: "workstation" as const, group_id: selectedWorkstationGroup.id, row_id: selectedSizePricing.id }]
      : [],
    usesModularPricing: modularInUse,
    modular: selectedModularItems.map((item) => ({ kind: "modular" as const, group_id: item.group_id, row_id: item.id })),
    baseModel: selectedVariantPricingRow && selectedVariantGroup
      ? nativeBaseModelTargets({
          mainGroupId: selectedVariantGroup.id,
          mainRowId: selectedVariantPricingRow.id ?? "",
          systemGroupId: nativeSystemOption?.group.id,
          systemRowId: nativeSystemOption?.row.id,
        })
      : [],
    priceMatrix: selectedCategoryPricingRow && selectedCategoryGroup
      ? [{ kind: "price_matrix" as const, group_id: selectedCategoryGroup.id ?? "", row_id: selectedCategoryPricingRow.id ?? "" }]
      : [],
  });
  if (hasConditionalAccessoryConfiguration && !selectedAccessoryModelTargets.length) {
    redirectWithMessage(redirectPath, "Select a valid Base/Model, Category/Matrix, Modular, or Workstation row before configuring required components or options.");
  }
  const accessoryTargetQuantityInputs = {
    main: Object.fromEntries([...selectedModularItems.map((item) => [
      accessoryApplicabilityTargetKey({ kind: "modular", group_id: item.group_id, row_id: item.id }),
      item.qty,
    ]), ...(nativeSystemOption ? [[accessoryApplicabilityTargetKey({ kind: "base_model", group_id: nativeSystemOption.group.id, row_id: String(nativeSystemOption.row.id) }), systemQuantity]] : [])]),
  };
  // Second pass for option_item rules whose trigger is an ordinary accessory item (for example a Stirrup Kit that
  // follows each selected Modesty Panel). Same shared helper as the quotation selector; templates without such
  // rules make exactly one evaluation call with the same arguments as before.
  const accessoryConfiguration = evaluateWithOptionItemPass({
    groups: authoritativeAccessoryGroups as unknown as OptionItemPassGroup[],
    evaluate: (extra) => evaluateProductAccessorySelection({
      accessoryGroups: authoritativeAccessoryGroups,
      baseModelGroupId: selectedVariantGroup?.id ?? null,
      baseModelRowId: selectedVariantPricingRow?.id ?? null,
      selectedModelTarget: selectedAccessoryModelTargets[0] ?? null,
      selectedModelTargets: [...selectedAccessoryModelTargets, ...(extra?.targets ?? [])],
      selectedModelTargetQuantities: { ...accessoryTargetQuantityInputs.main, ...(extra?.quantities ?? {}) },
      selectedQuantities: Object.fromEntries(submittedAccessoryPricingQtyById),
      allowRequiredCompanionOverrides: true,
    }),
  }).evaluation;
  const requiredComponentOverrides = requiredComponentOverrideReport(accessoryConfiguration.groups);
  if (!accessoryConfiguration.valid) {
    const invalidGroup = accessoryConfiguration.groups.find((group) => !group.valid);
    const groupName = authoritativeAccessoryGroups.find((group) => group.id === invalidGroup?.groupId)?.group_name;
    redirectWithMessage(
      redirectPath,
      groupName
        ? `Review ${groupName}: ${invalidGroup?.validationMessage ?? "the selection is invalid."}`
        : "Review accessory selections: an item is missing, invalid, or not applicable to the selected pricing row.",
    );
  }
  const accessoryPricingQtyById = new Map(Object.entries(accessoryConfiguration.activeQuantities));
  const selectedCategoryPrice = selectedCategoryPricingRow
    ? money(calculationNumber(selectedCategoryPricingRow.prices?.[selectedCategory]))
    : 0;
  const selectedWorkstationVariantPrice = selectedWorkstationVariantPricingRow
    ? money(calculationNumber(selectedWorkstationVariantPricingRow.price))
    : 0;
  // Native System / Base price: its own priced selection, never routed through accessory totals.
  const selectedSystemPrice = nativeSystemOption ? money(calculationNumber(nativeSystemOption.row.price) * systemQuantity) : 0;
  const isDesking =
    (!selectedVariantPricingRow && !selectedCategoryPricingRow && /workstation|desking/.test(categoryName.toLowerCase())) ||
    Boolean(selectedSizePricing) ||
    (!selectedVariantPricingRow && !selectedCategoryPricingRow && selectedOptions.some((option) => Boolean(deskingRole(option))));
  const derivedDesking = isDesking && selectedSizePricing
    ? deskingSizePricingSnapshot({
        accessoryQtyById,
        additionalClusterQty,
        baseText:
          configuredWorkstationSpecification ??
          template.default_specification ??
          template.description ??
          template.template_name,
        configuredDimension,
        configuredSpecification: configuredWorkstationSpecification,
        selectedLayoutType: selectedWorkstationLayoutType,
        selectedSize: selectedSizePricing,
        template,
        selectedOptions,
      })
    : null;
  const selectedOptionNames = selectedOptions.map((option) => option.component_name);
  const selectedOptionSnapshots = selectedOptions.map((option) => ({
    item_type: option.option_type ?? "component_option",
    group: option.component_group,
    id: option.id,
    label: option.component_name,
    specification: option.description ?? "",
  }));
  const selectedFinishOptions = selectedOptions
    .filter((option) => option.option_type === "material_finish" || option.option_type === "fabric_category")
    .map((option) => option.component_name);
  const selectedSizeOptions = selectedOptions
    .filter((option) => option.option_type === "size_variant")
    .map((option) => option.component_name);
  const selectedClusterOptions = selectedOptions
    .filter((option) => option.option_type === "cluster_preset")
    .map((option) => option.component_name);
  const selectedOptionPrice = money(
    selectedOptions.reduce((total, option) => {
      const optionQty = Number.isFinite(option.qty) && option.qty > 0 ? option.qty : 1;
      const optionPrice =
        Number.isFinite(option.unit_price) && option.unit_price > 0 ? option.unit_price : 0;

      return total + optionQty * optionPrice;
    }, 0),
  );
  const rowCurrency = normalizeCurrency(
    derivedDesking?.mainCurrency ||
    selectedModularItems[0]?.currency ||
    selectedCategoryPricingRow?.currency ||
    selectedVariantPricingRow?.currency ||
    template.currency ||
    defaultCurrency,
  );
  const selectedAccessoryPricing = activeAccessoryRows(template.accessory_pricing)
    .flatMap((group) =>
      group.items.map((accessory) => {
        const id = accessory.id ?? accessory.item_name ?? "";
        const categories = Array.isArray(group.price_categories) ? group.price_categories : [];
        const categoryId = submittedAccessoryCategoryById.get(id) ?? null;
        const category = categories.find((entry) => entry.id === categoryId) ?? null;
        // Only an accessory in the line needs an available category; unticked ones are filtered out below.
        if (categories.length && (accessoryPricingQtyById.get(id) ?? 0) > 0 && (!category || accessory.prices?.[category.id] === null || accessory.prices?.[category.id] === undefined || accessory.unavailable_price_categories?.includes(category.id))) {
          redirectWithMessage(redirectPath, `Select an available category for ${accessory.item_name ?? "this accessory"}.`);
        }
        const authoritativePrice = category ? calculationNumber(accessory.prices?.[category.id]) : calculationNumber(accessory.price);

        return {
          type: "add_on",
          item_type: "add_on",
          id,
          group_name: group.group_name,
          item_name: accessory.item_name ?? "",
          qty: accessoryPricingQtyById.get(id) ?? 0,
          price: authoritativePrice,
          group_id: group.id,
          dimension: accessory.dimension ?? null,
          selected_category_id: category?.id ?? null,
          selected_category_label: category?.label ?? null,
          currency: normalizeCurrency(accessory.currency ?? rowCurrency),
          supplier_price_list_code: accessory.supplier_price_list_code ?? null,
          ...persistedPriceComponents(accessory.price_components),
          specification: accessory.specification ?? "",
          importantRequirements: accessory.importantRequirements ?? [],
        };
      }),
    )
    .filter((accessory) => accessory.qty > 0);
  const matchingAccessoryTotal = money(
    selectedAccessoryPricing
      .filter((accessory) => accessory.currency === rowCurrency)
      .reduce((total, accessory) => total + accessory.qty * accessory.price, 0),
  );
  const linkedFamilyById = new Map((linkedFamilies ?? []).map((link) => [link.id, link]));
  const linkedTemplateById = new Map((linkedTemplates ?? []).map((linkedTemplate) => [linkedTemplate.id, linkedTemplate]));
  const linkedAccessorySelectionsByInstanceKey = linkedProductAccessorySelectionInputs.reduce((map, selection) => {
    const instanceKey = `${selection.linkId}:${selection.instanceId}`;
    const currentSelections = map.get(instanceKey) ?? [];
    map.set(instanceKey, [...currentSelections, selection]);
    return map;
  }, new Map<string, LinkedProductAccessorySelectionInput[]>());
  const selectedLinkedProducts = linkedProductSelectionInputs
    .map((selection) => {
      const link = linkedFamilyById.get(selection.linkId);
      const linkedTemplate = link ? linkedTemplateById.get(link.linked_template_id) : null;

      if (!link || !linkedTemplate) return null;

      // A Base / Model pick (e.g. a melamine screen) on a product that also has a Category / Matrix comes with no matrix row.
      // Use that row as the shown price does; with no such pick the first matrix row stays the default, as before.
      const pickedVariantRow = !selection.categoryRowId && selection.variantRowId &&
        !nativeSystemState(activeBaseModelPricingGroups<VariantPricingRow>(linkedTemplate.variant_pricing)).active
        ? activeVariantRows(linkedTemplate.variant_pricing).find((row) => row.id === selection.variantRowId) ?? null
        : null;
      const categoryRow = pickedVariantRow
        ? null
        : activeCategoryRows(linkedTemplate.category_pricing)
            .find((row) => row.id === selection.categoryRowId) ??
          activeCategoryRows(linkedTemplate.category_pricing)[0] ??
          null;
      const variantRow = categoryRow
        ? null
        : pickedVariantRow ??
          activeVariantRows(linkedTemplate.variant_pricing)
            .find((row) => row.id === selection.variantRowId) ??
          activeVariantRows(linkedTemplate.variant_pricing)[0] ??
          null;
      const selectedCategoryLabel =
        selection.category || categoryPriceColumns(linkedTemplate.category_pricing)[0] || "Cat A";
      const unitPrice = categoryRow
        ? money(calculationNumber(categoryRow.prices?.[selectedCategoryLabel]))
        : variantRow
          ? money(calculationNumber(variantRow.price))
          : money(linkedTemplate.default_unit_price ?? 0);
      const currency = normalizeCurrency(
        categoryRow?.currency ||
        variantRow?.currency ||
        linkedTemplate.currency ||
        defaultCurrency,
      );
      const specification =
        categoryRow?.specification ||
        variantRow?.specification ||
        linkedTemplate.default_specification ||
        linkedTemplate.description ||
        "";
      const linkedAccessorySelections = linkedAccessorySelectionsByInstanceKey.get(`${selection.linkId}:${selection.instanceId}`) ?? [];
      const selectedAccessories = activeAccessoryRows(linkedTemplate.accessory_pricing)
        .flatMap((group) =>
          group.items.map((accessory) => {
            const id = accessory.id ?? accessory.item_name ?? "";
            const selectedAccessory = linkedAccessorySelections.find((item) => item.accessoryId === id);
            const qty = selectedAccessory?.qty ?? 0;
            if (selection.qty > 1 && qty > 0) {
              redirectWithMessage(redirectPath, "Use the local quotation builder to add more than one linked product with accessories.");
            }
            if (qty > 0 && accessory.price == null && group.price_categories?.some(({ id }) => accessory.prices?.[id] != null)) {
              redirectWithMessage(redirectPath, `Use the local quotation builder to add ${accessory.item_name || "this linked accessory"}. Its price depends on the accessory category.`);
            }

            return {
              type: "linked_product_add_on",
              item_type: "linked_product_add_on",
              id,
              group_name: group.group_name,
              item_name: accessory.item_name ?? "",
              qty,
              price: calculationNumber(accessory.price),
              currency: normalizeCurrency(accessory.currency ?? currency),
              supplier_price_list_code: accessory.supplier_price_list_code ?? null,
              ...persistedPriceComponents(accessory.price_components),
              specification: accessory.specification ?? "",
            };
          }),
        )
        .filter((accessory) => accessory.qty > 0);
      const accessoryTotal = money(
        selectedAccessories.reduce((total, accessory) => total + accessory.qty * accessory.price, 0),
      );
      const matchingAccessoryTotal = money(
        selectedAccessories
          .filter((accessory) => accessory.currency === currency)
          .reduce((total, accessory) => total + accessory.qty * accessory.price, 0),
      );
      const lineTotal = money(unitPrice * selection.qty);
      const familyTotal = money(lineTotal + matchingAccessoryTotal);

      return {
        type: "linked_product_family",
        label: selection.label.trim() || link.label || linkedTemplate.template_name,
        linked_template_id: linkedTemplate.id,
        template_name: linkedTemplate.template_name,
        selected_variant: categoryRow?.variant_name || variantRow?.variant_name || null,
        selected_category: categoryRow ? selectedCategoryLabel : null,
        supplier_price_list_code:
          categoryRow?.supplier_price_list_code ??
          variantRow?.supplier_price_list_code ??
          null,
        ...persistedPriceComponents(categoryRow ? categoryRow.price_components : variantRow?.price_components),
        qty: selection.qty,
        unit_price: unitPrice,
        currency,
        line_total: lineTotal,
        accessory_total: accessoryTotal,
        matching_accessory_total: matchingAccessoryTotal,
        family_total: familyTotal,
        accessories: selectedAccessories,
        specification,
        brand_id: linkedTemplate.brand_id,
        add_to_parent_price: link.add_to_parent_price,
        append_to_specification: link.append_to_specification,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const matchingLinkedProductsTotal = money(
    selectedLinkedProducts
      .filter((item) => item.add_to_parent_price && item.currency === rowCurrency)
      .reduce((total, item) => total + item.line_total + item.matching_accessory_total, 0),
  );

  const { data: lastItem } = await supabase
    .from("quotation_items")
    .select("sort_order")
    .eq("quotation_id", quotationId)
    .eq("section_id", sectionId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle<{ sort_order: number }>();

  const baseUnitPrice = derivedDesking
    ? derivedDesking.unitPrice || money(template.default_unit_price ?? 0)
    : modularInUse
      ? money(selectedModularItems.reduce((total, item) => total + item.total, 0))
    : selectedCategoryPricingRow
      ? selectedCategoryPrice
      : selectedVariantPricingRow
        ? money(baseModelPriceOrDefault(selectedVariantPricingRow.price ?? null, template.default_unit_price))
        : money((template.default_unit_price ?? 0) + selectedOptionPrice);
  const originalCurrencyTotals = new Map<string, number>();
  const addCurrencyTotal = (currency: string, amount: number) => {
    const normalizedCurrency = normalizeCurrency(currency || defaultCurrency);
    originalCurrencyTotals.set(
      normalizedCurrency,
      money((originalCurrencyTotals.get(normalizedCurrency) ?? 0) + amount),
    );
  };

  const systemContribution = systemPriceContribution({ price: selectedSystemPrice, currency: nativeSystemOption?.row.currency }, normalizeCurrency(rowCurrency));
  const systemCurrency = normalizeCurrency(systemContribution.currency);
  const matchingSystemTotal = nativeSystemOption ? systemContribution.matching : 0;
  // Workstation variant row is additive (as on the client); AED-only sums include it exactly once.
  const matchingWorkstationVariantTotal = selectedWorkstationVariantPricingRow && normalizeCurrency(selectedWorkstationVariantPricingRow.currency ?? rowCurrency) === normalizeCurrency(rowCurrency) ? selectedWorkstationVariantPrice : 0;
  addCurrencyTotal(rowCurrency, baseUnitPrice);
  if (nativeSystemOption) addCurrencyTotal(systemCurrency, selectedSystemPrice);
  if (selectedWorkstationVariantPricingRow) {
    addCurrencyTotal(
      selectedWorkstationVariantPricingRow.currency ?? rowCurrency,
      selectedWorkstationVariantPrice,
    );
  }
  for (const accessory of selectedAccessoryPricing) {
    addCurrencyTotal(accessory.currency, accessory.qty * accessory.price);
  }
  for (const linkedProduct of selectedLinkedProducts) {
    if (linkedProduct.add_to_parent_price) {
      addCurrencyTotal(linkedProduct.currency, linkedProduct.line_total);
      for (const accessory of linkedProduct.accessories) {
        addCurrencyTotal(accessory.currency, accessory.qty * accessory.price);
      }
    }
  }

  const nonAedCurrencies = Array.from(originalCurrencyTotals.entries())
    .filter(([currency, amount]) => currency !== "AED" && amount > 0)
    .map(([currency]) => currency);

  for (const currency of nonAedCurrencies) {
    if (!exchangeRateByCurrency.get(currency)) {
      redirectWithMessage(redirectPath, `Enter ${currency} to AED exchange rate before adding this product.`);
    }
  }

  // Announced price change: only when ticked, and only while the Brand's notice is still active. The percent comes from the database, not the browser.
  const announcedNoticeId = textValue(formData, "announced_notice_id");
  const announcedNotice = announcedNoticeId ? (await loadBrandPriceAnnouncements(supabase, [template.brand_id])).get(template.brand_id) : null;
  if (announcedNoticeId && (announcedNotice?.id !== announcedNoticeId || announcedNotice.state !== "active")) {
    redirectWithMessage(redirectPath, "The announced price change is no longer open. Add the product again without it.");
  }
  const announcedOtherBrandTotals: Record<string, number> = {};
  for (const linkedProduct of selectedLinkedProducts) {
    if (!linkedProduct.add_to_parent_price || linkedProduct.brand_id === template.brand_id) continue;
    const linkedCurrency = normalizeCurrency(linkedProduct.currency || defaultCurrency);
    announcedOtherBrandTotals[linkedCurrency] = (announcedOtherBrandTotals[linkedCurrency] ?? 0) + linkedProduct.line_total;
    for (const accessory of linkedProduct.accessories) {
      const accessoryCurrency = normalizeCurrency(accessory.currency || defaultCurrency);
      announcedOtherBrandTotals[accessoryCurrency] = (announcedOtherBrandTotals[accessoryCurrency] ?? 0) + accessory.qty * accessory.price;
    }
  }
  const announcedChange = announcedNotice
    ? announcedTotals({ totals: Object.fromEntries(originalCurrencyTotals), excluded: announcedOtherBrandTotals, percent: announcedNotice.percent })
    : null;
  const announcedDelta = announcedChange ? announcedQuotationDelta(announcedChange.delta, exchangeRateByCurrency) : 0;

  const convertedUnitPrice = money(
    Array.from(originalCurrencyTotals.entries()).reduce((total, [currency, amount]) => {
      if (currency === "AED") return total + amount;

      return total + amount * (exchangeRateByCurrency.get(currency) ?? 0);
    }, announcedDelta),
  );
  const rawUnitPrice = nonAedCurrencies.length
    ? convertedUnitPrice
    : money(sameCurrencyUnitSum({ base: baseUnitPrice, system: matchingSystemTotal, workstationVariant: matchingWorkstationVariantTotal, accessories: matchingAccessoryTotal, linked: matchingLinkedProductsTotal }) + announcedDelta);
  const pricingRule = await quotationPricingRule(supabase, quotationId);
  const unitPrice = ruleConvertedPrice(pricingRule, rawUnitPrice);
  const rowOutputCurrency = nonAedCurrencies.length ? "AED" : rowCurrency;
  const currencyConversionData = nonAedCurrencies.length
    ? {
        target_currency: "AED",
        original_totals: Object.fromEntries(originalCurrencyTotals),
        rates: Object.fromEntries(
          nonAedCurrencies.map((currency) => [currency, exchangeRateByCurrency.get(currency)]),
        ),
        converted_total: rawUnitPrice,
        rounded_converted_total: unitPrice,
      }
    : null;
  const requestedDiscountType = textValue(formData, "product_library_discount_type");
  const discountType = requestedDiscountType === "percent" ? "percent" : "amount";
  const rawDiscountValue =
    requestedDiscountType === "none"
      ? 0
      : Math.max(numberValue(formData, "product_library_discount_value", 0), 0);
  const rawDiscountValueForType = discountType === "percent"
    ? Math.min(rawDiscountValue, 100)
    : rawDiscountValue;
  const linePricing = roundedLinePricing(unitPrice, discountType, rawDiscountValueForType, 1, pricingRule);
  const discountValue = linePricing.discountValue;
  const unitDiscountAmount = linePricing.discountAmount;
  const netPrice = linePricing.netPrice;
  const pricingAdjustmentData = {
    discount_type: requestedDiscountType === "none" ? "none" : discountType,
    discount_value: requestedDiscountType === "none" ? 0 : discountValue,
    unit_discount_amount: unitDiscountAmount,
  };
  const sourceSelectedOptionsPrice =
    selectedAccessoryPricing.length ||
    selectedLinkedProducts.length ||
    currencyConversionData ||
    nativeSystemOption ||
    selectedWorkstationVariantPricingRow
      ? unitPrice
      : baseUnitPrice;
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
      path:
        field === "proposed_image_url_1"
          ? template.proposed_image_url_1 ?? template.default_image_url
          : template[field],
    }))
    .filter((image): image is { field: (typeof proposedImageFields)[number]; path: string } =>
      Boolean(image.path),
    );
  const proposedImages = availableProposedImages.map((image) => image.path);
  const selectedProposedImage =
    selectedTemplateImagePath && proposedImages.includes(selectedTemplateImagePath)
      ? selectedTemplateImagePath
      : proposedImages[0] ?? null;
  const selectedImageField =
    availableProposedImages.find((image) => image.path === selectedProposedImage)?.field ??
    null;
  const selectedImageSettings = selectedImageField
    ? template.image_settings?.[selectedImageField] ??
      (selectedImageField === "proposed_image_url_1"
        ? template.image_settings?.default_image_url
        : undefined)
    : undefined;
  const proposedImagePath = productImageSnapshotPath(selectedProposedImage);
  // A desk / workstation run of direct-priced modules is written guide style (places, size each, includes, overall size).
  const modularWorkstationSummary = modularInUse && usesDirectModularPricing && isWorkstationCategory(categoryName)
    ? buildModularWorkstationSummary({
        items: selectedModularItems.map((item) => {
          const group = modularGroups.find((candidate) => candidate.id === item.group_id) as
            { group_name?: string | null; modular_composition?: unknown; seats_per_module?: unknown } | undefined;
          return {
            dimension: item.dimension,
            groupName: group?.group_name ?? null,
            inRun: Boolean(group?.modular_composition),
            itemName: item.item_name,
            quantity: item.qty,
            seatsPerModule: Number(group?.seats_per_module) || null,
            specification: item.specification,
          };
        }),
        accessories: selectedAccessoryPricing,
        linkedProductSnapshots: selectedLinkedProducts,
        selectedOptionSnapshots,
      })
    : null;
  const modularCompositionSpecification = modularInUse
    ? buildModularCompositionSpecification({
        items: selectedModularItems.map((item) => ({
          dimension: item.dimension,
          itemName: item.item_name,
          importantRequirements: item.importantRequirements,
          quantity: item.qty,
          specification: item.specification,
        })),
        accessories: usesDirectModularPricing ? selectedAccessoryPricing : [],
        modularDefaultSpecification: configuredModularSpecification,
        modularPricingMode: usesDirectModularPricing ? "direct" : "matrix",
        selectedCategory,
        templateDefaultSpecification: template.default_specification,
        templateDescription: template.description,
      })
    : null;
  // System / Base specification precedes (never replaces) the Main Product specification.
  const variantSpecification = nativeSystemOption
    ? composeSystemAndMainSpecification(nativeSystemOption.row.specification, selectedVariantPricingRow?.specification)
    : selectedVariantPricingRow?.specification;
  const companyStyleSpecification = modularWorkstationSummary?.specification ?? buildCompanyStyleProductSpecification({
    accessorySnapshots: usesDirectModularPricing ? [] : selectedAccessoryPricing,
    linkedProductSnapshots: selectedLinkedProducts,
    primarySpecification:
      (derivedDesking ? configuredWorkstationSpecification : null) ??
      modularCompositionSpecification ??
      selectedCategoryPricingRow?.specification ??
      variantSpecification ??
      null,
    selectedOptionSnapshots,
    selectedWorkstationVariant: selectedWorkstationVariantPricingRow,
    template: modularInUse
      ? {
          ...template,
          default_specification: modularDefaults.defaultSpecification ?? template.default_specification,
        }
      : template,
  });
  const generatedSpecificationSnapshot = resolveProductSpecificationSnapshot({
    companyStyleSpecification,
    selectedCategorySpecification:
      (derivedDesking ? configuredWorkstationSpecification : null) ??
      modularCompositionSpecification ??
      selectedCategoryPricingRow?.specification ??
      null,
    selectedVariantSpecification: variantSpecification ?? null,
    selectedWorkstationVariantSpecification: selectedWorkstationVariantPricingRow?.specification ?? null,
    template: modularInUse
      ? {
          ...template,
          default_specification: modularDefaults.defaultSpecification ?? template.default_specification,
        }
      : template,
  });
  const specificationSnapshot = resolveFinalProductSpecification({
    editedSpecification: finalSpecificationOverrideInput,
    generatedSpecification: generatedSpecificationSnapshot,
    wasEdited: finalSpecificationWasEdited,
  });
  const dimensionSnapshot = resolveProductDimensionSnapshot({
    derivedDeskingDimension:
      modularInUse || derivedDesking
        ? (modularWorkstationSummary ? configuredDimensionInput ?? modularWorkstationSummary.dimension : null) ??
          configuredDimension ?? derivedDesking?.dimensionValue ?? derivedDesking?.dimension
        : null,
    selectedSizeLabel: selectedSizePricing?.label ?? null,
    selectedCategoryDimension: selectedCategoryPricingRow?.dimension ?? null,
    selectedVariantDimension: selectedVariantPricingRow?.dimension ?? null,
    selectedWorkstationVariantDimension: selectedWorkstationVariantPricingRow?.dimension ?? null,
    selectedSizeOptions: selectedSizeOptions.join(", ") || null,
  });
  const snapshotSelectedOptions = derivedDesking
    ? [
        {
          item_type: "desking_size",
          label: derivedDesking.sizeLabel,
          layout_type: derivedDesking.layoutType,
          additional_qty: derivedDesking.additionalClusterQty,
          dimension: derivedDesking.dimension,
          default_price: derivedDesking.basePrice,
          base_supplier_price_list_code: derivedDesking.baseSupplierPriceListCode,
          additional_price: derivedDesking.additionalUnitPrice,
          additional_supplier_price_list_code: derivedDesking.additionalSupplierPriceListCode,
          final_price: derivedDesking.unitPrice,
        },
        ...derivedDesking.selectedOptions,
      ]
    : selectedOptions;
  const variantSnapshot = selectedVariantPricingRow
    ? {
        item_type: "variant_pricing",
        selected_variant: selectedVariantPricingRow,
      }
    : null;
  const categorySnapshot = selectedCategoryPricingRow
    ? {
        item_type: "category_pricing",
        selected_variant: selectedCategoryPricingRow,
        selected_category: selectedCategory,
        selected_price: selectedCategoryPrice,
      }
    : null;
  const modularSnapshots = selectedModularItems.map((item) => ({
    item_type: "modular_item",
    item_name: item.item_name,
    label: item.item_name,
    selected_category: selectedCategory,
    supplier_price_list_code: item.supplier_price_list_code,
    ...(item.price_components ? { price_components: item.price_components } : {}),
    specification: item.specification,
    dimension: item.dimension,
    qty: item.qty,
    price: item.unit_price,
    total: item.total,
    currency: item.currency,
    // Phase 2 composition identity: stable row/group ids, role and pricing mode
    // so a reopened quotation restores the exact composition.
    group_id: item.group_id,
    row_id: item.id,
    pricing_mode: item.pricing_mode,
    ...(item.modular_role ? { modular_role: item.modular_role } : {}),
  }));
  const modularCompositionSummary = selectedModularItems.length
    ? selectedModularItems
        .map((item) => `${item.modular_role ? `${item.modular_role[0].toUpperCase()}${item.modular_role.slice(1)} ` : ""}${item.item_name} × ${item.qty}`)
        .join(" + ")
    : null;
  const workstationVariantSnapshot = selectedWorkstationVariantPricingRow
    ? {
        item_type: "add_on",
        group_name: "Optional item / variant",
        item_name: [
          selectedWorkstationVariantPricingRow.variant_name,
          selectedWorkstationVariantPricingRow.dimension,
        ].filter(Boolean).join(" / "),
        qty: 1,
        price: selectedWorkstationVariantPrice,
        currency: normalizeCurrency(
          selectedWorkstationVariantPricingRow.currency || rowCurrency || defaultCurrency,
        ),
        specification: selectedWorkstationVariantPricingRow.specification ?? "",
      }
    : null;
  const finalSelectedOptions = categorySnapshot
    ? [categorySnapshot, ...snapshotSelectedOptions]
    : modularInUse
      ? [...snapshotSelectedOptions, ...modularSnapshots]
    : variantSnapshot
      ? [variantSnapshot, ...snapshotSelectedOptions]
      : snapshotSelectedOptions;
  const finalSelectedOptionsWithAccessories = workstationVariantSnapshot
    ? [workstationVariantSnapshot, ...finalSelectedOptions, ...selectedAccessoryPricing]
    : selectedAccessoryPricing.length
      ? [...finalSelectedOptions, ...selectedAccessoryPricing]
      : finalSelectedOptions;
  const finalSelectedOptionsWithSystem = nativeSystemOption
    ? [systemSelectedOptionSnapshot(nativeSystemOption.group.id, nativeSystemOption.row, systemQuantity), ...finalSelectedOptionsWithAccessories]
    : finalSelectedOptionsWithAccessories;
  const finalSelectedOptionsWithLinkedProducts = selectedLinkedProducts.length
    ? [...finalSelectedOptionsWithSystem, ...selectedLinkedProducts]
    : finalSelectedOptionsWithSystem;
  const deskingSourceData = derivedDesking
    ? {
        workstation_row_id: selectedSizePricing?.id ?? null,
        workstation_group_id: selectedWorkstationGroup?.id ?? null,
        size_label: derivedDesking.sizeLabel,
        cluster_label: derivedDesking.clusterLabel,
        additional_qty: derivedDesking.additionalClusterQty,
        total_seats: derivedDesking.totalSeats,
        total_modules: derivedDesking.totalModules,
        dimension: derivedDesking.dimension,
        configured_dimension: configuredDimension || null,
        default_dimension: selectedSizePricing?.default_dimension ?? null,
        default_specification: selectedSizePricing?.specification ?? null,
        importantRequirements: selectedSizePricing?.importantRequirements ?? [],
        layout_type: derivedDesking.layoutType,
        default_price: derivedDesking.basePrice,
        base_supplier_price_list_code: derivedDesking.baseSupplierPriceListCode,
        additional_price: derivedDesking.additionalUnitPrice,
        additional_supplier_price_list_code: derivedDesking.additionalSupplierPriceListCode,
        additional_total: derivedDesking.additionalClusterPrice,
        accessory_price: derivedDesking.accessoryPrice,
        final_price: derivedDesking.unitPrice,
      }
    : null;
  const originalSourceTotals = Array.from(originalCurrencyTotals.entries())
    .map(([currency, amount]) => [normalizeCurrency(currency), money(amount)] as const)
    .filter(([, amount]) => amount > 0);
  const singleOriginalSourceTotal = originalSourceTotals.length === 1 ? originalSourceTotals[0] : null;
  const baseSourcePriceType = derivedDesking
    ? "desking_size_pricing"
    : modularInUse
      ? "modular_item_pricing"
    : selectedCategoryPricingRow
      ? "category_pricing"
      : selectedVariantPricingRow
        ? "variant_pricing"
        : selectedOptions.length
          ? "component_options"
          : "template_default";
  const sourcePriceLabel = derivedDesking
    ? [derivedDesking.sizeLabel, derivedDesking.clusterLabel].filter(Boolean).join(" / ")
    : modularInUse
      ? `${selectedModularItems.length} modular items / ${selectedCategory}`
    : selectedCategoryPricingRow
      ? [selectedCategoryPricingRow.variant_name, selectedCategory].filter(Boolean).join(" / ")
      : selectedVariantPricingRow
        ? [selectedVariantPricingRow.variant_name, selectedVariantPricingRow.dimension].filter(Boolean).join(" / ")
        : selectedOptions.length
          ? selectedOptionNames.join(", ")
          : template.template_name;
  const sourcePriceKey = derivedDesking
    ? derivedDesking.sizeLabel
    : modularInUse
      ? selectedModularItems.map((item) => item.id).join(",")
    : selectedCategoryPricingRow
      ? [selectedCategoryPricingRow.id, selectedCategory].filter(Boolean).join(":")
      : selectedVariantPricingRow
        ? selectedVariantPricingRow.id
        : selectedOptions.length
          ? selectedOptions.map((option) => option.id).filter(Boolean).join(",")
          : template.id;
  const sourcePriceReference = {
    original_source_price: singleOriginalSourceTotal?.[1] ?? null,
    original_source_currency: singleOriginalSourceTotal?.[0] ?? null,
    original_source_totals: Object.fromEntries(originalSourceTotals),
    source_price_type: baseSourcePriceType,
    source_price_label: sourcePriceLabel || null,
    source_price_key: sourcePriceKey || null,
    converted_quotation_price: unitPrice,
    quotation_currency: rowOutputCurrency,
  };
  const selectedSupplierPriceListCode =
    (modularInUse
      ? selectedModularItems
          .map((item) => item.supplier_price_list_code?.trim() || "")
          .filter(Boolean)
          .join(", ")
      : null) ||
    (selectedSizePricing
      ? [
          selectedSizePricing.base_supplier_price_list_code?.trim() || selectedSizePricing.supplier_price_list_code?.trim() || "",
          selectedSizePricing.additional_supplier_price_list_code?.trim() || "",
        ].filter(Boolean).join(", ")
      : null) ||
    selectedCategoryPricingRow?.supplier_price_list_code?.trim() ||
    selectedVariantPricingRow?.supplier_price_list_code?.trim() ||
    selectedSizePricing?.supplier_price_list_code?.trim() ||
    selectedWorkstationVariantPricingRow?.supplier_price_list_code?.trim() ||
    null;
  // "Show only for these variants": finishes of a linked group that is hidden for the chosen group/row never reach the line (and so never the specification).
  const { data: visibilityLinks, error: visibilityLinksError } = await supabase
    .from("product_template_material_groups")
    .select("id,visible_for_targets")
    .eq("product_template_id", template.id)
    .eq("is_active", true);
  if (visibilityLinksError) {
    console.error("TEMPLATE MATERIAL GROUP VISIBILITY LOOKUP ERROR", visibilityLinksError.message);
    redirectWithMessage(redirectPath, "Material groups for this product could not be checked.");
  }
  const submittedFinishSelections = finishRowsForVisibleLinks(
    finishSelectionsValue(formData),
    (visibilityLinks ?? []) as Array<{ id: string; visible_for_targets: unknown }>,
    materialGroupVisibilitySelections([
      ...(selectedVariantGroup?.id && !modularInUse ? [{ kind: "base_model", group_id: selectedVariantGroup.id, row_id: selectedVariantPricingRow?.id ?? null }] : []),
      ...(selectedCategoryGroup?.id && !modularInUse ? [{ kind: "price_matrix", group_id: selectedCategoryGroup.id, row_id: selectedCategoryPricingRow?.id ?? null }] : []),
      ...(selectedWorkstationGroup?.id ? [{ kind: "workstation", group_id: selectedWorkstationGroup.id, row_id: selectedSizePricing?.id ?? null }] : []),
      ...(modularInUse ? selectedModularItems.filter((item) => item.qty > 0).map((item) => ({ kind: "modular", group_id: item.group_id, row_id: item.id })) : []),
      // A link limited to accessory groups keeps its finishes only when one of those accessories is on the line.
      ...selectedAccessoryPricing.map((accessory) => ({ kind: "accessory", group_id: accessory.group_id, row_id: accessory.id })),
    ]),
  );
  const submittedRecipe = parseLineConfigurationRecipe(formData.get(LINE_RECIPE_FORM_FIELD), template.id);
  const submittedConfigurationRecipe = submittedRecipe ? { [LINE_RECIPE_KEY]: submittedRecipe } : {};
  const payload = {
    quotation_id: quotationId,
    section_id: sectionId,
    item_type: "product",
    source_template_id: template.id,
    source_component_data: {
      // My Collection: the client's recipe is stored only if it passes the shape, price/quantity, size and template-id checks.
      ...submittedConfigurationRecipe,
      template_code: template.template_code,
      template_name: template.template_name,
      brand_id: template.brand_id,
      brand_name: brand?.name ?? null,
      origin: originSnapshot,
      origin_country: originSnapshot,
      country_of_origin: originSnapshot,
      supplier_name: supplierNameSnapshot,
      supplier_price_list_code: selectedSupplierPriceListCode,
      default_specification:
        (derivedDesking ? configuredWorkstationSpecification : null) ??
        (modularInUse ? modularDefaults.defaultSpecification : null) ??
        template.default_specification,
      description: template.description,
      specification: specificationSnapshot,
      importantRequirements: selectedSizePricing?.importantRequirements ?? [],
      dimension: dimensionSnapshot,
      dimensions: dimensionSnapshot,
      size_label: dimensionSnapshot,
      main_category_id: template.main_category_id,
      main_category_name: template.main_category_id
        ? categoryNameById.get(template.main_category_id) ?? null
        : null,
      sub_category_id: template.sub_category_id,
      sub_category_name: template.sub_category_id
        ? categoryNameById.get(template.sub_category_id) ?? null
        : null,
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
      selected_proposed_image_url: selectedProposedImage,
      selected_options: finalSelectedOptionsWithLinkedProducts,
      selected_options_price: sourceSelectedOptionsPrice,
      source_price_reference: sourcePriceReference,
      ...(announcedChange && announcedNotice ? { announced_price_change: announcedSnapshot(announcedNotice, announcedChange) } : {}),
      ...(deskingSourceData ? { desking: deskingSourceData } : {}),
      ...(selectedVariantPricingRow ? { variant_pricing: selectedVariantPricingRow } : {}),
      ...(nativeSystemOption ? { system_pricing: systemPricingSnapshot(nativeSystemOption.group.id, nativeSystemOption.row, systemQuantity) } : {}),
      ...(requiredComponentOverrides.length ? { required_component_overrides: requiredComponentOverrides } : {}),
      ...(selectedCategoryPricingRow
        ? {
            category_pricing: {
              selected_row: selectedCategoryPricingRow,
              selected_category: selectedCategory,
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
              selected_category: selectedCategory,
              composition_summary: modularCompositionSummary,
              items: modularSnapshots,
            },
          }
        : {}),
      ...(selectedAccessoryPricing.length
        ? {
            add_ons: {
              groups: Array.from(
                selectedAccessoryPricing.reduce((groups, item) => {
                  const currentItems = groups.get(item.group_name) ?? [];
                  groups.set(item.group_name, [...currentItems, item]);
                  return groups;
                }, new Map<string, typeof selectedAccessoryPricing>()),
              ).map(([group_name, items]) => ({ group_name, items })),
              matching_currency_total: matchingAccessoryTotal,
              mixed_currency_warning: selectedAccessoryPricing.some(
                (item) => item.currency !== rowCurrency,
              ),
            },
          }
        : {}),
      ...(selectedLinkedProducts.length
        ? {
            linked_products: {
              items: selectedLinkedProducts,
              matching_currency_total: matchingLinkedProductsTotal,
              mixed_currency_warning: selectedLinkedProducts.some(
                (item) =>
                  item.add_to_parent_price &&
                  (
                    item.currency !== rowCurrency ||
                    item.accessories.some((accessory) => accessory.currency !== rowCurrency)
                  ),
              ),
            },
          }
        : {}),
      ...(currencyConversionData ? { currency_conversion: currencyConversionData } : {}),
      pricing_adjustment: pricingAdjustmentData,
    },
    item_code_snapshot: template.item_code ?? template.template_code,
    item_name_snapshot: template.template_name,
    brand_name_snapshot: optionalTextValue(formData, "quotation_brand_override") ?? brand?.name ?? null,
    category_name_snapshot: categoryName || null,
    specified_image_url_snapshot: null,
    proposed_image_url_snapshot: proposedImagePath,
    specification_snapshot: specificationSnapshot,
    finish_selections_snapshot: submittedFinishSelections,
    selected_options_snapshot: finalSelectedOptionsWithLinkedProducts,
    model_snapshot: derivedDesking
      ? `Cluster of ${derivedDesking.totalSeats}`
      : modularInUse
        ? (selectedModularItems.length ? `${selectedModularItems.length} modular items` : null)
      : selectedCategoryPricingRow?.variant_name ||
        selectedVariantPricingRow?.variant_name ||
        selectedClusterOptions.join(", ") ||
        null,
    finish_snapshot: finishSnapshotValue(
      submittedFinishSelections,
      selectedCategoryPricingRow
        ? selectedCategory
        : derivedDesking?.finishOptions.join(", ") || selectedFinishOptions.join(", ") || null,
    ),
    size_snapshot: optionalTextValue(formData, "quotation_dimension_override") ?? dimensionSnapshot,
    origin_snapshot: optionalTextValue(formData, "quotation_origin_override") ?? originSnapshot,
    supplier_name_snapshot: supplierNameSnapshot,
    allow_material_continuation_page: boolValue(formData, "allow_material_continuation_page"),
    qty: 1,
    unit_label: template.unit_label || "Pc",
    unit_price: unitPrice,
    discount_type: discountType,
    discount_value: discountValue,
    net_price: netPrice,
    net_total: linePricing.netTotal,
    currency: rowOutputCurrency,
    sort_order: (lastItem?.sort_order ?? 0) + 10,
    is_optional: false,
    parent_item_id: null,
    include_in_total: true,
    internal_cost: 0,
    margin_type: "amount",
    margin_value: 0,
    is_rate_only: false,
    line_style: "normal",
    cell_layout: selectedImageSettings
      ? { images: { proposed_image_url_snapshot: selectedImageSettings } }
      : {},
    is_active: true,
    created_by: user.id,
  };

  await prepareSharedSnapshotImages(supabase, [payload]);
  const { data: createdItem, error } = await supabase
    .from("quotation_items")
    .insert(payload)
    .select("id,item_name_snapshot")
    .single<{ id: string; item_name_snapshot: string | null }>();

  if (error || !createdItem) {
    console.error("PRODUCT TEMPLATE ADD ITEM ERROR", error?.message);
    redirectWithMessage(redirectPath, "Product could not be added to quotation.");
  }

  await createAuditLog(supabase, {
    entityType: "quotation_item",
    entityId: createdItem.id,
    parentEntityType: "quotation",
    parentEntityId: quotationId,
    action: "quotation_item_added",
    title: "Item added",
    description: quotationItemAuditLabel(createdItem.item_name_snapshot),
    metadata: {
      itemName: createdItem.item_name_snapshot,
      sourceTemplateId: template.id,
    },
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(quotationId);
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(redirectPath);
  redirectWithMessage(redirectPath, "Product added to quotation.");
}

export async function updateQuotationItem(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "item");
  const id = textValue(formData, "id");
  const updatePricingRule = await quotationPricingRule(await createSupabaseClient(), textValue(formData, "quotation_id"));
  const payload = itemPayload(formData, undefined, updatePricingRule);
  const redirectPath = returnPath(formData, `/quotations/${payload.quotation_id}/builder#item-${id}`);

  if (!id || !payload.quotation_id) {
    redirectWithMessage("/quotations", "Line item id and quotation are required.");
  }

  if (
    !itemTypes.has(payload.item_type) ||
    !discountTypes.has(payload.discount_type) ||
    !discountTypes.has(payload.margin_type) ||
    !lineStyles.has(payload.line_style)
  ) {
    redirectWithMessage(redirectPath, "Select valid item settings.");
  }

  const supabase = await createSupabaseClient();
  const { data: currentItem, error: readError } = await supabase
    .from("quotation_items")
    .select("id,quotation_id,source_template_id,source_component_data,item_name_snapshot,unit_price,currency,discount_value,net_price,net_total")
    .eq("id", id)
    .eq("quotation_id", payload.quotation_id)
    .single<QuotationItemPriceState>();

  if (readError || !currentItem) {
    console.error("QUOTATION ITEM UPDATE READ ERROR", readError?.message);
    redirectWithMessage(redirectPath, "Line item could not be loaded.");
  }

  if (!currentItem.source_template_id) {
    payload.currency = "AED";
  }

  const nextPriceValues = {
    currency: payload.currency,
    discount_value: payload.discount_value,
    net_price: payload.net_price,
    net_total: payload.net_total,
    unit_price: payload.unit_price,
  };
  await prepareSharedSnapshotImages(supabase, [payload]);
  const { error } = await supabase.from("quotation_items").update(payload).eq("id", id);

  if (error) {
    console.error("QUOTATION ITEM UPDATE ERROR", error.message);
    redirectWithMessage(redirectPath, "Line item could not be updated.");
  }

  await insertQuotationItemPriceHistory({
    pricingRule: updatePricingRule,
    changeType: "manual",
    changedBy: user.id,
    actorName: displayName,
    current: currentItem,
    newValues: nextPriceValues,
    note: "Updated row price manually.",
    supabase,
  });
  await createAuditLog(supabase, {
    entityType: "quotation_item",
    entityId: id,
    parentEntityType: "quotation",
    parentEntityId: payload.quotation_id,
    action: "quotation_item_updated",
    title: "Quotation row updated",
    description: quotationItemAuditLabel(payload.item_name_snapshot),
    metadata: { itemName: payload.item_name_snapshot },
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(payload.quotation_id);
  revalidatePath(`/quotations/${payload.quotation_id}`);
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessage(redirectPath, "Line item updated.");
}

export async function applyManualCurrencyConversion(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "item");
  const quotationId = textValue(formData, "quotation_id");
  const quotationItemId = textValue(formData, "quotation_item_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder#item-${quotationItemId}`);

  if (!quotationId || !quotationItemId) {
    redirectWithMessage("/quotations", "Quotation row is required.");
  }

  const sourceCurrency = normalizeCurrency(textValue(formData, "source_currency") || defaultCurrency);
  const sourcePrice = Math.max(numberValue(formData, "source_price", 0), 0);
  const requestedRate = Math.max(numberValue(formData, "conversion_rate", 0), 0);
  const conversionRate = sourceCurrency === "AED" ? 1 : requestedRate;

  if (!manualConversionCurrencies.has(sourceCurrency)) {
    redirectWithMessage(redirectPath, "Select a valid source currency.");
  }

  if (sourcePrice <= 0) {
    redirectWithMessage(redirectPath, "Enter a valid source price.");
  }

  if (sourceCurrency !== "AED" && conversionRate <= 0) {
    redirectWithMessage(redirectPath, "Enter a valid conversion rate to AED.");
  }

  const supabase = await createSupabaseClient();
  const { data: currentItem, error: readError } = await supabase
    .from("quotation_items")
    .select("id,quotation_id,item_type,source_template_id,source_component_data,item_name_snapshot,qty,unit_price,currency,discount_type,discount_value,net_price,net_total,is_active")
    .eq("id", quotationItemId)
    .eq("quotation_id", quotationId)
    .single<{
      id: string;
      quotation_id: string;
      item_type: string;
      source_template_id: string | null;
      source_component_data: unknown;
      item_name_snapshot: string | null;
      qty: number;
      unit_price: number;
      currency: string;
      discount_type: string;
      discount_value: number;
      net_price: number;
      net_total: number;
      is_active: boolean;
    }>();

  if (readError || !currentItem || !currentItem.is_active) {
    console.error("MANUAL CURRENCY CONVERSION READ ERROR", readError?.message);
    redirectWithMessage(redirectPath, "Quotation row could not be loaded.");
  }

  if (currentItem.source_template_id || !["product", "custom"].includes(currentItem.item_type)) {
    redirectWithMessage(redirectPath, "Manual currency conversion is available for manual quotation rows only.");
  }

  const conversionPricingRule = await quotationPricingRule(supabase, quotationId);
  const convertedUnitPrice = ruleConvertedPrice(conversionPricingRule, sourcePrice * conversionRate);
  const linePricing = roundedLinePricing(
    convertedUnitPrice,
    currentItem.discount_type,
    currentItem.discount_value,
    currentItem.qty,
    conversionPricingRule,
  );
  const nextSourceComponentData = manualConversionSourceComponentData({
    pricingRule: conversionPricingRule,
    convertedPrice: linePricing.unitPrice,
    conversionRate,
    currentSourceData: currentItem.source_component_data,
    sourceCurrency,
    sourcePrice,
  });
  const nextPriceValues = {
    currency: "AED",
    discount_value: linePricing.discountValue,
    net_price: linePricing.netPrice,
    net_total: linePricing.netTotal,
    unit_price: linePricing.unitPrice,
  };

  const { error: updateError } = await supabase
    .from("quotation_items")
    .update({
      currency: "AED",
      discount_value: linePricing.discountValue,
      net_price: linePricing.netPrice,
      net_total: linePricing.netTotal,
      source_component_data: nextSourceComponentData,
      unit_price: linePricing.unitPrice,
    })
    .eq("id", quotationItemId);

  if (updateError) {
    console.error("MANUAL CURRENCY CONVERSION UPDATE ERROR", updateError.message);
    redirectWithMessage(redirectPath, "Manual currency conversion could not be applied.");
  }

  await insertQuotationItemPriceHistory({
    pricingRule: conversionPricingRule,
    changeType: "other",
    changedBy: user.id,
    actorName: displayName,
    current: currentItem,
    newValues: nextPriceValues,
    note: `Converted manual source price ${sourceCurrency} ${preciseDecimalValue(sourcePrice, 2)} to AED using rate ${preciseDecimalValue(conversionRate, 4)}.`,
    supabase,
  });

  await recalculateQuotationTotals(quotationId);
  await createAuditLog(supabase, {
    entityType: "quotation_item",
    entityId: quotationItemId,
    parentEntityType: "quotation",
    parentEntityId: quotationId,
    action: "manual_currency_converted",
    title: "Manual row currency converted",
    description: `${quotationItemAuditLabel(currentItem.item_name_snapshot)} - ${sourceCurrency} ${ruleExactAmount(conversionPricingRule, sourcePrice)} -> AED ${linePricing.unitPrice}`,
    metadata: {
      manual_conversion_rate: preciseDecimalValue(conversionRate, 4),
      manual_converted_currency: "AED",
      manual_converted_price: linePricing.unitPrice,
      manual_source_currency: sourceCurrency,
      manual_source_price: preciseDecimalValue(sourcePrice, 2),
    },
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessage(redirectPath, "Manual currency conversion applied.");
}

export async function updateQuotationItemInline(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "item");
  const id = textValue(formData, "id");
  const quotationId = textValue(formData, "quotation_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder#item-${id}`);

  if (!id || !quotationId) {
    redirectWithMessage("/quotations", "Line item id and quotation are required.");
  }

  const supabase = await createSupabaseClient();
  const { data: currentItem, error: readError } = await supabase
    .from("quotation_items")
    .select("id,quotation_id,source_template_id,source_component_data,item_name_snapshot,qty,unit_price,currency,discount_type,discount_value,net_price,net_total,cell_layout")
    .eq("id", id)
    .single<{
      id: string;
      quotation_id: string;
      source_template_id: string | null;
      source_component_data: unknown;
      item_name_snapshot: string | null;
      qty: number;
      unit_price: number;
      currency: string;
      discount_type: string;
      discount_value: number;
      net_price: number;
      net_total: number;
      cell_layout: CellLayoutPayload | null;
    }>();

  if (readError || !currentItem) {
    console.error("QUOTATION ITEM INLINE READ ERROR", readError?.message);
    redirectWithMessage(redirectPath, "Line item could not be loaded.");
  }

  const payload: Record<string, string | number | CellLayoutPayload | null> = {};
  const textFields = [
    "manual_serial",
    "item_code_snapshot",
    "item_name_snapshot",
    "specified_image_url_snapshot",
    "proposed_image_url_snapshot",
    "specification_snapshot",
    "room_name_snapshot",
    "model_snapshot",
    "finish_snapshot",
    "size_snapshot",
    "origin_snapshot",
    "warranty_snapshot",
    "supplier_name_snapshot",
    "unit_label",
  ];

  for (const field of textFields) {
    if (formData.has(field)) {
      payload[field] = optionalTextValue(formData, field);
    }
  }

  const qty = formData.has("qty")
    ? numberValue(formData, "qty", currentItem.qty)
    : currentItem.qty;
  const rawUnitPrice = formData.has("unit_price")
    ? numberValue(formData, "unit_price", currentItem.unit_price)
    : currentItem.unit_price;
  const rawDiscountValue = formData.has("discount_value")
    ? numberValue(formData, "discount_value", currentItem.discount_value)
    : currentItem.discount_value;
  const inlinePricingRule = await quotationPricingRule(supabase, currentItem.quotation_id);
  const linePricing = roundedLinePricing(rawUnitPrice, currentItem.discount_type, rawDiscountValue, qty, inlinePricingRule);

  if (formData.has("qty")) payload.qty = qty;
  if (formData.has("unit_price")) payload.unit_price = linePricing.unitPrice;
  if (formData.has("discount_value")) payload.discount_value = linePricing.discountValue;
  if (formData.has("row_height")) {
    payload.row_height = optionalIntegerInRange(formData, "row_height", 40, 600);
  }
  if (formData.has("merge_mode") || formData.has("cell_style_key")) {
    payload.cell_layout = cellLayoutValue(formData, currentItem.cell_layout);
  }
  payload.net_price = linePricing.netPrice;
  payload.net_total = linePricing.netTotal;

  const nextPriceValues = {
    currency: currentItem.currency,
    discount_value: linePricing.discountValue,
    net_price: linePricing.netPrice,
    net_total: linePricing.netTotal,
    unit_price: linePricing.unitPrice,
  };

  await prepareSharedSnapshotImages(supabase, [payload]);
  const { error } = await supabase.from("quotation_items").update(payload).eq("id", id);

  if (error) {
    console.error("QUOTATION ITEM INLINE UPDATE ERROR", error.message);
    redirectWithMessage(redirectPath, "Line item could not be updated.");
  }

  await insertQuotationItemPriceHistory({
    pricingRule: inlinePricingRule,
    changeType: "manual",
    changedBy: user.id,
    actorName: displayName,
    current: currentItem,
    newValues: nextPriceValues,
    note: "Updated row price manually.",
    supabase,
  });

  const updatedItemName = typeof payload.item_name_snapshot === "string"
    ? payload.item_name_snapshot
    : currentItem.item_name_snapshot;
  await createAuditLog(supabase, {
    entityType: "quotation_item",
    entityId: id,
    parentEntityType: "quotation",
    parentEntityId: quotationId,
    action: "quotation_item_updated",
    title: "Quotation row updated",
    description: quotationItemAuditLabel(updatedItemName),
    metadata: { itemName: updatedItemName },
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(quotationId);
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessage(redirectPath, "Row saved.");
}

export async function useCurrentSourcePriceForQuotationItem(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "item");
  const id = textValue(formData, "quotation_item_id");
  const quotationId = textValue(formData, "quotation_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder#item-${id}`);

  if (!id || !quotationId) {
    redirectWithMessage("/quotations", "Line item and quotation are required.");
  }

  const supabase = await createSupabaseClient();
  const { data: quotation, error: quotationError } = await supabase
    .from("quotations")
    .select("id,is_active")
    .eq("id", quotationId)
    .maybeSingle<{ id: string; is_active: boolean }>();

  if (quotationError || !quotation || !quotation.is_active) {
    console.error("USE SOURCE PRICE QUOTATION READ ERROR", quotationError?.message);
    redirectWithMessage(redirectPath, "Quotation could not be loaded.");
  }

  const { data: item, error: itemError } = await supabase
    .from("quotation_items")
    .select("id,quotation_id,source_template_id,source_component_data,item_name_snapshot,qty,unit_price,currency,discount_type,discount_value,net_price,net_total,is_active")
    .eq("id", id)
    .eq("quotation_id", quotationId)
    .maybeSingle<{
      id: string;
      quotation_id: string;
      source_template_id: string | null;
      source_component_data: unknown;
      item_name_snapshot: string | null;
      qty: number;
      unit_price: number;
      currency: string;
      discount_type: string;
      discount_value: number;
      net_price: number;
      net_total: number;
      is_active: boolean;
    }>();

  if (itemError || !item || !item.is_active) {
    console.error("USE SOURCE PRICE ITEM READ ERROR", itemError?.message);
    redirectWithMessage(redirectPath, "Line item could not be loaded.");
  }

  if (!item.source_template_id) {
    redirectWithMessage(redirectPath, "Line item has no linked source template.");
  }

  const { data: template, error: templateError } = await supabase
    .from("product_templates")
    .select("id,desking_size_pricing,variant_pricing,category_pricing,accessory_pricing,default_unit_price,currency")
    .eq("id", item.source_template_id)
    .maybeSingle<SourcePriceTemplate>();

  if (templateError || !template) {
    console.error("USE SOURCE PRICE TEMPLATE READ ERROR", templateError?.message);
    redirectWithMessage(redirectPath, "Current source template price could not be loaded.");
  }

  const { data: components, error: componentsError } = await supabase
    .from("product_components")
    .select("id,template_id,option_type,component_group,component_code,component_name,description,qty,unit_label,unit_price,currency,calculation_data")
    .eq("template_id", template.id)
    .eq("is_active", true)
    .returns<ProductComponentSnapshotSource[]>();

  if (componentsError) {
    console.error("USE SOURCE PRICE COMPONENTS READ ERROR", componentsError.message);
    redirectWithMessage(redirectPath, "Current source component prices could not be loaded.");
  }

  const useSourcePricingRule = await quotationPricingRule(supabase, item.quotation_id);
  const currentSourcePrice = currentSourcePriceFromSnapshot({
    components: components ?? [],
    pricingRule: useSourcePricingRule,
    sourceData: item.source_component_data,
    template,
  });

  if (!currentSourcePrice) {
    redirectWithMessage(redirectPath, "Current source price could not be resolved safely.");
  }

  const linePricing = roundedLinePricing(
    currentSourcePrice.price,
    item.discount_type,
    item.discount_value,
    item.qty,
    useSourcePricingRule,
  );
  const updatedCurrency = normalizeCurrency(currentSourcePrice.currency || defaultCurrency);
  const nextPriceValues = {
    currency: updatedCurrency,
    discount_value: linePricing.discountValue,
    net_price: linePricing.netPrice,
    net_total: linePricing.netTotal,
    unit_price: linePricing.unitPrice,
  };
  const { error: updateError } = await supabase
    .from("quotation_items")
    .update({
      unit_price: linePricing.unitPrice,
      currency: updatedCurrency,
      discount_value: linePricing.discountValue,
      net_price: linePricing.netPrice,
      net_total: linePricing.netTotal,
    })
    .eq("id", item.id)
    .eq("quotation_id", quotationId);

  if (updateError) {
    console.error("USE SOURCE PRICE ITEM UPDATE ERROR", updateError.message);
    redirectWithMessage(redirectPath, "Line item source price could not be applied.");
  }

  await insertQuotationItemPriceHistory({
    pricingRule: useSourcePricingRule,
    changeType: "use_current_source_price",
    changedBy: user.id,
    actorName: displayName,
    current: item,
    newValues: nextPriceValues,
    note: "Updated row from current source price.",
    supabase,
  });

  await recalculateQuotationTotals(quotationId);
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessage(redirectPath, "Current source price applied to this row.");
}

export async function copyQuotationItem(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "destination");
  const id = textValue(formData, "id");
  const sourceQuotationId = textValue(formData, "quotation_id");
  const destinationQuotationId = textValue(formData, "destination_quotation_id");
  const destinationSectionId = optionalTextValue(formData, "destination_section_id");
  const copyPosition = textValue(formData, "copy_position");
  const redirectPath = returnPath(
    formData,
    `/quotations/${sourceQuotationId}/builder`,
  );

  if (!id || !sourceQuotationId || !destinationQuotationId) {
    redirectWithMessage(
      redirectPath || "/quotations",
      "Source row and destination quotation are required.",
    );
  }

  const supabase = await createSupabaseClient();
  const { data: sourceItem, error: sourceError } = await supabase
    .from("quotation_items")
    .select(itemCopySelect)
    .eq("id", id)
    .eq("quotation_id", sourceQuotationId)
    .eq("is_active", true)
    .single<QuotationItemCopySource>();

  if (sourceError || !sourceItem) {
    console.error("QUOTATION ITEM COPY READ ERROR", sourceError?.message);
    redirectWithMessage(redirectPath, "Source row could not be copied.");
  }

  const { data: destinationQuotation, error: quotationError } = await supabase
    .from("quotations")
    .select("id,quotation_no,title")
    .eq("id", destinationQuotationId)
    .eq("is_active", true)
    .single<{ id: string; quotation_no: string | null; title: string }>();

  if (quotationError || !destinationQuotation) {
    console.error("QUOTATION ITEM COPY QUOTATION ERROR", quotationError?.message);
    redirectWithMessage(redirectPath, "Destination quotation was not found.");
  }

  if (destinationSectionId) {
    const { data: section, error: sectionError } = await supabase
      .from("quotation_sections")
      .select("id")
      .eq("id", destinationSectionId)
      .eq("quotation_id", destinationQuotationId)
      .eq("is_active", true)
      .maybeSingle<{ id: string }>();

    if (sectionError || !section) {
      console.error("QUOTATION ITEM COPY SECTION ERROR", sectionError?.message);
      redirectWithMessage(
        redirectPath,
        "Destination section does not belong to the selected quotation.",
      );
    }
  }

  let itemsQuery = supabase
    .from("quotation_items")
    .select("id,sort_order,created_at")
    .eq("quotation_id", destinationQuotationId)
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  itemsQuery = destinationSectionId
    ? itemsQuery.eq("section_id", destinationSectionId)
    : itemsQuery.is("section_id", null);

  const { data: destinationItems, error: itemsError } = await itemsQuery.returns<
    Array<{ id: string; sort_order: number; created_at: string }>
  >();

  if (itemsError) {
    console.error("QUOTATION ITEM COPY SORT READ ERROR", itemsError.message);
    redirectWithMessage(redirectPath, "Destination section could not be loaded.");
  }

  let sortOrder = ((destinationItems ?? []).at(-1)?.sort_order ?? 0) + 10;
  const sameLocation =
    destinationQuotationId === sourceQuotationId &&
    (destinationSectionId ?? null) === sourceItem.section_id;

  if (sameLocation && copyPosition === "after_current") {
    const orderedItems = destinationItems ?? [];
    const sourceIndex = orderedItems.findIndex((item) => item.id === id);

    if (sourceIndex >= 0) {
      const afterItems = orderedItems.slice(sourceIndex + 1);

      for (const [index, item] of afterItems.entries()) {
        const { error } = await supabase
          .from("quotation_items")
          .update({ sort_order: (sourceIndex + index + 3) * 10 })
          .eq("id", item.id);

        if (error) {
          console.error("QUOTATION ITEM COPY REORDER ERROR", error.message);
          redirectWithMessage(redirectPath, "Destination rows could not be reordered.");
        }
      }

      sortOrder = (sourceIndex + 2) * 10;
    }
  }

  const {
    id: _sourceItemId,
    quotation_id: _sourceItemQuotationId,
    section_id: _sourceItemSectionId,
    manual_serial: _manualSerial,
    sort_order: _sourceSortOrder,
    ...copyPayload
  } = sourceItem;
  void _sourceItemId;
  void _sourceItemQuotationId;
  void _sourceItemSectionId;
  void _manualSerial;
  void _sourceSortOrder;

  await prepareSharedSnapshotImages(supabase, [copyPayload]);
  const { data: createdItem, error: insertError } = await supabase
    .from("quotation_items")
    .insert({
      ...copyPayload,
      quotation_id: destinationQuotationId,
      section_id: destinationSectionId,
      manual_serial: null,
      sort_order: sortOrder,
      is_active: true,
      created_by: user.id,
    })
    .select("id,item_name_snapshot")
    .single<{ id: string; item_name_snapshot: string | null }>();

  if (insertError || !createdItem) {
    console.error("QUOTATION ITEM COPY INSERT ERROR", insertError?.message);
    redirectWithMessage(redirectPath, "Row could not be copied.");
  }

  await createAuditLog(supabase, {
    entityType: "quotation_item",
    entityId: createdItem.id,
    parentEntityType: "quotation",
    parentEntityId: destinationQuotationId,
    action: "quotation_item_added",
    title: "Item added",
    description: quotationItemAuditLabel(createdItem.item_name_snapshot),
    metadata: { itemName: createdItem.item_name_snapshot, source: "copy" },
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(destinationQuotationId);
  revalidatePath(`/quotations/${destinationQuotationId}`);
  revalidatePath(`/quotations/${destinationQuotationId}/builder`);
  revalidatePath(`/quotations/${sourceQuotationId}`);
  revalidatePath(redirectPath);

  const destinationLabel =
    destinationQuotation.quotation_no || destinationQuotation.title || "destination quotation";
  redirectWithMessage(redirectPath, `Row copied to quotation ${destinationLabel}.`);
}

function copiedItemPayload(
  item: Omit<
    QuotationItemCopySource,
    "id" | "quotation_id" | "section_id" | "manual_serial" | "sort_order"
  >,
  userId: string,
  quotationId: string,
  sectionId: string | null,
  sortOrder: number,
) {
  return {
    ...item,
    quotation_id: quotationId,
    section_id: sectionId,
    manual_serial: null,
    sort_order: sortOrder,
    is_active: true,
    created_by: userId,
  };
}

async function sectionBelongsToQuotation(
  sectionId: string,
  quotationId: string,
) {
  const supabase = await createSupabaseClient();
  const { data, error } = await supabase
    .from("quotation_sections")
    .select("id")
    .eq("id", sectionId)
    .eq("quotation_id", quotationId)
    .eq("is_active", true)
    .maybeSingle<{ id: string }>();

  if (error) {
    console.error("QUOTATION SECTION VERIFY ERROR", error.message);
    return false;
  }

  return Boolean(data);
}

async function nextSortOrder(quotationId: string, sectionId: string | null) {
  const supabase = await createSupabaseClient();
  let query = supabase
    .from("quotation_items")
    .select("sort_order")
    .eq("quotation_id", quotationId)
    .eq("is_active", true)
    .order("sort_order", { ascending: false })
    .limit(1);

  query = sectionId ? query.eq("section_id", sectionId) : query.is("section_id", null);

  const { data, error } = await query.returns<Array<{ sort_order: number }>>();

  if (error) {
    console.error("QUOTATION ITEM SORT READ ERROR", error.message);
    return 10;
  }

  return ((data ?? [])[0]?.sort_order ?? 0) + 10;
}

export async function duplicateQuotationItemBelow(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "item");
  const id = textValue(formData, "id");
  const quotationId = textValue(formData, "quotation_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder#item-${id}`);

  if (!id || !quotationId) {
    redirectWithMessage(redirectPath || "/quotations", "Line item id and quotation are required.");
  }

  const supabase = await createSupabaseClient();
  const { data: sourceItem, error: sourceError } = await supabase
    .from("quotation_items")
    .select(itemCopySelect)
    .eq("id", id)
    .eq("quotation_id", quotationId)
    .eq("is_active", true)
    .single<QuotationItemCopySource>();

  if (sourceError || !sourceItem) {
    console.error("QUOTATION ITEM DUPLICATE READ ERROR", sourceError?.message);
    redirectWithMessage(redirectPath, "Source row could not be duplicated.");
  }

  let query = supabase
    .from("quotation_items")
    .select("id,sort_order,created_at")
    .eq("quotation_id", quotationId)
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  query = sourceItem.section_id
    ? query.eq("section_id", sourceItem.section_id)
    : query.is("section_id", null);

  const { data: orderedItems, error: itemsError } = await query.returns<
    Array<{ id: string; sort_order: number; created_at: string }>
  >();

  if (itemsError) {
    console.error("QUOTATION ITEM DUPLICATE SORT READ ERROR", itemsError.message);
    redirectWithMessage(redirectPath, "Rows could not be reordered.");
  }

  const sourceIndex = (orderedItems ?? []).findIndex((item) => item.id === id);
  const afterItems = sourceIndex >= 0 ? (orderedItems ?? []).slice(sourceIndex + 1) : [];

  for (const [index, item] of afterItems.entries()) {
    const { error } = await supabase
      .from("quotation_items")
      .update({ sort_order: (sourceIndex + index + 3) * 10 })
      .eq("id", item.id);

    if (error) {
      console.error("QUOTATION ITEM DUPLICATE REORDER ERROR", error.message);
      redirectWithMessage(redirectPath, "Rows could not be reordered.");
    }
  }

  const {
    id: _id,
    quotation_id: _quotationId,
    section_id: _sectionId,
    manual_serial: _manualSerial,
    sort_order: _sortOrder,
    ...copySource
  } = sourceItem;
  void _id;
  void _quotationId;
  void _sectionId;
  void _manualSerial;
  void _sortOrder;

  await prepareSharedSnapshotImages(supabase, [copySource]);
  const sortOrder = sourceIndex >= 0
    ? (sourceIndex + 2) * 10
    : await nextSortOrder(quotationId, sourceItem.section_id);
  const { data: createdItem, error: insertError } = await supabase
    .from("quotation_items")
    .insert(
      copiedItemPayload(
        copySource,
        user.id,
        quotationId,
        sourceItem.section_id,
        sortOrder,
      ),
    )
    .select("id,item_name_snapshot")
    .single<{ id: string; item_name_snapshot: string | null }>();

  if (insertError || !createdItem) {
    console.error("QUOTATION ITEM DUPLICATE INSERT ERROR", insertError?.message);
    redirectWithMessage(redirectPath, "Row could not be duplicated.");
  }

  await createAuditLog(supabase, {
    entityType: "quotation_item",
    entityId: createdItem.id,
    parentEntityType: "quotation",
    parentEntityId: quotationId,
    action: "quotation_item_added",
    title: "Item added",
    description: quotationItemAuditLabel(createdItem.item_name_snapshot),
    metadata: { itemName: createdItem.item_name_snapshot, source: "duplicate" },
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(quotationId);
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessage(redirectPath, "Row duplicated.");
}

function objectValue(value: unknown) {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function stringOrNull(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberOr(value: unknown, fallback: number) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function booleanOr(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

function sanitizeCopiedRowSnapshot(value: unknown, pricingRule: PricingRule) {
  const source = objectValue(value);
  const qty = numberOr(source.qty, 1);
  const unitPrice = numberOr(source.unit_price, 0);
  const discountType = discountTypes.has(String(source.discount_type))
    ? String(source.discount_type)
    : "amount";
  const discountValue = numberOr(source.discount_value, 0);
  const linePricing = roundedLinePricing(unitPrice, discountType, discountValue, qty, pricingRule);

  return {
    item_type: itemTypes.has(String(source.item_type)) ? String(source.item_type) : "custom",
    source_template_id: stringOrNull(source.source_template_id),
    source_component_data: source.source_component_data ?? null,
    item_code_snapshot: stringOrNull(source.item_code_snapshot),
    item_name_snapshot: stringOrNull(source.item_name_snapshot),
    brand_name_snapshot: stringOrNull(source.brand_name_snapshot),
    category_name_snapshot: stringOrNull(source.category_name_snapshot),
    specified_image_url_snapshot: stringOrNull(source.specified_image_url_snapshot),
    proposed_image_url_snapshot: stringOrNull(source.proposed_image_url_snapshot),
    specification_snapshot: stringOrNull(source.specification_snapshot),
    finish_selections_snapshot: Array.isArray(source.finish_selections_snapshot)
      ? source.finish_selections_snapshot
      : [],
    selected_options_snapshot: source.selected_options_snapshot ?? null,
    internal_components_snapshot: source.internal_components_snapshot ?? null,
    room_name_snapshot: stringOrNull(source.room_name_snapshot),
    model_snapshot: stringOrNull(source.model_snapshot),
    finish_snapshot: stringOrNull(source.finish_snapshot),
    size_snapshot: stringOrNull(source.size_snapshot),
    origin_snapshot: stringOrNull(source.origin_snapshot),
    warranty_snapshot: stringOrNull(source.warranty_snapshot),
    supplier_name_snapshot: stringOrNull(source.supplier_name_snapshot),
    supplier_notes_snapshot: stringOrNull(source.supplier_notes_snapshot),
    allow_material_continuation_page: booleanOr(source.allow_material_continuation_page, false),
    qty,
    unit_label: stringOrNull(source.unit_label) ?? "Pc",
    unit_price: linePricing.unitPrice,
    discount_type: discountType,
    discount_value: linePricing.discountValue,
    net_price: linePricing.netPrice,
    net_total: linePricing.netTotal,
    currency: normalizeCurrency(String(source.currency || defaultCurrency)),
    is_optional: booleanOr(source.is_optional, false),
    parent_item_id: null,
    include_in_total: booleanOr(source.include_in_total, !booleanOr(source.is_optional, false)),
    internal_cost: numberOr(source.internal_cost, 0),
    margin_type: discountTypes.has(String(source.margin_type)) ? String(source.margin_type) : "amount",
    margin_value: numberOr(source.margin_value, 0),
    is_rate_only: booleanOr(source.is_rate_only, false),
    line_style: lineStyles.has(String(source.line_style)) ? String(source.line_style) : "normal",
    row_height: Number.isFinite(Number(source.row_height))
      ? Math.min(Math.max(Number(source.row_height), 40), 600)
      : null,
    cell_layout: objectValue(source.cell_layout),
    notes: stringOrNull(source.notes),
  };
}

export async function pasteCopiedQuotationItem(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "quotation");
  const quotationId = textValue(formData, "quotation_id");
  const sectionId = textValue(formData, "section_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder`);
  const rawSnapshot = textValue(formData, "row_snapshot");

  if (!quotationId || !sectionId || !rawSnapshot) {
    redirectWithMessage(redirectPath || "/quotations", "Copied row and destination section are required.");
  }

  if (!(await sectionBelongsToQuotation(sectionId, quotationId))) {
    redirectWithMessage(redirectPath, "Destination section was not found.");
  }

  let parsedSnapshot: unknown;
  try {
    parsedSnapshot = JSON.parse(rawSnapshot);
  } catch {
    redirectWithMessage(redirectPath, "Copied row data is invalid.");
  }

  const supabase = await createSupabaseClient();
  const payload = sanitizeCopiedRowSnapshot(parsedSnapshot, await quotationPricingRule(supabase, quotationId));
  await prepareSharedSnapshotImages(supabase, [payload]);
  const { data: createdItem, error } = await supabase
    .from("quotation_items")
    .insert({
      ...payload,
      quotation_id: quotationId,
      section_id: sectionId,
      manual_serial: null,
      sort_order: await nextSortOrder(quotationId, sectionId),
      is_active: true,
      created_by: user.id,
    })
    .select("id,item_name_snapshot")
    .single<{ id: string; item_name_snapshot: string | null }>();

  if (error || !createdItem) {
    console.error("QUOTATION ITEM PASTE ERROR", error?.message);
    redirectWithMessage(redirectPath, "Copied row could not be pasted.");
  }

  await createAuditLog(supabase, {
    entityType: "quotation_item",
    entityId: createdItem.id,
    parentEntityType: "quotation",
    parentEntityId: quotationId,
    action: "quotation_item_added",
    title: "Item added",
    description: quotationItemAuditLabel(createdItem.item_name_snapshot),
    metadata: { itemName: createdItem.item_name_snapshot, source: "paste" },
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(quotationId);
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(redirectPath);
  redirectWithMessage(redirectPath, "Copied row pasted.");
}

export async function autosaveQuotationItemInline(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  const lockFailure = await quotationFormLockReason(formData, "item");
  if (lockFailure) return { ok: false as const, message: lockFailure };
  const id = textValue(formData, "id");
  const quotationId = textValue(formData, "quotation_id");

  if (!id || !quotationId) {
    return { ok: false, message: "Line item id and quotation are required." };
  }

  const supabase = await createSupabaseClient();
  const { data: currentItem, error: readError } = await supabase
    .from("quotation_items")
    .select("id,quotation_id,source_template_id,source_component_data,item_name_snapshot,qty,unit_price,currency,discount_type,discount_value,net_price,net_total,cell_layout")
    .eq("id", id)
    .eq("quotation_id", quotationId)
    .single<{
      id: string;
      quotation_id: string;
      source_template_id: string | null;
      source_component_data: unknown;
      item_name_snapshot: string | null;
      qty: number;
      unit_price: number;
      currency: string;
      discount_type: string;
      discount_value: number;
      net_price: number;
      net_total: number;
      cell_layout: CellLayoutPayload | null;
    }>();

  if (readError || !currentItem) {
    console.error("QUOTATION ITEM AUTOSAVE READ ERROR", readError?.message);
    return { ok: false, message: "Line item could not be loaded." };
  }

  const payload: Record<string, string | number | CellLayoutPayload | null> = {};
  const textFields = [
    "manual_serial",
    "item_code_snapshot",
    "item_name_snapshot",
    "specified_image_url_snapshot",
    "proposed_image_url_snapshot",
    "specification_snapshot",
    "room_name_snapshot",
    "model_snapshot",
    "finish_snapshot",
    "size_snapshot",
    "origin_snapshot",
    "warranty_snapshot",
    "supplier_name_snapshot",
    "unit_label",
  ];

  for (const field of textFields) {
    if (formData.has(field)) {
      payload[field] = optionalTextValue(formData, field);
    }
  }

  const discountType = formData.has("discount_type")
    ? allowedText(formData, "discount_type", discountTypes, currentItem.discount_type)
    : currentItem.discount_type;
  const qty = formData.has("qty")
    ? numberValue(formData, "qty", currentItem.qty)
    : currentItem.qty;
  const rawUnitPrice = formData.has("unit_price")
    ? numberValue(formData, "unit_price", currentItem.unit_price)
    : currentItem.unit_price;
  const rawDiscountValue = formData.has("discount_value")
    ? numberValue(formData, "discount_value", currentItem.discount_value)
    : currentItem.discount_value;
  const autosavePricingRule = await quotationPricingRule(supabase, currentItem.quotation_id);
  const linePricing = roundedLinePricing(rawUnitPrice, discountType, rawDiscountValue, qty, autosavePricingRule);

  if (formData.has("discount_type")) payload.discount_type = discountType;
  if (formData.has("line_style")) {
    payload.line_style = allowedText(formData, "line_style", lineStyles, "normal");
  }
  if (formData.has("qty")) payload.qty = qty;
  if (formData.has("unit_price")) payload.unit_price = linePricing.unitPrice;
  if (formData.has("discount_value")) payload.discount_value = linePricing.discountValue;
  if (formData.has("row_height")) {
    payload.row_height = optionalIntegerInRange(formData, "row_height", 40, 600);
  }
  if (formData.has("merge_mode") || formData.has("cell_style_key")) {
    payload.cell_layout = cellLayoutValue(formData, currentItem.cell_layout);
  }
  payload.net_price = linePricing.netPrice;
  payload.net_total = linePricing.netTotal;

  const nextPriceValues = {
    currency: currentItem.currency,
    discount_value: linePricing.discountValue,
    net_price: linePricing.netPrice,
    net_total: linePricing.netTotal,
    unit_price: linePricing.unitPrice,
  };

  await prepareSharedSnapshotImages(supabase, [payload]);
  const { error } = await supabase
    .from("quotation_items")
    .update(payload)
    .eq("id", id)
    .eq("quotation_id", quotationId);

  if (error) {
    console.error("QUOTATION ITEM AUTOSAVE ERROR", error.message);
    return { ok: false, message: "Save failed." };
  }

  await insertQuotationItemPriceHistory({
    pricingRule: autosavePricingRule,
    changeType: "manual",
    changedBy: user.id,
    actorName: displayName,
    current: currentItem,
    newValues: nextPriceValues,
    note: "Updated row price manually.",
    supabase,
  });

  await recalculateQuotationTotals(quotationId);
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(`/quotations/${quotationId}/builder`);
  return {
    ok: true,
    row: {
      discount_value: linePricing.discountValue,
      net_price: linePricing.netPrice,
      net_total: linePricing.netTotal,
      qty,
      unit_price: linePricing.unitPrice,
    },
  };
}

async function moveQuotationItem(formData: FormData, direction: "up" | "down") {
  await requireRecordsManager();
  await requireEditableQuotationForm(formData, "item");
  const id = textValue(formData, "id");
  const quotationId = textValue(formData, "quotation_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder#item-${id}`);

  if (!id || !quotationId) {
    redirectWithMessage("/quotations", "Line item id and quotation are required.");
  }

  const supabase = await createSupabaseClient();
  const { data: currentItem, error: readError } = await supabase
    .from("quotation_items")
    .select("id,quotation_id,section_id")
    .eq("id", id)
    .eq("quotation_id", quotationId)
    .single<{ id: string; quotation_id: string; section_id: string | null }>();

  if (readError || !currentItem) {
    console.error("QUOTATION ITEM MOVE READ ERROR", readError?.message);
    redirectWithMessage(redirectPath, "Line item could not be moved.");
  }

  let query = supabase
    .from("quotation_items")
    .select("id,sort_order,created_at")
    .eq("quotation_id", quotationId)
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  query = currentItem.section_id
    ? query.eq("section_id", currentItem.section_id)
    : query.is("section_id", null);

  const { data: items, error: itemsError } = await query.returns<
    Array<{ id: string; sort_order: number; created_at: string }>
  >();

  if (itemsError) {
    console.error("QUOTATION ITEM MOVE LIST ERROR", itemsError.message);
    redirectWithMessage(redirectPath, "Line item could not be moved.");
  }

  const orderedItems = items ?? [];
  const index = orderedItems.findIndex((item) => item.id === id);
  const targetIndex = direction === "up" ? index - 1 : index + 1;

  if (index < 0 || targetIndex < 0 || targetIndex >= orderedItems.length) {
    redirectWithMessage(redirectPath, "Row is already in that position.");
  }

  const reorderedItems = [...orderedItems];
  [reorderedItems[index], reorderedItems[targetIndex]] = [
    reorderedItems[targetIndex],
    reorderedItems[index],
  ];

  for (const [position, item] of reorderedItems.entries()) {
    const { error } = await supabase
      .from("quotation_items")
      .update({ sort_order: (position + 1) * 10 })
      .eq("id", item.id);

    if (error) {
      console.error("QUOTATION ITEM MOVE UPDATE ERROR", error.message);
      redirectWithMessage(redirectPath, "Line item could not be moved.");
    }
  }

  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessage(redirectPath, "Row moved.");
}

export async function moveQuotationItemUp(formData: FormData) {
  await moveQuotationItem(formData, "up");
}

export async function moveQuotationItemDown(formData: FormData) {
  await moveQuotationItem(formData, "down");
}

export async function deactivateQuotationItem(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "item");
  const id = textValue(formData, "id");
  const quotationId = textValue(formData, "quotation_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder`);
  const { pathname, queryString } = splitRelativePath(redirectPath);
  const redirectBasePath = queryString ? `${pathname}?${queryString}` : pathname;

  if (!id || !quotationId) {
    redirectWithMessage("/quotations", "Line item id and quotation are required.");
  }

  const supabase = await createSupabaseClient();
  const { data: currentItem, error: currentItemError } = await supabase
    .from("quotation_items")
    .select("id,item_name_snapshot,section_id")
    .eq("id", id)
    .eq("quotation_id", quotationId)
    .maybeSingle<{ id: string; item_name_snapshot: string | null; section_id: string | null }>();

  if (currentItemError || !currentItem) {
    console.error("QUOTATION ITEM DEACTIVATE READ ERROR", currentItemError?.message);
    redirectWithMessage(redirectPath, "Line item could not be deactivated.");
  }

  const { error } = await supabase
    .from("quotation_items")
    .update({ is_active: false })
    .eq("id", id);

  if (error) {
    console.error("QUOTATION ITEM DEACTIVATE ERROR", error.message);
    redirectWithMessage(redirectPath, "Line item could not be deactivated.");
  }

  await createAuditLog(supabase, {
    entityType: "quotation_item",
    entityId: currentItem.id,
    parentEntityType: "quotation",
    parentEntityId: quotationId,
    action: "deleted",
    title: "Quotation row removed",
    description: quotationItemAuditLabel(currentItem.item_name_snapshot),
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(quotationId);
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessageAndParams(
    currentItem.section_id ? `${redirectBasePath}#section-${currentItem.section_id}` : redirectBasePath,
    "Line item deactivated.",
    {
      undo_item_id: currentItem.id,
      undo_kind: "item",
    },
  );
}

export async function restoreQuotationItem(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "item");
  const quotationItemId = textValue(formData, "quotation_item_id");
  const quotationId = textValue(formData, "quotation_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder#item-${quotationItemId}`);

  if (!quotationItemId || !quotationId) {
    redirectWithMessage("/quotations", "Line item id and quotation are required.");
  }

  const supabase = await createSupabaseClient();
  const { data: item, error: itemReadError } = await supabase
    .from("quotation_items")
    .select("id,item_name_snapshot,is_active")
    .eq("id", quotationItemId)
    .eq("quotation_id", quotationId)
    .maybeSingle<{ id: string; item_name_snapshot: string | null; is_active: boolean }>();

  if (itemReadError || !item) {
    console.error("QUOTATION ITEM RESTORE READ ERROR", itemReadError?.message);
    redirectWithMessage(redirectPath, "Line item could not be restored.");
  }

  if (item.is_active) {
    redirectWithMessage(redirectPath, "Line item is already active.");
  }

  const { error: restoreError } = await supabase
    .from("quotation_items")
    .update({ is_active: true })
    .eq("id", quotationItemId)
    .eq("quotation_id", quotationId);

  if (restoreError) {
    console.error("QUOTATION ITEM RESTORE ERROR", restoreError.message);
    redirectWithMessage(redirectPath, "Line item could not be restored.");
  }

  await createAuditLog(supabase, {
    entityType: "quotation_item",
    entityId: item.id,
    parentEntityType: "quotation",
    parentEntityId: quotationId,
    action: "quotation_item_restored",
    title: "Line item restored",
    description: quotationItemAuditLabel(item.item_name_snapshot),
    actorName: displayName,
    createdBy: user.id,
  });

  await recalculateQuotationTotals(quotationId);
  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(`/quotations/${quotationId}/builder`);
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessage(redirectPath, "Line item restored.");
}

export async function restoreQuotationSection(formData: FormData) {
  const { user, displayName } = await requireRecordsManager();
  await requireEditableQuotationForm(formData, "section");
  const sectionId = textValue(formData, "quotation_section_id");
  const quotationId = textValue(formData, "quotation_id");
  const redirectPath = returnPath(formData, `/quotations/${quotationId}/builder#section-${sectionId}`);

  if (!sectionId || !quotationId) {
    redirectWithMessage("/quotations", "Section id and quotation are required.");
  }

  const supabase = await createSupabaseClient();
  const { data: section, error: sectionReadError } = await supabase
    .from("quotation_sections")
    .select("id,section_title,is_active")
    .eq("id", sectionId)
    .eq("quotation_id", quotationId)
    .maybeSingle<{ id: string; section_title: string | null; is_active: boolean }>();

  if (sectionReadError || !section) {
    console.error("QUOTATION SECTION RESTORE READ ERROR", sectionReadError?.message);
    redirectWithMessage(redirectPath, "Section could not be restored.");
  }

  if (section.is_active) {
    redirectWithMessage(redirectPath, "Section is already active.");
  }

  const { error: restoreError } = await supabase
    .from("quotation_sections")
    .update({ is_active: true })
    .eq("id", sectionId)
    .eq("quotation_id", quotationId);

  if (restoreError) {
    console.error("QUOTATION SECTION RESTORE ERROR", restoreError.message);
    redirectWithMessage(redirectPath, "Section could not be restored.");
  }

  await createAuditLog(supabase, {
    entityType: "quotation_section",
    entityId: section.id,
    parentEntityType: "quotation",
    parentEntityId: quotationId,
    action: "restored",
    title: "Section restored",
    description: quotationSectionAuditLabel(section.section_title),
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath(`/quotations/${quotationId}`);
  revalidatePath(`/quotations/${quotationId}/builder`);
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessage(redirectPath, "Section restored.");
}

export async function updateQuotationSalesperson(
  quotationId: string,
  newSalespersonId: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { user, displayName } = await requireQuotationActionUser();

  if (!newSalespersonId || !(await isActiveSalespersonProfile(newSalespersonId))) {
    return { ok: false, error: "Select a valid active Sales Manager." };
  }

  const supabase = await createSupabaseClient();
  const { data: selectedQuotation, error: selectedQuotationError } = await supabase
    .from("quotations")
    .select("id,quotation_no,salesperson_id,title")
    .eq("id", quotationId)
    .maybeSingle<{
      id: string;
      quotation_no: string | null;
      salesperson_id: string | null;
      title: string;
    }>();

  if (selectedQuotationError || !selectedQuotation) {
    return { ok: false, error: "Quotation ownership could not be loaded." };
  }

  const { data: quotationRows, error: quotationRowsError } = await supabase
    .from("quotations")
    .select("id,quotation_no,salesperson_id");

  if (quotationRowsError || !quotationRows) {
    return { ok: false, error: "Quotation folder ownership could not be loaded." };
  }

  const folderKey = quotationSalesFolderKey(selectedQuotation);
  const folderRows = (
    quotationRows as Array<{
      id: string;
      quotation_no: string | null;
      salesperson_id: string | null;
    }>
  ).filter((quotation) => quotationSalesFolderKey(quotation) === folderKey);
  const folderQuotationIds = folderRows.map((quotation) => quotation.id);

  if (!folderQuotationIds.length) {
    return { ok: false, error: "No quotation records were found for this folder." };
  }

  if (folderRows.every((quotation) => quotation.salesperson_id === newSalespersonId)) {
    return { ok: true };
  }

  const { data: updatedRows, error: updateError } = await supabase
    .from("quotations")
    .update({ salesperson_id: newSalespersonId } as never)
    .in("id", folderQuotationIds)
    .select("id")
    .returns<Array<{ id: string }>>();

  if (updateError) return { ok: false, error: updateError.message };

  const updatedIds = new Set((updatedRows ?? []).map((quotation) => quotation.id));
  if (
    updatedIds.size !== folderQuotationIds.length ||
    folderQuotationIds.some((id) => !updatedIds.has(id))
  ) {
    return {
      ok: false,
      error: "Quotation ownership was not updated for every record in the folder.",
    };
  }

  const profileIds = Array.from(
    new Set(
      [selectedQuotation.salesperson_id, newSalespersonId].filter(
        (value): value is string => Boolean(value),
      ),
    ),
  );
  const adminResult = createAdminClient();
  const profileNameById = new Map<string, string>();

  if (adminResult.client && profileIds.length) {
    const { data: profiles } = await adminResult.client
      .from("profiles")
      .select("id,full_name,email")
      .in("id", profileIds)
      .returns<Array<{ id: string; full_name: string | null; email: string | null }>>();

    for (const profile of profiles ?? []) {
      profileNameById.set(
        profile.id,
        profile.full_name?.trim() || profile.email?.trim() || profile.id,
      );
    }
  }

  const auditCreated = await createAuditLog(supabase, {
    entityType: "quotation",
    entityId: selectedQuotation.id,
    action: "quotation_salesperson_reassigned",
    title: "Sales Manager reassigned",
    description: quotationLabel(selectedQuotation.title, selectedQuotation.quotation_no),
    metadata: {
      folderKey,
      newSalespersonId,
      newSalespersonName: profileNameById.get(newSalespersonId) ?? null,
      previousSalespersonId: selectedQuotation.salesperson_id,
      previousSalespersonName: selectedQuotation.salesperson_id
        ? (profileNameById.get(selectedQuotation.salesperson_id) ?? null)
        : null,
      quotationCount: folderQuotationIds.length,
    },
    actorName: displayName,
    createdBy: user.id,
  });

  if (!auditCreated) {
    return {
      ok: false,
      error: "Ownership was updated, but the audit history could not be recorded.",
    };
  }

  revalidatePath("/quotations");
  revalidatePath("/sales/quotations");
  revalidatePath("/insights/sales-report");
  for (const id of folderQuotationIds) {
    revalidatePath(`/quotations/${id}`);
  }
  return { ok: true };
}
