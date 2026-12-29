"use client";

import { SaveLineToMyCollectionButton } from "@/components/quotations/save-line-to-my-collection-button";
import { SaveAsCustomItemButton } from "@/components/quotations/save-as-custom-item-button";
import { CustomItemTargetProvider } from "@/components/quotations/custom-item-picker-pane";
import { overlayFields, rowOverlayFromCustomItem } from "@/lib/products/saved-setups/custom-item-line";
import { LINE_RECIPE_KEY, parseLineConfigurationRecipe } from "@/lib/products/saved-setups/line-recipe";
import { isMaterialGroupVisibleFor, materialGroupVisibilitySelectionsFromRecipe } from "@/lib/products/material-group-visibility";
import type { CustomItemListItem } from "@/lib/products/saved-setups/custom-item";
import { imageMessage, type CustomItemWithImage } from "@/lib/products/saved-setups/custom-item-image";
import { copyCustomItemImageToQuote } from "@/lib/products/saved-setups/saved-custom-images-actions";
import { copyHistoryPictureToLocalRowAction } from "@/lib/quotations/client-history/client-history-actions";
import { historyCustomLine } from "@/lib/quotations/client-history/client-history";
import { withHistoryClientFacing } from "@/lib/quotations/client-history/client-history-client-facing";
import type { ClientHistoryAddItem } from "@/lib/quotations/client-history/client-history-service";
import { announcedSnapshotOf } from "@/lib/products/price-announcements";
import { quotationLinePricing, readPricingRule, type PricingRule } from "@/lib/quotation-pricing";
import { formatRoundingDifference, lineRoundingAdjustment } from "@/lib/quotations/quotation-total-display";
import Link from "next/link";
import { prepareQuotationSharedImages } from "@/app/quotations/shared-image-actions";
import { useRouter } from "next/navigation";
import { cloneElement, Fragment, type ReactElement, type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ProductLibrarySelector,
  type ProductLibraryBrand,
  type ProductLibraryCategory,
  type ProductLibraryComponent,
  type ProductLibraryLinkedFamily,
  type ProductLibraryTemplate,
} from "@/components/quotations/product-library-selector";
import { LocalQuotationCustomPrintableImageCell, LocalQuotationImageCell } from "@/components/quotations/local-quotation-image-cell";
import { QuotationSheetTable } from "@/components/quotations/quotation-sheet-table";
import { FinishImagePreview } from "@/components/quotations/finish-image-uploader";
import { SharedQuotationMoreMenu } from "@/components/quotations/shared-quotation-row-details-panel";
import { runPreSendChecks, type PreSendDocument, type PreSendTarget } from "@/lib/quotations/pre-send-checks";
import { preSendRowsFromWorkspace } from "@/lib/local/pre-send-rows";
import { canMergeHistory, nextHistoryGroup, runInHistoryBatch, withHistoryBatch } from "@/lib/local/history-batch";
import { bulkDeletePlan, bulkPercentMessage, bulkPercentPatch, canTakeBulkPercent, duplicateRowsBelow, moveRowsToSectionEnd, parseBulkPercent } from "@/lib/local/bulk-row-actions";
import { LocalBulkActionBar } from "@/components/quotations/local-bulk-action-bar";
import { ClientBrandDialog } from "@/components/quotations/client-brand-dialog";
import { addClientBrandName } from "@/app/settings/client-brands/actions";
import { clientBrandMessage, clientBrandNote, clientBrandUpdates, eligibleClientBrandRows, type SavedBrand } from "@/lib/quotations/client-brand-bulk";
import type { ClientFacing } from "@/lib/quotations/client-facing-brand";
import { clearReconfiguredPriceRounding, reconfigureLocalRows, reconfigureTarget, type ReconfigureChanges, type ReconfigureTarget } from "./local-reconfigure";
import {
  FinishSelectionsEditor,
  type FinishSelectionEditorRow,
  type FinishMaterial,
  type FinishMaterialGroup,
  type ProductTemplateMaterialGroupItemLink,
  type ProductTemplateMaterialGroupLink,
} from "@/components/quotations/finish-selections-editor";
import { mergeMaterialGroupLinks, type SavedMaterialGroupLink } from "@/components/quotations/link-material-group-picker";
import { getWorkspaceDocument, saveWorkspaceDocument } from "@/lib/local/quotation-db";
import { acknowledgePublication, beginPublication, publicationMetadata, validateWorkspace, withPublication, type PublicationAttempt } from "@/lib/local/quotation-publication";
import { fetchServerVersion, requestPublication } from "@/lib/local/quotation-publication-request";
import { canCheckWorkspaceOnFocus, shouldRefreshWorkspaceForVersion } from "@/lib/local/quotation-focus-refresh";
import { createClient as createBrowserSupabase } from "@/lib/supabase/client";
import { exportQuotationToExcel } from "@/lib/quotations/export-to-excel";
import { exportPresentationToPptx } from "@/components/quotations/presentation-pptx-export-button";
import {
  adoptServerWorkspace,
  beginReplacementPublication,
  builderConflictCopy,
  discardRejectedAttempt,
  hasDifferences,
  loadLatestWorkspace,
  reconcileOpenedWorkspace,
  shouldAdoptRefreshedServerWorkspace,
  summarizeDifferences,
  type DifferenceSummary,
} from "@/lib/local/quotation-conflict";
import {
  createEmptyItem,
  attachLooseSubSections,
  createEmptySection,
  createLocalId,
  localNow,
  orderedItems,
  orderedSections,
  recalculateWorkspace,
  syncWorkspaceWithServerSnapshot,
  workspaceItemDisplayPricing,
  type LocalQuotationItem,
  type LocalQuotationSection,
  type LocalQuotationWorkspace,
} from "@/lib/local/quotation-workspace";
import {
  formatProjectReferenceDisplay,
  formatQuotationDocumentNumberDisplay,
} from "@/lib/project-reference";
import { quotationFolderNumberFromQuotationNumber } from "@/lib/projectworkflow-numbering";
import {
  formatBrandOriginSupplier,
  specificationWithoutDuplicateCode,
  specificationWithoutDuplicateDimension,
} from "@/lib/quotations/format-quotation-row";
import { formatMoney } from "@/lib/currencies";

type BuilderView = "client" | "internal";
type LocalQuotationItemPatch = Partial<Omit<LocalQuotationItem, "qty" | "unit_price" | "discount_type" | "discount_value">> & {
  qty?: number | string;
  unit_price?: number | string;
  discount_type?: string | null;
  discount_value?: number | string;
};
type PriceRoundingMetadata = {
  rounded_net_prices?: Record<string, number>;
  adjustments_by_item?: Record<string, number>;
  adjustment?: number;
  step?: number | null;
  last_applied_step?: number | null;
  applied_at?: string | null;
  mode?: "nearest";
};
type LocalRowClipboardPayload = {
  copied_at: string;
  source_item_id: string;
  source_quotation_id: string;
  source_quotation_label: string;
  source_section_id: string | null;
  row_snapshot: LocalQuotationItem;
};

const allColumns = [
  { key: "manual_serial", label: "Manual S.No.", defaultWidth: 90, align: "center", defaultVisible: false },
  { key: "s_no", label: "S. No.", defaultWidth: 54, align: "center", defaultVisible: true },
  { key: "code", label: "Code", defaultWidth: 90, align: "left", defaultVisible: true },
  { key: "specified_image", label: "Specified Item Reference Image", defaultWidth: 180, align: "left", defaultVisible: false },
  { key: "proposed_image", label: "Proposed Item Reference Image", defaultWidth: 180, align: "left", defaultVisible: true },
  { key: "specification", label: "Specifications", defaultWidth: 500, align: "left", defaultVisible: true },
  { key: "origin", label: "Origin / Supplier", defaultWidth: 136, align: "center", defaultVisible: true },
  { key: "model", label: "Model", defaultWidth: 110, align: "left", defaultVisible: false },
  { key: "finish", label: "Finish", defaultWidth: 170, align: "left", defaultVisible: false },
  { key: "size", label: "Size", defaultWidth: 110, align: "left", defaultVisible: false },
  { key: "warranty", label: "Warranty", defaultWidth: 100, align: "left", defaultVisible: false },
  { key: "qty", label: "Qty", defaultWidth: 70, align: "center", defaultVisible: true },
  { key: "unit_price", label: "U.Price", defaultWidth: 90, align: "center", defaultVisible: true },
  { key: "discount", label: "Discount", defaultWidth: 90, align: "center", defaultVisible: false },
  { key: "discount_percentage", label: "Discount %", defaultWidth: 90, align: "center", defaultVisible: false },
  { key: "discount_amount", label: "Disc. Amount", defaultWidth: 96, align: "center", defaultVisible: false },
  { key: "net_price", label: "Net Price", defaultWidth: 96, align: "center", defaultVisible: true },
  { key: "net_total", label: "Net Total", defaultWidth: 106, align: "center", defaultVisible: true },
  { key: "supplier_name", label: "Supplier", defaultWidth: 128, align: "left", defaultVisible: false },
  { key: "edit", label: "Edit / Actions", defaultWidth: 132, align: "center", defaultVisible: true },
  { key: "internal_notes", label: "Internal Notes", defaultWidth: 220, align: "left", defaultVisible: true },
  { key: "cost_price", label: "Cost Price", defaultWidth: 100, align: "center", defaultVisible: false },
  { key: "margin_percent", label: "Margin %", defaultWidth: 90, align: "center", defaultVisible: false },
  { key: "margin_amount", label: "Margin Amt.", defaultWidth: 110, align: "center", defaultVisible: false },
  { key: "supplier_notes", label: "Supplier Notes", defaultWidth: 200, align: "left", defaultVisible: false },
  { key: "delivery_lead_time", label: "Lead Time", defaultWidth: 120, align: "left", defaultVisible: false },
  { key: "internal_status", label: "Internal Status", defaultWidth: 130, align: "left", defaultVisible: false },
];
type LocalBuilderColumn = {
  key: string;
  label: string;
  defaultWidth: number;
  align: string;
  defaultVisible: boolean;
  internalCustomColumnId?: string;
  internalCustomColumnType?: LocalInternalCustomColumnType;
  customPrintableColumnId?: string;
  customPrintableColumnType?: LocalCustomPrintableColumnType;
};
type LocalLayoutColumnSetting = {
  key: string;
  visible?: boolean;
  width?: number;
};
type LocalInternalCustomColumnType = "text" | "number" | "date";
type LocalInternalCustomColumn = {
  id: string;
  label: string;
  type: LocalInternalCustomColumnType;
  width?: number;
  visible?: boolean;
};
type LocalCustomPrintableColumnType = "text" | "number" | "percentage" | "image";
type LocalCustomPrintableColumn = {
  id: string;
  label: string;
  type: LocalCustomPrintableColumnType;
  width?: number;
  showInClient?: boolean;
  showInInternal?: boolean;
};
type LocalSpecificationMetadataKey = "title" | "size" | "finish" | "warranty";
type LocalLayoutSettings = {
  columns?: LocalLayoutColumnSetting[];
  columnOrder?: string[];
  internalColumns?: LocalInternalCustomColumn[];
  customPrintableColumns?: LocalCustomPrintableColumn[];
  specificationMetadata?: Partial<Record<LocalSpecificationMetadataKey, boolean>>;
};
type HistoryCommitMode = "push" | "merge" | "skip";
type HistoryCommitOptions = {
  groupKey?: string;
  mode?: HistoryCommitMode;
};

// Compact rows: screen-only CSS keyed on the table's data-compact-rows attribute. Nothing is saved, and print/PDF never see it (@media screen).
const compactRowsCss = [
  "@media screen {",
  '[data-compact-rows="true"] tbody td{padding-top:.25rem !important;padding-bottom:.25rem !important}',
  '[data-compact-rows="true"] tbody td textarea,[data-compact-rows="true"] tbody td input{font-size:11px !important}',
  '[data-compact-rows="true"] tbody [style*="min-height"]{min-height:0 !important}',
  '[data-compact-rows="true"] [data-quotation-image-box]{height:64px !important;min-height:0 !important}',
  '[data-compact-rows="true"] [data-quotation-image-controls]{max-height:0;overflow:hidden;opacity:0}',
  '[data-compact-rows="true"] [data-quotation-image-cell]:hover [data-quotation-image-controls],[data-compact-rows="true"] [data-quotation-image-cell]:focus-within [data-quotation-image-controls]{max-height:6rem;opacity:1}',
  '[data-compact-rows="true"] td[data-cell="specification"]:not([data-spec-open="true"]):not(:focus-within) textarea{max-height:2.6em !important;overflow:hidden !important}',
  '[data-compact-rows="true"] td[data-cell="specification"]:not([data-spec-open="true"]):not(:focus-within) dl{display:none}',
  "}",
].join("\n");
const minColumnWidth = 40;
const maxColumnWidth = 800;
const minRowHeight = 40;
const maxRowHeight = 600;
const localHistoryLimit = 50;
const localHistoryMergeWindowMs = 1200;
const localRowClipboardKey = "projectworkflow.localBuilderCopiedQuotationRow";
const localRowClipboardEvent = "projectworkflow:localBuilderCopiedQuotationRow";
const quotationStatusOptions = [
  "draft",
  "submitted",
  "pending_approval",
  "approved",
  "rejected",
  "converted",
] as const;
const layoutModeOptions = [
  "simple_proposal",
  "standard_proposal",
  "comparison",
  "boq_schedule",
  "internal_costing",
] as const;
const layoutLabels = new Map([
  ["simple_proposal", "Simple Proposal"],
  ["standard_proposal", "Standard Proposal"],
  ["comparison", "Comparison"],
  ["boq_schedule", "BOQ / Schedule"],
  ["internal_costing", "Internal Costing"],
]);
const specificationMetadataFields: Array<[LocalSpecificationMetadataKey, string]> = [
  ["title", "Show item/model title in specification"],
  ["size", "Show dimension in specification"],
  ["finish", "Show finish in specification"],
  ["warranty", "Show warranty in specification"],
];
const internalDefaultColumnKeys = [
  "internal_notes",
] as const;
const legacyInternalColumnKeys = [
  "cost_price",
  "margin_percent",
  "margin_amount",
  "supplier_notes",
  "delivery_lead_time",
  "internal_status",
] as const;
const columnSettingsGroups: Array<{
  title: string;
  keys: string[];
  internalOnly?: boolean;
}> = [
  {
    title: "Identity / Reference Columns",
    keys: ["manual_serial", "s_no", "code", "specified_image", "proposed_image", "specification"],
  },
  {
    title: "Product Detail Columns",
    keys: ["origin", "model", "finish", "size", "warranty", "supplier_name"],
  },
  {
    title: "Pricing Columns",
    keys: ["qty", "unit_price", "discount", "discount_percentage", "discount_amount", "net_price", "net_total"],
  },
  {
    title: "Custom Printable Columns",
    keys: [],
  },
  {
    title: "Internal View Columns",
    keys: ["internal_notes"],
    internalOnly: true,
  },
  {
    title: "Actions",
    keys: ["edit"],
  },
] as const;

function clampColumnWidth(width: number) {
  return Math.min(Math.max(Math.round(width), minColumnWidth), maxColumnWidth);
}

function clampRowHeight(height: number) {
  return Math.min(Math.max(Math.round(height), minRowHeight), maxRowHeight);
}

function ItemRowResizeHandle({ item, totalColumns }: { item: LocalQuotationItem; totalColumns: number }) {
  return (
    <tr aria-hidden="true" className="h-0">
      <td colSpan={totalColumns} className="border-0 p-0">
        <span
          title="Drag to resize row"
          data-resize-row-id={item.id}
          data-resize-row-type="item"
          data-resize-row-target="previous"
          className="block h-1.5 cursor-row-resize border-t border-transparent transition hover:border-emerald-700"
        />
      </td>
    </tr>
  );
}

function stringValue(record: Record<string, unknown> | undefined, key: string) {
  const value = record?.[key];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

// Like stringValue, but WITHOUT trimming: for inputs that are being typed into (a trimmed value would delete a typed space).
function typedStringValue(record: Record<string, unknown> | undefined, key: string) {
  const value = record?.[key];
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function statusLabel(status: string) {
  return status.replaceAll("_", " ");
}

// While typing, text is kept EXACTLY as typed: a trailing space must survive the next keystroke ("Meeting table", not
// "Meetingtable"). Only an empty string becomes null. Trimming happens when the field loses focus (trimmedTextPatch).
function keepTypedValue(value: string) {
  return value === "" ? null : value;
}

// Fields whose text is edited inline in the table / in Project details. Returns the patch that trims the ones that
// have leading or trailing whitespace (an empty result becomes emptyValue), or null when nothing needs trimming.
const TRIM_ON_BLUR_ITEM_FIELDS = [
  "item_name_snapshot", "specification_snapshot", "size_snapshot", "brand_name_snapshot", "supplier_name_snapshot",
  "finish_snapshot", "model_snapshot", "origin_snapshot", "warranty_snapshot", "manual_serial",
] as const;
const TRIM_ON_BLUR_PROJECT_FIELDS = [
  "project_name", "attention_to", "location", "attention_mobile", "attention_landline", "attention_email", "po_box", "project_address",
] as const;
function trimmedTextPatch(record: Record<string, unknown>, fields: readonly string[], emptyValue: "" | null = null) {
  const patch: Record<string, string | null> = {};
  for (const field of fields) {
    const value = record[field];
    if (typeof value === "string" && value !== value.trim()) patch[field] = value.trim() || (field === "project_name" && emptyValue === "" ? "" : null);
  }
  return Object.keys(patch).length ? patch : null;
}

function canSaveRowToProductLibrary(item?: LocalQuotationItem) {
  if (!item) return false;
  if (["note", "blank", "subtotal"].includes(item.item_type)) return false;
  if (["heading", "note", "no_quote"].includes(item.line_style)) return false;

  return true;
}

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

function quotationRowImportDraft(item: LocalQuotationItem): QuotationRowImportDraft {
  return {
    item_name_snapshot: item.item_name_snapshot ?? null,
    item_code_snapshot: item.item_code_snapshot ?? null,
    model_snapshot: item.model_snapshot ?? null,
    origin_snapshot: item.origin_snapshot ?? null,
    supplier_name_snapshot: item.supplier_name_snapshot ?? null,
    specification_snapshot: item.specification_snapshot ?? null,
    size_snapshot: item.size_snapshot ?? null,
    unit_label: item.unit_label ?? null,
    currency: item.currency ?? null,
    unit_price: exactMoneyValue(item.unit_price),
    proposed_image_url_snapshot: item.proposed_image_url_snapshot ?? null,
    specified_image_url_snapshot: item.specified_image_url_snapshot ?? null,
    notes: item.notes ?? null,
  };
}

function encodeQuotationRowImportDraft(item: LocalQuotationItem) {
  const json = JSON.stringify(quotationRowImportDraft(item));
  const base64 = typeof window === "undefined"
    ? ""
    : window.btoa(unescape(encodeURIComponent(json)));

  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function cloneUnknown<T>(value: T): T {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }

  return JSON.parse(JSON.stringify(value)) as T;
}

function readLocalRowClipboard() {
  if (typeof window === "undefined") return null;

  const rawValue = window.localStorage.getItem(localRowClipboardKey);
  if (!rawValue) return null;

  try {
    const parsed = JSON.parse(rawValue) as LocalRowClipboardPayload;
    return parsed?.row_snapshot ? parsed : null;
  } catch {
    return null;
  }
}

function broadcastLocalRowClipboardChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(localRowClipboardEvent));
}

function cloneQuotationRowForSection(
  workspace: LocalQuotationWorkspace,
  source: LocalQuotationItem,
  destinationSectionId: string | null,
) {
  const sourceItemId = source.source_item_id ?? source.id;
  const nextSortOrder = (orderedItems(workspace.items, destinationSectionId).at(-1)?.sort_order ?? 0) + 10;
  const now = localNow();
  const rowSnapshot = cloneUnknown(source);

  return {
    ...rowSnapshot,
    id: createLocalId("local-item"),
    quotation_id: workspace.server_quotation_id,
    section_id: destinationSectionId,
    source_item_id: sourceItemId,
    sort_order: nextSortOrder,
    is_active: true,
    created_at: now,
    updated_at: now,
  } satisfies LocalQuotationItem;
}

function withReindexedSectionItems(
  items: LocalQuotationItem[],
  sectionId: string | null,
  insertAtIndex: number,
  nextItem: LocalQuotationItem,
) {
  const sectionItems = orderedItems(items, sectionId);
  const clampedIndex = Math.max(0, Math.min(insertAtIndex, sectionItems.length));
  const nextSectionItems = [...sectionItems];
  nextSectionItems.splice(clampedIndex, 0, nextItem);

  const nextSortById = new Map(
    nextSectionItems.map((item, index) => [item.id, (index + 1) * 10]),
  );

  return items
    .filter((item) => item.section_id !== sectionId)
    .concat(
      nextSectionItems.map((item) => ({
        ...item,
        sort_order: nextSortById.get(item.id) ?? item.sort_order,
      })),
    );
}

function withReindexedSections(
  sections: LocalQuotationSection[],
  insertAtIndex: number,
  nextSection: LocalQuotationSection,
) {
  const ordered = orderedSections(sections);
  const clampedIndex = Math.max(0, Math.min(insertAtIndex, ordered.length));
  const nextOrdered = [...ordered];
  nextOrdered.splice(clampedIndex, 0, nextSection);

  const nextSortById = new Map(
    nextOrdered.map((section, index) => [section.id, (index + 1) * 10]),
  );

  return nextOrdered.map((section) => ({
    ...section,
    sort_order: nextSortById.get(section.id) ?? section.sort_order,
  }));
}

function statusText(workspace: LocalQuotationWorkspace, localDraftSaved: boolean, saveState: string) {
  if (saveState === "saving") return "Saving to software...";
  if (saveState === "saved") return workspace.has_unsaved_changes ? "Local changes not yet saved" : "Saved to software";
  if (saveState === "conflict") return "A newer quotation version is available";
  if (saveState === "uncertain" || saveState === "error") return "Unable to save — try again";
  if (workspace.has_unsaved_changes) return localDraftSaved ? "Local changes not yet saved" : "Saving local draft...";
  if (workspace.last_saved_to_software_at) return "Saved to software";
  return localDraftSaved ? "Local draft saved" : "Saving local draft...";
}

function LocalServerViewLink({
  children,
  className: classNameOverride,
  disabled,
  href,
  primary = false,
  target,
}: {
  children: ReactNode;
  className?: string;
  disabled: boolean;
  href: string;
  primary?: boolean;
  target?: string;
}) {
  const enabledClassName = primary
    ? "bg-emerald-900 text-white transition hover:bg-emerald-800"
    : "border border-zinc-300 bg-white text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900";
  const disabledClassName = primary
    ? "cursor-not-allowed bg-zinc-300 text-zinc-600"
    : "cursor-not-allowed border border-zinc-200 bg-zinc-100 text-zinc-400";
  const className = `${classNameOverride ?? "px-3 py-2 text-xs font-semibold"} ${disabled ? disabledClassName : enabledClassName}`;

  if (disabled) {
    return (
      <span
        aria-disabled="true"
        className={className}
        title="Save to Software before opening server-based preview or download."
      >
        {children}
      </span>
    );
  }

  return (
    <Link href={href} target={target} className={className}>
      {children}
    </Link>
  );
}

function moveSortOrder<T extends { id: string; sort_order: number }>(rows: T[], id: string, direction: -1 | 1) {
  const ordered = [...rows].sort((left, right) => left.sort_order - right.sort_order);
  const currentIndex = ordered.findIndex((row) => row.id === id);
  if (currentIndex < 0) return rows;

  const targetIndex = currentIndex + direction;
  if (targetIndex < 0 || targetIndex >= ordered.length) return rows;

  const current = ordered[currentIndex];
  const target = ordered[targetIndex];

  return rows.map((row) => {
    if (row.id === current.id) return { ...row, sort_order: target.sort_order };
    if (row.id === target.id) return { ...row, sort_order: current.sort_order };
    return row;
  });
}

function SheetInfo({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <div className="grid grid-cols-[92px_1fr] border-b border-zinc-200 text-xs">
      <span className="bg-zinc-50 px-2 py-1.5 font-semibold uppercase text-zinc-500">{label}</span>
      <span className="px-2 py-1.5 text-zinc-800">{value || "-"}</span>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span className="inline-flex rounded-full border border-zinc-300 bg-white px-2.5 py-1 text-xs font-semibold capitalize text-zinc-700">
      {statusLabel(status)}
    </span>
  );
}

function sectionTitleClass(section: LocalQuotationSection) {
  if (section.section_kind === "main") {
    return "bg-zinc-900 text-center text-base font-bold text-white";
  }

  return "bg-zinc-100 text-xs font-bold text-zinc-800";
}

// Row details panel: previous / next ITEM row in table order (note and blank rows never had Edit Details).
function detailsNavigation(items: LocalQuotationItem[], sections: Array<{ id: string }>, currentId: string) {
  const rows: LocalQuotationItem[] = [];
  for (const section of sections) {
    for (const item of orderedItems(items, section.id)) {
      if (itemTypeDisplay(item) === "item") rows.push(item);
    }
  }
  const index = rows.findIndex((row) => row.id === currentId);
  if (index < 0) return null;
  return { index, total: rows.length, previous: rows[index - 1] ?? null, next: rows[index + 1] ?? null };
}

// Focus goes back to the edit button of the row when the panel closes (the visible one: desktop table or mobile card).
function focusDetailsTrigger(rowId: string) {
  window.setTimeout(() => {
    const triggers = Array.from(document.querySelectorAll<HTMLElement>("[data-details-trigger]")).filter((node) => node.dataset.detailsTrigger === rowId);
    (triggers.find((node) => node.offsetParent !== null) ?? triggers[0])?.focus();
  }, 0);
}

// One width for the Edit Details side panel AND the space the table area gives up for it (sm and up).
const DETAILS_PANEL_WIDTH = "480px";

// Bring the edited row into view (centered, smooth unless the user prefers reduced motion). It never moves focus.
function scrollDetailsRowIntoView(rowId: string) {
  const anchor = document.querySelector<HTMLElement>(`[data-preserve-anchor="item-${rowId}"]`);
  const row = anchor?.closest("tr");
  if (!row) return;
  const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  row.scrollIntoView({ block: "center", inline: "nearest", behavior: reduce ? "auto" : "smooth" });
}

function itemTypeDisplay(item: LocalQuotationItem) {
  if (item.line_style === "note" || item.item_type === "note") return "note";
  if (item.line_style === "blank" || item.item_type === "blank") return "blank";
  return "item";
}

function mergeModeForItem(item: LocalQuotationItem) {
  const cellLayout = item.cell_layout as { mergeMode?: string } | null | undefined;
  if (cellLayout?.mergeMode === "merge_specification" || cellLayout?.mergeMode === "merge_full_row") {
    return cellLayout.mergeMode;
  }

  return "none";
}

function isSerialCountedLine(item: LocalQuotationItem) {
  return !["heading", "note", "no_quote"].includes(item.line_style) &&
    !["heading", "note", "blank", "subtotal"].includes(item.item_type);
}

const DEFAULT_ITEM_ROW_MIN_HEIGHT = 132;

function itemRowMinHeight(rowHeight: number | null | undefined) {
  if (typeof rowHeight !== "number" || !Number.isFinite(rowHeight)) {
    return DEFAULT_ITEM_ROW_MIN_HEIGHT;
  }

  return Math.max(rowHeight, DEFAULT_ITEM_ROW_MIN_HEIGHT);
}

function rowContentHeight(rowHeight: number | null | undefined, fallback: number) {
  return Math.max(itemRowMinHeight(rowHeight) - 18, fallback);
}

function LocalAutoResizeTextarea({
  className,
  onChange,
  placeholder,
  value,
}: {
  className?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  value: string;
}) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // While the user is typing, show EXACTLY what they typed. Some callers pass a cleaned value (for example the specification
  // without its duplicate code/dimension line, which trims), and showing that while typing would delete a trailing space on
  // every keystroke. `draft` is null when not typing: the (cleaned) value from the caller is shown, as before.
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value;

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [shown]);

  return (
    <textarea
      ref={textareaRef}
      rows={1}
      value={shown}
      placeholder={placeholder}
      onChange={(event) => {
        setDraft(event.target.value);
        onChange(event.target.value);
      }}
      onBlur={() => setDraft(null)}
      className={className ?? ""}
    />
  );
}

function sourceSnapshotRecord(item: LocalQuotationItem) {
  return recordEntries(item.source_component_data);
}

function firstNonEmptyValue(...values: Array<string | null | undefined>) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }

  return null;
}

function localDimensionValue(item: LocalQuotationItem) {
  const source = sourceSnapshotRecord(item);
  const desking = recordEntries(source.desking);

  return firstNonEmptyValue(
    item.size_snapshot,
    stringValue(source, "dimension"),
    stringValue(source, "dimensions"),
    stringValue(source, "dimension_label"),
    stringValue(source, "size"),
    stringValue(source, "size_label"),
    stringValue(source, "selected_size"),
    stringValue(source, "selectedSize"),
    stringValue(desking, "dimension"),
    stringValue(desking, "size_label"),
  );
}

function localOriginDisplay(item: LocalQuotationItem) {
  const source = sourceSnapshotRecord(item);
  const selectedOptions = Array.isArray(item.selected_options_snapshot)
    ? item.selected_options_snapshot.map((entry) => recordEntries(entry))
    : [];
  const selectedOptionOrigin = selectedOptions
    .map((entry) =>
      firstNonEmptyValue(
        stringValue(entry, "origin"),
        stringValue(entry, "origin_country"),
        stringValue(entry, "country_of_origin"),
        stringValue(entry, "country"),
        stringValue(entry, "brand_origin"),
        stringValue(entry, "supplier_country"),
      ))
    .find(Boolean) ?? null;
  const brand = firstNonEmptyValue(
    item.brand_name_snapshot,
    stringValue(source, "brand_name"),
    stringValue(source, "brand"),
  );
  const origin = firstNonEmptyValue(
    item.origin_snapshot,
    stringValue(source, "origin"),
    stringValue(source, "origin_country"),
    stringValue(source, "country_of_origin"),
    stringValue(source, "country"),
    selectedOptionOrigin,
  );
  const supplier = firstNonEmptyValue(
    item.supplier_name_snapshot,
    stringValue(source, "supplier_name"),
    stringValue(source, "supplier"),
    stringValue(source, "supplierName"),
    stringValue(source, "manufacturer"),
  );
  return formatBrandOriginSupplier({
    brandName: brand,
    origin,
    supplier,
  });
}

function layoutColumnSettings(value: unknown) {
  if (!Array.isArray(value)) return [];

  return value
    .filter((entry): entry is LocalLayoutColumnSetting =>
      typeof entry === "object" &&
      entry !== null &&
      typeof (entry as LocalLayoutColumnSetting).key === "string",
    );
}

function DownloadMenuRow({
  description,
  disabled,
  downloadHref,
  extraAction,
  previewHref,
  previewLabel,
  title,
}: {
  description: string;
  disabled: boolean;
  downloadHref: string;
  // Optional extra download (Excel / PPTX): runs a client-side export of the saved server quotation.
  extraAction?: { label: string; run: () => Promise<void> };
  previewHref: string;
  previewLabel: string;
  title: string;
}) {
  const [extraBusy, setExtraBusy] = useState(false);
  const [extraError, setExtraError] = useState<string | null>(null);
  const extraDisabled = disabled || extraBusy;

  async function runExtraAction() {
    if (!extraAction || extraDisabled) return;
    setExtraBusy(true);
    setExtraError(null);
    try {
      await extraAction.run();
    } catch (error) {
      setExtraError(error instanceof Error ? error.message : `${extraAction.label} failed.`);
    } finally {
      setExtraBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-zinc-950">{title}</p>
        <p className="mt-1 text-[11px] leading-4 text-zinc-500">{description}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <LocalServerViewLink
          disabled={disabled}
          href={previewHref}
          target="_blank"
          className="inline-flex h-10 items-center rounded-md px-3 text-[11px] font-semibold xl:h-8"
        >
          {previewLabel}
        </LocalServerViewLink>
        <LocalServerViewLink
          disabled={disabled}
          href={downloadHref}
          className="inline-flex h-10 items-center rounded-md px-3 text-[11px] font-semibold xl:h-8"
        >
          Download PDF
        </LocalServerViewLink>
        {extraAction ? (
          <button
            type="button"
            disabled={extraDisabled}
            onClick={() => void runExtraAction()}
            title={disabled ? "Save to Software before opening server-based preview or download." : undefined}
            className={`inline-flex h-10 items-center rounded-md px-3 text-[11px] font-semibold xl:h-8 ${
              extraDisabled
                ? "cursor-not-allowed border border-zinc-200 bg-zinc-100 text-zinc-400"
                : "border border-zinc-300 bg-white text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
            }`}
          >
            {extraBusy ? "Downloading..." : extraAction.label}
          </button>
        ) : null}
      </div>
      {extraError ? <p role="alert" className="text-[11px] text-red-700">{extraError}</p> : null}
    </div>
  );
}

function ClickAwayWrapper({
  children,
  className,
  buttonClassName,
  buttonLabel,
  defaultOpen = false,
  open,
  onOpenChange,
  dataStateKey,
}: {
  children: ReactNode;
  className?: string;
  buttonClassName: string;
  buttonLabel: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  dataStateKey?: string;
}) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;

  useEffect(() => {
    if (!isOpen) return;

    function handleOutsideClick(event: PointerEvent | MouseEvent) {
      const wrapper = wrapperRef.current;
      const target = event.target;

      if (!wrapper || !(target instanceof Node) || wrapper.contains(target)) return;

      setOpen(false);
    }

    document.addEventListener("pointerdown", handleOutsideClick, true);
    document.addEventListener("mousedown", handleOutsideClick, true);
    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick, true);
      document.removeEventListener("mousedown", handleOutsideClick, true);
    };
  }, [isOpen, setOpen]);

  return (
    <div
      ref={wrapperRef}
      className={className}
      data-state-key={dataStateKey}
    >
      <button type="button" className={buttonClassName} onClick={() => setOpen(!isOpen)}>
        {buttonLabel}
      </button>
      {isOpen ? children : null}
    </div>
  );
}

function layoutColumnOrder(value: unknown) {
  const order = localLayoutSettings(value).columnOrder;
  if (!Array.isArray(order)) return [];
  return order.filter((entry): entry is string => typeof entry === "string" && Boolean(entry));
}

function orderedColumnsBySettings(columns: LocalBuilderColumn[], settingsValue: unknown) {
  const order = layoutColumnOrder(settingsValue);
  if (!order.length) {
    const defaultColumns = [...columns];
    const editIndex = defaultColumns.findIndex((column) => column.key === "edit");
    if (editIndex >= 0) {
      const [editColumn] = defaultColumns.splice(editIndex, 1);
      defaultColumns.push(editColumn);
    }
    return defaultColumns;
  }

  const columnsByKey = new Map(columns.map((column) => [column.key, column]));
  const ordered = order
    .map((key) => columnsByKey.get(key))
    .filter((column): column is LocalBuilderColumn => Boolean(column));
  const orderedKeys = new Set(ordered.map((column) => column.key));

  const nextColumns = [
    ...ordered,
    ...columns.filter((column) => !orderedKeys.has(column.key)),
  ];
  const editIndex = nextColumns.findIndex((column) => column.key === "edit");
  if (editIndex >= 0) {
    const [editColumn] = nextColumns.splice(editIndex, 1);
    nextColumns.push(editColumn);
  }

  return nextColumns;
}

function normalizeInternalCustomColumnType(value: unknown): LocalInternalCustomColumnType {
  return value === "number" ? "number" : value === "date" ? "date" : "text";
}

function internalCustomColumnKey(columnId: string) {
  return `internal_custom:${columnId}`;
}

function normalizeCustomPrintableColumnType(value: unknown): LocalCustomPrintableColumnType {
  return value === "number"
    ? "number"
    : value === "percentage"
      ? "percentage"
      : value === "image"
        ? "image"
        : "text";
}

function printableCustomColumnKey(columnId: string) {
  return `custom_printable:${columnId}`;
}

function customPrintableColumns(settingsValue: unknown): LocalCustomPrintableColumn[] {
  const entries = localLayoutSettings(settingsValue).customPrintableColumns;
  if (!Array.isArray(entries)) return [];

  return (entries as unknown[])
    .filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null)
    .map((entry) => {
      const id = typeof entry.id === "string" && entry.id.trim()
        ? entry.id.trim()
        : createLocalId("printable-column");
      const label = typeof entry.label === "string" && entry.label.trim()
        ? entry.label.trim()
        : "Printable Column";

      return {
        id,
        label,
        type: normalizeCustomPrintableColumnType(entry.type),
        width: typeof entry.width === "number" ? clampColumnWidth(entry.width) : 160,
        showInClient: entry.showInClient !== false,
        showInInternal: entry.showInInternal !== false,
      };
    });
}

function customPrintableColumnTableColumn(column: LocalCustomPrintableColumn): LocalBuilderColumn {
  return {
    key: printableCustomColumnKey(column.id),
    label: column.label,
    defaultWidth: column.width ?? 160,
    align: column.type === "number" || column.type === "percentage" ? "center" : "left",
    defaultVisible: true,
    customPrintableColumnId: column.id,
    customPrintableColumnType: column.type,
  };
}

function internalCustomColumns(settingsValue: unknown): LocalInternalCustomColumn[] {
  const entries = localLayoutSettings(settingsValue).internalColumns;
  if (!Array.isArray(entries)) return [];

  return (entries as unknown[])
    .filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null)
    .map((entry) => {
      const id = typeof entry.id === "string" && entry.id.trim()
        ? entry.id.trim()
        : createLocalId("internal-column");
      const label = typeof entry.label === "string" && entry.label.trim()
        ? entry.label.trim()
        : "Internal Column";
      return {
        id,
        label,
        type: normalizeInternalCustomColumnType(entry.type),
        width: typeof entry.width === "number" ? clampColumnWidth(entry.width) : undefined,
        visible: entry.visible !== false,
      };
    });
}

function customInternalColumnTableColumn(column: LocalInternalCustomColumn) {
  return {
    key: internalCustomColumnKey(column.id),
    label: column.label,
    defaultWidth: column.width ?? 180,
    align: column.type === "number" ? "center" as const : "left" as const,
    defaultVisible: column.visible !== false,
    internalCustomColumnId: column.id,
    internalCustomColumnType: column.type,
  };
}

function updateItemMergeMode(item: LocalQuotationItem, mergeMode: string): LocalQuotationItem {
  const currentLayout = (item.cell_layout as Record<string, unknown> | null | undefined) ?? {};
  return {
    ...item,
    cell_layout: {
      ...currentLayout,
      mergeMode,
    },
  };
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

function sourceLibrarySummary(item: LocalQuotationItem) {
  const source = (item.source_component_data ?? {}) as Record<string, unknown>;
  const templateName = stringValue(source, "template_name");
  const templateCode = stringValue(source, "template_code");
  const selectedOptions = Array.isArray(source.selected_options)
    ? source.selected_options.filter((value): value is string => typeof value === "string" && Boolean(value))
    : [];
  const selectedOptionIds = Array.isArray(source.selected_option_ids)
    ? source.selected_option_ids.filter((value): value is string => typeof value === "string" && Boolean(value))
    : [];

  return {
    templateCode,
    templateName,
    selectedOptions,
    selectedOptionIds,
  };
}

function recordEntries(value: unknown) {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

function stableSerialize(value: unknown) {
  return JSON.stringify(value);
}

function valuesEqual(left: unknown, right: unknown) {
  if (Object.is(left, right)) return true;
  if (typeof left === "object" && left !== null && typeof right === "object" && right !== null) {
    return stableSerialize(left) === stableSerialize(right);
  }
  return false;
}

function sourceSnapshotDetails(item: LocalQuotationItem) {
  const source = recordEntries(item.source_component_data);
  const sourcePriceReference = recordEntries(source.source_price_reference);
  const currencyConversion = recordEntries(source.currency_conversion);
  const linkedProducts = recordEntries(source.linked_products);
  const addOns = recordEntries(source.add_ons);
  const selectedOptionsSnapshot = Array.isArray(item.selected_options_snapshot)
    ? item.selected_options_snapshot
    : [];
  const accessoryGroups = Array.isArray(addOns.groups) ? addOns.groups : [];
  const linkedItems = Array.isArray(linkedProducts.items) ? linkedProducts.items : [];
  const selectedOptionNames = selectedOptionsSnapshot
    .map((entry) => {
      if (typeof entry === "string") return entry;
      const record = recordEntries(entry);
      if (stringValue(record, "item_type") === "modular_item") {
        const modularLabel = firstNonEmptyValue(
          stringValue(record, "label"),
          stringValue(record, "item_name"),
        );
        const modularQty = stringValue(record, "qty");
        const modularCode = stringValue(record, "supplier_price_list_code");
        return [
          modularLabel,
          modularQty ? `x${modularQty}` : null,
          modularCode ? `Code ${modularCode}` : null,
          stringValue(record, "selected_category"),
        ].filter(Boolean).join(" / ");
      }
      const parts = [
        stringValue(record, "label"),
        stringValue(record, "item_name"),
        stringValue(record, "template_name"),
        stringValue(record, "selected_category"),
        stringValue(record, "selected_variant"),
      ].filter(Boolean);
      return parts.join(" / ");
    })
    .filter(Boolean);
  const sourceTotals = recordEntries(sourcePriceReference.original_source_totals);
  const sourceTotalsSummary = Object.entries(sourceTotals)
    .map(([currency, amount]) => `${currency} ${stringValue({ value: amount }, "value")}`)
    .filter(Boolean);
  const exchangeRates = recordEntries(currencyConversion.exchange_rates);
  const exchangeRatesSummary = Object.entries(exchangeRates)
    .map(([currency, rate]) => `${currency}: ${stringValue({ value: rate }, "value")}`)
    .filter(Boolean);
  const importantRequirements = Array.isArray(source.importantRequirements) ? source.importantRequirements.filter((value): value is string => typeof value === "string" && Boolean(value.trim())).map((value) => value.trim()) : [];

  return {
    accessorySummary: accessoryGroups
      .map((group) => {
        const groupRecord = recordEntries(group);
        const items = Array.isArray(groupRecord.items) ? groupRecord.items : [];
        const names = items
          .map((entry) => {
            const itemRecord = recordEntries(entry);
            const qty = typeof itemRecord.qty === "number" ? ` x${itemRecord.qty}` : "";
            const category = stringValue(itemRecord, "selected_category_label");
            const price = stringValue(itemRecord, "price");
            const currency = stringValue(itemRecord, "currency");
            return [
              `${stringValue(itemRecord, "item_name")}${qty}`.trim(),
              category ? `Category: ${category}` : "",
              price ? `${currency || item.currency || "AED"} ${price}` : "",
            ].filter(Boolean).join(" / ");
          })
          .filter(Boolean);
        const groupName = stringValue(groupRecord, "group_name") || "Accessories";
        return names.length ? `${groupName}: ${names.join(", ")}` : "";
      })
      .filter(Boolean),
    linkedFamilySummary: linkedItems
      .map((entry) => {
        const record = recordEntries(entry);
        const label = stringValue(record, "label") || stringValue(record, "template_name");
        const variant = stringValue(record, "selected_variant");
        const category = stringValue(record, "selected_category");
        const dimension = stringValue(record, "dimension");
        const qty = stringValue(record, "qty");
        const unitPrice = stringValue(record, "unit_price");
        const currency = stringValue(record, "currency");
        const accessorySummary = Array.isArray(record.accessories)
          ? record.accessories
              .map((accessory) => {
                const accessoryRecord = recordEntries(accessory);
                return `${stringValue(accessoryRecord, "item_name")} x${stringValue(accessoryRecord, "qty")}`;
              })
              .filter(Boolean)
              .join(", ")
          : "";
        return [
          [label, variant, category, dimension].filter(Boolean).join(" / "),
          qty ? `Qty ${qty}` : "",
          unitPrice ? `${currency || item.currency || "AED"} ${unitPrice}` : "",
          accessorySummary ? `Accessories: ${accessorySummary}` : "",
        ].filter(Boolean).join(" | ");
      })
      .filter(Boolean),
    model: item.model_snapshot || stringValue(source, "template_name"),
    selectedOptionNames,
    size: item.size_snapshot || stringValue(recordEntries(source.desking), "dimension"),
    sourceCurrency: stringValue(sourcePriceReference, "original_source_currency") || stringValue(sourcePriceReference, "quotation_currency"),
    sourcePrice: stringValue(sourcePriceReference, "original_source_price") || stringValue(sourcePriceReference, "converted_quotation_price"),
    sourceTotalsSummary,
    convertedQuotePrice: stringValue(sourcePriceReference, "converted_quotation_price"),
    quoteCurrency: stringValue(sourcePriceReference, "quotation_currency") || item.currency || "AED",
    sourcePriceLabel: stringValue(sourcePriceReference, "source_price_label"),
    sourcePriceType: stringValue(sourcePriceReference, "source_price_type"),
    exchangeRatesSummary,
    convertedTotalAed: stringValue(currencyConversion, "converted_total_aed"),
    importantRequirements,
  };
}

function finishSelectionRows(value: unknown): FinishSelectionEditorRow[] {
  if (!Array.isArray(value)) return [];

  return value.filter((entry): entry is FinishSelectionEditorRow => typeof entry === "object" && entry !== null);
}

function sectionSubtotal(items: LocalQuotationItem[]) {
  return exactMoneyValue(
    items
      .filter((item) => item.is_active !== false)
      .filter((item) => !item.is_rate_only)
      .filter((item) => !item.is_optional || item.include_in_total === true)
      .filter((item) => !["note", "blank", "subtotal"].includes(item.item_type))
      .filter((item) => !["heading", "note", "no_quote"].includes(item.line_style))
      .reduce((total, item) => total + exactMoneyValue(item.net_total), 0),
  );
}

function isOptionalQuotationItem(item: Pick<LocalQuotationItem, "is_optional">) {
  return item.is_optional === true;
}

function OptionalBadge() {
  return (
    <span className="inline-flex items-center border border-red-300 bg-red-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-700">
      Optional
    </span>
  );
}

function RateOnlyBadge() {
  return (
    <span className="inline-flex items-center border border-sky-300 bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-sky-700">
      Rate Only
    </span>
  );
}

function itemCountsInLocalTotals(item: Pick<LocalQuotationItem, "include_in_total" | "is_optional" | "is_rate_only" | "line_style">) {
  return !item.is_rate_only && item.line_style !== "rate_only" && (!item.is_optional || item.include_in_total === true);
}

function netTotalPlaceholder(item: Pick<LocalQuotationItem, "include_in_total" | "is_optional" | "is_rate_only" | "line_style">) {
  if (item.is_rate_only || item.line_style === "rate_only") return "Rate Only";
  if (item.is_optional && item.include_in_total !== true) return "Optional";
  return null;
}

function orderedItemsWithOptionalChildren(items: LocalQuotationItem[], sectionId: string | null) {
  const ordered = orderedItems(items, sectionId);
  const childrenByParent = new Map<string, LocalQuotationItem[]>();
  const topLevel: LocalQuotationItem[] = [];

  for (const item of ordered) {
    if (item.is_optional && item.parent_item_id) {
      childrenByParent.set(item.parent_item_id, [...(childrenByParent.get(item.parent_item_id) ?? []), item]);
    } else {
      topLevel.push(item);
    }
  }

  return { childrenByParent, topLevel };
}

function localLayoutSettings(value: unknown): LocalLayoutSettings {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }

  return value as LocalLayoutSettings;
}

function specificationMetadataSettings(settingsValue: unknown) {
  const metadata = localLayoutSettings(settingsValue).specificationMetadata;

  return {
    title: metadata?.title !== false,
    size: metadata?.size !== false,
    finish: metadata?.finish === true,
    warranty: metadata?.warranty === true,
  };
}

function columnsForLayoutMode(layoutMode: string) {
  const standardProposal = [
    "manual_serial",
    "s_no",
    "code",
    "specified_image",
    "proposed_image",
    "specification",
    "origin",
    "model",
    "finish",
    "size",
    "warranty",
    "qty",
    "unit_price",
    "discount",
    "discount_percentage",
    "discount_amount",
    "net_price",
    "net_total",
    "supplier_name",
    "edit",
  ];
  const byLayout: Record<string, string[]> = {
    simple_proposal: [
      "manual_serial",
      "s_no",
      "code",
      "proposed_image",
      "specification",
      "qty",
      "unit_price",
      "net_total",
      "supplier_name",
      "edit",
    ],
    standard_proposal: standardProposal,
    comparison: [
      "manual_serial",
      "s_no",
      "specified_image",
      "proposed_image",
      "specification",
      "code",
      "qty",
      "unit_price",
      "discount",
      "discount_percentage",
      "discount_amount",
      "net_price",
      "net_total",
      "supplier_name",
      "edit",
    ],
    boq_schedule: [
      "manual_serial",
      "code",
      "specification",
      "model",
      "finish",
      "size",
      "origin",
      "warranty",
      "qty",
      "unit_price",
      "discount",
      "discount_percentage",
      "discount_amount",
      "net_price",
      "net_total",
      "supplier_name",
      "edit",
    ],
    internal_costing: standardProposal,
  };

  const selectedKeys = byLayout[layoutMode] ?? byLayout.standard_proposal;

  return selectedKeys.map((key): LocalBuilderColumn => {
    const baseColumn = allColumns.find((column) => column.key === key);
    if (!baseColumn) {
      throw new Error(`Unknown local quotation column: ${key}`);
    }

    if (key === "specification") {
      return {
        ...baseColumn,
        label: layoutMode === "boq_schedule" ? "Description" : "Specifications",
        defaultWidth: layoutMode === "standard_proposal" ? 500 : 420,
      };
    }

    if (key === "proposed_image" && layoutMode === "simple_proposal") {
      return {
        ...baseColumn,
        label: "Reference Image",
      };
    }

    if (key === "supplier_name") {
      return {
        ...baseColumn,
        defaultVisible: layoutMode === "internal_costing",
      };
    }

    return baseColumn;
  });
}

function columnByKey(key: string) {
  const column = allColumns.find((entry) => entry.key === key);
  if (!column) {
    throw new Error(`Unknown local quotation column: ${key}`);
  }

  return column;
}

function combineColumns(columns: LocalBuilderColumn[]) {
  const seen = new Set<string>();
  return columns.filter((column) => {
    if (seen.has(column.key)) return false;
    seen.add(column.key);
    return true;
  });
}

type LocalInternalItemMetadata = {
  internalNotes?: string | null;
  supplierNotes?: string | null;
  costPrice?: number | null;
  deliveryLeadTime?: string | null;
  internalStatus?: string | null;
  internalColumnValues?: Record<string, string | null>;
};

function customPrintableColumnValues(item: LocalQuotationItem) {
  const cellLayout = recordEntries(item.cell_layout);
  const printableValues = recordEntries(cellLayout.customPrintableColumnValues);

  return Object.fromEntries(
    Object.entries(printableValues).map(([key, value]) => {
      if (typeof value === "string") return [key, value];
      if (typeof value === "number" && Number.isFinite(value)) return [key, String(value)];
      return [key, ""];
    }),
  ) as Record<string, string>;
}

function internalMetadataTextValue(record: Record<string, unknown>, key: string) {
  if (!Object.prototype.hasOwnProperty.call(record, key)) {
    return null;
  }

  const value = record[key];
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function internalItemMetadata(item: LocalQuotationItem): LocalInternalItemMetadata {
  const cellLayout = recordEntries(item.cell_layout);
  const internal = recordEntries(cellLayout.internal);
  const costPrice = Number(internal.costPrice);
  const rawInternalColumnValues = recordEntries(internal.internalColumnValues);
  const internalColumnValues = Object.fromEntries(
    Object.entries(rawInternalColumnValues).map(([key, value]) => {
      if (typeof value === "string") return [key, value];
      if (typeof value === "number" && Number.isFinite(value)) return [key, String(value)];
      return [key, null];
    }),
  );

  return {
    internalNotes: internalMetadataTextValue(internal, "internalNotes") ?? item.notes ?? null,
    supplierNotes: internalMetadataTextValue(internal, "supplierNotes") ?? item.supplier_notes_snapshot ?? null,
    costPrice: Number.isFinite(costPrice) ? costPrice : (Number.isFinite(Number(item.internal_cost)) ? Number(item.internal_cost) : null),
    deliveryLeadTime: internalMetadataTextValue(internal, "deliveryLeadTime"),
    internalStatus: internalMetadataTextValue(internal, "internalStatus"),
    internalColumnValues,
  };
}

function updateItemInternalMetadata(
  item: LocalQuotationItem,
  patch: Partial<LocalInternalItemMetadata>,
): Partial<LocalQuotationItem> {
  const cellLayout = recordEntries(item.cell_layout);
  const internal = recordEntries(cellLayout.internal);
  const internalColumnValues = recordEntries(internal.internalColumnValues);

  return {
    ...(Object.prototype.hasOwnProperty.call(patch, "internalNotes")
      ? { notes: patch.internalNotes ?? null }
      : {}),
    cell_layout: {
      ...cellLayout,
      internal: {
        ...internal,
        ...(Object.prototype.hasOwnProperty.call(patch, "internalNotes")
          ? { internalNotes: patch.internalNotes ?? null }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(patch, "supplierNotes")
          ? { supplierNotes: patch.supplierNotes ?? null }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(patch, "costPrice")
          ? { costPrice: patch.costPrice ?? null }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(patch, "deliveryLeadTime")
          ? { deliveryLeadTime: patch.deliveryLeadTime ?? null }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(patch, "internalStatus")
          ? { internalStatus: patch.internalStatus ?? null }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(patch, "internalColumnValues")
          ? {
            internalColumnValues: {
              ...internalColumnValues,
              ...patch.internalColumnValues,
            },
          }
          : {}),
      },
    },
  };
}

function internalCustomColumnValue(
  item: LocalQuotationItem,
  columnId: string,
) {
  return internalItemMetadata(item).internalColumnValues?.[columnId] ?? "";
}

function updateItemInternalCustomColumnValue(
  item: LocalQuotationItem,
  columnId: string,
  value: string,
): Partial<LocalQuotationItem> {
  return updateItemInternalMetadata(item, {
    internalColumnValues: {
      [columnId]: value,
    },
  });
}

function customPrintableColumnValue(
  item: LocalQuotationItem,
  columnId: string,
) {
  return customPrintableColumnValues(item)[columnId] ?? "";
}

function updateItemCustomPrintableColumnValue(
  item: LocalQuotationItem,
  columnId: string,
  value: string,
): Partial<LocalQuotationItem> {
  const cellLayout = recordEntries(item.cell_layout);
  const printableValues = recordEntries(cellLayout.customPrintableColumnValues);

  return {
    cell_layout: {
      ...cellLayout,
      customPrintableColumnValues: {
        ...printableValues,
        [columnId]: value,
      },
    },
  };
}

function internalMarginValues(netPrice: number, costPrice: number | null) {
  if (!Number.isFinite(Number(costPrice))) {
    return {
      amount: null,
      percent: null,
    };
  }

  const safeCostPrice = Number(costPrice);
  const amount = exactMoneyValue(netPrice - safeCostPrice);
  const percent = netPrice > 0
    ? exactMoneyValue(amount / netPrice * 100)
    : null;

  return {
    amount,
    percent,
  };
}

function exactMoneyValue(value: unknown) {
  const number = Number(value);
  const safeValue = Number.isFinite(number) ? number : 0;

  return Math.round(safeValue * 100) / 100;
}

function tableNumberValue(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function formatTableNumber(value: unknown) {
  return tableNumberValue(value).toLocaleString("en-US", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  });
}

function formatWorkspaceMoney(currency: string | null | undefined, value: unknown, pricingRule?: PricingRule) {
  const exact = exactMoneyValue(value);
  return formatMoney(currency, exact, {
    maximumFractionDigits: 2,
    minimumFractionDigits: pricingRule === "whole_aed_v1" && !Number.isInteger(exact) ? 2 : 0,
  });
}

function normalizedRowQty(item: LocalQuotationItem, value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return item.item_type === "blank" || item.item_type === "note" ? 0 : 1;
  }

  const wholeNumber = Math.max(Math.round(parsed), 0);
  if (item.item_type === "blank" || item.item_type === "note") {
    return wholeNumber;
  }

  return Math.max(wholeNumber, 1);
}

function normalizedDiscountType(value: unknown) {
  return value === "percent" ? "percent" : value === "amount" ? "amount" : "none";
}

function readPriceRoundingMetadata(workspace: LocalQuotationWorkspace): PriceRoundingMetadata {
  const metadata = (workspace.metadata ?? {}) as Record<string, unknown>;
  const rounding = (metadata.price_rounding ?? {}) as Record<string, unknown>;
  const roundedNetPricesRecord = (rounding.rounded_net_prices ?? {}) as Record<string, unknown>;
  const roundedNetPrices = Object.fromEntries(
    Object.entries(roundedNetPricesRecord).filter(([, value]) => Number.isFinite(Number(value))),
  ) as Record<string, number>;
  const adjustmentsByItem = Object.fromEntries(
    Object.entries((rounding.adjustments_by_item ?? {}) as Record<string, unknown>)
      .filter(([, value]) => Number.isFinite(Number(value)))
      .map(([id, value]) => [id, Number(value)]),
  );

  return {
    rounded_net_prices: roundedNetPrices,
    adjustments_by_item: adjustmentsByItem,
    adjustment: Number.isFinite(Number(rounding.adjustment)) ? Number(rounding.adjustment) : 0,
    step: Number.isFinite(Number(rounding.step)) ? Number(rounding.step) : null,
    last_applied_step: Number.isFinite(Number(rounding.last_applied_step)) ? Number(rounding.last_applied_step) : null,
    applied_at: typeof rounding.applied_at === "string" ? rounding.applied_at : null,
    mode: "nearest",
  };
}

function withPriceRoundingMetadata(workspace: LocalQuotationWorkspace, nextRounding: PriceRoundingMetadata): LocalQuotationWorkspace {
  const currentMetadata = (workspace.metadata ?? {}) as Record<string, unknown>;
  return {
    ...workspace,
    metadata: {
      ...currentMetadata,
      price_rounding: nextRounding,
    },
  };
}

function roundToNearestStep(value: number, step: number) {
  if (!Number.isFinite(step) || step <= 0) return exactMoneyValue(value);
  return exactMoneyValue(Math.round(value / step) * step);
}

function InsertSectionRow({
  canManage,
  onAddMain,
  onAddSub,
  totalColumns,
}: {
  canManage: boolean;
  onAddMain: () => void;
  onAddSub: () => void;
  totalColumns: number;
}) {
  if (!canManage) return null;

  return (
    <tr>
      <td colSpan={totalColumns} className="border-0 bg-white px-3 py-2">
        <div className="flex items-center gap-3 text-[11px] font-semibold text-zinc-500">
          <span className="h-px flex-1 bg-zinc-200" />
          <div className="flex flex-wrap items-center gap-2 border border-dashed border-zinc-300 bg-white px-3 py-1">
            <span>+ Add section here</span>
            <button type="button" onClick={onAddSub} className="border border-zinc-300 bg-zinc-50 px-2 py-1 text-[10px] text-zinc-700 hover:border-emerald-900 hover:text-emerald-900">Sub Section</button>
            <button type="button" onClick={onAddMain} className="border border-zinc-300 bg-zinc-50 px-2 py-1 text-[10px] text-zinc-700 hover:border-emerald-900 hover:text-emerald-900">Main Section</button>
          </div>
          <span className="h-px flex-1 bg-zinc-200" />
        </div>
      </td>
    </tr>
  );
}

function SectionTotalRow({ currency, total, totalColumns, pricingRule }: { currency: string; total: number; totalColumns: number; pricingRule: PricingRule }) {
  return (
    <tr>
      <td colSpan={totalColumns} className="border border-zinc-300 bg-zinc-50 px-3 py-2 text-right text-xs font-bold uppercase tracking-wide text-zinc-700">
        <span className="mr-4 text-zinc-500">Section Total</span>
        <span className="text-zinc-950">{formatWorkspaceMoney(currency, total, pricingRule)}</span>
      </td>
    </tr>
  );
}

function MainSectionTotalRow({ currency, label, total, totalColumns, pricingRule }: { currency: string; label: string; total: number; totalColumns: number; pricingRule: PricingRule }) {
  return (
    <tr>
      <td colSpan={totalColumns} className="border border-zinc-950 bg-zinc-950 px-3 py-2 text-right text-sm font-bold uppercase tracking-wide text-white">
        <span className="mr-4">{label || "Main Section"} Total</span>
        <span>{formatWorkspaceMoney(currency, total, pricingRule)}</span>
      </td>
    </tr>
  );
}

export function LocalQuotationBuilder({
  canManageProductLibrary,
  canWriteQuotation = false,
  savedBrands = [],
  clientName,
  defaultCurrencyRates = {},
  documentSetupAction,
  preSendFacts,
  initialWorkspace,
  materialGroups,
  materials,
  productBrands,
  productCategories,
  productComponents,
  productLinkedFamilies,
  productTemplates: baseProductTemplates,
  projectName,
  supplierPresentations = null,
  supplierLoadState = "unavailable",
  templateMaterialGroupItems: loadedMaterialGroupItems,
  templateMaterialGroups: loadedMaterialGroups,
}: {
  canManageProductLibrary: boolean;
  canWriteQuotation?: boolean;
  /** Active names of the saved client-brand list. */
  savedBrands?: SavedBrand[];
  clientName: string;
  defaultCurrencyRates?: Record<string, string>;
  documentSetupAction?: ReactElement<{ blockSaveReason?: string }>;
  /** Document setup facts for the read-only pre-send checks (omit to skip those checks). */
  preSendFacts?: PreSendDocument | null;
  initialWorkspace: LocalQuotationWorkspace;
  materialGroups: FinishMaterialGroup[];
  materials: FinishMaterial[];
  productBrands: ProductLibraryBrand[];
  productCategories: ProductLibraryCategory[];
  productComponents: ProductLibraryComponent[];
  productLinkedFamilies: ProductLibraryLinkedFamily[];
  productTemplates: ProductLibraryTemplate[];
  projectName: string;
  supplierPresentations?: Record<string, NonNullable<ProductLibraryTemplate["supplier_family_price_presentation"]> | null> | null;
  supplierLoadState?: "loaded" | "unavailable";
  templateMaterialGroupItems: ProductTemplateMaterialGroupItemLink[];
  templateMaterialGroups: ProductTemplateMaterialGroupLink[];
}) {
  const productTemplates = useMemo(
    () => baseProductTemplates.map((template) => ({
      ...template,
      supplier_family_price_presentation: supplierPresentations?.[template.id] ?? undefined,
      supplier_family_price_load_state: supplierLoadState === "loaded" && supplierPresentations && Object.hasOwn(supplierPresentations, template.id) ? "loaded" as const : "unavailable" as const,
    })),
    [baseProductTemplates, supplierPresentations, supplierLoadState],
  );
  // Links saved from the product popup, shown without reloading the page.
  const [addedMaterialLinks, setAddedMaterialLinks] = useState<SavedMaterialGroupLink[]>([]);
  const { links: templateMaterialGroups, items: templateMaterialGroupItems } = useMemo(
    () => mergeMaterialGroupLinks(loadedMaterialGroups, loadedMaterialGroupItems, addedMaterialLinks),
    [loadedMaterialGroups, loadedMaterialGroupItems, addedMaterialLinks],
  );
  const keepMaterialLink = (saved: SavedMaterialGroupLink) => setAddedMaterialLinks((current) => [...current, saved]);
  const [workspace, setWorkspace] = useState(initialWorkspace);
  const [reconfiguring, setReconfiguring] = useState<ReconfigureTarget | null>(null);
  const [historyPast, setHistoryPast] = useState<LocalQuotationWorkspace[]>([]);
  const [historyFuture, setHistoryFuture] = useState<LocalQuotationWorkspace[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [localDraftSaved, setLocalDraftSaved] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error" | "conflict" | "uncertain">("idle");
  const [localPersistenceError, setLocalPersistenceError] = useState("");
  const [hydrationRetry, setHydrationRetry] = useState(0);
  const [saveMessage, setSaveMessage] = useState("");
  const [view, setView] = useState<BuilderView>("client");
  const [, setRecentEditedRowId] = useState<string | null>(null);
  const [editingOriginCellId, setEditingOriginCellId] = useState<string | null>(null);
  const [detailsModalRowId, setDetailsModalRowId] = useState<string | null>(null);
  const detailsPanelRef = useRef<HTMLElement | null>(null);
  const [collapsedOptionalParentIds, setCollapsedOptionalParentIds] = useState<Set<string>>(() => new Set());
  // Display-only view state (plain React state: never saved, reset on reload, not part of undo/redo or any export).
  const [compactRows, setCompactRows] = useState(false);
  const [specExpandedRowIds, setSpecExpandedRowIds] = useState<Set<string>>(() => new Set());
  // A collapsed section remembers its size (items + sub sections) when it was folded; it opens by itself when something is added.
  const [collapsedSections, setCollapsedSections] = useState<Map<string, number>>(() => new Map());
  // Bulk row selection: plain React state (never saved, not in the workspace or the undo history); cleared after every bulk action.
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const lastSelectedRowIdRef = useRef<string | null>(null);
  const [bulkPercentText, setBulkPercentText] = useState("");
  const [bulkMoveTarget, setBulkMoveTarget] = useState("");
  const [bulkConfirmingDelete, setBulkConfirmingDelete] = useState(false);
  const [bulkMessage, setBulkMessage] = useState("");
  const [clientBrandOpen, setClientBrandOpen] = useState(false);
  const [addedBrands, setAddedBrands] = useState<SavedBrand[]>([]);
  const [saveLibraryChoiceRowId, setSaveLibraryChoiceRowId] = useState<string | null>(null);
  const [saveLibraryMode, setSaveLibraryMode] = useState<"new" | "existing">("new");
  const [saveLibraryTemplateSearch, setSaveLibraryTemplateSearch] = useState("");
  const [saveLibraryTemplateId, setSaveLibraryTemplateId] = useState("");
  const [quoteDetailsOpen, setQuoteDetailsOpen] = useState(false);
  const [addInternalColumnOpen, setAddInternalColumnOpen] = useState(false);
  const [newInternalColumnName, setNewInternalColumnName] = useState("");
  const [newInternalColumnType, setNewInternalColumnType] = useState<LocalInternalCustomColumnType>("text");
  const [addPrintableColumnOpen, setAddPrintableColumnOpen] = useState(false);
  const [newPrintableColumnName, setNewPrintableColumnName] = useState("");
  const [newPrintableColumnType, setNewPrintableColumnType] = useState<LocalCustomPrintableColumnType>("text");
  const [newPrintableColumnWidth, setNewPrintableColumnWidth] = useState("160");
  const [newPrintableColumnShowInClient, setNewPrintableColumnShowInClient] = useState(true);
  const [newPrintableColumnShowInInternal, setNewPrintableColumnShowInInternal] = useState(true);
  const [roundingStepInput, setRoundingStepInput] = useState("5");
  const [openToolbarDropdown, setOpenToolbarDropdown] = useState<"downloads" | "columns" | "more" | "checks" | null>(null);
  const [mobileToolbarExpanded, setMobileToolbarExpanded] = useState(true);
  const [mobileBuilderTab, setMobileBuilderTab] = useState<"details" | "items" | "summary">("items");
  const [mobileDetailsExpanded, setMobileDetailsExpanded] = useState(false);
  const [mobileImageItemId, setMobileImageItemId] = useState<string | null>(null);
  const [mobileMoreItemId, setMobileMoreItemId] = useState<string | null>(null);
  const [mobileSectionMoreId, setMobileSectionMoreId] = useState<string | null>(null);
  const [copiedRowClipboard, setCopiedRowClipboard] = useState<LocalRowClipboardPayload | null>(null);
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const isPending = isPublishing;
  const router = useRouter();
  const [conflictStep, setConflictStep] = useState<"load" | "keep" | null>(null);
  const [conflictDiff, setConflictDiff] = useState<DifferenceSummary | null>(null);
  // Latest server workspace delivered by the server component; router.refresh() hands us a new object.
  const serverWorkspaceRef = useRef(initialWorkspace);
  const serverRefreshWaiterRef = useRef<{ previous: LocalQuotationWorkspace; resolve: (value: LocalQuotationWorkspace) => void } | null>(null);
  const publicationBusyRef = useRef(false);
  const lastFocusVersionCheckRef = useRef<number | null>(null);
  const hydratedQuotationRef = useRef<string | null>(null);
  const persistenceChainRef = useRef<Promise<void>>(Promise.resolve());
  const importRef = useRef<HTMLInputElement | null>(null);
  const lastPersistedSignatureRef = useRef<string | null>(null);
  const cleanRefreshSignatureRef = useRef<string | null>(null);
  const historyGroupRef = useRef<{ key: string; timestamp: number } | null>(null);
  const historyBatchRef = useRef<string | null>(null);
  const clientSnapshot = (workspace.client_snapshot ?? {}) as Record<string, unknown>;
  const projectSnapshot = (workspace.project_snapshot ?? {}) as Record<string, unknown>;
  const quotationSnapshot = ((workspace.header_snapshot ?? {}) as { quotation?: Record<string, unknown> }).quotation ?? {};
  const currentClientName = clientName || stringValue(clientSnapshot, "company_name") || "-";
  const currentProjectName = stringValue(projectSnapshot, "project_name") || projectName || "-";
  const currentProjectReference = formatProjectReferenceDisplay({
    project_number: stringValue(projectSnapshot, "project_number"),
    project_code: stringValue(projectSnapshot, "project_code"),
    project_year: stringValue(projectSnapshot, "project_year"),
  });
  const currentProjectDisplay = [currentProjectName === "-" ? "" : currentProjectName, currentProjectReference].filter(Boolean).join(" - ") || "-";
  const currentDocumentNumber = formatQuotationDocumentNumberDisplay({
    quotation_no: workspace.quotation_no,
    legacy_reference: stringValue(quotationSnapshot, "legacy_reference"),
    option_no: tableNumberValue(quotationSnapshot.option_no) || undefined,
    revision_no: tableNumberValue(quotationSnapshot.revision_no) || undefined,
    project_number: stringValue(projectSnapshot, "project_number"),
    project_code: stringValue(projectSnapshot, "project_code"),
    project_year: stringValue(projectSnapshot, "project_year"),
  });
  const currentQuotationFolderNumber = quotationFolderNumberFromQuotationNumber(workspace.quotation_no);
  const workspaceSignature = useMemo(() => stableSerialize(workspace), [workspace]);
  const currentSignatureRef = useRef(workspaceSignature);
  currentSignatureRef.current = workspaceSignature;

  // Serialize writes so an older save cannot finish after and replace a newer draft.
  function persistWorkspace(document: LocalQuotationWorkspace) {
    const task = persistenceChainRef.current.catch(() => undefined).then(() => saveWorkspaceDocument(document));
    persistenceChainRef.current = task;
    return task;
  }

  useEffect(() => {
    let cancelled = false;

    if (hydratedQuotationRef.current === initialWorkspace.server_quotation_id) return;
    void (async () => {
      try {
        const existing = await getWorkspaceDocument(initialWorkspace.server_quotation_id);

        if (cancelled) return;

        if (existing) {
          validateWorkspace(existing, initialWorkspace.server_quotation_id);
          // Dirty drafts and uncertain attempts are never replaced by a refresh; a clean draft adopts the
          // latest server workspace together with its verified baseVersion.
          const { workspace: syncedWorkspace, serverNewer } = reconcileOpenedWorkspace(existing, initialWorkspace);
          lastPersistedSignatureRef.current = stableSerialize(existing);
          setWorkspace(syncedWorkspace);
          setHistoryPast([]);
          setHistoryFuture([]);
          historyGroupRef.current = null;
          setLocalDraftSaved(stableSerialize(existing) === stableSerialize(syncedWorkspace));
          if (publicationMetadata(existing).pending) {
            setSaveState("uncertain");
            setSaveMessage("An earlier save has no durable acknowledgement. Your local draft is kept. Save to Software retries that same attempt.");
          } else if (serverNewer) {
            setSaveState("conflict");
          }
        } else {
          await persistWorkspace(initialWorkspace);
          if (cancelled) return;
          lastPersistedSignatureRef.current = stableSerialize(initialWorkspace);
          setHistoryPast([]);
          setHistoryFuture([]);
          historyGroupRef.current = null;
          setLocalDraftSaved(true);
        }

        if (!cancelled) {
          hydratedQuotationRef.current = initialWorkspace.server_quotation_id;
          setLocalPersistenceError("");
          setHydrated(true);
        }
      } catch (error) {
        if (!cancelled) {
          setLocalDraftSaved(false);
          setLocalPersistenceError(`Could not open/save the local draft. Existing storage has not been replaced. ${error instanceof Error ? error.message : "Storage unavailable."}`);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [initialWorkspace, hydrationRetry]);

  const adoptRefreshedWorkspace = useEffectEvent((server: LocalQuotationWorkspace) => {
    if (!hydrated || publicationBusyRef.current || !shouldAdoptRefreshedServerWorkspace(workspace, server)) return;
    const refreshed = adoptServerWorkspace(workspace, server);
    // A clean server snapshot can be fetched again. Avoid overwriting another tab's local draft.
    cleanRefreshSignatureRef.current = stableSerialize(refreshed);
    setWorkspace(refreshed);
    setHistoryPast([]);
    setHistoryFuture([]);
    historyGroupRef.current = null;
    setConflictStep(null);
    setConflictDiff(null);
    setSaveState("idle");
    setSaveMessage("");
  });

  useLayoutEffect(() => {
    const previousServerWorkspace = serverWorkspaceRef.current;
    if (previousServerWorkspace === initialWorkspace) return;
    serverWorkspaceRef.current = initialWorkspace;
    const waiter = serverRefreshWaiterRef.current;
    if (waiter && waiter.previous !== initialWorkspace) {
      serverRefreshWaiterRef.current = null;
      waiter.resolve(initialWorkspace);
      return;
    }
    // A new prop object may contain the same server version from before our own publish.
    if (publicationMetadata(previousServerWorkspace).baseVersion === publicationMetadata(initialWorkspace).baseVersion) return;
    adoptRefreshedWorkspace(initialWorkspace);
  }, [initialWorkspace]);

  useEffect(() => {
    const { baseVersion, pending } = publicationMetadata(workspace);
    if (!hydrated || workspace.has_unsaved_changes || pending) return;
    const controller = new AbortController();

    async function refreshCleanWorkspace() {
      const now = performance.now();
      if (!navigator.onLine || publicationBusyRef.current || !canCheckWorkspaceOnFocus(now, lastFocusVersionCheckRef.current)) return;
      lastFocusVersionCheckRef.current = now;
      try {
        // Use the same RLS-scoped version read as the server page, including when the quotation was locked.
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
        const { data, error } = await createBrowserSupabase()
          .from("quotations")
          .select("workspace_version")
          .eq("id", workspace.server_quotation_id)
          .abortSignal(signal)
          .maybeSingle();
        if (!signal.aborted && !error && !publicationBusyRef.current && shouldRefreshWorkspaceForVersion(baseVersion, data?.workspace_version)) {
          router.refresh();
        }
      } catch {
        // A failed background check leaves the open workspace as it is.
      }
    }
    window.addEventListener("focus", refreshCleanWorkspace);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refreshCleanWorkspace);
    };
  }, [hydrated, router, workspace]);

  useEffect(() => {
    if (!hydrated) return;
    if (workspaceSignature === lastPersistedSignatureRef.current) return;
    if (workspaceSignature === cleanRefreshSignatureRef.current) return;

    const timeout = window.setTimeout(() => {
      void persistWorkspace(workspace).then(() => {
        lastPersistedSignatureRef.current = workspaceSignature;
        setLocalDraftSaved(currentSignatureRef.current === workspaceSignature);
        setLocalPersistenceError("");
      }).catch((error) => {
        setLocalDraftSaved(false);
        setLocalPersistenceError(`Not saved locally. Keep this page open and export a JSON backup. ${error instanceof Error ? error.message : "Storage unavailable."}`);
      });
    }, 200);

    return () => window.clearTimeout(timeout);
  }, [hydrated, workspace, workspaceSignature]);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!workspace.has_unsaved_changes && !publicationMetadata(workspace).pending && localDraftSaved && !localPersistenceError) return;
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [workspace, localDraftSaved, localPersistenceError]);

  // Row details side panel (non-modal): Escape closes it, focus moves into the panel on open and comes back to the row's edit
  // button on close. There is no backdrop and no page scroll lock: the table stays visible, bright and clickable.
  // Nothing typed is lost: edits already apply through updateItem as you type.
  const detailsPanelOpen = detailsModalRowId !== null;
  const saveLibraryChoiceOpenRef = useRef(false);
  saveLibraryChoiceOpenRef.current = saveLibraryChoiceRowId !== null;
  useEffect(() => {
    if (!detailsPanelOpen) return;
    const rowId = detailsModalRowId;
    const frame = window.requestAnimationFrame(() => detailsPanelRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || saveLibraryChoiceOpenRef.current) return;
      setDetailsModalRowId(null);
      setSaveLibraryChoiceRowId(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      window.cancelAnimationFrame(frame);
      if (rowId) focusDetailsTrigger(rowId);
    };
    // Row changes (previous / next) keep the panel open: only open/close re-runs this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailsPanelOpen]);

  // When the panel opens and when the row changes (previous / next), the edited row is scrolled into view.
  useEffect(() => {
    if (!detailsModalRowId) return;
    const rowId = detailsModalRowId;
    const frame = window.requestAnimationFrame(() => scrollDetailsRowIntoView(rowId));
    return () => window.cancelAnimationFrame(frame);
  }, [detailsModalRowId]);

  useEffect(() => {
    function syncClipboard() {
      setCopiedRowClipboard(readLocalRowClipboard());
    }

    syncClipboard();
    window.addEventListener("storage", syncClipboard);
    window.addEventListener(localRowClipboardEvent, syncClipboard);

    return () => {
      window.removeEventListener("storage", syncClipboard);
      window.removeEventListener(localRowClipboardEvent, syncClipboard);
    };
  }, []);

  const orderedSectionRows = useMemo(() => orderedSections(workspace.sections), [workspace.sections]);
  const sectionsById = useMemo(() => new Map(orderedSectionRows.map((section) => [section.id, section])), [orderedSectionRows]);
  const childrenByParent = useMemo(() => {
    const map = new Map<string, LocalQuotationSection[]>();
    for (const section of orderedSectionRows) {
      if (section.section_kind !== "sub" || !section.parent_section_id) continue;
      map.set(section.parent_section_id, [...(map.get(section.parent_section_id) ?? []), section]);
    }
    return map;
  }, [orderedSectionRows]);
  const displaySections = useMemo(() => {
    const rows: Array<LocalQuotationSection & { renderAsMainOnly?: boolean }> = [];

    for (const section of orderedSectionRows) {
      if (section.section_kind === "main") {
        rows.push({ ...section, renderAsMainOnly: true });
        for (const child of childrenByParent.get(section.id) ?? []) {
          rows.push(child);
        }
        continue;
      }

      if (section.parent_section_id && sectionsById.get(section.parent_section_id)?.section_kind === "main") {
        continue;
      }

      rows.push(section);
    }

    return rows;
  }, [childrenByParent, orderedSectionRows, sectionsById]);
  const sectionTotalById = useMemo(() => {
    const map = new Map<string, number>();
    for (const section of orderedSectionRows) {
      map.set(section.id, sectionSubtotal(orderedItems(workspace.items, section.id)));
    }
    return map;
  }, [orderedSectionRows, workspace.items]);
  const mainSectionTotalById = useMemo(() => {
    const map = new Map<string, number>();
    for (const section of orderedSectionRows.filter((entry) => entry.section_kind === "main")) {
      const children = childrenByParent.get(section.id) ?? [];
      const total = children.length
        ? children.reduce((sum, child) => sum + (sectionTotalById.get(child.id) ?? 0), 0)
        : sectionTotalById.get(section.id) ?? 0;
      map.set(section.id, total);
    }
    return map;
  }, [childrenByParent, orderedSectionRows, sectionTotalById]);
  const { sectionSizeById, sectionItemCountById } = useMemo(() => {
    const own = new Map<string, number>();
    for (const item of workspace.items) if (item.section_id) own.set(item.section_id, (own.get(item.section_id) ?? 0) + 1);
    const size = new Map<string, number>();
    const items = new Map<string, number>();
    for (const section of orderedSectionRows) {
      const children = section.section_kind === "main" ? childrenByParent.get(section.id) ?? [] : [];
      items.set(section.id, (own.get(section.id) ?? 0) + children.reduce((sum, child) => sum + (own.get(child.id) ?? 0), 0));
      size.set(section.id, (items.get(section.id) ?? 0) + children.length);
    }
    return { sectionSizeById: size, sectionItemCountById: items };
  }, [childrenByParent, orderedSectionRows, workspace.items]);
  const isSectionCollapsed = (sectionId: string) => collapsedSections.has(sectionId) && (sectionSizeById.get(sectionId) ?? 0) <= (collapsedSections.get(sectionId) ?? 0);
  // Something was added to a collapsed section: forget the fold (adjusted while rendering, no effect).
  const grownCollapsedIds = [...collapsedSections].filter(([id, size]) => (sectionSizeById.get(id) ?? 0) > size).map(([id]) => id);
  if (grownCollapsedIds.length) {
    setCollapsedSections((current) => {
      const next = new Map(current);
      for (const id of grownCollapsedIds) next.delete(id);
      return next;
    });
  }
  const toggleSectionCollapsed = (sectionId: string) =>
    setCollapsedSections((current) => {
      const next = new Map(current);
      if (isSectionCollapsed(sectionId)) next.delete(sectionId); else next.set(sectionId, sectionSizeById.get(sectionId) ?? 0);
      return next;
    });
  const collapseAllSections = () => setCollapsedSections(new Map(orderedSectionRows.map((section) => [section.id, sectionSizeById.get(section.id) ?? 0])));
  const expandAllSections = () => setCollapsedSections(new Map());
  const rowSerialByItemId = useMemo(() => {
    // The S. No. shown for each counted row, in display order (the same rule the table used while rendering, now independent of folded sections).
    const map = new Map<string, number>();
    let next = 0;
    for (const section of displaySections) {
      if (section.renderAsMainOnly) continue;
      const { childrenByParent: optionalKids, topLevel } = orderedItemsWithOptionalChildren(workspace.items, section.id);
      for (const item of topLevel) {
        if (isSerialCountedLine(item)) map.set(item.id, ++next);
        if (collapsedOptionalParentIds.has(item.id)) continue;
        for (const child of optionalKids.get(item.id) ?? []) if (isSerialCountedLine(child)) map.set(child.id, ++next);
      }
    }
    return map;
  }, [collapsedOptionalParentIds, displaySections, workspace.items]);
  // Pre-send reminders: read-only, recomputed from the in-memory workspace (one pass over the rows; no storage, nothing saved).
  const preSendChecks = useMemo(() => runPreSendChecks({
    rows: preSendRowsFromWorkspace(workspace, rowSerialByItemId, itemCountsInLocalTotals),
    sections: orderedSectionRows
      .filter((section) => !(section.section_kind === "main" && (childrenByParent.get(section.id)?.length ?? 0) > 0))
      .map((section) => ({ id: section.id, title: section.section_title, itemCount: sectionItemCountById.get(section.id) ?? 0 })),
    finalTotal: workspace.totals.grand_total,
    document: preSendFacts ?? null,
  }), [childrenByParent, orderedSectionRows, preSendFacts, rowSerialByItemId, sectionItemCountById, workspace]);
  const preSendErrorCount = preSendChecks.filter((check) => check.severity === "error").length;
  const preSendWarningCount = preSendChecks.length - preSendErrorCount;
  function goToCheckTarget(target: PreSendTarget | undefined) {
    setOpenToolbarDropdown(null);
    if (!target) return;
    if (target.kind === "document") {
      // The existing Document Setup button owns that dialog: press it.
      window.requestAnimationFrame(() => {
        Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.trim() === "Document Setup")?.click();
      });
      return;
    }
    const sectionId = target.kind === "section" ? target.id : workspace.items.find((item) => item.id === target.id)?.section_id;
    if (sectionId) {
      // Open the section (and its main section) first if it is folded.
      const parentId = sectionsById.get(sectionId)?.parent_section_id;
      setCollapsedSections((current) => {
        const next = new Map(current);
        next.delete(sectionId);
        if (parentId) next.delete(parentId);
        return next;
      });
    }
    const selector = target.kind === "section" ? `[data-section-id="${target.id}"]` : `[data-row-id="${target.id}"]`;
    window.setTimeout(() => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element) return;
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      element.style.outline = "3px solid #f59e0b";
      element.style.outlineOffset = "-3px";
      window.setTimeout(() => { element.style.outline = ""; element.style.outlineOffset = ""; }, 1800);
    }, 80);
  }
  const sectionCollapseControl = (sectionId: string, tone: "dark" | "light") => {
    const collapsed = isSectionCollapsed(sectionId);
    const count = sectionItemCountById.get(sectionId) ?? 0;
    return (
      <>
        <button
          type="button"
          onClick={() => toggleSectionCollapsed(sectionId)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand section" : "Collapse section"}
          title={collapsed ? "Expand section" : "Collapse section"}
          className={`h-6 w-6 shrink-0 border text-[11px] font-bold normal-case leading-none ${tone === "dark" ? "border-white/30 text-white hover:bg-white/10" : "border-zinc-300 bg-white text-zinc-700 hover:border-emerald-900 hover:text-emerald-900"}`}
        >
          {collapsed ? "▸" : "▾"}
        </button>
        {collapsed ? <span className="shrink-0 text-[11px] font-normal normal-case opacity-70">{count} {count === 1 ? "item" : "items"}</span> : null}
      </>
    );
  };
  // ── Bulk row actions (local builder only). Every action runs the existing row helpers inside ONE history step. ──
  const selectableRowIds = useMemo(() => [...rowSerialByItemId.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id), [rowSerialByItemId]);
  const visibleSelectableRowIds = useMemo(() => {
    const itemSection = new Map(workspace.items.map((item) => [item.id, item.section_id]));
    return selectableRowIds.filter((id) => {
      const sectionId = itemSection.get(id);
      if (!sectionId) return true;
      const parentId = sectionsById.get(sectionId)?.parent_section_id;
      const folded = (id: string) => collapsedSections.has(id) && (sectionSizeById.get(id) ?? 0) <= (collapsedSections.get(id) ?? 0);
      return !folded(sectionId) && !(parentId && folded(parentId));
    });
  }, [selectableRowIds, workspace.items, sectionsById, collapsedSections, sectionSizeById]);
  const activeSelectedIds = selectableRowIds.filter((id) => selectedRowIds.has(id));
  const bulkDelete = bulkDeletePlan(workspace.items, new Set(activeSelectedIds));
  const bulkMoveSections = orderedSectionRows
    .filter((section) => !(section.section_kind === "main" && (childrenByParent.get(section.id)?.length ?? 0) > 0))
    .map((section) => {
      const parent = section.parent_section_id ? sectionsById.get(section.parent_section_id) : null;
      const title = section.section_title.trim() || "Untitled section";
      return { id: section.id, label: parent ? `${parent.section_title.trim() || "Main section"} / ${title}` : title };
    });
  function toggleRowSelected(itemId: string, withRange: boolean) {
    setBulkConfirmingDelete(false);
    setSelectedRowIds((current) => {
      const next = new Set(current);
      const anchor = lastSelectedRowIdRef.current;
      const from = anchor ? visibleSelectableRowIds.indexOf(anchor) : -1;
      const to = visibleSelectableRowIds.indexOf(itemId);
      if (withRange && from >= 0 && to >= 0) {
        for (const id of visibleSelectableRowIds.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(id);
      } else if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
    lastSelectedRowIdRef.current = itemId;
  }
  function setSectionSelected(sectionId: string, selected: boolean) {
    const ids = visibleSelectableRowIds.filter((id) => workspace.items.find((item) => item.id === id)?.section_id === sectionId);
    setBulkConfirmingDelete(false);
    setSelectedRowIds((current) => {
      const next = new Set(current);
      for (const id of ids) if (selected) next.add(id); else next.delete(id);
      return next;
    });
  }
  function finishBulkAction(message: string) {
    setSelectedRowIds(new Set());
    lastSelectedRowIdRef.current = null;
    setBulkConfirmingDelete(false);
    setBulkMessage(message);
    window.setTimeout(() => setBulkMessage((current) => (current === message ? "" : current)), 4000);
  }
  function applyBulkPercent() {
    const parsed = parseBulkPercent(bulkPercentText);
    if (!parsed.ok) {
      setBulkMessage(parsed.message);
      return;
    }
    const rows = workspace.items.filter((item) => activeSelectedIds.includes(item.id));
    const eligible = rows.filter(canTakeBulkPercent);
    runInHistoryBatch(historyBatchRef, () => {
      for (const item of eligible) updateItem(item.id, bulkPercentPatch(parsed.value));
    });
    setBulkPercentText("");
    finishBulkAction(bulkPercentMessage(eligible.length, rows.length - eligible.length));
  }
  function duplicateSelectedRows() {
    const ids = new Set(activeSelectedIds);
    if (!ids.size) return;
    runInHistoryBatch(historyBatchRef, () => {
      commit((current) => duplicateRowsBelow(current, ids, (source) => `${source.id}-copy-${crypto.randomUUID()}`, localNow()));
    });
    finishBulkAction(`Duplicated ${ids.size} ${ids.size === 1 ? "row" : "rows"}.`);
  }
  function moveSelectedRows() {
    if (!bulkMoveTarget) return;
    const check = moveRowsToSectionEnd(workspace, activeSelectedIds, bulkMoveTarget);
    if (!check.ok) {
      setBulkMessage(check.message);
      return;
    }
    const ids = [...activeSelectedIds];
    const target = bulkMoveTarget;
    runInHistoryBatch(historyBatchRef, () => {
      commit((current) => {
        const result = moveRowsToSectionEnd(current, ids, target);
        return result.ok ? result.workspace : current;
      });
    });
    setBulkMoveTarget("");
    finishBulkAction(`Moved ${check.moved} ${check.moved === 1 ? "row" : "rows"}.`);
  }
  function deleteSelectedRows() {
    const plan = bulkDelete;
    if (!plan.ids.length) return;
    runInHistoryBatch(historyBatchRef, () => {
      for (const id of plan.ids) removeItem(id);
    });
    finishBulkAction(plan.done);
  }
  const sectionSelectControl = (sectionId: string) => {
    const ids = visibleSelectableRowIds.filter((id) => workspace.items.find((item) => item.id === id)?.section_id === sectionId);
    const all = ids.length > 0 && ids.every((id) => selectedRowIds.has(id));
    return (
      <input
        type="checkbox"
        checked={all}
        disabled={!ids.length}
        onChange={(event) => setSectionSelected(sectionId, event.target.checked)}
        aria-label="Select all rows in this section"
        title="Select all rows in this section"
        className="h-3.5 w-3.5 shrink-0 print:hidden"
      />
    );
  };
  // ── end of bulk row actions ──

  // Client-facing brand / country for the selected rows (its dialog asks first). One history step, like the bulk actions above.
  function applyClientBrand(patch: ClientFacing, addToList?: SavedBrand) {
    const rows = workspace.items.filter((item) => activeSelectedIds.includes(item.id));
    const eligible = eligibleClientBrandRows(rows);
    runInHistoryBatch(historyBatchRef, () => {
      for (const update of clientBrandUpdates(eligible, patch)) updateItem(update.id, { source_component_data: update.source_component_data });
    });
    setClientBrandOpen(false);
    finishBulkAction(clientBrandMessage(patch, eligible.length, rows.length - eligible.length));
    if (addToList) void saveClientBrandName(addToList);
  }
  // The rows are already changed; a failure to remember the name never undoes that.
  async function saveClientBrandName(brand: SavedBrand) {
    const result = await addClientBrandName(brand).catch(() => ({ ok: false as const, message: "" }));
    if (result.ok) {
      setAddedBrands((current) => [...current, result.brand]);
      return;
    }
    const note = `Name applied, but could not be added to the saved list. ${result.message}`.trim();
    setBulkMessage(note);
    window.setTimeout(() => setBulkMessage((current) => (current === note ? "" : current)), 8000);
  }

  const layoutSettings = localLayoutSettings(workspace.layout_settings);
  const layoutColumns = columnsForLayoutMode(workspace.layout_mode);
  const customPrintableColumnDefs = customPrintableColumns(workspace.layout_settings);
  const customInternalColumns = internalCustomColumns(workspace.layout_settings);
  const editColumn = layoutColumns.find((column) => column.key === "edit");
  const layoutColumnsWithoutEdit = layoutColumns.filter((column) => column.key !== "edit");
  const printableColumnsForView = customPrintableColumnDefs
    .filter((column) => view === "internal" ? column.showInInternal !== false : column.showInClient !== false)
    .map((column) => customPrintableColumnTableColumn(column));
  const activeColumns = orderedColumnsBySettings(combineColumns(
    view === "internal"
      ? [
        ...layoutColumnsWithoutEdit,
        ...printableColumnsForView,
        ...(editColumn ? [editColumn] : []),
        ...internalDefaultColumnKeys.map((key) => columnByKey(key)),
        ...customInternalColumns.map((column) => customInternalColumnTableColumn(column)),
        ...legacyInternalColumnKeys.map((key) => columnByKey(key)),
      ]
      : [
        ...layoutColumnsWithoutEdit,
        ...printableColumnsForView,
        ...(editColumn ? [editColumn] : []),
      ],
  ), workspace.layout_settings);
  const columnSettings = new Map(
    layoutColumnSettings(layoutSettings.columns).map((column) => [column.key, column])
  );
  const metadataSettings = specificationMetadataSettings(layoutSettings);

  const visibleColumns = activeColumns.map(c => ({
    ...c,
    width: columnSettings.get(c.key)?.width ?? c.defaultWidth,
    visible: columnSettings.get(c.key)?.visible ?? c.defaultVisible ?? true,
  })).filter(c => c.visible);
  const visibleColumnKeys = new Set(visibleColumns.map((column) => column.key));
  const activeColumnByKey = new Map(activeColumns.map((column) => [column.key, column]));

  const tableWidth = visibleColumns.reduce((sum, c) => sum + c.width, 0);
  const totalColumns = visibleColumns.length;
  const sheetColumns = visibleColumns.map((column) => ({ key: column.key, width: column.width }));
  const sheetColumnSignature = sheetColumns.map((column) => `${column.key}:${column.width}`).join("|");
  const isColVisible = (key: string) => visibleColumns.some(c => c.key === key);
  const detailsModalItem = detailsModalRowId
    ? workspace.items.find((item) => item.id === detailsModalRowId) ?? null
    : null;
  const detailsNav = detailsModalItem ? detailsNavigation(workspace.items, orderedSectionRows, detailsModalItem.id) : null;
  const saveLibraryChoiceItem = saveLibraryChoiceRowId
    ? workspace.items.find((item) => item.id === saveLibraryChoiceRowId) ?? null
    : null;
  const priceRoundingMetadata = readPriceRoundingMetadata(workspace);
  const filteredLibraryTemplates = useMemo(() => {
    const query = saveLibraryTemplateSearch.trim().toLowerCase();
    if (!query) {
      return productTemplates.slice(0, 100);
    }

    return productTemplates.filter((template) =>
      [
        template.template_name,
        template.template_code,
        template.item_code,
      ]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(query)),
    ).slice(0, 100);
  }, [productTemplates, saveLibraryTemplateSearch]);
  let mobileRunningSerialNumber = 0;

  function updateColumnSetting(key: string, patch: { visible?: boolean; width?: number }) {
    commit((current) => {
      const currentLayout = (current.layout_settings as Record<string, unknown>) || {};
      const currentCols = layoutColumnSettings(currentLayout.columns);
      const existingIndex = currentCols.findIndex((column) => column.key === key);
      const nextCols = [...currentCols];
      const normalizedPatch = {
        ...patch,
        width: typeof patch.width === "number" ? clampColumnWidth(patch.width) : patch.width,
      };
      if (existingIndex >= 0) {
        nextCols[existingIndex] = { ...nextCols[existingIndex], ...normalizedPatch };
      } else {
        nextCols.push({ key, ...normalizedPatch });
      }
      return { ...current, layout_settings: { ...currentLayout, columns: nextCols } };
    }, { groupKey: "layout-settings", mode: "merge" });
  }

  function moveColumnOrder(key: string, direction: -1 | 1) {
    if (key === "edit") return;
    const activeKeys = activeColumns.map((column) => column.key);
    const currentIndex = activeKeys.indexOf(key);
    const targetIndex = currentIndex + direction;
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= activeKeys.length) return;

    const nextActiveKeys = [...activeKeys];
    const [movedKey] = nextActiveKeys.splice(currentIndex, 1);
    nextActiveKeys.splice(targetIndex, 0, movedKey);

    commit((current) => {
      const currentLayout = localLayoutSettings(current.layout_settings);
      const existingOrder = layoutColumnOrder(current.layout_settings).filter((entry) => !nextActiveKeys.includes(entry));
      return {
        ...current,
        layout_settings: {
          ...currentLayout,
          columnOrder: [...nextActiveKeys, ...existingOrder],
        },
      };
    }, { groupKey: "layout-settings", mode: "merge" });
  }

  function updateInternalCustomColumn(
    columnId: string,
    patch: Partial<LocalInternalCustomColumn>,
  ) {
    commit((current) => {
      const currentLayout = localLayoutSettings(current.layout_settings);
      const currentColumns = internalCustomColumns(current.layout_settings);
      const nextColumns = currentColumns.map((column) => {
        if (column.id !== columnId) return column;

        return {
          ...column,
          ...patch,
          label: typeof patch.label === "string" ? patch.label : column.label,
          type: patch.type ? normalizeInternalCustomColumnType(patch.type) : column.type,
          width: typeof patch.width === "number"
            ? clampColumnWidth(patch.width)
            : patch.width === undefined
              ? column.width
              : undefined,
        };
      });

      return {
        ...current,
        layout_settings: {
          ...currentLayout,
          internalColumns: nextColumns,
        },
      };
    }, { groupKey: "layout-settings", mode: "merge" });
  }

  function updateCustomPrintableColumn(
    columnId: string,
    patch: Partial<LocalCustomPrintableColumn>,
  ) {
    commit((current) => {
      const currentLayout = localLayoutSettings(current.layout_settings);
      const currentColumns = customPrintableColumns(current.layout_settings);
      const nextColumns = currentColumns.map((column) => {
        if (column.id !== columnId) return column;

        return {
          ...column,
          ...patch,
          label: typeof patch.label === "string" ? patch.label : column.label,
          type: patch.type ? normalizeCustomPrintableColumnType(patch.type) : column.type,
          width: typeof patch.width === "number"
            ? clampColumnWidth(patch.width)
            : patch.width === undefined
              ? column.width
              : undefined,
        };
      });

      return {
        ...current,
        layout_settings: {
          ...currentLayout,
          customPrintableColumns: nextColumns,
        },
      };
    }, { groupKey: "layout-settings", mode: "merge" });
  }

  function removeCustomPrintableColumn(columnId: string) {
    commit((current) => {
      const currentLayout = localLayoutSettings(current.layout_settings);
      return {
        ...current,
        layout_settings: {
          ...currentLayout,
          customPrintableColumns: customPrintableColumns(current.layout_settings).filter((column) => column.id !== columnId),
        },
      };
    }, { groupKey: "layout-settings", mode: "merge" });
  }

  function removeInternalCustomColumn(columnId: string) {
    commit((current) => {
      const currentLayout = localLayoutSettings(current.layout_settings);
      return {
        ...current,
        layout_settings: {
          ...currentLayout,
          internalColumns: internalCustomColumns(current.layout_settings).filter((column) => column.id !== columnId),
        },
      };
    }, { groupKey: "layout-settings", mode: "merge" });
  }

  function createInternalCustomColumn() {
    const label = newInternalColumnName.trim();
    if (!label) return;

    commit((current) => {
      const currentLayout = localLayoutSettings(current.layout_settings);
      const nextColumn: LocalInternalCustomColumn = {
        id: createLocalId("internal-column"),
        label,
        type: newInternalColumnType,
        width: 180,
        visible: true,
      };

      return {
        ...current,
        layout_settings: {
          ...currentLayout,
          internalColumns: [
            ...internalCustomColumns(current.layout_settings),
            nextColumn,
          ],
        },
      };
    }, { groupKey: "layout-settings", mode: "merge" });

    setNewInternalColumnName("");
    setNewInternalColumnType("text");
    setAddInternalColumnOpen(false);
    setView("internal");
  }

  function createPrintableCustomColumn() {
    const label = newPrintableColumnName.trim();
    if (!label) return;

    commit((current) => {
      const currentLayout = localLayoutSettings(current.layout_settings);
      const nextColumn: LocalCustomPrintableColumn = {
        id: createLocalId("printable-column"),
        label,
        type: newPrintableColumnType,
        width: clampColumnWidth(Number(newPrintableColumnWidth) || 160),
        showInClient: newPrintableColumnShowInClient,
        showInInternal: newPrintableColumnShowInInternal,
      };

      return {
        ...current,
        layout_settings: {
          ...currentLayout,
          customPrintableColumns: [
            ...customPrintableColumns(current.layout_settings),
            nextColumn,
          ],
        },
      };
    }, { groupKey: "layout-settings", mode: "merge" });

    setNewPrintableColumnName("");
    setNewPrintableColumnType("text");
    setNewPrintableColumnWidth("160");
    setNewPrintableColumnShowInClient(true);
    setNewPrintableColumnShowInInternal(true);
    setAddPrintableColumnOpen(false);
  }

  function saveColumnSettingsPanel() {
    setSaveMessage("Column settings saved locally");
    window.setTimeout(() => setSaveMessage((current) => current === "Column settings saved locally" ? "" : current), 1800);
    setOpenToolbarDropdown(null);
  }

  function updateSpecificationMetadataSetting(key: LocalSpecificationMetadataKey, checked: boolean) {
    commit((current) => {
      const currentLayout = localLayoutSettings(current.layout_settings);
      return {
        ...current,
        layout_settings: {
          ...currentLayout,
          specificationMetadata: {
            ...(currentLayout.specificationMetadata ?? {}),
            [key]: checked,
          },
        },
      };
    }, { groupKey: "layout-settings", mode: "merge" });
  }

  function updateRowHeight(type: "item" | "section", id: string, height: number) {
    const nextHeight = clampRowHeight(height);
    if (type === "section") {
      updateSection(id, { row_height: nextHeight });
      return;
    }

    updateItem(id, { row_height: nextHeight });
  }

  function commit(
    next: LocalQuotationWorkspace | ((current: LocalQuotationWorkspace) => LocalQuotationWorkspace),
    options: HistoryCommitOptions = {},
  ) {
    if (!hydrated) {
      setLocalPersistenceError("Finish local storage recovery before editing; the stored draft has not been replaced.");
      return;
    }
    setLocalDraftSaved(false);
    // Inside a bulk action (runInHistoryBatch) every commit joins the batch's own history step; otherwise the options are unchanged.
    const historyOptions = withHistoryBatch(historyBatchRef.current, options);
    const mode = historyOptions.mode ?? "push";
    const now = Date.now();
    setWorkspace((current) => {
      const resolved = typeof next === "function" ? next(current) : next;
      if (mode !== "skip") {
        const canMerge = canMergeHistory(historyGroupRef.current, historyOptions, now, localHistoryMergeWindowMs);

        if (!canMerge) {
          setHistoryPast((previous) => [
            ...previous.slice(-(localHistoryLimit - 1)),
            cloneUnknown(current),
          ]);
        }

        setHistoryFuture([]);
        historyGroupRef.current = nextHistoryGroup(historyGroupRef.current, historyOptions, canMerge, now);
      }
      const stamped = { ...resolved, has_unsaved_changes: true, updated_at: localNow() };
      return recalculateWorkspace(stamped);
    });
    setSaveState((state) => state === "saved" ? "idle" : state);
    setSaveMessage("");
  }

  function restoreWorkspaceFromHistory(nextWorkspace: LocalQuotationWorkspace) {
    if (!hydrated) return;
    historyGroupRef.current = null;
    setLocalDraftSaved(false);
    setSaveState((state) => state === "saved" ? "idle" : state);
    setSaveMessage("");
    setWorkspace((current) => withPublication(recalculateWorkspace({
      ...cloneUnknown(nextWorkspace),
      has_unsaved_changes: true,
      updated_at: localNow(),
    }), publicationMetadata(current)));
  }

  function undoLastChange() {
    if (!historyPast.length) return;

    const previousWorkspace = historyPast[historyPast.length - 1];
    setHistoryPast((current) => current.slice(0, -1));
    setHistoryFuture((current) => [cloneUnknown(workspace), ...current]);
    restoreWorkspaceFromHistory(previousWorkspace);
  }

  function redoLastChange() {
    if (!historyFuture.length) return;

    const [nextWorkspace, ...remainingFuture] = historyFuture;
    setHistoryFuture(remainingFuture);
    setHistoryPast((current) => [
      ...current.slice(-(localHistoryLimit - 1)),
      cloneUnknown(workspace),
    ]);
    restoreWorkspaceFromHistory(nextWorkspace);
  }

  async function saveLocalDraftNow(rowId?: string) {
    if (!hydrated) {
      setLocalPersistenceError("Local storage recovery must finish before replacing any stored draft.");
      return;
    }
    try {
      await persistWorkspace(workspace);
      lastPersistedSignatureRef.current = workspaceSignature;
      setLocalDraftSaved(currentSignatureRef.current === workspaceSignature);
      setLocalPersistenceError("");
      if (rowId) setRecentEditedRowId(rowId);
    } catch (error) {
      setLocalDraftSaved(false);
      setLocalPersistenceError(error instanceof Error ? error.message : "Local draft save failed. Export a JSON backup.");
    }
  }

  function updateItem(itemId: string, patch: LocalQuotationItemPatch) {
    const currentItem = workspace.items.find((item) => item.id === itemId);
    if (!currentItem) return;
    const normalizedPatch = { ...patch };

    if (Object.prototype.hasOwnProperty.call(normalizedPatch, "qty")) {
      normalizedPatch.qty = normalizedRowQty(currentItem, normalizedPatch.qty);
    }

    if (Object.prototype.hasOwnProperty.call(normalizedPatch, "unit_price")) {
      normalizedPatch.unit_price = exactMoneyValue(Math.max(tableNumberValue(normalizedPatch.unit_price), 0));
    }

    if (Object.prototype.hasOwnProperty.call(normalizedPatch, "discount_type")) {
      normalizedPatch.discount_type = normalizedDiscountType(normalizedPatch.discount_type);
      if (normalizedPatch.discount_type === "none") {
        normalizedPatch.discount_value = 0;
      }
    }

    if (Object.prototype.hasOwnProperty.call(normalizedPatch, "discount_value")) {
      normalizedPatch.discount_value = exactMoneyValue(Math.max(tableNumberValue(normalizedPatch.discount_value), 0));
    }

    const committedPatch = normalizedPatch as Partial<LocalQuotationItem>;

    const hasMeaningfulChange = Object.entries(committedPatch).some(([key, value]) =>
      !valuesEqual(currentItem[key as keyof LocalQuotationItem], value),
    );

    if (!hasMeaningfulChange) return;

    setRecentEditedRowId(itemId);
    commit((current) => {
      const nextWorkspace = {
        ...current,
        items: current.items.map((item) => (item.id === itemId ? { ...item, ...committedPatch, updated_at: localNow() } : item)),
      };

      if (
        !Object.prototype.hasOwnProperty.call(committedPatch, "unit_price") &&
        !Object.prototype.hasOwnProperty.call(committedPatch, "discount_type") &&
        !Object.prototype.hasOwnProperty.call(committedPatch, "discount_value") &&
        !Object.prototype.hasOwnProperty.call(committedPatch, "qty")
      ) {
        return nextWorkspace;
      }

      const roundingMetadata = readPriceRoundingMetadata(current);
      const nextRoundedNetPrices = { ...(roundingMetadata.rounded_net_prices ?? {}) };
      const nextAdjustments = { ...(roundingMetadata.adjustments_by_item ?? {}) };
      delete nextRoundedNetPrices[itemId];
      delete nextAdjustments[itemId];

      return withPriceRoundingMetadata(nextWorkspace, {
        ...roundingMetadata,
        rounded_net_prices: nextRoundedNetPrices,
        adjustments_by_item: nextAdjustments,
        adjustment: exactMoneyValue(Object.values(nextAdjustments).reduce((sum, value) => sum + value, 0)),
      });
    }, { groupKey: `item:${itemId}`, mode: "merge" });
  }

  function updateSection(sectionId: string, patch: Partial<LocalQuotationSection>) {
    commit((current) => ({
      ...current,
      sections: current.sections.map((section) => (section.id === sectionId ? { ...section, ...patch } : section)),
    }), { groupKey: `section:${sectionId}`, mode: "merge" });
  }

  function updateQuotationDetails(patch: Partial<LocalQuotationWorkspace>) {
    commit((current) => ({
      ...current,
      ...patch,
    }), { groupKey: "quote-details", mode: "merge" });
  }

  function updateProjectSnapshot(patch: Record<string, string | null>) {
    commit((current) => ({
      ...current,
      project_snapshot: {
        ...((current.project_snapshot ?? {}) as Record<string, unknown>),
        ...patch,
      },
    }), { groupKey: "quote-details", mode: "merge" });
  }

  function addSection(
    kind: "main" | "sub",
    parentSectionId?: string | null,
    insertBeforeSectionId?: string | null,
  ) {
    commit((current) => {
      const nextSection = createEmptySection(current, kind, parentSectionId);
      const ordered = orderedSections(current.sections);

      if (!insertBeforeSectionId) {
        return {
          ...current,
          sections: [...current.sections, nextSection],
        };
      }

      const targetIndex = ordered.findIndex((section) => section.id === insertBeforeSectionId);
      if (targetIndex < 0) {
        return {
          ...current,
          sections: [...current.sections, nextSection],
        };
      }

      let insertAtIndex = targetIndex;
      if (kind === "sub" && parentSectionId) {
        const targetSection = ordered[targetIndex];
        if (targetSection?.id === parentSectionId) {
          const firstChildIndex = ordered.findIndex((section) => section.parent_section_id === parentSectionId);
          insertAtIndex = firstChildIndex >= 0 ? firstChildIndex : targetIndex + 1;
        }
      }

      const sections = withReindexedSections(current.sections, insertAtIndex, nextSection);
      // A new Main Section takes the loose Sub Sections right after it (left behind when a Main Section was removed).
      return {
        ...current,
        sections: kind === "main" ? attachLooseSubSections(sections, nextSection.id) : sections,
      };
    });
  }

  function addItem(sectionId: string | null, itemType: "custom" | "note" | "blank") {
    commit((current) => ({
      ...current,
      items: [...current.items, createEmptyItem(current, itemType, sectionId)],
    }));
  }

  // My Collection custom item -> an ORDINARY manual row: createEmptyItem plus only the overlay (name, code, brand,
  // specification, unit, price, currency). A foreign-currency item gets price 0 and the existing manual-source keys.
  // The local builder has no conversion tool, so a short note tells the user to convert the price.
  function addCustomItemRow(sectionId: string, item: CustomItemListItem): string | null {
    const overlay = rowOverlayFromCustomItem(item, workspace.currency);
    const { source_component_data: sourceData, ...fields } = overlayFields(overlay);
    // The row id is fixed up front so the item's picture can be copied under THIS row's own quote-images path.
    const rowId = createEmptyItem(workspace, "custom", sectionId).id;
    commit((current) => ({
      ...current,
      items: [
        ...current.items,
        { ...createEmptyItem(current, "custom", sectionId), ...fields, ...(sourceData ? { source_component_data: sourceData } : {}), id: rowId },
      ],
    }));
    if (overlay.conversionNote) setSaveMessage(overlay.conversionNote);
    // Picture (best effort, after the row exists): the server COPIES it into quote-images; the row then holds the usual
    // "bucket:path" in its picture field. A failure leaves the row without a picture and says so.
    if ((item as CustomItemWithImage).imagePath) {
      const pictureFailed = (message?: string) => setSaveMessage(message ?? imageMessage("copy_to_quote_failed", "storage"));
      copyCustomItemImageToQuote(item.id, workspace.server_quotation_id, rowId)
        .then((copied) => {
          if (!copied.ok) return pictureFailed(copied.error);
          commit((current) => ({
            ...current,
            items: current.items.map((row) => (row.id === rowId ? { ...row, proposed_image_url_snapshot: copied.ref, updated_at: localNow() } : row)),
          }));
        })
        .catch(() => pictureFailed());
    }
    return overlay.conversionNote;
  }

  // "Add from {client} history" (custom item): the same ordinary manual row as addCustomItemRow (same overlay and currency rule).
  // The old picture is copied by the server under this row's own path; a failure leaves the row without a picture and never blocks.
  function addHistoryCustomRow(sectionId: string, data: Extract<ClientHistoryAddItem, { kind: "custom" }>): string | null {
    // The SAME line as before: list price + the same discount + the last quantity, priced by the existing helper and this quote's rule.
    // A different currency gives price 0 and no discount, so no wrong numbers.
    const line = historyCustomLine(data, workspace.currency);
    const overlay = rowOverlayFromCustomItem(
      { brandName: data.brand, itemName: data.itemName, itemCode: data.itemCode, specification: data.specification, unitLabel: data.unitLabel, sellingPrice: line.sellingPrice, currency: data.currency },
      workspace.currency,
    );
    const { source_component_data: sourceData, ...overlayRest } = overlayFields(overlay);
    const pricing = quotationLinePricing(readPricingRule(workspace.layout_settings), overlay.unit_price, line.discountType, line.discountValue, line.qty);
    const hasDiscount = line.discountValue > 0;
    const fields = {
      ...overlayRest,
      qty: line.qty,
      unit_price: pricing.unitPrice,
      discount_type: hasDiscount ? line.discountType : "none",
      discount_value: hasDiscount ? pricing.discountValue : 0,
      net_price: pricing.netPrice,
      net_total: pricing.netTotal,
    };
    const rowId = createEmptyItem(workspace, "custom", sectionId).id;
    commit((current) => ({
      ...current,
      items: [
        ...current.items,
        withHistoryClientFacing({ ...createEmptyItem(current, "custom", sectionId), ...fields, ...(sourceData ? { source_component_data: sourceData } : {}), id: rowId }, data.clientFacing),
      ],
    }));
    if (overlay.conversionNote) setSaveMessage(overlay.conversionNote);
    if (data.pictureRef) {
      const pictureFailed = (message?: string) => setSaveMessage(message ?? "The row was added, but its picture could not be copied.");
      copyHistoryPictureToLocalRowAction({ historyId: data.id, quotationId: workspace.server_quotation_id, rowId })
        .then((copied) => {
          if (!copied.ok) return pictureFailed(copied.message);
          commit((current) => ({
            ...current,
            items: current.items.map((row) => (row.id === rowId ? { ...row, proposed_image_url_snapshot: copied.ref, updated_at: localNow() } : row)),
          }));
        })
        .catch(() => pictureFailed());
    }
    return overlay.conversionNote;
  }

  function addProductItem(sectionId: string, item: LocalQuotationItem) {
    commit((current) => ({
      ...current,
      items: [
        ...current.items,
        {
          ...item,
          section_id: sectionId,
          sort_order: (orderedItems(current.items, sectionId).at(-1)?.sort_order ?? 0) + 10,
          updated_at: localNow(),
        },
      ],
    }));
  }

  function reconfigureButton(item: LocalQuotationItem, mobile = false) {
    const target = reconfigureTarget(item, canWriteQuotation, workspace.layout_settings);
    if (!target || !hydrated) return null;
    return (
      <button
        type="button"
        className={mobile ? "h-10 border border-zinc-300 bg-white px-3 text-left text-xs font-semibold text-emerald-900" : "h-6 border border-zinc-300 bg-white px-1.5 text-[11px] font-semibold text-emerald-900"}
        onClick={() => { setMobileMoreItemId(null); setReconfiguring(target); }}
      >
        Reconfigure
      </button>
    );
  }

  function updateReconfiguredItem(targetId: string, draft: LocalQuotationItem, changes: ReconfigureChanges) {
    const target = reconfiguring?.line;
    const currentLine = workspace.items.find((item) => item.id === targetId);
    if (!hydrated || !target || targetId !== target.id || !currentLine ||
        currentLine.updated_at !== target.updated_at || currentLine.source_template_id !== draft.source_template_id ||
        !reconfigureTarget(currentLine, canWriteQuotation, workspace.layout_settings)) return false;
    commit((current) => {
      const latest = current.items.find((item) => item.id === targetId);
      if (!latest || !reconfigureTarget(latest, canWriteQuotation, current.layout_settings)) return current;
      const items = reconfigureLocalRows(current.items, target, draft, changes);
      const replaced = items.some((item, index) => item !== current.items[index]);
      return replaced ? {
        ...current,
        items,
        metadata: changes.price ? clearReconfiguredPriceRounding(current.metadata, targetId) : current.metadata,
      } : current;
    });
    return true;
  }

  function duplicateItem(itemId: string) {
    commit((current) => {
      const source = current.items.find((item) => item.id === itemId);
      if (!source) return current;

      return {
        ...current,
        items: [
          ...current.items,
          {
            ...source,
            id: `${source.id}-copy-${crypto.randomUUID()}`,
            source_item_id: source.source_item_id ?? source.id,
            sort_order: source.sort_order + 1,
            updated_at: localNow(),
          },
        ],
      };
    });
  }

  function copyItem(itemId: string) {
    const source = workspace.items.find((item) => item.id === itemId);
    if (!source) return;

    const payload: LocalRowClipboardPayload = {
      copied_at: localNow(),
      source_item_id: source.source_item_id ?? source.id,
      source_quotation_id: workspace.server_quotation_id,
      source_quotation_label: currentDocumentNumber || workspace.title || currentProjectName,
      source_section_id: source.section_id,
      row_snapshot: cloneUnknown(source),
    };

    window.localStorage.setItem(localRowClipboardKey, JSON.stringify(payload));
    broadcastLocalRowClipboardChange();
    setCopiedRowId(itemId);
  }

  function clearCopiedRow() {
    window.localStorage.removeItem(localRowClipboardKey);
    broadcastLocalRowClipboardChange();
    setCopiedRowClipboard(null);
    setCopiedRowId(null);
  }

  function pasteCopiedRow(sectionId: string) {
    const rowSnapshot = copiedRowClipboard?.row_snapshot;
    if (!rowSnapshot) return;

    let pastedRowId: string | null = null;

    commit((current) => {
      const nextItem = cloneQuotationRowForSection(current, rowSnapshot, sectionId);
      pastedRowId = nextItem.id;

      return {
        ...current,
        items: [...current.items, nextItem],
      };
    });

    if (pastedRowId) {
      setRecentEditedRowId(pastedRowId);
    }
  }

  function pasteCopiedRowRelative(targetRowId: string, position: "above" | "below") {
    const rowSnapshot = copiedRowClipboard?.row_snapshot;
    if (!rowSnapshot) return;

    let pastedRowId: string | null = null;

    commit((current) => {
      const targetRow = current.items.find((item) => item.id === targetRowId);
      if (!targetRow) return current;

      const targetSectionId = targetRow.section_id;
      const sectionItems = orderedItems(current.items, targetSectionId);
      const targetIndex = sectionItems.findIndex((item) => item.id === targetRowId);
      if (targetIndex < 0) return current;

      const nextItem = cloneQuotationRowForSection(current, rowSnapshot, targetSectionId);
      pastedRowId = nextItem.id;
      const insertAtIndex = position === "above" ? targetIndex : targetIndex + 1;

      return {
        ...current,
        items: withReindexedSectionItems(current.items, targetSectionId, insertAtIndex, nextItem),
      };
    });

    if (pastedRowId) {
      setRecentEditedRowId(pastedRowId);
    }
  }

  function removeItem(itemId: string) {
    if (detailsModalRowId === itemId) {
      setDetailsModalRowId(null);
    }
    commit((current) => ({
      ...current,
      items: current.items.filter((item) => item.id !== itemId),
    }));
  }

  /** Single-row remove: same plan as bulk delete, so a main row also removes its optional items, as one undo step. */
  function removeItemWithOptionals(itemId: string) {
    const plan = bulkDeletePlan(workspace.items, new Set([itemId]));
    runInHistoryBatch(historyBatchRef, () => {
      for (const id of plan.ids) removeItem(id);
    });
  }

  function removeSection(sectionId: string) {
    commit((current) => ({
      ...current,
      sections: current.sections.filter((section) => section.id !== sectionId),
      items: current.items.filter((item) => item.section_id !== sectionId),
    }));
  }

  function moveSection(sectionId: string, direction: -1 | 1) {
    commit((current) => ({
      ...current,
      sections: moveSortOrder(current.sections, sectionId, direction),
    }));
  }

  function moveItem(sectionId: string | null, itemId: string, direction: -1 | 1) {
    const sectionItems = workspace.items.filter((item) => item.section_id === sectionId);
    const moved = moveSortOrder(sectionItems, itemId, direction);
    commit((current) => ({
      ...current,
      items: current.items.map((item) => moved.find((candidate) => candidate.id === item.id) ?? item),
    }));
  }

  function applyPriceRounding() {
    const step = exactMoneyValue(Math.max(tableNumberValue(roundingStepInput), 0));
    if (step <= 0) {
      setSaveMessage("Enter a rounding step greater than zero before applying price rounding.");
      return;
    }

    commit((current) => {
      const currentRounding = readPriceRoundingMetadata(current);
      const roundedNetPrices: Record<string, number> = {};
      const adjustmentsByItem: Record<string, number> = {};
      const items = current.items.map((item) => {
        if (
          item.is_active === false ||
          item.is_rate_only ||
          ["note", "blank", "subtotal"].includes(item.item_type) ||
          ["heading", "note", "no_quote"].includes(item.line_style)
        ) {
          delete adjustmentsByItem[item.id];
          return item;
        }

        const roundedNetPrice = roundToNearestStep(exactMoneyValue(item.net_price), step);
        roundedNetPrices[item.id] = roundedNetPrice;
        if (!item.is_optional || item.include_in_total === true) {
          adjustmentsByItem[item.id] = exactMoneyValue((currentRounding.adjustments_by_item?.[item.id] ?? 0) + lineRoundingAdjustment(roundedNetPrice, exactMoneyValue(item.net_price), Number(item.qty) || 0));
        } else {
          delete adjustmentsByItem[item.id];
        }
        return item;
      });

      return withPriceRoundingMetadata(
        {
          ...current,
          items,
        },
        {
          ...currentRounding,
          rounded_net_prices: roundedNetPrices,
          adjustments_by_item: adjustmentsByItem,
          adjustment: exactMoneyValue(Object.values(adjustmentsByItem).reduce((sum, value) => sum + value, 0)),
          step,
          last_applied_step: step,
          applied_at: localNow(),
          mode: "nearest",
        },
      );
    });

    setSaveMessage(`Applied nearest price rounding with step ${step}. Manual inputs are not auto-rounded.`);
  }

  function restoreRoundedPrices() {
    const roundedNetPrices = priceRoundingMetadata.rounded_net_prices ?? {};
    if (!Object.keys(roundedNetPrices).length) {
      setSaveMessage("No rounded prices are available to restore.");
      return;
    }

    commit((current) => {
      const currentRounding = readPriceRoundingMetadata(current);
      return withPriceRoundingMetadata(
        {
          ...current,
        },
        {
          ...currentRounding,
          rounded_net_prices: {},
          adjustments_by_item: {},
          adjustment: 0,
          applied_at: null,
          last_applied_step: currentRounding.last_applied_step ?? currentRounding.step ?? null,
        },
      );
    });

    setSaveMessage("Restored original unrounded net prices.");
  }

  function exportBackup() {
    const blob = new Blob([JSON.stringify(workspace, null, 2)], { type: "application/json" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = `${currentDocumentNumber ?? workspace.server_quotation_id}-local-backup.json`;
    anchor.click();
    URL.revokeObjectURL(href);
  }

  async function importBackup(file: File) {
    if (!hydrated || publicationBusyRef.current) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as LocalQuotationWorkspace;
      validateWorkspace(parsed, parsed.server_quotation_id);
      commit(withPublication(syncWorkspaceWithServerSnapshot({
        ...parsed,
        local_id: workspace.local_id,
        server_quotation_id: workspace.server_quotation_id,
        project_id: workspace.project_id,
        client_id: workspace.client_id,
        quotation_no: workspace.quotation_no,
      }, initialWorkspace), {}));
    } catch (error) {
      setSaveMessage(error instanceof Error ? error.message : "Backup could not be imported. Current draft was kept.");
    }
  }

  // `replace` is the explicit "Keep my version" path: a NEW attempt against a freshly fetched server version.
  async function saveToSoftware(replace = false) {
    if (!navigator.onLine) {
      setSaveMessage("You're offline. Save to Software is unavailable; local editing and JSON backup remain available. Nothing was queued.");
      return;
    }
    if (publicationBusyRef.current || !hydrated) return;
    if (!replace && !workspace.has_unsaved_changes && !publicationMetadata(workspace).pending) {
      router.refresh();
      return;
    }
    publicationBusyRef.current = true;
    setIsPublishing(true);
    let sent = false;
    let prepared = false;
    try {
      let imagePaths: Record<string, string> = {};
      const sharedSnapshot = (value: LocalQuotationWorkspace): LocalQuotationWorkspace => ({ ...value, items: value.items.map((item) => ({
        ...item,
        specified_image_url_snapshot: imagePaths[item.specified_image_url_snapshot ?? ""] ?? item.specified_image_url_snapshot,
        proposed_image_url_snapshot: imagePaths[item.proposed_image_url_snapshot ?? ""] ?? item.proposed_image_url_snapshot,
      })) });
      // Freeze these paths in the persisted attempt; never re-copy an uncertain retry.
      const prepareImages = async () => {
        imagePaths = await prepareQuotationSharedImages(workspace.items.flatMap((item) => [item.specified_image_url_snapshot, item.proposed_image_url_snapshot])).catch(() => ({}));
      };
      let attempt: PublicationAttempt;
      let pending: LocalQuotationWorkspace;
      if (replace) {
        const latest = await fetchServerVersion(workspace.server_quotation_id);
        if (!latest.ok) {
          setSaveState("error");
          setSaveMessage(latest.error);
          return;
        }
        await prepareImages();
        ({ attempt, pending } = beginReplacementPublication(sharedSnapshot(workspace), latest.version));
      } else {
        // A retry of a pending attempt must stay byte-identical, so only a fresh save is preflighted.
        // The probe is a hint, not a lock: if it fails the atomic RPC still decides.
        const state = publicationMetadata(workspace);
        if (!state.pending && state.baseVersion) {
          const latest = await fetchServerVersion(workspace.server_quotation_id).catch(() => null);
          if (latest?.ok && latest.version !== state.baseVersion) {
            setSaveState("conflict");
            setSaveMessage("");
            return;
          }
        }
        if (!state.pending) await prepareImages();
        attempt = beginPublication(sharedSnapshot(workspace));
        pending = withPublication(sharedSnapshot(workspace), { ...publicationMetadata(workspace), pending: attempt });
      }
      prepared = true;
      setSaveState("saving");
      setSaveMessage("");
      setLocalDraftSaved(false);
      setWorkspace((current) => withPublication(sharedSnapshot(current), {
        ...publicationMetadata(current),
        ...(replace ? { baseVersion: attempt.baseVersion } : {}),
        pending: attempt,
      }));
      // Persist the immutable attempt BEFORE it can reach the server.
      await persistWorkspace(pending);
      sent = true;
      const result = await requestPublication(workspace.server_quotation_id, attempt);
      if (!result.ok) {
        if (result.state === "conflict") {
          // Definitive: no receipt exists and the baseline is permanently stale. Drop the dead attempt, keep every edit.
          setWorkspace((current) => discardRejectedAttempt(current));
          setSaveState("conflict");
          setSaveMessage("");
          return;
        }
        setSaveState(result.state);
        setSaveMessage(result.error);
        return;
      }
      setConflictStep(null);
      setConflictDiff(null);
      historyGroupRef.current = null;
      setLocalDraftSaved(false);
      // The functional update sees B even when the response belongs to A.
      setWorkspace((current) => acknowledgePublication(current, attempt, result));
      setSaveState("saved");
      setSaveMessage("Snapshot saved to software. Any newer local edits remain ready for your next save.");
    } catch (error) {
      setSaveState(sent ? "uncertain" : "error");
      setSaveMessage(sent
        ? "Server outcome is unknown. Your draft and original save attempt are retained. Use Save to Software to retry that same attempt."
        : (error instanceof Error ? error.message : "Save could not start."));
      if (!sent && prepared && publicationMetadata(workspace).baseVersion) {
        setLocalDraftSaved(false);
        setLocalPersistenceError("Could not persist the save attempt. Nothing was sent. Keep this page open and export a JSON backup.");
      }
    } finally {
      publicationBusyRef.current = false;
      setIsPublishing(false);
    }
  }

  // Ask the server component for the latest workspace. Resolves with the refreshed prop; rejects on timeout,
  // in which case the caller keeps the local draft untouched.
  function fetchLatestServerWorkspace() {
    return new Promise<LocalQuotationWorkspace>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        serverRefreshWaiterRef.current = null;
        reject(new Error("Could not load the latest quotation version. Your local draft is kept - check your connection and try again."));
      }, 20000);
      serverRefreshWaiterRef.current = {
        previous: serverWorkspaceRef.current,
        resolve: (value) => { window.clearTimeout(timer); resolve(value); },
      };
      router.refresh();
    });
  }

  async function runConflictAction(action: () => Promise<void>) {
    if (publicationBusyRef.current || !hydrated) return;
    publicationBusyRef.current = true;
    setIsPublishing(true);
    try {
      await action();
    } catch (error) {
      setSaveMessage(error instanceof Error ? error.message : "Unable to complete this action. Your local draft is kept - try again.");
    } finally {
      publicationBusyRef.current = false;
      setIsPublishing(false);
    }
  }

  function reviewDifferences() {
    return runConflictAction(async () => {
      const latest = await fetchLatestServerWorkspace();
      setConflictDiff(summarizeDifferences(workspace, latest));
    });
  }

  // Load latest: only after explicit confirmation, and only once the server copy is in hand.
  function confirmLoadLatest() {
    return runConflictAction(async () => {
      const latest = await fetchLatestServerWorkspace();
      const next = loadLatestWorkspace(workspace, latest);
      await persistWorkspace(next);
      lastPersistedSignatureRef.current = stableSerialize(next);
      setHistoryPast([]);
      setHistoryFuture([]);
      historyGroupRef.current = null;
      setWorkspace(next);
      setLocalDraftSaved(true);
      setConflictStep(null);
      setConflictDiff(null);
      setSaveState("idle");
      setSaveMessage("Loaded the latest software version. Your previous local draft was discarded.");
    });
  }

  function confirmKeepMine() {
    setConflictStep(null);
    return saveToSoftware(true);
  }

  function renderRowDetailsModalContent(item: LocalQuotationItem) {
    const snapshotDetails = sourceSnapshotDetails(item);
    // Linked groups hidden for this line's variant are not offered here; finishes already on the line are left as they are.
    const lineRecipe = item.source_template_id
      ? parseLineConfigurationRecipe((item.source_component_data as Record<string, unknown> | null)?.[LINE_RECIPE_KEY], item.source_template_id)
      : null;
    const lineVisibilitySelections = materialGroupVisibilitySelectionsFromRecipe(
      lineRecipe?.recipe.selections,
      productTemplates.find((template) => template.id === item.source_template_id)?.accessory_pricing,
    );
    const templateLinkedGroups = templateMaterialGroups.filter((group) =>
      group.product_template_id === item.source_template_id && isMaterialGroupVisibleFor(group.visible_for_targets, lineVisibilitySelections));
    const linkedGroupIds = new Set(templateLinkedGroups.map((group) => group.id));
    const editTemplateHref = item.source_template_id
      ? `/products/templates?manage=1&template=${encodeURIComponent(item.source_template_id)}&editTemplate=${encodeURIComponent(item.source_template_id)}&returnTo=${encodeURIComponent(`/quotations/${workspace.server_quotation_id}/local-builder`)}`
      : null;
    const selectedFinishes = finishSelectionRows(item.finish_selections_snapshot);
    const displayPricing = workspaceItemDisplayPricing(workspace, item);
    const selectedFinishChips = selectedFinishes.map((finish, index) => ({
      id: finish.id ?? `${finish.group_label ?? "finish"}-${index}`,
      label: [finish.group_label || "Finish", [finish.finish_code, finish.finish_name].filter(Boolean).join(" | ")].filter(Boolean).join(": "),
    }));
    const optionalDetailFields = [
      { label: "Room", value: item.room_name_snapshot },
      { label: "Model code / alternate model", value: item.model_snapshot },
      { label: "Finish", value: item.finish_snapshot },
      { label: "Origin", value: item.origin_snapshot },
      { label: "Warranty", value: item.warranty_snapshot },
      { label: "Supplier", value: item.supplier_name_snapshot },
    ].filter((field) => Boolean(field.value));
    const showOptionalDetailsOpen = optionalDetailFields.length > 0;
    const imagePreviewValue = item.proposed_image_url_snapshot || item.specified_image_url_snapshot || null;
    const optionalParentChoices = orderedItems(workspace.items, item.section_id)
      .filter((candidate) =>
        candidate.id !== item.id &&
        candidate.is_active !== false &&
        !candidate.is_optional &&
        !["note", "blank", "subtotal"].includes(candidate.item_type)
      );
    const sourceSummaryRows = [
      { label: "Source template", value: sourceLibrarySummary(item).templateName || "Manual row" },
      { label: "Source type", value: snapshotDetails.sourcePriceType },
      { label: "Source label", value: snapshotDetails.sourcePriceLabel },
      { label: "Source currency", value: snapshotDetails.sourceCurrency },
      { label: "Source total", value: snapshotDetails.sourcePrice },
      { label: "Announced change", value: announcedSnapshotOf(item.source_component_data)?.note_text ?? "" },
      { label: "Exchange rate", value: snapshotDetails.exchangeRatesSummary.join(" | ") || (snapshotDetails.convertedTotalAed ? `AED total: ${snapshotDetails.convertedTotalAed}` : "") },
      {
        label: "Converted quote price",
        value: snapshotDetails.convertedQuotePrice
          ? `${snapshotDetails.quoteCurrency} ${snapshotDetails.convertedQuotePrice}`
          : formatWorkspaceMoney(item.currency || workspace.currency, item.unit_price, readPricingRule(workspace.layout_settings)),
      },
      { label: "Selected options", value: snapshotDetails.selectedOptionNames.join(", ") || sourceLibrarySummary(item).selectedOptions.join(", ") || sourceLibrarySummary(item).selectedOptionIds.join(", ") },
    ].filter((row) => Boolean(row.value));
    const selectedSnapshotRows = [
      { label: "Model", value: snapshotDetails.model },
      { label: "Size", value: snapshotDetails.size || item.size_snapshot },
      { label: "Accessories", value: snapshotDetails.accessorySummary.join(" | ") },
      { label: "Linked families", value: snapshotDetails.linkedFamilySummary.join(" | ") },
      { label: "Finish/material snapshot", value: item.finish_snapshot || finishSnapshotValue(selectedFinishes) },
      { label: "Important Requirements", value: snapshotDetails.importantRequirements.join(" • ") },
    ].filter((row) => Boolean(row.value));
    const internalMetadata = internalItemMetadata(item);
    return (
      <div className="grid gap-4">
        <div className="grid gap-4">
          <fieldset className="border border-zinc-300 bg-white p-3">
            <legend className="px-1 text-[11px] font-bold uppercase text-zinc-500">Basic</legend>
            <div className="grid gap-2 @sm:grid-cols-2 @3xl:grid-cols-4">
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Manual S.No.</span>
                <input value={item.manual_serial ?? ""} onChange={(event) => updateItem(item.id, { manual_serial: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Code</span>
                <input value={item.item_code_snapshot ?? ""} onChange={(event) => updateItem(item.id, { item_code_snapshot: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1 @sm:col-span-2">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Item / Model Name</span>
                <input value={item.item_name_snapshot ?? ""} onChange={(event) => updateItem(item.id, { item_name_snapshot: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Qty</span>
                <input type="number" min={item.item_type === "blank" || item.item_type === "note" ? 0 : 1} step="1" value={item.qty} onChange={(event) => updateItem(item.id, { qty: event.target.value })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Unit</span>
                <input value={item.unit_label ?? "Pc"} onChange={(event) => updateItem(item.id, { unit_label: event.target.value || "Pc" })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">U.Price</span>
                <input type="number" min={0} step="any" value={item.unit_price} onChange={(event) => updateItem(item.id, { unit_price: event.target.value })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Currency</span>
                <select value={item.currency ?? workspace.currency} onChange={(event) => updateItem(item.id, { currency: event.target.value })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800">
                  <option value="AED">AED</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                </select>
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Discount Type</span>
                <select value={normalizedDiscountType(item.discount_type)} onChange={(event) => updateItem(item.id, { discount_type: event.target.value })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800">
                  <option value="none">None</option>
                  <option value="percent">Percent</option>
                  <option value="amount">Amount</option>
                </select>
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Discount Value</span>
                <input type="number" min={0} step="any" value={item.discount_value} onChange={(event) => updateItem(item.id, { discount_value: event.target.value })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Line Style</span>
                <select value={item.line_style ?? "normal"} onChange={(event) => updateItem(item.id, { line_style: event.target.value })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800">
                  <option value="normal">Normal</option>
                  <option value="heading">Heading</option>
                  <option value="note">Note</option>
                  <option value="blank">Blank</option>
                  <option value="no_quote">No Quote</option>
                </select>
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Sort</span>
                <input type="number" step="1" value={item.sort_order ?? 0} onChange={(event) => updateItem(item.id, { sort_order: Number(event.target.value) || 0 })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Row Height</span>
                <input type="number" min={40} value={item.row_height ?? ""} onChange={(event) => updateItem(item.id, { row_height: event.target.value ? clampRowHeight(Number(event.target.value)) : null })} placeholder="Auto" className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="flex items-center gap-2 border border-zinc-200 bg-zinc-50 px-2 py-2 text-xs text-zinc-700">
                <input type="checkbox" checked={item.is_rate_only === true} onChange={(event) => updateItem(item.id, { is_rate_only: event.target.checked })} className="h-4 w-4 rounded border-zinc-300" />
                <span>Rate only</span>
              </label>
              <label className="flex items-center gap-2 border border-red-200 bg-red-50 px-2 py-2 text-xs text-red-800">
                <input
                  type="checkbox"
                  checked={item.is_optional === true}
                  onChange={(event) => updateItem(item.id, {
                    is_optional: event.target.checked,
                    parent_item_id: event.target.checked ? item.parent_item_id ?? null : null,
                    include_in_total: event.target.checked ? item.include_in_total === true : true,
                  })}
                  className="h-4 w-4 rounded border-red-300"
                />
                <span>Optional</span>
              </label>
              {item.is_optional ? (
                <>
                  <label className="grid gap-1 @sm:col-span-2">
                    <span className="text-[10px] font-semibold uppercase text-zinc-500">Parent Product</span>
                    <select value={item.parent_item_id ?? ""} onChange={(event) => updateItem(item.id, { parent_item_id: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800">
                      <option value="">No parent product</option>
                      {optionalParentChoices.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.item_name_snapshot || candidate.model_snapshot || candidate.item_code_snapshot || "Product row"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-2 border border-zinc-200 bg-zinc-50 px-2 py-2 text-xs text-zinc-700">
                    <input type="checkbox" checked={item.include_in_total === true} onChange={(event) => updateItem(item.id, { include_in_total: event.target.checked })} className="h-4 w-4 rounded border-zinc-300" />
                    <span>Include optional item in totals</span>
                  </label>
                </>
              ) : null}
              <label className="flex items-center gap-2 border border-zinc-200 bg-zinc-50 px-2 py-2 text-xs text-zinc-700">
                <input type="checkbox" checked={item.allow_material_continuation_page === true} onChange={(event) => updateItem(item.id, { allow_material_continuation_page: event.target.checked })} className="h-4 w-4 rounded border-zinc-300" />
                <span>Allow material continuation page</span>
              </label>
            </div>
          </fieldset>

          <fieldset className="border border-zinc-300 bg-white p-3">
            <legend className="px-1 text-[11px] font-bold uppercase text-zinc-500">Specification</legend>
            <div className="grid gap-2 @lg:grid-cols-[minmax(0,1fr)_240px]">
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Main specification</span>
                <textarea value={item.specification_snapshot ?? ""} onChange={(event) => updateItem(item.id, { specification_snapshot: event.target.value || null })} rows={5} className="w-full resize-y border border-zinc-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Dimension</span>
                <input value={item.size_snapshot ?? ""} onChange={(event) => updateItem(item.id, { size_snapshot: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
            </div>
          </fieldset>

          <details className="border border-zinc-300 bg-white" open={showOptionalDetailsOpen}>
            <summary className="cursor-pointer px-3 py-2 text-[11px] font-bold uppercase text-zinc-500">
              {showOptionalDetailsOpen ? "Optional Product Details" : "Show optional product details"}
            </summary>
            <div className="grid gap-2 border-t border-zinc-200 p-3 @sm:grid-cols-2 @3xl:grid-cols-3">
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Room</span>
                <input value={item.room_name_snapshot ?? ""} onChange={(event) => updateItem(item.id, { room_name_snapshot: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Model code / alternate model</span>
                <input value={item.model_snapshot ?? ""} onChange={(event) => updateItem(item.id, { model_snapshot: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Finish</span>
                <input value={item.finish_snapshot ?? ""} onChange={(event) => updateItem(item.id, { finish_snapshot: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Origin</span>
                <input value={item.origin_snapshot ?? ""} onChange={(event) => updateItem(item.id, { origin_snapshot: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Warranty</span>
                <input value={item.warranty_snapshot ?? ""} onChange={(event) => updateItem(item.id, { warranty_snapshot: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Supplier</span>
                <input value={item.supplier_name_snapshot ?? ""} onChange={(event) => updateItem(item.id, { supplier_name_snapshot: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
              </label>
            </div>
          </details>

          <fieldset className="border border-zinc-300 bg-white p-3">
            <legend className="px-1 text-[11px] font-bold uppercase text-zinc-500">Internal</legend>
            <div className="grid gap-2">
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Internal Notes</span>
                <textarea
                  value={internalMetadata.internalNotes ?? ""}
                  onChange={(event) => updateItem(item.id, updateItemInternalMetadata(item, { internalNotes: event.target.value }))}
                  rows={4}
                  placeholder="Add internal note"
                  className="w-full resize-y border border-zinc-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-800"
                />
              </label>
              {customInternalColumns.length ? (
                <div className="grid gap-2 @sm:grid-cols-2">
                  {customInternalColumns.map((column) => {
                    const fieldValue = internalCustomColumnValue(item, column.id);
                    if (column.type === "date") {
                      return (
                        <label key={column.id} className="grid gap-1">
                          <span className="text-[10px] font-semibold uppercase text-zinc-500">{column.label}</span>
                          <input
                            type="date"
                            value={fieldValue}
                            onChange={(event) => updateItem(item.id, updateItemInternalCustomColumnValue(item, column.id, event.target.value))}
                            className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                          />
                        </label>
                      );
                    }

                    return (
                      <label key={column.id} className="grid gap-1">
                        <span className="text-[10px] font-semibold uppercase text-zinc-500">{column.label}</span>
                        <input
                          type={column.type === "number" ? "number" : "text"}
                          step={column.type === "number" ? "any" : undefined}
                          value={fieldValue}
                          onChange={(event) => updateItem(item.id, updateItemInternalCustomColumnValue(item, column.id, event.target.value))}
                          className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                        />
                      </label>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </fieldset>

          {customPrintableColumnDefs.length ? (
            <fieldset className="border border-zinc-300 bg-white p-3">
              <legend className="px-1 text-[11px] font-bold uppercase text-zinc-500">Custom Printable Columns</legend>
              <div className="grid gap-2 @sm:grid-cols-2">
                {customPrintableColumnDefs.map((column) => {
                  const fieldValue = customPrintableColumnValue(item, column.id);

                  if (column.type === "image") {
                    return (
                      <label key={column.id} className="grid gap-1 @sm:col-span-2">
                        <span className="text-[10px] font-semibold uppercase text-zinc-500">{column.label}</span>
                        <LocalQuotationCustomPrintableImageCell
                          columnId={column.id}
                          item={item}
                          quotationId={workspace.server_quotation_id}
                          updateItem={(patch) => updateItem(item.id, patch)}
                        />
                        {fieldValue ? (
                          <details className="border border-zinc-200 bg-zinc-50">
                            <summary className="cursor-pointer px-3 py-2 text-[11px] font-semibold uppercase text-zinc-500">Advanced image value</summary>
                            <div className="border-t border-zinc-200 p-3">
                              <input
                                value={fieldValue}
                                onChange={(event) => updateItem(item.id, updateItemCustomPrintableColumnValue(item, column.id, event.target.value))}
                                className="h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                              />
                            </div>
                          </details>
                        ) : null}
                      </label>
                    );
                  }

                  return (
                    <label key={column.id} className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">{column.label}</span>
                      <div className="relative">
                        <input
                          type={column.type === "number" || column.type === "percentage" ? "number" : "text"}
                          step={column.type === "number" || column.type === "percentage" ? "any" : undefined}
                          value={fieldValue}
                          onChange={(event) => updateItem(item.id, updateItemCustomPrintableColumnValue(item, column.id, event.target.value))}
                          className={`h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800 ${column.type === "percentage" ? "pr-6" : ""}`}
                        />
                        {column.type === "percentage" ? (
                          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-500">%</span>
                        ) : null}
                      </div>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : null}

          <fieldset className="border border-zinc-300 bg-white p-3">
            <legend className="px-1 text-[11px] font-bold uppercase text-zinc-500">Image</legend>
            <div className="grid gap-3 @lg:grid-cols-[180px_minmax(0,1fr)] @lg:items-start">
              <div className="grid gap-2">
                <FinishImagePreview alt={item.item_name_snapshot ?? "Item image"} className="h-28 w-full" value={imagePreviewValue} />
                <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
                  <button type="button" className="border border-zinc-300 bg-white px-2 py-1 text-zinc-700">Replace</button>
                  <button type="button" className="border border-zinc-300 bg-white px-2 py-1 text-zinc-700">Paste</button>
                  <button type="button" className="border border-zinc-300 bg-white px-2 py-1 text-zinc-700">Adjust</button>
                </div>
              </div>
              <div className="grid gap-2">
                <p className="text-xs text-zinc-600">{imagePreviewValue ? "Current reference image is shown here." : "No reference image selected yet."}</p>
                <details className="border border-zinc-200 bg-zinc-50" open={Boolean(item.specified_image_url_snapshot || item.proposed_image_url_snapshot)}>
                  <summary className="cursor-pointer px-3 py-2 text-[11px] font-semibold uppercase text-zinc-500">Edit image URLs</summary>
                  <div className="grid gap-2 border-t border-zinc-200 p-3">
                    <label className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Specified Image URL</span>
                      <input value={item.specified_image_url_snapshot ?? ""} onChange={(event) => updateItem(item.id, { specified_image_url_snapshot: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Proposed / Reference Image URL</span>
                      <input value={item.proposed_image_url_snapshot ?? ""} onChange={(event) => updateItem(item.id, { proposed_image_url_snapshot: event.target.value || null })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                    </label>
                  </div>
                </details>
              </div>
            </div>
          </fieldset>

          <fieldset className="border border-zinc-300 bg-white p-3">
            <legend className="px-1 text-[11px] font-bold uppercase text-zinc-500">Materials & Finishes</legend>
            <div className="grid gap-3">
              {selectedFinishChips.length ? (
                <div className="flex flex-wrap gap-2">
                  {selectedFinishChips.map((chip) => (
                    <span key={chip.id} className="border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-900">
                      {chip.label}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-500">No finishes selected yet.</p>
              )}
              <div className="max-h-[460px] overflow-y-auto pr-1">
                <FinishSelectionsEditor
                  brands={productBrands}
                  allowMaterialContinuationPage={item.allow_material_continuation_page}
                  initialBrandId={null}
                  initialFinishes={selectedFinishes}
                  materialGroups={materialGroups}
                  materials={materials}
                  onChange={(nextFinishes) =>
                    updateItem(item.id, {
                      finish_selections_snapshot: nextFinishes,
                      finish_snapshot: finishSnapshotValue(nextFinishes),
                    })
                  }
                  quotationId={workspace.server_quotation_id}
                  templateMaterialGroupItems={templateMaterialGroupItems.filter((entry) => linkedGroupIds.has(entry.product_template_material_group_id))}
                  templateMaterialGroups={templateLinkedGroups}
                />
              </div>
            </div>
          </fieldset>
        </div>

        <div className="grid gap-4">
          {canSaveRowToProductLibrary(item) ? (
            <fieldset className="border border-zinc-300 bg-white p-3">
              <legend className="px-1 text-[11px] font-bold uppercase text-zinc-500">Product Library</legend>
              <div className="grid gap-2">
                <p className="text-xs text-zinc-500">
                  Save this quotation row as a new reusable product template.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSaveLibraryChoiceRowId(item.id);
                    setSaveLibraryMode("new");
                    setSaveLibraryTemplateSearch("");
                    setSaveLibraryTemplateId("");
                  }}
                  className="h-9 border border-emerald-900 bg-emerald-900 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800"
                >
                  Save to Product Library
                </button>
                {!canManageProductLibrary ? (
                  <p className="text-[11px] text-zinc-500">
                    Product Library saving is available to settings managers.
                  </p>
                ) : null}
              </div>
            </fieldset>
          ) : null}
          <fieldset className="border border-zinc-300 bg-white p-3">
            <legend className="px-1 text-[11px] font-bold uppercase text-zinc-500">Row Summary</legend>
            <div className="grid gap-2 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                <p className="text-[10px] font-semibold uppercase text-zinc-500">Discount amount</p>
                <p className="font-semibold text-zinc-900">{formatTableNumber(displayPricing.discountAmount)}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-zinc-500">Net price</p>
                <p className="font-semibold text-zinc-900">{formatTableNumber(displayPricing.netPrice)}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-zinc-500">Net total</p>
                <p className="font-semibold text-zinc-900">{formatTableNumber(displayPricing.netTotal)}</p>
              </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase text-zinc-500">Row total</p>
                  <p className="font-semibold text-zinc-900">{formatTableNumber(exactMoneyValue(item.qty * item.net_price))}</p>
                </div>
              </div>
            </div>
          </fieldset>

          {item.item_type === "product" && item.source_template_id ? (
            <div className="border border-zinc-300 bg-white p-3">
              <SaveLineToMyCollectionButton line={item} />
            </div>
          ) : null}

          {sourceSummaryRows.length ? (
            <fieldset className="border border-zinc-300 bg-white p-3">
              <legend className="px-1 text-[11px] font-bold uppercase text-zinc-500">Source / Library Price</legend>
              {editTemplateHref ? (
                <div className="mb-3 flex justify-end">
                  <Link
                    href={editTemplateHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center justify-center border border-zinc-300 bg-white px-3 text-[11px] font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                  >
                    Edit Product Template
                  </Link>
                </div>
              ) : null}
              <div className="grid gap-2 text-xs">
                {sourceSummaryRows.map((row) => (
                  <div key={row.label}>
                    <p className="text-[10px] font-semibold uppercase text-zinc-500">{row.label}</p>
                    <p className="text-zinc-800">{row.value}</p>
                  </div>
                ))}
              </div>
            </fieldset>
          ) : null}

          {selectedSnapshotRows.length ? (
            <fieldset className="border border-zinc-300 bg-white p-3">
              <legend className="px-1 text-[11px] font-bold uppercase text-zinc-500">Selected Product Snapshot</legend>
              <div className="grid gap-2 text-xs">
                {selectedSnapshotRows.map((row) => (
                  <div key={row.label}>
                    <p className="text-[10px] font-semibold uppercase text-zinc-500">{row.label}</p>
                    <p className="whitespace-pre-wrap text-zinc-800">{row.value}</p>
                  </div>
                ))}
              </div>
            </fieldset>
          ) : null}
        </div>
      </div>
    );
  }

  function continueSaveToProductLibrary(item: LocalQuotationItem) {
    const importDraft = encodeQuotationRowImportDraft(item);
    if (!importDraft) return;

    const nextHref =
      saveLibraryMode === "new"
        ? `/products/templates?addTemplate=1&quoteImportMode=new&quoteImportDraft=${encodeURIComponent(importDraft)}&returnTo=${encodeURIComponent(`/quotations/${workspace.server_quotation_id}/local-builder`)}`
        : saveLibraryTemplateId
          ? `/products/templates?template=${encodeURIComponent(saveLibraryTemplateId)}&editTemplate=${encodeURIComponent(saveLibraryTemplateId)}&quoteImportMode=existing&quoteImportDraft=${encodeURIComponent(importDraft)}&returnTo=${encodeURIComponent(`/quotations/${workspace.server_quotation_id}/local-builder`)}`
          : "";

    if (!nextHref) return;
    window.location.href = nextHref;
  }

  return (
    <div className="min-h-screen bg-zinc-100 text-zinc-950">
      <header className="sticky top-0 z-20 border-b border-zinc-300 bg-white">
        {!mobileToolbarExpanded ? (
          <div className="flex min-w-0 items-center justify-between gap-3 px-4 py-2.5 xl:hidden">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-zinc-950">{currentDocumentNumber ?? "Draft quotation"}</p>
              <p className="break-words text-xs font-semibold text-emerald-950">
                {formatWorkspaceMoney(workspace.currency, workspace.totals.grand_total, readPricingRule(workspace.layout_settings))}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMobileToolbarExpanded(true)}
              aria-controls="local-builder-toolbar-controls"
              aria-expanded={false}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700"
            >
              Show controls
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                className="h-3.5 w-3.5 fill-none stroke-current"
                strokeWidth="2"
              >
                <path d="m5 7.5 5 5 5-5" />
              </svg>
            </button>
          </div>
        ) : null}
        <div
          id="local-builder-toolbar-controls"
          className={`${mobileToolbarExpanded ? "flex" : "hidden"} flex-col gap-3 px-4 py-3 xl:flex`}
        >
          <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <div className="flex w-full items-center justify-between gap-3 xl:contents">
                <Link href={workspace.project_id ? `/clients/projects/${workspace.project_id}` : `/quotations/${workspace.server_quotation_id}`} className="inline-flex h-9 items-center border border-zinc-300 px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">Back</Link>
                <button
                  type="button"
                  onClick={() => {
                    setOpenToolbarDropdown(null);
                    setMobileToolbarExpanded(false);
                  }}
                  aria-controls="local-builder-toolbar-controls"
                  aria-expanded
                  className="inline-flex h-10 items-center gap-1.5 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 xl:hidden"
                >
                  Hide controls
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 20 20"
                    className="h-3.5 w-3.5 fill-none stroke-current"
                    strokeWidth="2"
                  >
                    <path d="m5 12.5 5-5 5 5" />
                  </svg>
                </button>
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-zinc-950">{currentDocumentNumber ?? "Draft quotation"} - {workspace.title}</p>
                <p className="truncate text-xs text-zinc-500">
                  {currentClientName} / {currentProjectDisplay}
                  {currentQuotationFolderNumber ? ` / ${currentQuotationFolderNumber}` : ""}
                </p>
              </div>
              <StatusBadge status={workspace.status} />
              <span className={`border px-2.5 py-1 text-xs font-semibold ${
                workspace.has_unsaved_changes
                  ? "border-amber-400 bg-amber-100 text-amber-950"
                  : "border-emerald-200 bg-emerald-50 text-emerald-900"
              }`}>
                {statusText(workspace, localDraftSaved, saveState)}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-start gap-x-3 gap-y-2 xl:justify-end" data-builder-header="controls">
              <div className="flex flex-wrap items-center gap-2 xl:border-r xl:border-zinc-200 xl:pr-3" data-builder-header-cluster="tools">
              <button
                type="button"
                onClick={undoLastChange}
                disabled={!historyPast.length}
                title="Undo last change"
                className="inline-flex h-9 w-9 items-center justify-center border border-zinc-300 bg-white text-sm font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:bg-zinc-100 disabled:text-zinc-400"
              >
                ↶
              </button>
              <button
                type="button"
                onClick={redoLastChange}
                disabled={!historyFuture.length}
                title="Redo last undone change"
                className="inline-flex h-9 w-9 items-center justify-center border border-zinc-300 bg-white text-sm font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:bg-zinc-100 disabled:text-zinc-400"
              >
                ↷
              </button>
              <ClickAwayWrapper
                className="relative xl:static"
                buttonClassName="inline-flex h-9 cursor-pointer items-center border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                buttonLabel="Columns"
                open={openToolbarDropdown === "columns"}
                onOpenChange={(open) => setOpenToolbarDropdown(open ? "columns" : null)}
              >
                <div className="absolute right-0 xl:right-3 xl:top-full z-30 mt-2 xl:mt-1 flex w-[760px] max-w-[calc(100vw-2rem)] xl:max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-10rem)] flex-col overflow-hidden border border-zinc-300 bg-white text-xs text-zinc-600 shadow-lg">
                  <div className="border-b border-zinc-200 px-4 py-3">
                    <p className="text-[10px] font-bold uppercase text-zinc-500">Local Column Settings</p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Column changes stay in this IndexedDB workspace until you use Save to Software.
                    </p>
                  </div>
                  <div className="max-h-[68vh] min-h-0 flex-1 overflow-y-auto px-4 py-3">
                    <div className="grid items-start gap-3 xl:grid-cols-2">
                      <fieldset className="border border-zinc-200 bg-zinc-50 p-3">
                        <legend className="px-1 text-[10px] font-bold uppercase text-zinc-500">
                          Specification Display
                        </legend>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {specificationMetadataFields.map(([key, label]) => (
                            <label key={key} className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
                              <input
                                type="checkbox"
                                checked={metadataSettings[key]}
                                onChange={(event) => updateSpecificationMetadataSetting(key, event.target.checked)}
                                className="h-4 w-4 rounded border-zinc-300"
                              />
                              <span>{label}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>

                      {columnSettingsGroups.map((group) => {
                        if (group.title === "Custom Printable Columns") {
                          return (
                            <fieldset key={group.title} className="border border-zinc-200 bg-zinc-50 p-3 xl:col-span-2">
                              <legend className="px-1 text-[10px] font-bold uppercase text-zinc-500">
                                {group.title}
                              </legend>
                              <p className="mb-2 text-[11px] text-zinc-500">Shown in Client View and PDF only when enabled per column.</p>
                              <div className="grid gap-2">
                                {customPrintableColumnDefs.length ? customPrintableColumnDefs.map((column) => {
                                  const tableColumn = activeColumnByKey.get(printableCustomColumnKey(column.id)) ?? customPrintableColumnTableColumn(column);
                                  const columnIndex = activeColumns.findIndex((entry) => entry.key === tableColumn.key);
                                  return (
                                    <div key={column.id} className="grid gap-2 rounded border border-zinc-200 bg-white p-2 lg:grid-cols-[minmax(0,1fr)_88px]">
                                      <div className="grid gap-2">
                                        <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_120px_auto]">
                                          <label className="grid gap-1">
                                            <span className="text-[10px] font-semibold uppercase text-zinc-500">Column name</span>
                                            <input
                                              value={column.label}
                                              onChange={(event) => updateCustomPrintableColumn(column.id, { label: event.target.value || "Printable Column" })}
                                              className="h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                            />
                                          </label>
                                          <label className="grid gap-1">
                                            <span className="text-[10px] font-semibold uppercase text-zinc-500">Type</span>
                                            <select
                                              value={column.type}
                                              onChange={(event) => updateCustomPrintableColumn(column.id, { type: normalizeCustomPrintableColumnType(event.target.value) })}
                                              className="h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                            >
                                              <option value="text">Text</option>
                                              <option value="number">Number</option>
                                              <option value="percentage">Percentage</option>
                                              <option value="image">Image</option>
                                            </select>
                                          </label>
                                          <div className="grid content-end">
                                            <button
                                              type="button"
                                              onClick={() => removeCustomPrintableColumn(column.id)}
                                              className="h-8 border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 transition hover:border-red-300 hover:text-red-800"
                                            >
                                              Remove
                                            </button>
                                          </div>
                                        </div>
                                        <div className="grid gap-2 sm:grid-cols-2">
                                          <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
                                            <input
                                              type="checkbox"
                                              checked={column.showInClient !== false}
                                              onChange={(event) => updateCustomPrintableColumn(column.id, { showInClient: event.target.checked })}
                                              className="h-4 w-4 rounded border-zinc-300"
                                            />
                                            <span>Show in Client View / PDF</span>
                                          </label>
                                          <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
                                            <input
                                              type="checkbox"
                                              checked={column.showInInternal !== false}
                                              onChange={(event) => updateCustomPrintableColumn(column.id, { showInInternal: event.target.checked })}
                                              className="h-4 w-4 rounded border-zinc-300"
                                            />
                                            <span>Show in Internal View</span>
                                          </label>
                                        </div>
                                      </div>
                                      <label className="grid gap-1">
                                        <div className="flex items-center justify-between gap-1">
                                          <span className="text-[10px] font-semibold uppercase text-zinc-500">Width</span>
                                          <div className="flex gap-1">
                                            <button
                                              type="button"
                                              onClick={() => moveColumnOrder(tableColumn.key, -1)}
                                              disabled={columnIndex <= 0}
                                              className="h-5 w-5 border border-zinc-300 bg-white text-[10px] font-semibold text-zinc-700 disabled:cursor-not-allowed disabled:text-zinc-300"
                                            >
                                              ↑
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => moveColumnOrder(tableColumn.key, 1)}
                                              disabled={columnIndex < 0 || columnIndex >= activeColumns.length - 1}
                                              className="h-5 w-5 border border-zinc-300 bg-white text-[10px] font-semibold text-zinc-700 disabled:cursor-not-allowed disabled:text-zinc-300"
                                            >
                                              ↓
                                            </button>
                                          </div>
                                        </div>
                                        <input
                                          type="number"
                                          min={40}
                                          max={800}
                                          value={column.width ?? tableColumn.defaultWidth}
                                          onChange={(event) => updateCustomPrintableColumn(column.id, { width: Number(event.target.value) || tableColumn.defaultWidth })}
                                          className="h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                        />
                                      </label>
                                    </div>
                                  );
                                }) : (
                                  <p className="text-xs text-zinc-500">No custom printable columns yet.</p>
                                )}
                                <div className="flex justify-start pt-1">
                                  <button
                                    type="button"
                                    onClick={() => setAddPrintableColumnOpen(true)}
                                    className="border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:border-emerald-900 hover:text-emerald-900"
                                  >
                                    + Add printable column
                                  </button>
                                </div>
                              </div>
                            </fieldset>
                          );
                        }

                        const groupColumns = group.keys
                          .map((key) => activeColumnByKey.get(key))
                          .filter((column): column is LocalBuilderColumn => Boolean(column));
                        if (!groupColumns.length) return null;

                        return (
                          <fieldset key={group.title} className="border border-zinc-200 bg-zinc-50 p-3">
                            <legend className="px-1 text-[10px] font-bold uppercase text-zinc-500">
                              {group.title}
                            </legend>
                            {group.internalOnly ? (
                              <p className="mb-2 text-[11px] text-zinc-500">Internal View only</p>
                            ) : null}
                            <div className="grid gap-2">
                              {groupColumns.map((column) => {
                                const setting = columnSettings.get(column.key);
                                const isVisible = setting?.visible ?? column.defaultVisible ?? true;
                                const currentWidth = setting?.width ?? column.defaultWidth;
                                const columnIndex = activeColumns.findIndex((entry) => entry.key === column.key);

                                return (
                                  <div key={column.key} className="grid grid-cols-[1fr_88px] items-center gap-2 rounded border border-zinc-200 bg-white px-2 py-2">
                                    <label className="flex min-w-0 items-center gap-2 text-xs font-semibold text-zinc-700">
                                      <input
                                        type="checkbox"
                                        checked={isVisible}
                                        onChange={(event) => updateColumnSetting(column.key, { visible: event.target.checked })}
                                        className="h-4 w-4 rounded border-zinc-300"
                                      />
                                      <span className="truncate" title={column.label}>{column.label}</span>
                                    </label>
                                    <label className="grid gap-1">
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="text-[10px] font-semibold uppercase text-zinc-500">Width</span>
                                        <div className="flex gap-1">
                                          <button
                                            type="button"
                                            onClick={() => moveColumnOrder(column.key, -1)}
                                            disabled={columnIndex <= 0}
                                            className="h-5 w-5 border border-zinc-300 bg-white text-[10px] font-semibold text-zinc-700 disabled:cursor-not-allowed disabled:text-zinc-300"
                                          >
                                            ↑
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => moveColumnOrder(column.key, 1)}
                                            disabled={columnIndex < 0 || columnIndex >= activeColumns.length - 1}
                                            className="h-5 w-5 border border-zinc-300 bg-white text-[10px] font-semibold text-zinc-700 disabled:cursor-not-allowed disabled:text-zinc-300"
                                          >
                                            ↓
                                          </button>
                                        </div>
                                      </div>
                                      <input
                                        type="number"
                                        min={40}
                                        max={800}
                                        value={currentWidth}
                                        onChange={(event) => updateColumnSetting(column.key, { width: Number(event.target.value) || column.defaultWidth })}
                                        className="h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                      />
                                    </label>
                                  </div>
                                );
                              })}
                            </div>
                          </fieldset>
                        );
                      })}

                      <fieldset className="border border-zinc-200 bg-zinc-50 p-3 xl:col-span-2">
                        <legend className="px-1 text-[10px] font-bold uppercase text-zinc-500">
                          Internal View Columns
                        </legend>
                        <p className="mb-2 text-[11px] text-zinc-500">Internal View only. Hidden in Client View and PDF/Preview.</p>
                        <div className="grid gap-2">
                          {["internal_notes", ...customInternalColumns.map((column) => internalCustomColumnKey(column.id))]
                            .map((key) => activeColumnByKey.get(key))
                            .filter((column): column is LocalBuilderColumn => Boolean(column))
                            .map((column) => {
                              const customColumnId = column.internalCustomColumnId ?? null;
                              const customColumn = customColumnId
                                ? customInternalColumns.find((entry) => entry.id === customColumnId) ?? null
                                : null;
                              const setting = columnSettings.get(column.key);
                              const columnIndex = activeColumns.findIndex((entry) => entry.key === column.key);
                              const isVisible = customColumn
                                ? customColumn.visible !== false
                                : setting?.visible ?? column.defaultVisible ?? true;
                              const currentWidth = customColumn
                                ? customColumn.width ?? column.defaultWidth
                                : setting?.width ?? column.defaultWidth;

                              return (
                                <div key={column.key} className="grid gap-2 rounded border border-zinc-200 bg-white p-2 lg:grid-cols-[minmax(0,1fr)_88px]">
                                  <div className="grid gap-2">
                                    <label className="flex min-w-0 items-center gap-2 text-xs font-semibold text-zinc-700">
                                      <input
                                        type="checkbox"
                                        checked={isVisible}
                                        onChange={(event) => customColumn
                                          ? updateInternalCustomColumn(customColumn.id, { visible: event.target.checked })
                                          : updateColumnSetting(column.key, { visible: event.target.checked })}
                                        className="h-4 w-4 rounded border-zinc-300"
                                      />
                                      <span className="truncate" title={column.label}>{column.label}</span>
                                    </label>
                                    {customColumn ? (
                                      <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_120px_auto]">
                                        <label className="grid gap-1">
                                          <span className="text-[10px] font-semibold uppercase text-zinc-500">Column name</span>
                                          <input
                                            value={customColumn.label}
                                            onChange={(event) => updateInternalCustomColumn(customColumn.id, { label: event.target.value || "Internal Column" })}
                                            className="h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                          />
                                        </label>
                                        <label className="grid gap-1">
                                          <span className="text-[10px] font-semibold uppercase text-zinc-500">Type</span>
                                          <select
                                            value={customColumn.type}
                                            onChange={(event) => updateInternalCustomColumn(customColumn.id, { type: normalizeInternalCustomColumnType(event.target.value) })}
                                            className="h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                          >
                                            <option value="text">Text</option>
                                            <option value="number">Number</option>
                                            <option value="date">Date</option>
                                          </select>
                                        </label>
                                        <div className="grid content-end">
                                          <button
                                            type="button"
                                            onClick={() => removeInternalCustomColumn(customColumn.id)}
                                            className="h-8 border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 transition hover:border-red-300 hover:text-red-800"
                                          >
                                            Remove
                                          </button>
                                        </div>
                                      </div>
                                    ) : null}
                                  </div>
                                  <label className="grid gap-1">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Width</span>
                                      <div className="flex gap-1">
                                        <button
                                          type="button"
                                          onClick={() => moveColumnOrder(column.key, -1)}
                                          disabled={columnIndex <= 0}
                                          className="h-5 w-5 border border-zinc-300 bg-white text-[10px] font-semibold text-zinc-700 disabled:cursor-not-allowed disabled:text-zinc-300"
                                        >
                                          ↑
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => moveColumnOrder(column.key, 1)}
                                          disabled={columnIndex < 0 || columnIndex >= activeColumns.length - 1}
                                          className="h-5 w-5 border border-zinc-300 bg-white text-[10px] font-semibold text-zinc-700 disabled:cursor-not-allowed disabled:text-zinc-300"
                                        >
                                          ↓
                                        </button>
                                      </div>
                                    </div>
                                    <input
                                      type="number"
                                      min={40}
                                      max={800}
                                      value={currentWidth}
                                      onChange={(event) => customColumn
                                        ? updateInternalCustomColumn(customColumn.id, { width: Number(event.target.value) || column.defaultWidth })
                                        : updateColumnSetting(column.key, { width: Number(event.target.value) || column.defaultWidth })}
                                      className="h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                                    />
                                  </label>
                                </div>
                              );
                            })}
                          <div className="flex justify-start pt-1">
                            <button
                              type="button"
                              onClick={() => setAddInternalColumnOpen(true)}
                              className="border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:border-emerald-900 hover:text-emerald-900"
                            >
                              + Add internal column
                            </button>
                          </div>
                        </div>
                      </fieldset>
                    </div>
                  </div>
                  <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-zinc-200 bg-white px-4 py-3">
                    <p className="text-[11px] text-zinc-500">
                      Internal columns stay local to this quotation and do not appear in Client View or PDF.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setAddInternalColumnOpen(true)}
                        className="border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:border-emerald-900 hover:text-emerald-900"
                      >
                        + Add internal column
                      </button>
                      <button
                        type="button"
                        onClick={() => commit((current) => ({
                          ...current,
                          layout_settings: {
                            ...localLayoutSettings(current.layout_settings),
                            columns: [],
                            columnOrder: [],
                            specificationMetadata: {},
                          },
                        }), { groupKey: "layout-settings", mode: "merge" })}
                        className="border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                      >
                        Reset defaults
                      </button>
                      <button
                        type="button"
                        onClick={saveColumnSettingsPanel}
                        className="border border-emerald-900 bg-emerald-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        Save columns
                      </button>
                    </div>
                  </div>
                </div>
              </ClickAwayWrapper>
              <button
                type="button"
                onClick={() => setCompactRows((on) => !on)}
                aria-pressed={compactRows}
                title="Show shorter rows. Screen only: nothing is saved and print/PDF are unchanged."
                className={`inline-flex h-9 items-center border px-3 text-xs font-semibold transition ${compactRows ? "border-emerald-900 bg-emerald-900 text-white" : "border-zinc-300 bg-white text-zinc-700 hover:border-emerald-900 hover:text-emerald-900"}`}
              >
                Compact
              </button>
              <ClickAwayWrapper
                className="relative xl:static"
                buttonClassName="inline-flex h-9 cursor-pointer items-center gap-1.5 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                buttonLabel={(
                  <>
                    Checks
                    {preSendErrorCount ? (
                      <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[10px] font-bold leading-5 text-white">{preSendChecks.length}</span>
                    ) : preSendWarningCount ? (
                      <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-amber-400 px-1.5 text-[10px] font-bold leading-5 text-amber-950">{preSendChecks.length}</span>
                    ) : (
                      <span aria-hidden="true" className="font-bold text-emerald-700">&#10003;</span>
                    )}
                    <span className="sr-only">{preSendChecks.length ? `${preSendErrorCount} errors, ${preSendWarningCount} warnings` : "no problems"}</span>
                  </>
                )}
                open={openToolbarDropdown === "checks"}
                onOpenChange={(open) => setOpenToolbarDropdown(open ? "checks" : null)}
              >
                <div data-pre-send-checks className="absolute right-0 xl:right-3 xl:top-full z-30 mt-2 xl:mt-1 flex w-[560px] max-w-[calc(100vw-2rem)] xl:max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-10rem)] flex-col overflow-hidden border border-zinc-300 bg-white text-xs text-zinc-600 shadow-lg">
                  <div className="border-b border-zinc-200 px-4 py-3">
                    <p className="text-[10px] font-bold uppercase text-zinc-500">Check before sending</p>
                    <p className="mt-1 text-xs text-zinc-500">These are reminders. Nothing is blocked.</p>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
                    {preSendChecks.length ? (
                      <ul className="grid gap-2">
                        {preSendChecks.map((check) => (
                          <li key={check.id} className="flex items-start justify-between gap-3 border border-zinc-200 bg-zinc-50 px-3 py-2">
                            <span className="min-w-0 flex-1">
                              <span className={`mr-2 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${check.severity === "error" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"}`}>{check.severity === "error" ? "Fix" : "Check"}</span>
                              <span className="text-xs text-zinc-800">{check.message}</span>
                            </span>
                            {check.target ? (
                              <button type="button" onClick={() => goToCheckTarget(check.target)} className="shrink-0 border border-zinc-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-900 hover:border-emerald-900">
                                {check.target.kind === "document" ? "Open Document Setup" : "Go to row"}
                              </button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs font-semibold text-emerald-800">&#10003; Nothing to fix.</p>
                    )}
                  </div>
                </div>
              </ClickAwayWrapper>
              <div className="flex border border-zinc-300 text-xs font-semibold">
                <button type="button" onClick={() => setView("client")} className={`h-9 px-3 ${view === "client" ? "bg-zinc-900 text-white" : "bg-white text-zinc-700"}`}>Client View</button>
                <button type="button" onClick={() => setView("internal")} className={`h-9 border-l border-zinc-300 px-3 ${view === "internal" ? "bg-zinc-900 text-white" : "bg-white text-zinc-700"}`}>Internal View</button>
              </div>
              </div>
              <div className="flex flex-wrap items-center gap-2" data-builder-header-cluster="actions">
              <button type="button" onClick={() => void saveToSoftware()} disabled={isPending} className="inline-flex h-9 items-center bg-emerald-900 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:bg-zinc-400">Save to Software</button>
              <ClickAwayWrapper
                className="relative"
                buttonClassName="inline-flex h-9 cursor-pointer items-center border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                buttonLabel="Downloads"
                open={openToolbarDropdown === "downloads"}
                onOpenChange={(open) => setOpenToolbarDropdown(open ? "downloads" : null)}
              >
                <div
                  className="fixed inset-x-3 bottom-3 top-3 z-50 flex w-auto max-w-none flex-col overflow-hidden rounded-lg border border-zinc-300 bg-white text-xs shadow-lg xl:absolute xl:inset-x-auto xl:bottom-auto xl:right-0 xl:top-auto xl:z-30 xl:mt-2 xl:w-[560px] xl:max-w-[calc(100vw-2rem)]"
                  onClickCapture={(event) => {
                    const target = event.target;
                    if (target instanceof Element && target.closest("a[href]")) {
                      setOpenToolbarDropdown(null);
                    }
                  }}
                >
                  <div className="border-b border-zinc-200 px-4 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">Downloads</p>
                      <button
                        type="button"
                        onClick={() => setOpenToolbarDropdown(null)}
                        aria-label="Close downloads"
                        className="inline-flex h-10 items-center justify-center rounded-md border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 xl:hidden"
                      >
                        Close
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Preview and export client and supplier documents from the current saved server quotation.
                    </p>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 xl:max-h-[68vh] xl:flex-none">
                    <div className="grid gap-4">
                      <section>
                        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">Client Documents</p>
                        <div className="mt-2 grid gap-2">
                          <DownloadMenuRow
                            disabled={workspace.has_unsaved_changes}
                            title="Quotation"
                            description="Client-facing commercial quote."
                            previewHref={`/quotations/${workspace.server_quotation_id}/pdf`}
                            previewLabel="Preview"
                            downloadHref={`/quotations/${workspace.server_quotation_id}/download-pdf`}
                            extraAction={{ label: "Download Excel", run: () => exportQuotationToExcel(workspace.server_quotation_id) }}
                          />
                          <DownloadMenuRow
                            disabled={workspace.has_unsaved_changes}
                            title="Specification Sheet"
                            description="Technical product specification."
                            previewHref={`/quotations/${workspace.server_quotation_id}/specification`}
                            previewLabel="Preview"
                            downloadHref={`/quotations/${workspace.server_quotation_id}/download-specification`}
                          />
                          <DownloadMenuRow
                            disabled={workspace.has_unsaved_changes}
                            title="Presentation"
                            description="Visual client presentation."
                            previewHref={`/quotations/${workspace.server_quotation_id}/presentation`}
                            previewLabel="Preview"
                            downloadHref={`/quotations/${workspace.server_quotation_id}/download-presentation`}
                            extraAction={{ label: "Download PPTX", run: () => exportPresentationToPptx(workspace.server_quotation_id) }}
                          />
                          <DownloadMenuRow
                            disabled={workspace.has_unsaved_changes}
                            title="Order Confirmation"
                            description="Client approval confirmation."
                            previewHref={`/quotations/${workspace.server_quotation_id}/order-confirmation`}
                            previewLabel="Preview / Edit"
                            downloadHref={`/quotations/${workspace.server_quotation_id}/download-order-confirmation`}
                          />
                        </div>
                      </section>
                      <section>
                        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">Supplier Documents</p>
                        <div className="mt-2 grid gap-2">
                          <DownloadMenuRow
                            disabled={workspace.has_unsaved_changes}
                            title="Procurement RFQ"
                            description="Supplier request for quotation."
                            previewHref={`/quotations/${workspace.server_quotation_id}/procurement-rfq`}
                            previewLabel="Preview / Edit"
                            downloadHref={`/quotations/${workspace.server_quotation_id}/download-procurement-rfq`}
                          />
                          <DownloadMenuRow
                            disabled={workspace.has_unsaved_changes}
                            title="Purchase Order"
                            description="Supplier purchase order."
                            previewHref={`/quotations/${workspace.server_quotation_id}/purchase-order`}
                            previewLabel="Preview / Edit"
                            downloadHref={`/quotations/${workspace.server_quotation_id}/download-purchase-order`}
                          />
                        </div>
                      </section>
                    </div>
                  </div>
                </div>
              </ClickAwayWrapper>
              <Link href={`/quotations/${workspace.server_quotation_id}`} className="inline-flex h-9 items-center border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">Summary</Link>
              <ClickAwayWrapper
                className="relative"
                buttonClassName="inline-flex h-9 cursor-pointer items-center border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                buttonLabel="More"
                open={openToolbarDropdown === "more"}
                onOpenChange={(open) => setOpenToolbarDropdown(open ? "more" : null)}
              >
                <div className="absolute right-0 z-30 mt-2 grid min-w-[220px] gap-2 border border-zinc-300 bg-white p-2 text-xs shadow-lg">
                  <p className="px-3 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Local Builder mode</p>
                  <button type="button" onClick={collapseAllSections} className="h-9 border border-zinc-300 bg-white px-3 text-left font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">Collapse all sections</button>
                  <button type="button" onClick={expandAllSections} className="h-9 border border-zinc-300 bg-white px-3 text-left font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">Expand all sections</button>
                  <button type="button" onClick={exportBackup} className="h-9 border border-zinc-300 bg-white px-3 text-left font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">
                    Export Backup JSON
                  </button>
                  <button type="button" onClick={() => importRef.current?.click()} className="h-9 border border-zinc-300 bg-white px-3 text-left font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">
                    Import Backup JSON
                  </button>
                </div>
              </ClickAwayWrapper>
              <div className="inline-flex h-9 items-center border border-emerald-900 bg-emerald-50 px-3 text-xs font-semibold text-emerald-950">
                Final Total: {formatWorkspaceMoney(workspace.currency, workspace.totals.grand_total, readPricingRule(workspace.layout_settings))}
              </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      {detailsModalItem ? (
        <>
          <style>{"@keyframes pw-details-slide-in{from{transform:translateX(100%)}to{transform:none}}"}</style>
          <aside
            ref={detailsPanelRef}
            role="dialog"
            aria-label="Edit row details"
            tabIndex={-1}
            style={{ "--details-panel-w": DETAILS_PANEL_WIDTH } as React.CSSProperties}
            className="fixed inset-y-0 right-0 z-50 flex h-[100dvh] w-full flex-col overflow-hidden bg-zinc-100 shadow-2xl outline-none [animation:pw-details-slide-in_180ms_ease-out] motion-reduce:[animation:none] sm:w-[var(--details-panel-w)] sm:max-w-[100vw] sm:border-l sm:border-zinc-300"
          >
            <div className="flex items-start justify-between gap-2 border-b border-zinc-300 bg-white px-3 py-3 sm:px-4">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Row {detailsNav ? detailsNav.index + 1 : ""} details</p>
                <p className="truncate text-sm font-semibold text-zinc-950">{detailsModalItem.item_name_snapshot || "Unnamed item"}</p>
                <p className="break-words text-xs text-zinc-500 sm:truncate">
                  Code: {detailsModalItem.item_code_snapshot || "-"} / Qty {detailsModalItem.qty} / Net Total {itemCountsInLocalTotals(detailsModalItem) ? formatTableNumber(detailsModalItem.net_total) : netTotalPlaceholder(detailsModalItem)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={!detailsNav?.previous}
                  onClick={() => detailsNav?.previous && setDetailsModalRowId(detailsNav.previous.id)}
                  aria-label="Previous row"
                  title="Previous row"
                  className="h-9 min-w-9 border border-zinc-300 bg-white px-2 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900 disabled:cursor-not-allowed disabled:opacity-40 sm:h-8 sm:min-w-8"
                >
                  {"\u25b2"}
                </button>
                <button
                  type="button"
                  disabled={!detailsNav?.next}
                  onClick={() => detailsNav?.next && setDetailsModalRowId(detailsNav.next.id)}
                  aria-label="Next row"
                  title="Next row"
                  className="h-9 min-w-9 border border-zinc-300 bg-white px-2 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900 disabled:cursor-not-allowed disabled:opacity-40 sm:h-8 sm:min-w-8"
                >
                  {"\u25bc"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDetailsModalRowId(null);
                    setSaveLibraryChoiceRowId(null);
                  }}
                  className="h-9 border border-emerald-900 bg-emerald-900 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800 sm:h-8"
                >
                  Done
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDetailsModalRowId(null);
                    setSaveLibraryChoiceRowId(null);
                  }}
                  aria-label="Close"
                  title="Close"
                  className="h-9 min-w-9 border border-zinc-300 bg-white px-2 text-sm font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900 sm:h-8 sm:min-w-8"
                >
                  {"\u2715"}
                </button>
              </div>
            </div>
            <div className="@container min-h-0 flex-1 overflow-y-auto px-3 py-3 [&_input]:min-h-10 [&_input]:text-base [&_select]:min-h-10 [&_select]:text-base [&_textarea]:text-base sm:px-5 sm:py-4 sm:[&_input]:min-h-8 sm:[&_input]:text-xs sm:[&_select]:min-h-8 sm:[&_select]:text-xs sm:[&_textarea]:text-xs">
              {renderRowDetailsModalContent(detailsModalItem)}
            </div>
          </aside>
        </>
      ) : null}

      {saveLibraryChoiceItem ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 px-4 py-6">
          <div className="w-full max-w-2xl border border-zinc-300 bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Product Library</p>
                <p className="text-sm font-semibold text-zinc-950">Save row to Product Library</p>
              </div>
              <button
                type="button"
                onClick={() => setSaveLibraryChoiceRowId(null)}
                className="h-9 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
              >
                Cancel
              </button>
            </div>
            <div className="grid gap-4 p-5">
              {!canManageProductLibrary ? (
                <p className="text-sm text-zinc-500">
                  Product Library saving is available to settings managers.
                </p>
              ) : (
                <>
                  <div className="grid gap-3 md:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setSaveLibraryMode("new")}
                      className={`rounded-lg border p-4 text-left transition ${saveLibraryMode === "new" ? "border-emerald-400 bg-emerald-50" : "border-zinc-200 bg-white hover:border-zinc-300"}`}
                    >
                      <p className="text-sm font-semibold text-zinc-950">New product/template</p>
                      <p className="mt-1 text-xs leading-5 text-zinc-500">
                        Open the existing Add Template form with this quotation row prefilled.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSaveLibraryMode("existing")}
                      className={`rounded-lg border p-4 text-left transition ${saveLibraryMode === "existing" ? "border-emerald-400 bg-emerald-50" : "border-zinc-200 bg-white hover:border-zinc-300"}`}
                    >
                      <p className="text-sm font-semibold text-zinc-950">Existing product/template</p>
                      <p className="mt-1 text-xs leading-5 text-zinc-500">
                        Open an existing template in the normal edit form and import this row there.
                      </p>
                    </button>
                  </div>
                  {saveLibraryMode === "existing" ? (
                    <div className="grid gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                      <label className="grid gap-1">
                        <span className="text-[10px] font-semibold uppercase text-zinc-500">Search existing template</span>
                        <input
                          value={saveLibraryTemplateSearch}
                          onChange={(event) => setSaveLibraryTemplateSearch(event.target.value)}
                          placeholder="Search by template name or code"
                          className="h-9 border border-zinc-300 bg-white px-3 text-xs outline-none focus:border-emerald-800"
                        />
                      </label>
                      <label className="grid gap-1">
                        <span className="text-[10px] font-semibold uppercase text-zinc-500">Select template</span>
                        <select
                          value={saveLibraryTemplateId}
                          onChange={(event) => setSaveLibraryTemplateId(event.target.value)}
                          className="h-9 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                        >
                          <option value="">Choose existing template</option>
                          {filteredLibraryTemplates.map((template) => (
                            <option key={template.id} value={template.id}>
                              {[template.template_name, template.template_code || template.item_code].filter(Boolean).join(" / ")}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  ) : null}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setSaveLibraryChoiceRowId(null)}
                      className="h-9 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => continueSaveToProductLibrary(saveLibraryChoiceItem)}
                      disabled={saveLibraryMode === "existing" && !saveLibraryTemplateId}
                      className="h-9 bg-emerald-900 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-600"
                    >
                      Continue
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {addInternalColumnOpen ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-950/45 px-4 py-6">
          <div className="w-full max-w-md border border-zinc-300 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Internal Column</p>
                <p className="text-sm font-semibold text-zinc-950">Add internal column</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAddInternalColumnOpen(false);
                  setNewInternalColumnName("");
                  setNewInternalColumnType("text");
                }}
                className="h-9 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
              >
                Cancel
              </button>
            </div>
            <div className="grid gap-3 p-5">
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Column name</span>
                <input
                  autoFocus
                  value={newInternalColumnName}
                  onChange={(event) => setNewInternalColumnName(event.target.value)}
                  placeholder="Factory Remark"
                  className="h-9 border border-zinc-300 bg-white px-3 text-xs outline-none focus:border-emerald-800"
                />
              </label>
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Column type</span>
                <select
                  value={newInternalColumnType}
                  onChange={(event) => setNewInternalColumnType(normalizeInternalCustomColumnType(event.target.value))}
                  className="h-9 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="date">Date</option>
                </select>
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAddInternalColumnOpen(false);
                    setNewInternalColumnName("");
                    setNewInternalColumnType("text");
                  }}
                  className="h-9 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={createInternalCustomColumn}
                  disabled={!newInternalColumnName.trim()}
                  className="h-9 bg-emerald-900 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-600"
                >
                  Add column
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {addPrintableColumnOpen ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-950/45 px-4 py-6">
          <div className="w-full max-w-md border border-zinc-300 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Printable Column</p>
                <p className="text-sm font-semibold text-zinc-950">Add printable column</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAddPrintableColumnOpen(false);
                  setNewPrintableColumnName("");
                  setNewPrintableColumnType("text");
                  setNewPrintableColumnWidth("160");
                  setNewPrintableColumnShowInClient(true);
                  setNewPrintableColumnShowInInternal(true);
                }}
                className="h-9 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
              >
                Cancel
              </button>
            </div>
            <div className="grid gap-3 p-5">
              <label className="grid gap-1">
                <span className="text-[10px] font-semibold uppercase text-zinc-500">Column name</span>
                <input
                  autoFocus
                  value={newPrintableColumnName}
                  onChange={(event) => setNewPrintableColumnName(event.target.value)}
                  placeholder="Factory Remark"
                  className="h-9 border border-zinc-300 bg-white px-3 text-xs outline-none focus:border-emerald-800"
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1">
                  <span className="text-[10px] font-semibold uppercase text-zinc-500">Column type</span>
                  <select
                    value={newPrintableColumnType}
                    onChange={(event) => setNewPrintableColumnType(normalizeCustomPrintableColumnType(event.target.value))}
                    className="h-9 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
                  >
                    <option value="text">Text</option>
                    <option value="number">Number</option>
                    <option value="percentage">Percentage</option>
                    <option value="image">Image</option>
                  </select>
                </label>
                <label className="grid gap-1">
                  <span className="text-[10px] font-semibold uppercase text-zinc-500">Width px</span>
                  <input
                    type="number"
                    min={40}
                    max={800}
                    value={newPrintableColumnWidth}
                    onChange={(event) => setNewPrintableColumnWidth(event.target.value)}
                    className="h-9 border border-zinc-300 bg-white px-3 text-xs outline-none focus:border-emerald-800"
                  />
                </label>
              </div>
              <div className="grid gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
                  <input
                    type="checkbox"
                    checked={newPrintableColumnShowInClient}
                    onChange={(event) => setNewPrintableColumnShowInClient(event.target.checked)}
                    className="h-4 w-4 rounded border-zinc-300"
                  />
                  <span>Show in Client View / PDF</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
                  <input
                    type="checkbox"
                    checked={newPrintableColumnShowInInternal}
                    onChange={(event) => setNewPrintableColumnShowInInternal(event.target.checked)}
                    className="h-4 w-4 rounded border-zinc-300"
                  />
                  <span>Show in Internal View</span>
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAddPrintableColumnOpen(false);
                    setNewPrintableColumnName("");
                    setNewPrintableColumnType("text");
                    setNewPrintableColumnWidth("160");
                    setNewPrintableColumnShowInClient(true);
                    setNewPrintableColumnShowInInternal(true);
                  }}
                  className="h-9 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={createPrintableCustomColumn}
                  disabled={!newPrintableColumnName.trim()}
                  className="h-9 bg-emerald-900 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-600"
                >
                  Add column
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {quoteDetailsOpen ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-zinc-950/55 px-4 py-6">
          <div className="flex max-h-[calc(100vh-3rem)] w-full max-w-4xl flex-col overflow-hidden border border-zinc-300 bg-zinc-100 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-zinc-300 bg-white px-4 py-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Quotation Details</p>
                <p className="text-sm font-semibold text-zinc-950">{currentDocumentNumber ?? "Draft quotation"} / {currentProjectDisplay}</p>
                <p className="text-xs text-zinc-500">Client company name stays read-only here. Quotation and linked project details save back when you use Save to Software.</p>
                {!workspace.project_id ? (
                  <p className="mt-1 text-xs text-amber-700">Confirmed project/order will be created after client approval.</p>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setQuoteDetailsOpen(false)}
                  className="h-9 border border-emerald-900 bg-emerald-900 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800"
                >
                  Save Details
                </button>
                <button
                  type="button"
                  onClick={() => setQuoteDetailsOpen(false)}
                  className="h-9 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="overflow-y-auto px-4 py-3">
              <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <fieldset className="border border-zinc-300 bg-white p-2.5">
                  <legend className="px-1 text-[11px] font-bold uppercase text-zinc-500">Quotation</legend>
                  <div className="grid gap-2 md:grid-cols-2">
                    <label className="grid gap-1 md:col-span-2">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Client</span>
                      <input value={currentClientName} readOnly className="h-8 border border-zinc-300 bg-zinc-50 px-2 text-xs text-zinc-500 outline-none" />
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Project / Quote No</span>
                      <input value={currentDocumentNumber ?? ""} readOnly className="h-8 border border-zinc-300 bg-zinc-50 px-2 text-xs text-zinc-700 outline-none" />
                      <span className="text-[10px] text-zinc-500">Generated automatically from client/project numbering.</span>
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Date</span>
                      <input type="date" value={workspace.quotation_date ?? ""} onChange={(event) => updateQuotationDetails({ quotation_date: event.target.value || workspace.quotation_date })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Status</span>
                      <select value={workspace.status} onChange={(event) => updateQuotationDetails({ status: event.target.value })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800">
                        {quotationStatusOptions.map((option) => (
                          <option key={option} value={option}>{statusLabel(option)}</option>
                        ))}
                      </select>
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Layout</span>
                      <select value={workspace.layout_mode} onChange={(event) => updateQuotationDetails({ layout_mode: event.target.value })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800">
                        {layoutModeOptions.map((option) => (
                          <option key={option} value={option}>{layoutLabels.get(option) ?? option}</option>
                        ))}
                      </select>
                      <p className="text-[10px] text-zinc-500">
                        Supported local columns change immediately. Saved preview/PDF uses this layout after Save to Software.
                      </p>
                    </label>
                    <label className="grid gap-1 md:col-span-2">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">View</span>
                      <input value={view === "internal" ? "Internal" : "Client"} readOnly className="h-8 border border-zinc-300 bg-zinc-50 px-2 text-xs text-zinc-500 outline-none" />
                    </label>
                  </div>
                </fieldset>

                <fieldset
                  className="border border-zinc-300 bg-white p-2.5"
                  onBlur={() => {
                    const patch = trimmedTextPatch(projectSnapshot, TRIM_ON_BLUR_PROJECT_FIELDS, "");
                    if (patch) updateProjectSnapshot(patch);
                  }}
                >
                  <legend className="px-1 text-[11px] font-bold uppercase text-zinc-500">Project</legend>
                  <div className="grid gap-2 md:grid-cols-2">
                    <label className="grid gap-1 md:col-span-2">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Project</span>
                      <input value={typedStringValue(projectSnapshot, "project_name")} onChange={(event) => updateProjectSnapshot({ project_name: keepTypedValue(event.target.value) ?? "" })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Attn / Contact</span>
                      <input value={typedStringValue(projectSnapshot, "attention_to")} onChange={(event) => updateProjectSnapshot({ attention_to: keepTypedValue(event.target.value) })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Location</span>
                      <input value={typedStringValue(projectSnapshot, "location")} onChange={(event) => updateProjectSnapshot({ location: keepTypedValue(event.target.value) })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Mobile</span>
                      <input value={typedStringValue(projectSnapshot, "attention_mobile")} onChange={(event) => updateProjectSnapshot({ attention_mobile: keepTypedValue(event.target.value) })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Telephone</span>
                      <input value={typedStringValue(projectSnapshot, "attention_landline")} onChange={(event) => updateProjectSnapshot({ attention_landline: keepTypedValue(event.target.value) })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Email</span>
                      <input value={typedStringValue(projectSnapshot, "attention_email")} onChange={(event) => updateProjectSnapshot({ attention_email: keepTypedValue(event.target.value) })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">PO Box</span>
                      <input value={typedStringValue(projectSnapshot, "po_box")} onChange={(event) => updateProjectSnapshot({ po_box: keepTypedValue(event.target.value) })} className="h-8 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" />
                    </label>
                    <label className="grid gap-1 md:col-span-2">
                      <span className="text-[10px] font-semibold uppercase text-zinc-500">Address</span>
                      <textarea value={typedStringValue(projectSnapshot, "project_address")} onChange={(event) => updateProjectSnapshot({ project_address: keepTypedValue(event.target.value) })} rows={3} className="w-full resize-y border border-zinc-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-800" />
                    </label>
                  </div>
                </fieldset>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <input
        ref={importRef}
        type="file"
        accept="application/json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void importBackup(file);
        }}
      />

      <main
        style={{ "--details-panel-w": DETAILS_PANEL_WIDTH } as React.CSSProperties}
        className={`mx-auto max-w-[1900px] px-4 py-5 transition-[padding] duration-200 motion-reduce:transition-none ${detailsModalItem ? "sm:pr-[calc(var(--details-panel-w)+1rem)]" : ""}`}
      >
        {localPersistenceError ? (
          <div role="alert" className="mb-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-950">
            <p>{localPersistenceError}</p>
            <button type="button" onClick={() => hydrated ? void saveLocalDraftNow() : setHydrationRetry((value) => value + 1)} className="mt-2 underline">Retry local storage</button>
            <button type="button" onClick={exportBackup} className="ml-4 mt-2 underline">Export in-memory JSON backup</button>
          </div>
        ) : null}
        {saveState === "conflict" ? (
          <div role="alert" data-testid="local-builder-conflict" className="mb-4 rounded border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            <p className="font-semibold">A newer quotation version is available.</p>
            <p className="mt-1">{builderConflictCopy.banner}</p>
            {conflictStep === "load" ? (
              <div className="mt-3 border border-amber-400 bg-white p-3">
                <p className="font-semibold">Discard your local draft and load the latest software version?</p>
                <p className="mt-1">{builderConflictCopy.loadConfirmation}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" disabled={isPending} onClick={() => void confirmLoadLatest()} className="h-8 bg-emerald-900 px-3 text-xs font-semibold text-white disabled:bg-zinc-400">Yes, discard my draft and load latest</button>
                  <button type="button" disabled={isPending} onClick={() => setConflictStep(null)} className="h-8 border border-zinc-300 bg-white px-3 text-xs font-semibold">Cancel</button>
                </div>
              </div>
            ) : conflictStep === "keep" ? (
              <div className="mt-3 border border-amber-400 bg-white p-3">
                <p className="font-semibold">Replace the newer software version with my current Local Builder version?</p>
                <p className="mt-1">{builderConflictCopy.keepConfirmation}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" disabled={isPending} onClick={() => void confirmKeepMine()} className="h-8 bg-red-800 px-3 text-xs font-semibold text-white disabled:bg-zinc-400">Yes, replace the software version</button>
                  <button type="button" disabled={isPending} onClick={() => setConflictStep(null)} className="h-8 border border-zinc-300 bg-white px-3 text-xs font-semibold">Cancel</button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={isPending} onClick={() => setConflictStep("load")} className="h-8 bg-emerald-900 px-3 text-xs font-semibold text-white disabled:bg-zinc-400">Load latest version</button>
                <button type="button" disabled={isPending} onClick={() => setConflictStep("keep")} className="h-8 border border-zinc-400 bg-white px-3 text-xs font-semibold disabled:text-zinc-400">Keep my version</button>
                <button type="button" disabled={isPending} onClick={() => void reviewDifferences()} className="h-8 border border-zinc-300 bg-white px-3 text-xs font-semibold disabled:text-zinc-400">Review differences</button>
                <button type="button" disabled={isPending} onClick={() => { setConflictDiff(null); setSaveState("idle"); setSaveMessage(""); }} className="h-8 px-3 text-xs font-semibold underline">Decide later</button>
              </div>
            )}
            {conflictDiff ? (
              <div className="mt-3 border border-zinc-300 bg-white p-3" data-testid="local-builder-conflict-diff">
                <p className="font-semibold">Your version compared with the software version</p>
                {hasDifferences(conflictDiff) ? (
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {conflictDiff.header.map((row) => <li key={row.label}>{row.label}: software {row.server || "-"} → yours {row.local || "-"}</li>)}
                    {conflictDiff.sectionsAdded.map((title, index) => <li key={`sa-${index}`}>Section only in your version: {title}</li>)}
                    {conflictDiff.sectionsRemoved.map((title, index) => <li key={`sr-${index}`}>Section only in the software: {title}</li>)}
                    {conflictDiff.itemsAdded.map((title, index) => <li key={`ia-${index}`}>Item only in your version: {title}</li>)}
                    {conflictDiff.itemsRemoved.map((title, index) => <li key={`ir-${index}`}>Item only in the software: {title}</li>)}
                    {conflictDiff.itemChanges.map((change, index) => <li key={`ic-${index}`}>{change.item} — {change.changes.join("; ")}</li>)}
                  </ul>
                ) : <p className="mt-1">{builderConflictCopy.emptyReview}</p>}
                <p className="mt-2 text-xs text-zinc-600">{builderConflictCopy.reviewLimitations}</p>
              </div>
            ) : null}
          </div>
        ) : null}
        {saveMessage ? (
          <div role="status" className={`mb-4 rounded border px-3 py-2 text-sm ${saveState === "saved" ? "border-emerald-200 bg-emerald-50 text-emerald-950" : "border-amber-300 bg-amber-50 text-amber-950"}`}>{saveMessage}</div>
        ) : null}

        <nav aria-label="Local builder views" className="mb-3 grid grid-cols-3 border border-zinc-300 bg-white text-xs font-semibold xl:hidden">
          {(["details", "items", "summary"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setMobileBuilderTab(tab)}
              aria-pressed={mobileBuilderTab === tab}
              className={`h-11 capitalize ${tab === "items" ? "border-x border-zinc-300" : ""} ${mobileBuilderTab === tab ? "bg-zinc-900 text-white" : "bg-white text-zinc-700"}`}
            >
              {tab}
            </button>
          ))}
        </nav>

        <section className={`${mobileBuilderTab === "details" ? "block" : "hidden"} border border-zinc-300 bg-white xl:block`}>
          <div className="flex items-center justify-between gap-3 border-b border-zinc-300 bg-zinc-50 px-3 py-2">
            <div>
              <p className="text-sm font-semibold text-zinc-950">Document Setup</p>
              <p className="text-xs text-zinc-500">Edit header, contact, reference, terms, and document notes in the shared setup form.</p>
            </div>
            {documentSetupAction ? cloneElement(documentSetupAction, {
              blockSaveReason: workspace.has_unsaved_changes || publicationMetadata(workspace).pending
                ? "You have unsaved changes in this quotation. Please click Save to Software first, then save Document Setup."
                : undefined,
            }) : (
              <button
                type="button"
                onClick={() => setQuoteDetailsOpen(true)}
                className="border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
              >
                Document Setup
              </button>
            )}
          </div>
          <div className="border-b border-zinc-300 [&>div>span:last-child]:min-w-0 [&>div>span:last-child]:break-words xl:hidden">
            <SheetInfo label="Client" value={currentClientName} />
            <SheetInfo label="Project" value={currentProjectDisplay} />
            <SheetInfo label="Attention" value={stringValue(projectSnapshot, "attention_to")} />
            <SheetInfo label="Quote Folder" value={currentQuotationFolderNumber} />
            <SheetInfo label="Date" value={workspace.quotation_date} />
            <SheetInfo label="Status" value={statusLabel(workspace.status)} />
            <SheetInfo label="Layout" value={layoutLabels.get(workspace.layout_mode) ?? workspace.layout_mode} />
            <SheetInfo label="Location" value={stringValue(projectSnapshot, "location")} />
            {mobileDetailsExpanded ? (
              <>
                <SheetInfo label="PO Box" value={stringValue(projectSnapshot, "po_box")} />
                <SheetInfo label="Mobile" value={stringValue(projectSnapshot, "attention_mobile")} />
                <SheetInfo label="Telephone" value={stringValue(projectSnapshot, "attention_landline")} />
                <SheetInfo label="Email" value={stringValue(projectSnapshot, "attention_email")} />
                <SheetInfo label="Address" value={stringValue(projectSnapshot, "project_address")} />
                <SheetInfo label="View" value={view === "internal" ? "Internal" : "Client"} />
              </>
            ) : null}
            <button
              type="button"
              onClick={() => setMobileDetailsExpanded((expanded) => !expanded)}
              aria-expanded={mobileDetailsExpanded}
              className="flex h-11 w-full items-center justify-center border-t border-zinc-300 bg-white px-3 text-xs font-semibold text-emerald-900"
            >
              {mobileDetailsExpanded ? "Hide full details" : "View full details"}
            </button>
          </div>
          <div className="hidden border-b border-zinc-300 xl:grid xl:grid-cols-2">
            <div className="border-b border-zinc-300 lg:border-b-0 lg:border-r">
              <div className="border-b border-zinc-300 px-3 py-2 text-center text-sm font-bold uppercase tracking-wide">Quotation</div>
              <SheetInfo label="Client" value={currentClientName} />
              <SheetInfo label="Attn" value={stringValue(projectSnapshot, "attention_to")} />
              <SheetInfo
                label="Project"
                value={[
                  currentProjectName === "-" ? "" : currentProjectName,
                  formatProjectReferenceDisplay({
                    project_number: stringValue(projectSnapshot, "project_number"),
                    project_code: stringValue(projectSnapshot, "project_code"),
                    project_year: stringValue(projectSnapshot, "project_year"),
                  }),
                  stringValue(projectSnapshot, "location"),
                ].filter(Boolean).join(" - ")}
              />
              <SheetInfo label="PO Box" value={stringValue(projectSnapshot, "po_box")} />
              <SheetInfo label="Mob" value={stringValue(projectSnapshot, "attention_mobile")} />
              <SheetInfo label="Tel" value={stringValue(projectSnapshot, "attention_landline")} />
              <SheetInfo label="Email" value={stringValue(projectSnapshot, "attention_email")} />
            </div>
            <div>
              <div className="border-b border-zinc-300 px-3 py-2 text-center text-sm font-bold uppercase tracking-wide">Reference</div>
              <SheetInfo label="Project / Quote No" value={currentDocumentNumber ?? "Draft"} />
              <SheetInfo label="Quotation Folder" value={currentQuotationFolderNumber} />
              <SheetInfo label="Date" value={workspace.quotation_date} />
              <SheetInfo label="Status" value={statusLabel(workspace.status)} />
              <SheetInfo label="Layout" value={layoutLabels.get(workspace.layout_mode) ?? workspace.layout_mode} />
              <SheetInfo label="Location" value={stringValue(projectSnapshot, "location")} />
              <SheetInfo label="Address" value={stringValue(projectSnapshot, "project_address")} />
              <SheetInfo label="View" value={view === "internal" ? "Internal" : "Client"} />
            </div>
          </div>

          <div className="hidden w-full xl:block">
            <style>{compactRowsCss}</style>
            <style>{"@media screen { tr[data-selected=\"true\"] > td { background-color: rgb(240 249 255); } }"}</style>
            <LocalBulkActionBar
              count={activeSelectedIds.length}
              percentText={bulkPercentText}
              onPercentText={setBulkPercentText}
              onApplyPercent={applyBulkPercent}
              onDuplicate={duplicateSelectedRows}
              onClientBrand={() => setClientBrandOpen(true)}
              sections={bulkMoveSections}
              moveTarget={bulkMoveTarget}
              onMoveTarget={setBulkMoveTarget}
              onMove={moveSelectedRows}
              deleteQuestion={bulkDelete.question}
              confirmingDelete={bulkConfirmingDelete}
              onAskDelete={() => setBulkConfirmingDelete(true)}
              onConfirmDelete={deleteSelectedRows}
              onCancelDelete={() => setBulkConfirmingDelete(false)}
              onClear={() => { setSelectedRowIds(new Set()); lastSelectedRowIdRef.current = null; setBulkConfirmingDelete(false); }}
              message={bulkMessage}
            />
            {clientBrandOpen && activeSelectedIds.length ? (
              <ClientBrandDialog
                rows={workspace.items.filter((item) => activeSelectedIds.includes(item.id))}
                allItems={workspace.items}
                status={workspace.status}
                savedBrands={[...savedBrands, ...addedBrands]}
                onApply={applyClientBrand}
                onClose={() => setClientBrandOpen(false)}
              />
            ) : null}
            <QuotationSheetTable
              columns={sheetColumns}
              compactRows={compactRows}
              key={sheetColumnSignature}
              minimumTableWidth={Math.max(1480, tableWidth)}
              onColumnWidthChange={(key, width) => updateColumnSetting(key, { width })}
              onRowHeightChange={updateRowHeight}
              quotationId={workspace.server_quotation_id}
            >
              <tbody>
                {displaySections.map((section, sectionIndex) => {
                  const previousSection = sectionIndex > 0 ? displaySections[sectionIndex - 1] : null;
                  const nextSection = displaySections[sectionIndex + 1];

                  if (section.renderAsMainOnly) {
                    const mainTotal = mainSectionTotalById.get(section.id) ?? 0;
                    const insertSubParentId = previousSection
                      ? previousSection.section_kind === "sub"
                        ? previousSection.parent_section_id
                        : previousSection.id
                      : section.id;
                    return (
                      <Fragment key={section.id}>
                        <InsertSectionRow canManage onAddMain={() => addSection("main", null, section.id)} onAddSub={() => addSection("sub", insertSubParentId ?? section.id, section.id)} totalColumns={totalColumns} />
                        <tr>
                          <td colSpan={totalColumns} data-section-id={section.id} className={`relative border border-zinc-300 px-3 py-3 uppercase tracking-wide ${sectionTitleClass(section)}`} style={section.row_height ? { height: `${section.row_height}px` } : undefined}>
                              <div className="flex items-center justify-between gap-3">
                                {sectionCollapseControl(section.id, "dark")}
                                <input value={section.section_title} onChange={(event) => updateSection(section.id, { section_title: event.target.value })} className="min-w-0 flex-1 bg-transparent outline-none" />
                                <div className="flex gap-2 text-[11px] normal-case">
                                  <button type="button" onClick={() => addSection("sub", section.id)} className="border border-white/20 px-2 py-1 hover:bg-white/10">+ Sub</button>
                                  <button type="button" onClick={() => moveSection(section.id, -1)} className="border border-white/20 px-2 py-1 hover:bg-white/10">Up</button>
                                  <button type="button" onClick={() => moveSection(section.id, 1)} className="border border-white/20 px-2 py-1 hover:bg-white/10">Down</button>
                                  <button type="button" onClick={() => removeSection(section.id)} className="border border-white/20 px-2 py-1 hover:bg-white/10">Remove</button>
                                </div>
                              </div>
                              <span aria-hidden="true" title="Drag to resize row" data-resize-row-id={section.id} data-resize-row-type="section" className="absolute bottom-0 left-0 h-2 w-full cursor-row-resize border-b-2 border-transparent transition hover:border-emerald-700" />
                          </td>
                        </tr>
                        {!childrenByParent.get(section.id)?.length ? (
                          <MainSectionTotalRow currency={workspace.currency} label={section.section_title} total={mainTotal} totalColumns={totalColumns} pricingRule={readPricingRule(workspace.layout_settings)} />
                        ) : null}
                      </Fragment>
                    );
                  }

                  // Display-only folding: a sub section under a collapsed main section hides everything but the main section total row.
                  const parentCollapsed = Boolean(section.parent_section_id && isSectionCollapsed(section.parent_section_id));
                  const selfCollapsed = isSectionCollapsed(section.id);
                  const { childrenByParent: optionalChildrenByParent, topLevel: topLevelSectionItems } = orderedItemsWithOptionalChildren(workspace.items, section.id);
                  const sectionItems = topLevelSectionItems.flatMap((item) => [
                    { item, isOptionalChild: false },
                    ...(collapsedOptionalParentIds.has(item.id)
                      ? []
                      : (optionalChildrenByParent.get(item.id) ?? []).map((child) => ({ item: child, isOptionalChild: true }))),
                  ]);
                  const sectionItemCount = topLevelSectionItems.length + Array.from(optionalChildrenByParent.values()).reduce((count, children) => count + children.length, 0);
                  const sectionTotal = sectionTotalById.get(section.id) ?? 0;

                  return (
                    <Fragment key={section.id}>
                      {!parentCollapsed ? (<>
                      <InsertSectionRow canManage onAddMain={() => addSection("main", null, section.id)} onAddSub={() => addSection("sub", section.parent_section_id ?? null, section.id)} totalColumns={totalColumns} />
                      <tr>
                        <td colSpan={totalColumns} data-section-id={section.id} className={`relative border border-zinc-300 px-3 py-2 uppercase tracking-wide ${sectionTitleClass(section)}`} style={section.row_height ? { height: `${section.row_height}px` } : undefined}>
                          <div className="flex items-center justify-between gap-3">
                            {sectionCollapseControl(section.id, "light")}
                            {sectionSelectControl(section.id)}
                            <input value={section.section_title} onChange={(event) => updateSection(section.id, { section_title: event.target.value })} className="min-w-0 flex-1 bg-transparent outline-none" />
                            <div className="flex gap-2 text-[11px] normal-case">
                              <button type="button" onClick={() => moveSection(section.id, -1)} className="border border-zinc-300 bg-white px-2 py-1 hover:border-emerald-900 hover:text-emerald-900">Up</button>
                              <button type="button" onClick={() => moveSection(section.id, 1)} className="border border-zinc-300 bg-white px-2 py-1 hover:border-emerald-900 hover:text-emerald-900">Down</button>
                              <button type="button" onClick={() => addSection("sub", section.parent_section_id ?? null)} className="border border-zinc-300 bg-white px-2 py-1 hover:border-emerald-900 hover:text-emerald-900">Add Section</button>
                              <button type="button" onClick={() => removeSection(section.id)} className="border border-red-200 bg-white px-2 py-1 text-red-700">Remove</button>
                            </div>
                          </div>
                          <span aria-hidden="true" title="Drag to resize row" data-resize-row-id={section.id} data-resize-row-type="section" className="absolute bottom-0 left-0 h-2 w-full cursor-row-resize border-b-2 border-transparent transition hover:border-emerald-700" />
                        </td>
                      </tr>
                      </>) : null}
                      {!selfCollapsed && !parentCollapsed ? (<>
                      <tr className="bg-zinc-100 text-[11px] font-bold uppercase text-zinc-700">
                        {visibleColumns.map((col) => (
                          <th
                            key={col.key}
                            className={`group relative border border-zinc-300 px-2 py-2 pr-4 ${col.key !== "edit" ? "pb-8" : ""} ${col.align === "center" ? "text-center" : col.align === "right" ? "text-right" : "text-left"}`}
                          >
                            <span className="block break-words">{col.label}</span>
                              {col.key !== "edit" ? (
                                <div className="pointer-events-none absolute inset-x-2 bottom-2 flex justify-center opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                                <span className="pointer-events-auto flex items-center gap-1 text-[10px] font-semibold normal-case">
                                  <button
                                    type="button"
                                    onClick={() => moveColumnOrder(col.key, -1)}
                                    className="h-5 w-5 border border-zinc-300 bg-white text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                                    title={`Move ${col.label} left`}
                                    aria-label={`Move ${col.label} left`}
                                  >
                                    ←
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => moveColumnOrder(col.key, 1)}
                                    className="h-5 w-5 border border-zinc-300 bg-white text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                                    title={`Move ${col.label} right`}
                                    aria-label={`Move ${col.label} right`}
                                  >
                                    →
                                  </button>
                                </span>
                                </div>
                              ) : null}
                            <span aria-hidden="true" data-resize-column={col.key} className="absolute right-0 top-0 h-full w-2 cursor-col-resize border-r-2 border-transparent transition hover:border-emerald-700" />
                          </th>
                        ))}
                      </tr>
                      {section.section_notes ? (
                        <tr>
                          <td colSpan={totalColumns} className="border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
                            <textarea value={section.section_notes ?? ""} onChange={(event) => updateSection(section.id, { section_notes: event.target.value || null })} rows={2} className="w-full resize-none bg-transparent outline-none" />
                          </td>
                        </tr>
                      ) : null}
                      {!sectionItemCount ? (
                        <tr>
                          <td colSpan={totalColumns} className="border border-zinc-300 bg-white px-3 py-6 text-center text-sm text-zinc-500">No rows yet.</td>
                        </tr>
                      ) : null}
                      {sectionItems.map(({ item, isOptionalChild }) => (
                        <Fragment key={item.id}>
                          {itemTypeDisplay(item) === "blank" ? (
                            <>
                              <tr className="align-middle" style={{ minHeight: `${itemRowMinHeight(item.row_height)}px` }}>
                                <td colSpan={isColVisible("edit") ? totalColumns - 1 : totalColumns} className="h-8 border border-zinc-300 bg-white" />
                                {isColVisible("edit") && (
                                  <td className="border border-zinc-300 bg-zinc-50 px-2 py-2 align-top text-center">
                                    <div className="flex flex-col gap-1 text-[11px] font-semibold">
                                      {copiedRowClipboard ? (
                                        <>
                                          <button type="button" onClick={() => pasteCopiedRowRelative(item.id, "above")} className="text-left text-emerald-900">Paste above</button>
                                          <button type="button" onClick={() => pasteCopiedRowRelative(item.id, "below")} className="text-left text-emerald-900">Paste below</button>
                                        </>
                                      ) : null}
                                      <button type="button" onClick={() => copyItem(item.id)} className="text-left text-emerald-900">Copy row</button>
                                      <button type="button" onClick={() => removeItemWithOptionals(item.id)} className="text-left text-red-700">Remove</button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                              <ItemRowResizeHandle item={item} totalColumns={totalColumns} />
                            </>
                          ) : itemTypeDisplay(item) === "note" ? (
                            <>
                              <tr className="align-middle" style={{ minHeight: `${itemRowMinHeight(item.row_height)}px` }}>
                                <td colSpan={isColVisible("edit") ? totalColumns - 1 : totalColumns} className="border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-700 break-words whitespace-pre-wrap">
                                  <div className="grid gap-1">
                                    <input value={item.item_name_snapshot ?? "Note"} onChange={(event) => updateItem(item.id, { item_name_snapshot: event.target.value })} className="bg-transparent font-semibold outline-none w-full" />
                                    <textarea value={item.specification_snapshot ?? ""} onChange={(event) => updateItem(item.id, { specification_snapshot: event.target.value || null })} rows={3} className="w-full resize-none bg-transparent outline-none" />
                                  </div>
                                </td>
                                {isColVisible("edit") && (
                                  <td className="border border-zinc-300 bg-zinc-50 px-2 py-2 align-top text-center">
                                    <div className="flex flex-col gap-1 text-[11px] font-semibold">
                                      <button type="button" onClick={() => moveItem(section.id, item.id, -1)} className="text-left text-zinc-700">Up</button>
                                      <button type="button" onClick={() => moveItem(section.id, item.id, 1)} className="text-left text-zinc-700">Down</button>
                                      {copiedRowClipboard ? (
                                        <>
                                          <button type="button" onClick={() => pasteCopiedRowRelative(item.id, "above")} className="text-left text-emerald-900">Paste above</button>
                                          <button type="button" onClick={() => pasteCopiedRowRelative(item.id, "below")} className="text-left text-emerald-900">Paste below</button>
                                        </>
                                      ) : null}
                                      <button type="button" onClick={() => copyItem(item.id)} className="text-left text-emerald-900">Copy row</button>
                                      <button type="button" onClick={() => duplicateItem(item.id)} className="text-left text-zinc-700">Duplicate</button>
                                      <button type="button" onClick={() => removeItemWithOptionals(item.id)} className="text-left text-red-700">Remove</button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                              <ItemRowResizeHandle item={item} totalColumns={totalColumns} />
                            </>
                          ) : (() => {
                            const rowSerial = rowSerialByItemId.get(item.id) ?? 0;
                            const imageCellHeight = rowContentHeight(item.row_height, 118);
                            const compactCellClassName = "border border-zinc-300 px-2.5 py-2.5 align-middle text-zinc-700";
                            const dimensionValue = localDimensionValue(item);
                            const originDisplay = localOriginDisplay(item);
                            const isEditingOriginCell = editingOriginCellId === item.id;
                            const clientNote = clientBrandNote(item, view);
                            const displayPricing = workspaceItemDisplayPricing(workspace, item);
                            const cleanedSpecification = specificationWithoutDuplicateCode({
                              code: item.item_code_snapshot,
                              specification: metadataSettings.size ? specificationWithoutDuplicateDimension(item.specification_snapshot, item.size_snapshot) : item.specification_snapshot,
                            });
                            const specificationTitle = item.item_name_snapshot || item.model_snapshot || item.item_code_snapshot || "";
                            const showSpecificationTitle = metadataSettings.title;
                            const showSpecificationDimension = metadataSettings.size;
                            const specificationDetailRows = [
                              metadataSettings.finish && !visibleColumnKeys.has("finish") && item.finish_snapshot
                                ? ["Finish", item.finish_snapshot]
                                : null,
                              metadataSettings.warranty && !visibleColumnKeys.has("warranty") && item.warranty_snapshot
                                ? ["Warranty", item.warranty_snapshot]
                                : null,
                            ].filter((row): row is [string, string] => Boolean(row));
                            const internalMetadata = internalItemMetadata(item);
                            const discountPercentValue = displayPricing.unitPrice > 0
                              ? exactMoneyValue(displayPricing.discountAmount / displayPricing.unitPrice * 100)
                              : 0;
                            const margin = internalMarginValues(displayPricing.netPrice, internalMetadata.costPrice ?? null);
                            const marginPercentLabel = margin.percent === null
                              ? "-"
                              : `${formatTableNumber(margin.percent)}%`;
                            const marginAmountLabel = margin.amount === null
                              ? "-"
                              : formatTableNumber(margin.amount);
                            const optionalChildren = optionalChildrenByParent.get(item.id) ?? [];
                            const hasOptionalChildren = optionalChildren.length > 0;
                            const optionalChildrenCollapsed = collapsedOptionalParentIds.has(item.id);
                            const renderOrderedItemCell = (column: typeof visibleColumns[number]) => {
                              if (column.customPrintableColumnId) {
                                const customColumn = customPrintableColumnDefs.find((entry) => entry.id === column.customPrintableColumnId);
                                if (!customColumn) return null;

                                return (
                                  <td key={column.key} className={`${compactCellClassName} break-words`}>
                                    {customColumn.type === "text" ? (
                                      <LocalAutoResizeTextarea
                                        value={customPrintableColumnValue(item, customColumn.id)}
                                        onChange={(value) => updateItem(item.id, updateItemCustomPrintableColumnValue(item, customColumn.id, value))}
                                        placeholder={`Add ${customColumn.label.toLowerCase()}`}
                                        className="w-full resize-none overflow-hidden bg-transparent text-xs leading-5 outline-none focus:bg-emerald-50"
                                      />
                                    ) : customColumn.type === "image" ? (
                                      <LocalQuotationCustomPrintableImageCell
                                        columnId={customColumn.id}
                                        item={item}
                                        quotationId={workspace.server_quotation_id}
                                        rowHeight={item.row_height}
                                        updateItem={(patch) => updateItem(item.id, patch)}
                                      />
                                    ) : (
                                      <div className="relative grid h-full items-center">
                                        <input
                                          type="number"
                                          step="any"
                                          value={customPrintableColumnValue(item, customColumn.id)}
                                          onChange={(event) => updateItem(item.id, updateItemCustomPrintableColumnValue(item, customColumn.id, event.target.value))}
                                          className={`w-full bg-transparent text-xs outline-none ${customColumn.type === "percentage" ? "pr-5 text-center" : "text-center"}`}
                                        />
                                        {customColumn.type === "percentage" ? (
                                          <span className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-xs text-zinc-500">%</span>
                                        ) : null}
                                      </div>
                                    )}
                                  </td>
                                );
                              }

                              if (column.internalCustomColumnId) {
                                const customColumn = customInternalColumns.find((entry) => entry.id === column.internalCustomColumnId);
                                if (!customColumn) return null;

                                return (
                                  <td key={column.key} className={`${compactCellClassName} break-words`}>
                                    {customColumn.type === "text" ? (
                                      <LocalAutoResizeTextarea
                                        value={internalCustomColumnValue(item, customColumn.id)}
                                        onChange={(value) => updateItem(item.id, updateItemInternalCustomColumnValue(item, customColumn.id, value))}
                                        placeholder={`Add ${customColumn.label.toLowerCase()}`}
                                        className="w-full resize-none overflow-hidden bg-transparent text-xs leading-5 outline-none focus:bg-emerald-50"
                                      />
                                    ) : (
                                      <div className="grid h-full items-center">
                                        <input
                                          type={customColumn.type === "date" ? "date" : "number"}
                                          step={customColumn.type === "number" ? "any" : undefined}
                                          value={internalCustomColumnValue(item, customColumn.id)}
                                          onChange={(event) => updateItem(item.id, updateItemInternalCustomColumnValue(item, customColumn.id, event.target.value))}
                                          className={`w-full bg-transparent text-xs outline-none ${customColumn.type === "number" ? "text-center" : ""}`}
                                        />
                                      </div>
                                    )}
                                  </td>
                                );
                              }

                              switch (column.key) {
                                case "manual_serial":
                                  return <td key={column.key} className={`${compactCellClassName} break-words text-center text-xs`}><div className="grid h-full content-center"><input value={item.manual_serial ?? ""} onChange={(event) => updateItem(item.id, { manual_serial: keepTypedValue(event.target.value) })} className="w-full bg-transparent text-center text-xs outline-none" /></div></td>;
                                case "s_no":
                                  return <td key={column.key} className={`${compactCellClassName} break-words text-center text-xs`}>{rowSerial ? <input type="checkbox" checked={selectedRowIds.has(item.id)} onChange={() => undefined} onClick={(event) => toggleRowSelected(item.id, event.shiftKey)} aria-label={`Select row ${rowSerial}`} className="mr-1 h-3.5 w-3.5 align-middle print:hidden" /> : null}{rowSerial || "-"}</td>;
                                case "code":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><div className="grid h-full content-center"><input value={item.item_code_snapshot ?? ""} onChange={(event) => updateItem(item.id, { item_code_snapshot: event.target.value || null })} className="w-full bg-transparent text-xs font-semibold outline-none" /></div></td>;
                                case "specified_image":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><div className="flex h-full items-center"><LocalQuotationImageCell field="specified_image_url_snapshot" item={item} quotationId={workspace.server_quotation_id} rowHeight={imageCellHeight} updateItem={(patch) => updateItem(item.id, patch)} /></div></td>;
                                case "proposed_image":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><div className="flex h-full items-center"><LocalQuotationImageCell field="proposed_image_url_snapshot" item={item} quotationId={workspace.server_quotation_id} rowHeight={imageCellHeight} updateItem={(patch) => updateItem(item.id, patch)} /></div></td>;
                                case "specification":
                                  return <td key={column.key} data-cell="specification" data-spec-open={specExpandedRowIds.has(item.id) ? "true" : undefined} className={`${compactCellClassName} break-words whitespace-pre-wrap ${isOptionalChild ? "bg-red-50/40 pl-5" : ""}`}><div className="flex h-full min-h-full flex-col justify-center py-0.5 text-left"><div className="flex items-center gap-2">{hasOptionalChildren ? (<button type="button" onClick={() => setCollapsedOptionalParentIds((current) => { const next = new Set(current); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next; })} className="h-5 w-5 border border-zinc-300 bg-white text-[11px] font-bold text-zinc-700" title={optionalChildrenCollapsed ? "Show optional items" : "Hide optional items"}>{optionalChildrenCollapsed ? ">" : "v"}</button>) : isOptionalChild ? (<span className="h-5 w-5 border-l border-red-200" />) : null}{showSpecificationTitle ? (<input value={item.item_name_snapshot ?? specificationTitle} onChange={(event) => updateItem(item.id, { item_name_snapshot: keepTypedValue(event.target.value) })} className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-zinc-950 outline-none focus:bg-emerald-50" />) : (<span className="text-[10px] font-semibold uppercase text-zinc-400">Title hidden in specification</span>)}{isOptionalQuotationItem(item) ? <OptionalBadge /> : null}{item.is_rate_only || item.line_style === "rate_only" ? <RateOnlyBadge /> : null}</div><LocalAutoResizeTextarea value={cleanedSpecification ?? ""} onChange={(value) => { const original = item.specification_snapshot; const suppressed = metadataSettings.size && original !== specificationWithoutDuplicateDimension(original, item.size_snapshot); const suffix = suppressed ? original?.split(/\r?\n/).at(-1) : null; updateItem(item.id, { specification_snapshot: keepTypedValue([value, suffix].filter(Boolean).join("\n")) }); }} placeholder="Click to add specification" className="mt-1 w-full resize-none overflow-hidden bg-transparent text-xs leading-5 text-zinc-700 outline-none focus:bg-emerald-50" />{showSpecificationDimension ? (<label className="mt-1 flex items-center gap-1 text-xs leading-4 text-zinc-500"><span className="font-semibold">Dimension:</span><input value={item.size_snapshot ?? dimensionValue ?? ""} onChange={(event) => updateItem(item.id, { size_snapshot: keepTypedValue(event.target.value) })} placeholder="Click to add dimension" className="min-w-0 flex-1 bg-transparent text-xs text-zinc-600 outline-none focus:bg-emerald-50" /></label>) : null}{specificationDetailRows.length ? (<dl className="mt-2 grid gap-0.5 border-t border-zinc-200 pt-1.5 text-[11px] leading-4 text-zinc-500">{specificationDetailRows.map(([label, value]) => (<div key={label} className="grid grid-cols-[88px_1fr] gap-1"><dt className="font-semibold text-zinc-500">{label}:</dt><dd className="text-zinc-600">{value}</dd></div>))}</dl>) : null}{compactRows ? (<button type="button" onClick={() => setSpecExpandedRowIds((current) => { const next = new Set(current); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next; })} aria-expanded={specExpandedRowIds.has(item.id)} className="mt-1 self-start text-[10px] font-semibold text-emerald-900 underline print:hidden">{specExpandedRowIds.has(item.id) ? "Show less" : "Show more"}</button>) : null}</div></td>;
                                case "origin":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><div className="flex h-full min-h-full flex-col justify-center gap-1.5 py-0.5 text-center leading-5" onBlur={(event) => { const nextTarget = event.relatedTarget instanceof Node ? event.relatedTarget : null; if (!event.currentTarget.contains(nextTarget)) { setEditingOriginCellId((current) => (current === item.id ? null : current)); } }}>{view === "client" && clientNote ? <span className="block text-[11px] text-amber-700 print:hidden">{clientNote}</span> : null}{isEditingOriginCell ? (<><input autoFocus value={item.brand_name_snapshot ?? (originDisplay.brand ?? "")} onChange={(event) => updateItem(item.id, { brand_name_snapshot: keepTypedValue(event.target.value) })} placeholder="Brand" className="w-full bg-transparent text-center text-xs font-semibold text-zinc-950 outline-none focus:bg-emerald-50" /><input value={item.origin_snapshot ?? (originDisplay.origin ?? "")} onChange={(event) => updateItem(item.id, { origin_snapshot: keepTypedValue(event.target.value) })} placeholder="Origin" className="w-full bg-transparent text-center text-xs text-zinc-700 outline-none focus:bg-emerald-50" /><input value={item.supplier_name_snapshot ?? (originDisplay.supplier ?? "")} onChange={(event) => updateItem(item.id, { supplier_name_snapshot: keepTypedValue(event.target.value) })} placeholder="Supplier" className="w-full bg-transparent text-center text-xs text-zinc-500 outline-none focus:bg-emerald-50" /></>) : (<button type="button" onClick={() => setEditingOriginCellId(item.id)} className="w-full bg-transparent text-center outline-none">{originDisplay.primaryLine ? (<span className="block text-xs font-semibold uppercase text-zinc-950">{originDisplay.primaryLine}</span>) : (<span className="block text-xs text-zinc-400">Click to add origin / supplier</span>)}{view === "internal" && clientNote ? (<span className="mt-0.5 block text-[11px] text-amber-700 print:hidden">{clientNote}</span>) : null}{originDisplay.supplier ? (<span className="mt-1 block text-[11px] text-zinc-500">Supplier: {originDisplay.supplier}</span>) : null}</button>)}</div></td>;
                                case "model":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><div className="grid h-full content-center"><input value={item.model_snapshot ?? ""} onChange={(event) => updateItem(item.id, { model_snapshot: keepTypedValue(event.target.value) })} className="w-full bg-transparent text-xs outline-none" /></div></td>;
                                case "finish":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><LocalAutoResizeTextarea value={item.finish_snapshot ?? ""} onChange={(value) => updateItem(item.id, { finish_snapshot: keepTypedValue(value) })} placeholder="Click to add finish" className="w-full resize-none overflow-hidden bg-transparent text-xs leading-5 outline-none focus:bg-emerald-50" /></td>;
                                case "size":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><div className="grid h-full content-center"><input value={item.size_snapshot ?? dimensionValue ?? ""} onChange={(event) => updateItem(item.id, { size_snapshot: keepTypedValue(event.target.value) })} className="w-full bg-transparent text-xs outline-none" /></div></td>;
                                case "warranty":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><div className="grid h-full content-center"><input value={item.warranty_snapshot ?? ""} onChange={(event) => updateItem(item.id, { warranty_snapshot: keepTypedValue(event.target.value) })} className="w-full bg-transparent text-xs outline-none" /></div></td>;
                                case "qty":
                                  return <td key={column.key} className={`${compactCellClassName} break-words text-center`}><div className="grid h-full items-center"><input type="number" min={item.item_type === "blank" || item.item_type === "note" ? 0 : 1} step="1" value={item.qty} onChange={(event) => updateItem(item.id, { qty: event.target.value })} className="w-full bg-transparent text-center text-xs outline-none" /></div></td>;
                                case "unit_price":
                                  return <td key={column.key} className={`${compactCellClassName} break-words text-center`}><div className="grid h-full items-center"><input type="number" min={0} step="any" value={displayPricing.unitPrice} onChange={(event) => updateItem(item.id, { unit_price: event.target.value })} className="w-full bg-transparent text-center text-xs outline-none" /></div></td>;
                                case "discount":
                                  return <td key={column.key} className={`${compactCellClassName} break-words text-center`}><div className="grid h-full content-center"><input type="number" min={0} step="any" value={item.discount_value} onChange={(event) => updateItem(item.id, { discount_value: event.target.value })} className="w-full bg-transparent text-center text-xs outline-none" /><span className="mt-1 text-[10px] text-zinc-500">{normalizedDiscountType(item.discount_type) === "percent" ? "%" : normalizedDiscountType(item.discount_type) === "amount" ? workspace.currency : "No discount"}</span></div></td>;
                                case "discount_percentage":
                                  return <td key={column.key} className={`${compactCellClassName} break-words text-center text-xs`}>{displayPricing.discountAmount > 0 ? `${formatTableNumber(discountPercentValue)}%` : "-"}</td>;
                                case "discount_amount":
                                  return <td key={column.key} className={`${compactCellClassName} break-words text-center`}><div className="grid h-full content-center text-center text-xs">{formatTableNumber(displayPricing.discountAmount)}</div></td>;
                                case "net_price":
                                  return <td key={column.key} className={`${compactCellClassName} break-words text-center text-xs`}>{formatTableNumber(displayPricing.netPrice)}</td>;
                                case "net_total":
                                  return <td key={column.key} className={`${compactCellClassName} break-words text-center text-xs font-semibold`}>{itemCountsInLocalTotals(item) ? formatTableNumber(displayPricing.netTotal) : <span className={item.is_rate_only || item.line_style === "rate_only" ? "text-sky-700" : "text-red-700"}>{netTotalPlaceholder(item)}</span>}</td>;
                                case "supplier_name":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><div className="grid h-full content-center"><input value={item.supplier_name_snapshot ?? ""} onChange={(event) => updateItem(item.id, { supplier_name_snapshot: keepTypedValue(event.target.value) })} className="w-full bg-transparent text-xs outline-none" /></div></td>;
                                case "internal_notes":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><LocalAutoResizeTextarea value={internalMetadata.internalNotes ?? ""} onChange={(value) => updateItem(item.id, updateItemInternalMetadata(item, { internalNotes: value }))} placeholder="Add internal note" className="w-full resize-none overflow-hidden bg-transparent text-xs leading-5 outline-none focus:bg-emerald-50" /></td>;
                                case "cost_price":
                                  return <td key={column.key} className={`${compactCellClassName} break-words text-center`}><div className="grid h-full items-center"><input type="number" min={0} step="any" value={internalMetadata.costPrice ?? ""} onChange={(event) => updateItem(item.id, updateItemInternalMetadata(item, { costPrice: event.target.value === "" ? null : Number(event.target.value) }))} className="w-full bg-transparent text-center text-xs outline-none" /></div></td>;
                                case "margin_percent":
                                  return <td key={column.key} className={`${compactCellClassName} break-words text-center text-xs`}>{marginPercentLabel}</td>;
                                case "margin_amount":
                                  return <td key={column.key} className={`${compactCellClassName} break-words text-center text-xs`}>{marginAmountLabel}</td>;
                                case "supplier_notes":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><LocalAutoResizeTextarea value={internalMetadata.supplierNotes ?? ""} onChange={(value) => updateItem(item.id, updateItemInternalMetadata(item, { supplierNotes: value }))} placeholder="Add supplier note" className="w-full resize-none overflow-hidden bg-transparent text-xs leading-5 outline-none focus:bg-emerald-50" /></td>;
                                case "delivery_lead_time":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><div className="grid h-full content-center"><input value={internalMetadata.deliveryLeadTime ?? ""} onChange={(event) => updateItem(item.id, updateItemInternalMetadata(item, { deliveryLeadTime: event.target.value }))} className="w-full bg-transparent text-xs outline-none" /></div></td>;
                                case "internal_status":
                                  return <td key={column.key} className={`${compactCellClassName} break-words`}><div className="grid h-full content-center"><input value={internalMetadata.internalStatus ?? ""} onChange={(event) => updateItem(item.id, updateItemInternalMetadata(item, { internalStatus: event.target.value }))} className="w-full bg-transparent text-xs outline-none" /></div></td>;
                                case "edit":
                                  return <td key={column.key} className="border border-zinc-300 px-2 py-2 align-middle text-center">
                                    <div className="grid h-full min-h-full content-center justify-items-center gap-1.5" data-preserve-anchor={`item-${item.id}`}>
                                      {copiedRowId === item.id ? (<span className="text-[10px] font-semibold text-emerald-800">Copied</span>) : null}
                                      <div className="flex items-center justify-center gap-1">
                                        {localPersistenceError ? (<span role="img" aria-label="Not saved locally" title={localPersistenceError} className="flex h-6 w-4 items-center justify-center text-sm font-bold leading-none text-red-600">!</span>) : null}
                                        <button type="button" data-details-trigger={item.id} onClick={() => setDetailsModalRowId(item.id)} aria-label="Edit details" title="Edit details" className="h-6 min-w-6 border border-zinc-300 bg-white px-1.5 text-[11px] font-semibold leading-none text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"><svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M11 2.5l2.5 2.5L5.5 13H3v-2.5L11 2.5z" /></svg></button>
                                        {reconfigureButton(item)}
                                        <button type="button" onClick={() => moveItem(section.id, item.id, -1)} aria-label="Move row up" title="Move row up" className="h-6 min-w-6 border border-zinc-300 bg-white px-1.5 text-[11px] font-semibold leading-none text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">▲</button>
                                        <button type="button" onClick={() => moveItem(section.id, item.id, 1)} aria-label="Move row down" title="Move row down" className="h-6 min-w-6 border border-zinc-300 bg-white px-1.5 text-[11px] font-semibold leading-none text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">▼</button>
                                      <SharedQuotationMoreMenu actionButtons={(<>{item.item_type === "product" && item.source_template_id ? (<SaveLineToMyCollectionButton line={item} />) : null}{copiedRowClipboard ? (<><button type="button" onClick={() => pasteCopiedRowRelative(item.id, "above")} className="h-7 w-full border border-emerald-200 bg-emerald-50 px-2 text-left text-xs font-semibold text-emerald-900 transition hover:border-emerald-300">Paste copied row above</button><button type="button" onClick={() => pasteCopiedRowRelative(item.id, "below")} className="h-7 w-full border border-emerald-200 bg-emerald-50 px-2 text-left text-xs font-semibold text-emerald-900 transition hover:border-emerald-300">Paste copied row below</button></>) : null}<button type="button" onClick={() => copyItem(item.id)} className="h-7 w-full border border-emerald-200 bg-emerald-50 px-2 text-left text-xs font-semibold text-emerald-900 transition hover:border-emerald-300">Copy row</button><button type="button" onClick={() => duplicateItem(item.id)} className="h-7 w-full border border-zinc-300 bg-white px-2 text-left text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">Duplicate below</button><button type="button" onClick={() => removeItemWithOptionals(item.id)} className="h-7 w-full border border-red-200 bg-white px-2 text-left text-xs font-semibold text-red-700 transition hover:border-red-300 hover:text-red-800">Remove</button><SaveAsCustomItemButton row={item} /></>)} itemId={item.id} menuClassName="absolute right-0 z-30 mt-1 w-56 border border-zinc-300 bg-white p-2 text-left shadow-lg" mergeControl={(<><label className="grid gap-1"><span className="text-[10px] font-semibold uppercase text-zinc-500">Merge</span><select value={mergeModeForItem(item)} onChange={(event) => updateItem(item.id, updateItemMergeMode(item, event.target.value))} className="h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"><option value="none">No merge</option><option value="merge_specification">Merge spec</option><option value="merge_full_row">Merge full row</option></select></label><label className="grid gap-1 mt-2"><span className="text-[10px] font-semibold uppercase text-zinc-500">Row Height (px)</span><input type="number" min={40} value={item.row_height || ""} onChange={(event) => updateItem(item.id, { row_height: event.target.value ? clampRowHeight(Number(event.target.value)) : null })} className="h-8 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800" placeholder="Auto" /></label></>)} />
                                      </div>
                                    </div>
                                  </td>;
                                default:
                                  return null;
                              }
                            };

                            return (
                            <>
                              <tr
                                data-row-id={item.id}
                                className={`align-middle ${isOptionalChild ? "bg-red-50/20" : ""} ${detailsModalRowId === item.id ? "bg-emerald-50/80" : ""}`}
                                data-selected={selectedRowIds.has(item.id) ? "true" : undefined}
                                style={{ minHeight: `${itemRowMinHeight(item.row_height)}px` }}
                                onBlur={() => {
                                  const patch = trimmedTextPatch(item as unknown as Record<string, unknown>, TRIM_ON_BLUR_ITEM_FIELDS);
                                  if (patch) updateItem(item.id, patch as Partial<LocalQuotationItem>);
                                }}
                              >
                              {visibleColumns.map((column) => renderOrderedItemCell(column))}
                            </tr>
                            <ItemRowResizeHandle item={item} totalColumns={totalColumns} />
                            </>
                            );
                          })()}
                        </Fragment>
                      ))}
                      <SectionTotalRow currency={workspace.currency} total={sectionTotal} totalColumns={totalColumns} pricingRule={readPricingRule(workspace.layout_settings)} />
                      <tr>
                        <td colSpan={totalColumns} className="border border-zinc-300 bg-zinc-50 px-2 py-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button type="button" onClick={() => addItem(section.id, "custom")} className="border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">+ Item Row</button>
                            <button type="button" onClick={() => addItem(section.id, "note")} className="border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">+ Note Row</button>
                            <button type="button" onClick={() => addItem(section.id, "blank")} className="border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">+ Blank Row</button>
                            {copiedRowClipboard ? (
                              <>
                                <button type="button" onClick={() => pasteCopiedRow(section.id)} className="border border-emerald-900 bg-emerald-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-800">Paste copied row</button>
                                <button type="button" onClick={clearCopiedRow} className="border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900">Clear copied row</button>
                                <span className="text-xs text-emerald-900">
                                  Copied from {copiedRowClipboard.source_quotation_label}
                                </span>
                              </>
                            ) : null}
                            <CustomItemTargetProvider value={{ kind: "local", onAdd: (item) => addCustomItemRow(section.id, item), onAddHistory: (data) => addHistoryCustomRow(section.id, data) }}>
                  <ProductLibrarySelector
                              brands={productBrands}
                              canManageProductLibrary={canManageProductLibrary}
                              onMaterialGroupLinked={keepMaterialLink}
                              categories={productCategories}
                              clientHistory={{ clientId: workspace.client_id ?? null, clientName: currentClientName === "-" ? "" : currentClientName, quoteCurrency: workspace.currency }}
                              components={productComponents}
                              defaultCurrencyRates={defaultCurrencyRates}
                              linkedFamilies={productLinkedFamilies}
                              materialGroups={materialGroups}
                              materials={materials}
                              onAddLocalItem={(item) => addProductItem(section.id, item)}
                              pricingRule={readPricingRule(workspace.layout_settings)}
                              quotationId={workspace.server_quotation_id}
                              returnTo={`/quotations/${workspace.server_quotation_id}/local-builder`}
                              sectionId={section.id}
                              templateMaterialGroupItems={templateMaterialGroupItems}
                              templateMaterialGroups={templateMaterialGroups}
                              templates={productTemplates}
                            />
                            </CustomItemTargetProvider>
                            <span className="ml-auto text-xs text-zinc-500">Save to Software before preview/download.</span>
                          </div>
                        </td>
                      </tr>
                      </>) : null}
                      {section.parent_section_id && sectionsById.get(section.parent_section_id)?.section_kind === "main" && nextSection?.parent_section_id !== section.parent_section_id ? (
                        <MainSectionTotalRow currency={workspace.currency} label={sectionsById.get(section.parent_section_id)?.section_title ?? ""} total={mainSectionTotalById.get(section.parent_section_id) ?? 0} totalColumns={totalColumns} pricingRule={readPricingRule(workspace.layout_settings)} />
                      ) : null}
                    </Fragment>
                  );
                })}
                <InsertSectionRow canManage onAddMain={() => addSection("main")} onAddSub={() => addSection("sub")} totalColumns={totalColumns} />
                {!displaySections.length ? (
                  <tr>
                    <td colSpan={totalColumns} className="border-t border-zinc-300 bg-white p-8">
                      <div className="mx-auto max-w-xl border border-dashed border-zinc-300 bg-zinc-50 p-5 text-center text-sm text-zinc-500">
                        Start with a main section like GROUND FLOOR, or add a normal section directly.
                      </div>
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </QuotationSheetTable>
          </div>
        </section>

        <section className={`${mobileBuilderTab === "items" ? "grid" : "hidden"} min-w-0 gap-3 xl:hidden`}>
          {displaySections.map((section) => {
            if (section.renderAsMainOnly) {
              return (
                <div key={section.id} className="min-w-0 bg-zinc-900 px-3 py-3 text-sm font-bold uppercase tracking-wide text-white">
                  <div className="flex min-w-0 items-center justify-between gap-3">
                    <span className="min-w-0 break-words">{section.section_title || "Main Section"}</span>
                    <button
                      type="button"
                      onClick={() => setMobileSectionMoreId((current) => current === section.id ? null : section.id)}
                      aria-expanded={mobileSectionMoreId === section.id}
                      className="h-10 shrink-0 border border-white/30 px-3 text-xs font-semibold normal-case tracking-normal"
                    >
                      More
                    </button>
                  </div>
                  {mobileSectionMoreId === section.id ? (
                    <div className="mt-3 grid min-w-0 gap-2 border border-white/20 bg-white/10 p-3 normal-case tracking-normal">
                      <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase text-zinc-300">
                        Section name
                        <input
                          value={section.section_title}
                          onChange={(event) => updateSection(section.id, { section_title: event.target.value })}
                          className="h-10 min-w-0 border border-zinc-300 bg-white px-3 text-sm font-medium normal-case text-zinc-900 outline-none"
                        />
                      </label>
                      <button type="button" onClick={() => { addSection("sub", section.id); setMobileSectionMoreId(null); }} className="h-10 border border-white/30 px-3 text-left text-xs font-semibold">Add subsection</button>
                      <button type="button" onClick={() => { moveSection(section.id, -1); setMobileSectionMoreId(null); }} className="h-10 border border-white/30 px-3 text-left text-xs font-semibold">Move up</button>
                      <button type="button" onClick={() => { moveSection(section.id, 1); setMobileSectionMoreId(null); }} className="h-10 border border-white/30 px-3 text-left text-xs font-semibold">Move down</button>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm("Remove this quotation section?")) {
                            removeSection(section.id);
                            setMobileSectionMoreId(null);
                          }
                        }}
                        className="h-10 border border-red-300 bg-white px-3 text-left text-xs font-semibold text-red-700"
                      >
                        Remove section
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            }

            const { childrenByParent: optionalChildrenByParent, topLevel: topLevelSectionItems } = orderedItemsWithOptionalChildren(workspace.items, section.id);
            const mobileSectionItems = topLevelSectionItems.flatMap((item) => [
              { item, isOptionalChild: false },
              ...(collapsedOptionalParentIds.has(item.id)
                ? []
                : (optionalChildrenByParent.get(item.id) ?? []).map((child) => ({ item: child, isOptionalChild: true }))),
            ]);

            return (
              <div key={section.id} className="min-w-0 border border-zinc-300 bg-white">
                <div className="flex min-w-0 items-center justify-between gap-3 border-b border-zinc-300 bg-zinc-100 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="break-words text-xs font-bold uppercase tracking-wide text-zinc-800">{section.section_title || "Section"}</p>
                    {section.parent_section_id ? (
                      <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                        {sectionsById.get(section.parent_section_id)?.section_title || "Main Section"}
                      </p>
                    ) : null}
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-zinc-500">
                    {mobileSectionItems.length} {mobileSectionItems.length === 1 ? "item" : "items"}
                  </span>
                </div>
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 border-b border-zinc-200 bg-zinc-50 p-2">
                  <ProductLibrarySelector
                    brands={productBrands}
                    canManageProductLibrary={canManageProductLibrary}
                    onMaterialGroupLinked={keepMaterialLink}
                    categories={productCategories}
                    clientHistory={{ clientId: workspace.client_id ?? null, clientName: currentClientName === "-" ? "" : currentClientName, quoteCurrency: workspace.currency }}
                    components={productComponents}
                    defaultCurrencyRates={defaultCurrencyRates}
                    linkedFamilies={productLinkedFamilies}
                    materialGroups={materialGroups}
                    materials={materials}
                    onAddLocalItem={(item) => addProductItem(section.id, item)}
                    pricingRule={readPricingRule(workspace.layout_settings)}
                    quotationId={workspace.server_quotation_id}
                    returnTo={`/quotations/${workspace.server_quotation_id}/local-builder`}
                    sectionId={section.id}
                    templateMaterialGroupItems={templateMaterialGroupItems}
                    templateMaterialGroups={templateMaterialGroups}
                    templates={productTemplates}
                    triggerClassName="h-10 min-w-0 border border-emerald-900 bg-emerald-900 px-2 text-xs font-semibold text-white"
                    triggerLabel="Add from Library"
                  />
                  <button
                    type="button"
                    onClick={() => addItem(section.id, "custom")}
                    className="h-10 min-w-0 border border-zinc-300 bg-white px-2 text-xs font-semibold text-zinc-700"
                  >
                    Add Product
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileSectionMoreId((current) => current === section.id ? null : section.id)}
                    aria-expanded={mobileSectionMoreId === section.id}
                    className="h-10 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700"
                  >
                    More
                  </button>
                </div>
                {mobileSectionMoreId === section.id ? (
                  <div className="grid min-w-0 gap-2 border-b border-zinc-300 bg-zinc-50 p-3">
                    <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase text-zinc-500">
                      Section name
                      <input
                        value={section.section_title}
                        onChange={(event) => updateSection(section.id, { section_title: event.target.value })}
                        className="h-10 min-w-0 border border-zinc-300 bg-white px-3 text-sm font-medium normal-case text-zinc-900 outline-none"
                      />
                    </label>
                    {copiedRowClipboard ? (
                      <>
                        <button type="button" onClick={() => { pasteCopiedRow(section.id); setMobileSectionMoreId(null); }} className="h-10 border border-emerald-200 bg-emerald-50 px-3 text-left text-xs font-semibold text-emerald-900">Paste copied row</button>
                        <button type="button" onClick={() => { clearCopiedRow(); setMobileSectionMoreId(null); }} className="h-10 border border-zinc-300 bg-white px-3 text-left text-xs font-semibold text-zinc-700">Clear copied row</button>
                      </>
                    ) : null}
                    <button type="button" onClick={() => { addItem(section.id, "note"); setMobileSectionMoreId(null); }} className="h-10 border border-zinc-300 bg-white px-3 text-left text-xs font-semibold text-zinc-700">Add note row</button>
                    <button type="button" onClick={() => { addItem(section.id, "blank"); setMobileSectionMoreId(null); }} className="h-10 border border-zinc-300 bg-white px-3 text-left text-xs font-semibold text-zinc-700">Add blank row</button>
                    <button type="button" onClick={() => { moveSection(section.id, -1); setMobileSectionMoreId(null); }} className="h-10 border border-zinc-300 bg-white px-3 text-left text-xs font-semibold text-zinc-700">Move up</button>
                    <button type="button" onClick={() => { moveSection(section.id, 1); setMobileSectionMoreId(null); }} className="h-10 border border-zinc-300 bg-white px-3 text-left text-xs font-semibold text-zinc-700">Move down</button>
                    <button type="button" onClick={() => { addSection("sub", section.parent_section_id ?? null); setMobileSectionMoreId(null); }} className="h-10 border border-zinc-300 bg-white px-3 text-left text-xs font-semibold text-zinc-700">Add section</button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm("Remove this quotation section?")) {
                          removeSection(section.id);
                          setMobileSectionMoreId(null);
                        }
                      }}
                      className="h-10 border border-red-200 bg-white px-3 text-left text-xs font-semibold text-red-700"
                    >
                      Remove section
                    </button>
                  </div>
                ) : null}
                {section.section_notes ? (
                  <p className="border-b border-zinc-200 px-3 py-2 text-xs leading-5 text-zinc-600">{section.section_notes}</p>
                ) : null}
                <div className="grid min-w-0 gap-2 p-2">
                  {mobileSectionItems.length ? mobileSectionItems.map(({ item, isOptionalChild }) => {
                    const itemType = itemTypeDisplay(item);
                    const rowSerial = isSerialCountedLine(item) ? ++mobileRunningSerialNumber : 0;
                    const imageUrl = item.proposed_image_url_snapshot || item.specified_image_url_snapshot || null;
                    const title = item.item_name_snapshot || item.model_snapshot || item.item_code_snapshot || (itemType === "note" ? "Note" : itemType === "blank" ? "Blank row" : "Unnamed item");
                    const lineTotal = itemCountsInLocalTotals(item)
                      ? formatWorkspaceMoney(workspace.currency, item.net_total, readPricingRule(workspace.layout_settings))
                      : netTotalPlaceholder(item);

                    return (
                      <article key={item.id} className={`min-w-0 border p-3 ${isOptionalChild ? "ml-3 border-red-200 bg-red-50/30" : "border-zinc-300 bg-white"}`}>
                        <div className="flex min-w-0 items-start gap-3">
                          {itemType !== "blank" && itemType !== "note" ? (
                            imageUrl ? (
                              <FinishImagePreview alt={title} className="h-20 w-20 shrink-0 overflow-hidden border border-zinc-200 bg-zinc-50 [&_img]:object-contain" value={imageUrl} />
                            ) : (
                              <div className="flex h-20 w-20 shrink-0 items-center justify-center border border-dashed border-zinc-300 bg-zinc-50 px-2 text-center text-[10px] font-semibold uppercase text-zinc-400">
                                No image
                              </div>
                            )
                          ) : null}
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                              {rowSerial ? `Item ${rowSerial}` : itemType === "note" ? "Note" : "Blank row"}
                              {isOptionalChild ? " · Optional" : ""}
                            </p>
                            <p className="mt-1 break-words text-sm font-semibold text-zinc-950">{title}</p>
                            {item.specification_snapshot ? (
                              <p className="mt-1 line-clamp-3 break-words text-xs leading-5 text-zinc-600">{item.specification_snapshot}</p>
                            ) : null}
                            {itemType !== "blank" && itemType !== "note" ? (
                              <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                                <div>
                                  <p className="text-[10px] font-semibold uppercase text-zinc-500">Qty</p>
                                  <p className="font-semibold text-zinc-800">{formatTableNumber(item.qty)}</p>
                                </div>
                                <div className="min-w-0 text-right">
                                  <p className="text-[10px] font-semibold uppercase text-zinc-500">Net Total</p>
                                  <p className="break-words font-semibold text-emerald-950">{lineTotal}</p>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        </div>
                        <div className={`mt-3 grid gap-2 ${itemType === "blank" ? "grid-cols-1" : itemType === "note" ? "grid-cols-2" : "grid-cols-3"}`}>
                          {itemType !== "blank" ? (
                            <button
                              type="button"
                              onClick={() => {
                                setMobileImageItemId(null);
                                setMobileMoreItemId(null);
                                setDetailsModalRowId(item.id);
                              }}
                              data-details-trigger={item.id}
                              className="h-10 min-w-0 border border-emerald-900 bg-emerald-900 px-2 text-xs font-semibold text-white"
                            >
                              Edit item
                            </button>
                          ) : null}
                          {itemType !== "blank" && itemType !== "note" ? (
                            <button
                              type="button"
                              onClick={() => {
                                setMobileMoreItemId(null);
                                setMobileImageItemId((current) => current === item.id ? null : item.id);
                              }}
                              aria-expanded={mobileImageItemId === item.id}
                              className="h-10 min-w-0 border border-zinc-300 bg-white px-2 text-xs font-semibold text-zinc-700"
                            >
                              Image
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              setMobileImageItemId(null);
                              setMobileMoreItemId((current) => current === item.id ? null : item.id);
                            }}
                            aria-expanded={mobileMoreItemId === item.id}
                            className="h-10 min-w-0 border border-zinc-300 bg-white px-2 text-xs font-semibold text-zinc-700"
                          >
                            More
                          </button>
                        </div>
                        {copiedRowId === item.id ? (
                          <p className="mt-2 text-xs font-semibold text-emerald-800">Copied</p>
                        ) : null}
                        {mobileImageItemId === item.id && itemType !== "blank" && itemType !== "note" ? (
                          <div className="mt-3 grid min-w-0 gap-3 border border-zinc-300 bg-zinc-50 p-3">
                            <div className="flex items-center justify-between gap-3">
                              <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">Item image</p>
                              <button
                                type="button"
                                onClick={() => setMobileImageItemId(null)}
                                className="h-10 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700"
                              >
                                Close
                              </button>
                            </div>
                            <div className="min-w-0 [&_button]:h-10 [&_button]:border [&_button]:border-zinc-300 [&_button]:bg-white [&_button]:px-3 [&_button]:text-xs">
                              <LocalQuotationImageCell
                                item={item}
                                quotationId={workspace.server_quotation_id}
                                rowHeight={170}
                                updateItem={(patch) => updateItem(item.id, patch)}
                              />
                            </div>
                          </div>
                        ) : null}
                        {mobileMoreItemId === item.id ? (
                          <div className="mt-3 grid min-w-0 gap-2 border border-zinc-300 bg-zinc-50 p-3">
                            {item.item_type === "product" && item.source_template_id ? (<SaveLineToMyCollectionButton line={item} />) : null}<SaveAsCustomItemButton row={item} />
                            {reconfigureButton(item, true)}
                            {itemType !== "blank" ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    moveItem(section.id, item.id, -1);
                                    setMobileMoreItemId(null);
                                  }}
                                  className="h-10 border border-zinc-300 bg-white px-3 text-left text-xs font-semibold text-zinc-700"
                                >
                                  Move up
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    moveItem(section.id, item.id, 1);
                                    setMobileMoreItemId(null);
                                  }}
                                  className="h-10 border border-zinc-300 bg-white px-3 text-left text-xs font-semibold text-zinc-700"
                                >
                                  Move down
                                </button>
                              </>
                            ) : null}
                            {copiedRowClipboard ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    pasteCopiedRowRelative(item.id, "above");
                                    setMobileMoreItemId(null);
                                  }}
                                  className="h-10 border border-emerald-200 bg-emerald-50 px-3 text-left text-xs font-semibold text-emerald-900"
                                >
                                  Paste copied row above
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    pasteCopiedRowRelative(item.id, "below");
                                    setMobileMoreItemId(null);
                                  }}
                                  className="h-10 border border-emerald-200 bg-emerald-50 px-3 text-left text-xs font-semibold text-emerald-900"
                                >
                                  Paste copied row below
                                </button>
                              </>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => {
                                copyItem(item.id);
                                setMobileMoreItemId(null);
                              }}
                              className="h-10 border border-emerald-200 bg-emerald-50 px-3 text-left text-xs font-semibold text-emerald-900"
                            >
                              Copy row
                            </button>
                            {itemType !== "blank" ? (
                              <button
                                type="button"
                                onClick={() => {
                                  duplicateItem(item.id);
                                  setMobileMoreItemId(null);
                                }}
                                className="h-10 border border-zinc-300 bg-white px-3 text-left text-xs font-semibold text-zinc-700"
                              >
                                Duplicate below
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => {
                                const deletePlan = bulkDeletePlan(workspace.items, new Set([item.id]));
                                if (window.confirm(deletePlan.optionalCount ? `Delete this row and ${deletePlan.optionalCount} optional ${deletePlan.optionalCount === 1 ? "item" : "items"}?` : "Remove this quotation row?")) {
                                  removeItemWithOptionals(item.id);
                                  setMobileMoreItemId(null);
                                }
                              }}
                              className="h-10 border border-red-200 bg-white px-3 text-left text-xs font-semibold text-red-700"
                            >
                              Remove
                            </button>
                          </div>
                        ) : null}
                      </article>
                    );
                  }) : (
                    <p className="px-3 py-5 text-center text-sm text-zinc-500">No products in this area.</p>
                  )}
                </div>
              </div>
            );
          })}
          {!displaySections.length ? (
            <div className="border border-dashed border-zinc-300 bg-white px-4 py-8 text-center text-sm text-zinc-500">
              No quotation sections yet.
            </div>
          ) : null}
          <div className="grid min-w-0 grid-cols-2 gap-2 border border-zinc-300 bg-zinc-50 p-2">
            <button type="button" onClick={() => addSection("main")} className="h-11 min-w-0 border border-zinc-900 bg-zinc-900 px-2 text-xs font-semibold text-white">Add Main Section</button>
            <button type="button" onClick={() => addSection("sub")} className="h-11 min-w-0 border border-zinc-300 bg-white px-2 text-xs font-semibold text-zinc-700">Add Section</button>
          </div>
        </section>

        <section className={`${mobileBuilderTab === "summary" ? "flex" : "hidden"} mt-4 justify-end xl:flex`}>
          <div className="w-full max-w-md border border-zinc-300 bg-white text-sm">
            <div className="flex min-w-0 items-center justify-between gap-3 bg-emerald-950 px-3 py-3 text-base font-bold text-white xl:hidden">
              <span>Final Total</span>
              <span className="min-w-0 break-words text-right">{formatWorkspaceMoney(workspace.currency, workspace.totals.grand_total, readPricingRule(workspace.layout_settings))}</span>
            </div>
            <p className="border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
              Existing PDF/spec routes still use the saved software snapshot. Save to Software before preview/download.
            </p>
            <div className="flex justify-between border-b border-zinc-300 px-3 py-2">
              <span className="font-semibold text-zinc-600">Total Price</span>
              <span>{formatWorkspaceMoney(workspace.currency, workspace.totals.subtotal, readPricingRule(workspace.layout_settings))}</span>
            </div>
            <div className="flex justify-between border-b border-zinc-300 px-3 py-2">
              <span className="font-semibold text-zinc-600">Item Discount</span>
              <span>{formatWorkspaceMoney(workspace.currency, workspace.totals.discount_total, readPricingRule(workspace.layout_settings))}</span>
            </div>
            <div className="border-b border-zinc-300 bg-zinc-50 px-3 py-3">
              <div className="grid gap-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold text-zinc-600">Extra Discount</span>
                  <span className="text-xs text-zinc-500">
                    {formatWorkspaceMoney(workspace.currency, workspace.totals.overall_discount_amount, readPricingRule(workspace.layout_settings))}
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-[120px_minmax(0,1fr)_72px]">
                  <select value={workspace.overall_discount_type} onChange={(event) => commit((current) => ({ ...current, overall_discount_type: event.target.value }), { groupKey: "quote-totals", mode: "merge" })} className="h-9 border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800">
                    <option value="amount">Amount</option>
                    <option value="percent">Percent</option>
                  </select>
                  <input type="number" min={0} step="0.01" value={workspace.overall_discount_value} onChange={(event) => commit((current) => ({ ...current, overall_discount_value: Number(event.target.value) || 0 }), { groupKey: "quote-totals", mode: "merge" })} className="h-9 border border-zinc-300 bg-white px-3 text-xs outline-none focus:border-emerald-800" />
                  <div className="flex items-center justify-center border border-zinc-300 bg-white px-2 text-xs font-semibold text-zinc-500">{workspace.overall_discount_type === "percent" ? "%" : workspace.currency}</div>
                </div>
              </div>
            </div>
            <div className="border-b border-zinc-300 px-3 py-3">
              <div className="grid gap-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold text-zinc-600">Price Rounding</span>
                  {priceRoundingMetadata.last_applied_step ? (
                    <span className="text-xs text-zinc-500">Last applied: nearest {priceRoundingMetadata.last_applied_step}</span>
                  ) : null}
                </div>
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    value={roundingStepInput}
                    onChange={(event) => setRoundingStepInput(event.target.value)}
                    className="h-9 border border-zinc-300 bg-white px-3 text-xs outline-none focus:border-emerald-800"
                    placeholder="Rounding step, e.g. 5"
                  />
                  <button
                    type="button"
                    onClick={applyPriceRounding}
                    className="h-9 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900"
                  >
                    Apply rounding
                  </button>
                  <button
                    type="button"
                    onClick={restoreRoundedPrices}
                    disabled={!Object.keys(priceRoundingMetadata.rounded_net_prices ?? {}).length}
                    className="h-9 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:text-zinc-400"
                  >
                    Restore prices
                  </button>
                </div>
                <p className="text-[11px] leading-5 text-zinc-500">
                  Rounding is applied only when you click Apply. It rounds each line&apos;s net selling price to the nearest step. The saved unit price, discount, quantity, source price and exchange details are kept.
                </p>
              </div>
            </div>
            <div className="flex justify-between border-b border-zinc-300 bg-emerald-50 px-3 py-2 font-semibold text-zinc-900">
              <span>Total after discount</span>
              <span>{formatWorkspaceMoney(workspace.currency, workspace.totals.net_total, readPricingRule(workspace.layout_settings))}</span>
            </div>
            {priceRoundingMetadata.adjustment ? (
              <div className="flex justify-between border-b border-zinc-300 px-3 py-2 text-xs text-zinc-600">
                <span>Rounding</span>
                <span>{formatRoundingDifference(readPricingRule(workspace.layout_settings), workspace.currency, priceRoundingMetadata.adjustment)}</span>
              </div>
            ) : null}
            <div className="flex justify-between border-b border-zinc-300 px-3 py-2">
              <span className="font-semibold text-zinc-600">VAT {workspace.vat_percent}%</span>
              <span>{formatWorkspaceMoney(workspace.currency, workspace.totals.vat_amount, readPricingRule(workspace.layout_settings))}</span>
            </div>
            <div className="hidden justify-between bg-emerald-950 px-3 py-3 text-base font-bold text-white xl:flex">
              <span>Final Total</span>
              <span>{formatWorkspaceMoney(workspace.currency, workspace.totals.grand_total, readPricingRule(workspace.layout_settings))}</span>
            </div>
          </div>
        </section>
      </main>
      {reconfiguring ? (
        <ProductLibrarySelector
          key={reconfiguring.line.id}
          brands={productBrands}
          categories={productCategories}
          components={productComponents}
          defaultCurrencyRates={defaultCurrencyRates}
          linkedFamilies={productLinkedFamilies}
          materialGroups={materialGroups}
          materials={materials}
          pricingRule={readPricingRule(workspace.layout_settings)}
          quotationId={workspace.server_quotation_id}
          returnTo={`/quotations/${workspace.server_quotation_id}/local-builder`}
          sectionId={reconfiguring.line.section_id ?? ""}
          templateMaterialGroupItems={templateMaterialGroupItems}
          templateMaterialGroups={templateMaterialGroups}
          templates={productTemplates}
          reconfigure={{
            mode: "reconfigure",
            target: reconfiguring,
            workspace,
            onClose: () => setReconfiguring(null),
            onUpdate: updateReconfiguredItem,
          }}
        />
      ) : null}
    </div>
  );
}
