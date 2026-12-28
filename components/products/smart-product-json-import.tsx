"use client";

import { resolveImportedSubCategories, type SubCategoryImportContext } from "@/lib/products/template-sub-categories";
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { OptionGroupPanel, type OptionPanelTab } from "@/components/products/option-group-panel";
import { SmartSetupSupplierVerification } from "@/components/products/smart-setup-supplier-verification";
import { effectiveSmartSetupBrandId, jsonManufacturerHint, smartSetupBrandChangeNeedsConfirmation, smartSetupBrandToCommit } from "@/lib/products/smart-setup-brand";
import type { ExtractionPromptFocus } from "@/lib/products/product-template-ai-extraction-prompt";
import { listProductTemplateRowReferences } from "@/app/products/templates/row-reference-actions";
import { productTemplateRowReferenceKey, type ProductTemplateRowReferencePreview } from "@/lib/products/product-template-row-references";
import { SmartSetupCropAvailableContext, SmartSetupSavedPicturesContext, StagedPricingRowReferenceImage } from "@/components/products/staged-pricing-row-reference-image";
import { ClaudeTemplateChangesPanel, type ClaudeTemplateChanges } from "@/components/products/claude-template-changes-panel";
import type { ApplicabilityResult } from "@/lib/products/template-applicability-changes";
import { SourceQaPanel } from "@/components/products/source-qa-panel";
import { SpecificationEnrichmentControl } from "@/components/products/specification-enrichment-control";
import { BatchSpecificationEnrichmentControl } from "@/components/products/batch-specification-enrichment-control";
import { DimensionShorteningControl } from "@/components/products/dimension-shortening-control";
import { SpecificationCleanupControl } from "@/components/products/specification-cleanup-control";
import { parseSmartProductJsonImport, type SmartProductJsonImportResult } from "@/lib/products/smart-product-json-import";
import { smartSetupSpecificationPreview } from "@/lib/products/smart-setup-specification-preview";
import { SYNTAX_REPAIR_LABELS } from "@/lib/products/import-guardian-syntax-repair";
import { repairLikelyUnescapedJsonQuotes } from "@/lib/products/repair-ai-json-quotes";
import { extractLikelyAiJsonPayload } from "@/lib/products/extract-ai-json-payload";
import type {
  ProductTemplateDraft,
  ProductTemplateDraftCurrency,
  ProductTemplateDraftIssue,
  ProductTemplateDraftModularComposition,
  ProductTemplateDraftModularDirectRow,
  ProductTemplateDraftPriceMatrix,
  ProductTemplateDraftPricedRow,
  ProductTemplateDraftWorkstationRow,
} from "@/lib/products/product-template-draft";
import { draftModularRows, type ProductTemplateDraftBaseModelRole, type ProductTemplateDraftBaseModelRow } from "@/lib/products/product-template-draft";
import {
  accessoryNeedsReviewCount,
  addReviewedMatrixModel,
  moveReviewedMatrixModel,
  removeReviewedMatrixModel,
  addReviewedBaseModelRow,
  moveReviewedBaseModelRow,
  removeReviewedBaseModelRow,
  addReviewedWorkstationRow,
  moveReviewedWorkstationRow,
  removeReviewedWorkstationRow,
  type ManualPricedRow,
  addReviewedModularGroup,
  removeReviewedModularGroup,
  addReviewedModularItem,
  moveReviewedModularItem,
  removeReviewedModularItem,
  addReviewedOptionLine,
  addReviewedOptionGroup,
  syncReviewedOptionItemLists,
  removeReviewedOptionGroup,
  applySmartProductReviewCurrencyOverride,
  createReviewedProductTemplateDraft,
  deriveSmartProductReviewCurrencyState,
  formatDraftDimensions,
  formatSelectionRule,
  getSmartProductReviewSections,
  hasUnresolvedAccessoryReview,
  moveReviewedOptionLine,
  nullableReviewNumber,
  removeReviewedOptionLine,
  partialExtractionStatus,
  reviewCodeList,
  reviewImportantRequirements,
  reviewDimensionRawText,
  reviewedProductTemplateDraftForApply,
  smartProductExtractionCoverage,
  smartProductWarningSummary,
  toggleReviewedOptionDefault,
  updateReviewedMatrix,
  updateReviewedTemplate,
  type PartialExtractionStatus,
} from "@/lib/products/smart-product-review";
import { getSmartSetupConflictLabels, type SmartSetupPricingSection } from "@/lib/products/smart-product-apply-state";
import { LEGACY_BASE_MODEL_GROUP_ID, type BaseModelPricingGroup } from "@/lib/products/base-model-pricing-groups";
import { nativeFamiliesSummaryLabel, baseModelGroupRouteKey, draftBaseModelGroupIds, draftBaseModelGroupLabel, draftBaseModelGroupRows, draftUngroupedBaseModelRows, nativeSystemGroupSummary, removeRowFromReviewSubgroups, replaceDraftBaseModelScopeRows, splitNativeGroupRows, withDraftBaseModelRole } from "@/lib/products/base-model-draft-groups";
import type { StructuralSupportCompatibleTarget } from "@/lib/products/accessory-conditional-configuration";
import {
  collapseStructuralSupportSelection,
  expandStructuralSupportSelection,
  structuralSupportReviewBaseModelGroups,
  structuralSupportUnresolvedCompatibility,
} from "@/lib/products/structural-support-compatibility";
import {
  createSmartSetupReviewRouting,
  SMART_REVIEW_DESTINATIONS,
  reorderSmartSetupReviewRoutes,
  reorderSmartSetupReviewRoutesWithinKind,
  smartRouteMoveState,
  orderItemsByRoute,
  smartReviewRuleTarget,
  smartSetupRoutingSummary,
  validateSmartSetupReviewRouting,
  smartReviewCardPlacement,
  smartRouteDestinationBlockReason,
  smartRouteWithDestination,
  type SmartReviewAccessoryConfiguration,
  type SmartReviewDestination,
  type SmartReviewRoute,
  type SmartSetupReviewRoutingPlan,
} from "@/lib/products/smart-product-review-routing";
import { ConnectedOptionsAuthoring, ConnectedOptionQuantityNotice } from "./connected-options-authoring";
import { modelApplicabilityRules, optionApplicabilityText } from "@/lib/products/smart-product-connected-options";
import { SMART_OPTION_RELATIONSHIP_LABELS, SMART_OPTION_SECTION_LABELS, describeOptionItemRelationships, optionGroupRelationshipType, optionItemRelationshipType, optionItemRolePatch, orderSmartOptionRoutes, rebuildApplicableModelRules } from "@/lib/products/smart-product-option-relationships";
import { runGuardedSmartSetupApply, type SmartSetupApplyProblem } from "@/lib/products/smart-setup-apply-preview";
import { SmartSetupErrorBoundary } from "@/components/products/smart-setup-error-boundary";
import { revealSmartSetupGroup, smartRouteElementId } from "@/lib/products/smart-product-review-issues";
import { editSourceCropTargets, sourceCropTargets } from "@/lib/products/source-qa-crop";
import type { SourceImageHint } from "@/lib/products/source-image-hints";
import { matrixImageScope, modularImageScope, optionImageScope, UNGROUPED_BASE_MODEL_IMAGE_SCOPE, WORKSTATION_IMAGE_SCOPE } from "@/lib/products/review-paste-rows";
import { keepStagedImagesForDraft, canonicalSubgroupsForSmartSetupApply, disposeStagedReviewedRowImages, pendingRowImagesForSmartSetupApply, pendingSubgroupImagesForSmartSetupApply, reviewedRowImageKey, reviewedSubgroupImageKey, updateStagedReviewedRowImage, type PendingProductTemplateRowImage, type PendingProductTemplateSubgroupImage, type SmartAppliedPricingSubgroups, type SmartReviewedPricingSubgroups, type StagedReviewedRowImage } from "@/lib/products/smart-product-row-images";
import { smartSubgroupRowLabel } from "@/lib/products/smart-subgroup-row-display";
import { assignVisualSubgroupRows, visualSubgroupRowSections } from "@/lib/products/smart-product-subgroup-presentation";
import { assignNewRowsToNativeFamilies } from "@/lib/products/smart-product-base-model-auto-subgroups";
import { initialSmartSetupReviewSubgroups, smartSetupApplyBlockingIssues } from "@/lib/products/smart-setup-apply-gate";
import { smartSetupRootCauses } from "@/lib/products/smart-setup-root-causes";
import { SmartSetupConfigurationPreview } from "@/components/products/smart-setup-configuration-preview";
import { optionItemReviewFingerprint, smartRouteConversionDestination } from "@/lib/products/smart-product-route-conversion";
import { reviewDestinationExpanded, setReviewDestinationExpanded } from "@/lib/products/smart-product-review-section-state";
import { applySmartAdditionalJson, compatible, smartAdditionalDuplicateRows, smartAdditionalJsonGroups, smartAdditionalRulesReport, type SmartAdditionalGroupDecision } from "@/lib/products/smart-product-additional-json";
import { ManufacturerPriceUpdateDialog } from "@/components/products/manufacturer-price-update-dialog";
import { ManufacturerSelectedSectionsDialog } from "@/components/products/manufacturer-selected-sections-dialog";
import { validateCommercialDraft, type CommercialValidationFinding } from "@/lib/products/product-template-commercial-validation";
import { commercialValidationActionLabel, commercialValidationFindingsLookup, commercialValidationGroup, commercialValidationLocationKey, commercialValidationLocationLabel } from "@/lib/products/product-template-commercial-validation-presentation";
import { appendOriginalImportedJsonSource, captureInitialOriginalImportedJsonSource, type OriginalImportedJsonSource } from "@/lib/products/original-imported-json-sources";
import type { ManufacturerFieldPatch } from "@/lib/products/manufacturer-field-patches";
import type { ManufacturerItemAction } from "@/lib/products/manufacturer-item-actions";
import type { ManufacturerPriceDifference, ManufacturerUpdateWorkspace } from "@/lib/products/manufacturer-update-diff";
import { deleteTemporaryProductSource } from "@/lib/products/temporary-product-source";
import { createSaveStartGate, SMART_SAVE_CLOSE_CONFIRM_MESSAGE, SmartSetupSaveButton, SmartSetupSaveNotice, type SmartSaveStatus, type SmartSetupSaveFeedback } from "@/components/products/smart-setup-save-feedback";
import { SmartRulesUpdateDialog } from "@/components/products/smart-rules-update-dialog";

const currencies: ProductTemplateDraftCurrency[] = ["AED", "USD", "EUR"];
const inputClass = "h-9 w-full rounded-md border border-zinc-300 bg-white px-2 text-sm outline-none focus:border-emerald-700";
const textareaClass = "min-h-20 w-full rounded-md border border-zinc-300 bg-white p-2 text-sm outline-none focus:border-emerald-700";

function nullableText(value: string) {
  return value.trim() || null;
}

const validationPathLabels: Record<string, string> = {
  template: "Template", pricing: "Pricing", priceMatrices: "Price Matrices", workstationRows: "Workstation Rows", baseModelRows: "Base / Model Rows", modularGroups: "Modular Groups", optionGroups: "Options / Accessories", materialSuggestions: "Material Suggestions", linkedFamilySuggestions: "Linked Family Suggestions", extractionWarnings: "Extraction Warnings", defaultCurrency: "Default Currency", confidence: "Confidence", selection: "Selection Rule",
};

function friendlyValidationPath(path: string) {
  if (path === "draft.confidence") return "Confidence";
  return path.replace(/^draft\.?/, "").split(".").flatMap((part) => {
    const indexed = /^(.*)\[(\d+)\]$/.exec(part);
    if (indexed) return [validationPathLabels[indexed[1]] ?? indexed[1], `Row ${Number(indexed[2]) + 1}`];
    return [validationPathLabels[part] ?? part.replace(/([a-z])([A-Z])/g, "$1 $2")];
  }).join("  ->  ");
}

function receivedValue(rawJson: string, path: string) {
  try {
    let value: unknown = JSON.parse(rawJson);
    for (const token of path.replace(/^draft\.?/, "").matchAll(/([^.[\]]+)|\[(\d+)\]/g)) {
      value = Array.isArray(value) ? value[Number(token[2])] : value && typeof value === "object" ? (value as Record<string, unknown>)[token[1]] : undefined;
    }
    return value === undefined ? null : JSON.stringify(value);
  } catch { return null; }
}

function SyntaxRepairNotice({ result }: { result: SmartProductJsonImportResult | null }) {
  const repaired = result && (result.kind === "valid" || result.kind === "validation") ? result.repaired : undefined;
  if (!repaired?.length) return null;
  return <section role="status" className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p className="font-semibold">Fixed {repaired.length} JSON formatting {repaired.length === 1 ? "issue" : "issues"} before validating</p><ul className="mt-1 list-disc pl-5 text-xs">{repaired.map((kind) => <li key={kind}>{SYNTAX_REPAIR_LABELS[kind]}</li>)}</ul><p className="mt-1 text-xs">Only JSON formatting was changed - no prices, codes, dimensions, or other commercial values were touched.</p></section>;
}

/** Small non-blocking notice shown only when the pasted text needed automatic wrapper extraction and/or quote-escaping repair before it could be validated. */
function ParseFallbackNotice({ quoteRepaired, wrapperRemoved }: { quoteRepaired: boolean; wrapperRemoved: boolean }) {
  if (!wrapperRemoved && !quoteRepaired) return null;
  const message = wrapperRemoved && quoteRepaired
    ? "AI response wrapper and minor JSON quote escaping were repaired automatically. Review the corrected JSON before applying."
    : wrapperRemoved
      ? "AI response wrapper was removed automatically. Review the extracted JSON before applying."
      : "Minor JSON quote escaping was repaired automatically. Review the corrected JSON before applying.";
  return <p role="status" className="mt-3 text-xs text-amber-800">{message}</p>;
}

type SmartProductJsonParseOutcome = {
  result: SmartProductJsonImportResult;
  /** The text that was actually validated, only when it differs from the user's original paste (wrapper extraction and/or quote repair), so the textarea can be updated to show exactly what was validated. */
  finalText: string | null;
  wrapperRemoved: boolean;
  quoteRepaired: boolean;
};

/**
 * Defensive syntax-only fallback for pasted AI JSON. Handles two independent problems without
 * ever becoming a general AI-output repair engine: (1) the actual JSON payload is wrapped in
 * prose/explanation/a Python example/"Code output" text or a fenced code block, and (2)
 * manufacturer text contains a literal unescaped double quote (inch mark, quoted product/model
 * name) inside a JSON string. Whichever text is ultimately parseable (original, wrapper-extracted,
 * repaired, or both) still goes through the exact same parseSmartProductJsonImport validation
 * path — this never bypasses ProductTemplateDraft/schema/business validation.
 */
function parseSmartProductJsonWithFallback(rawJson: string): SmartProductJsonParseOutcome {
  try {
    JSON.parse(rawJson);
    return { result: parseSmartProductJsonImport(rawJson), finalText: null, wrapperRemoved: false, quoteRepaired: false };
  } catch {
    const payload = extractLikelyAiJsonPayload(rawJson);
    if (payload.extracted) {
      try {
        JSON.parse(payload.text);
        return { result: parseSmartProductJsonImport(payload.text), finalText: payload.text, wrapperRemoved: true, quoteRepaired: false };
      } catch {
        const repair = repairLikelyUnescapedJsonQuotes(payload.text);
        if (repair.repaired && repair.repairCount > 0) {
          try {
            JSON.parse(repair.text);
            return { result: parseSmartProductJsonImport(repair.text), finalText: repair.text, wrapperRemoved: true, quoteRepaired: true };
          } catch {
            // Neither the extracted wrapper payload nor its repair produced parseable JSON; fall through to the existing syntax-error behavior below.
          }
        }
      }
    } else {
      const repair = repairLikelyUnescapedJsonQuotes(rawJson);
      if (repair.repaired && repair.repairCount > 0) {
        try {
          JSON.parse(repair.text);
          return { result: parseSmartProductJsonImport(repair.text), finalText: repair.text, wrapperRemoved: false, quoteRepaired: true };
        } catch {
          // Repair did not produce parseable JSON; fall through to the existing syntax-error behavior below.
        }
      }
    }
    return { result: parseSmartProductJsonImport(rawJson), finalText: null, wrapperRemoved: false, quoteRepaired: false };
  }
}

function ValidationErrorPanel({ rawJson, result }: { rawJson: string; result: Exclude<SmartProductJsonImportResult, { kind: "valid" }> }) {
  if (result.kind === "validation") return <section role="alert" className="mt-3 max-h-48 overflow-y-auto rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-950"><p className="font-semibold">Validation failed  -  {result.validation.errors.length} {result.validation.errors.length === 1 ? "issue" : "issues"}</p><ul className="mt-2 space-y-3">{result.validation.errors.map((issue: ProductTemplateDraftIssue, index) => { const received = receivedValue(rawJson, issue.path); const confidence = issue.path === "draft.confidence"; return <li key={`${issue.path}-${index}`}><p className="font-medium">{friendlyValidationPath(issue.path)}</p><p>{issue.message}{received !== null ? ` Received: ${received}.` : ""}</p>{confidence ? <p>Example: use 0.95 for 95% confidence.</p> : null}</li>; })}</ul></section>;
  return <section role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-950"><p className="font-semibold">JSON syntax error</p><p className="mt-1">{result.message}</p></section>;
}

const sectionIcons: Record<string, string> = { "Template Details": "⚙", "Workstation Pricing": "▦", "Base / Model Pricing": "▣", "Category / Matrix Pricing": "▤", "Modular Item Pricing": "▥", "Options / Accessories": "✦", "Material Suggestions": "◐", "Linked Family Suggestions": "⇄" };
const sectionStatusTone = { ok: "text-emerald-700", warn: "text-amber-700", neutral: "text-zinc-500" };
function sectionIconFor(title: string) { return sectionIcons[title] ?? (title.startsWith("System Group") ? sectionIcons["Base / Model Pricing"] : "□"); }
function section({ title, status, tone = "neutral", children }: { title: string; status?: string; tone?: keyof typeof sectionStatusTone; children: ReactNode }) {
  return <section className="rounded-lg border border-zinc-200 bg-white shadow-sm"><details className="group"><summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2.5 hover:bg-zinc-50 group-open:border-b group-open:border-zinc-200"><span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-zinc-200 bg-zinc-50 text-sm text-zinc-600">{sectionIconFor(title)}</span><h3 className="text-sm font-semibold text-zinc-900">{title}</h3>{status ? <span className={`text-xs font-medium ${sectionStatusTone[tone]}`}>{tone === "ok" ? "✓ " : tone === "warn" ? "⚠ " : ""}{status}</span> : null}<span aria-hidden="true" className="ml-auto text-zinc-400 transition-transform group-open:rotate-180">⌄</span><span className="sr-only group-open:hidden">Show</span><span className="sr-only hidden group-open:inline">Hide</span></summary><div className="p-3">{children}</div></details></section>;
}

type SpecificationPreviewRow = { specification?: string | null; displayName?: string | null; label?: string | null; dimensions?: (Parameters<typeof formatDraftDimensions>[0] & { rawText?: string | null }) | null };
function specificationPreviewOf(row: SpecificationPreviewRow) {
  return smartSetupSpecificationPreview(row.specification, [row.displayName || row.label, row.dimensions ? formatDraftDimensions(row.dimensions) : null, row.dimensions?.rawText]);
}
/** One-line, truncated specification preview cell. Full text stays in Edit / Details and in the hover title; an empty specification shows a subtle dash. */
function SpecificationPreviewCell({ row }: { row: SpecificationPreviewRow }) {
  const preview = specificationPreviewOf(row);
  return <td className="w-1/4 max-w-0 overflow-hidden px-2 py-2 align-top text-zinc-600" data-specification-preview><p className="min-w-0 truncate whitespace-nowrap" title={row.specification?.trim() || undefined}>{preview ?? <span className="text-zinc-300" aria-label="No specification">—</span>}</p></td>;
}

function TextField({ label, multiline, onChange, value }: { label: string; multiline?: boolean; onChange: (value: string) => void; value: string | null }) {
  return <label className="block"><span className="mb-1 block text-xs font-medium text-zinc-600">{label}</span>{multiline
    ? <textarea value={value ?? ""} onChange={(event) => onChange(event.target.value)} className={textareaClass} />
    : <input value={value ?? ""} onChange={(event) => onChange(event.target.value)} className={inputClass} />}</label>;
}

function ImportantRequirementsField({ value, onChange }: { value?: string[]; onChange: (value: string[] | undefined) => void }) {
  const [editingText, setEditingText] = useState<string | null>(null);

  return (
    <label className="block md:col-span-2">
      <span className="mb-1 block text-xs font-medium text-zinc-600">Important Requirements</span>
      <textarea
        aria-label="Important Requirements"
        value={editingText ?? (value ?? []).join("\n")}
        onChange={(event) => {
          const text = event.target.value;
          setEditingText(text);
          const requirements = reviewImportantRequirements(text);
          onChange(requirements.length ? requirements : undefined);
        }}
        onBlur={() => setEditingText(null)}
        placeholder="One requirement per line"
        className={textareaClass}
      />
    </label>
  );
}

/** Smart Setup applicability-review notice for an optionGroups item still marked reviewStatus: "needs_review". Confirm keeps the item and its commercial fields untouched; Exclude removes only this item from the reviewed draft. */
const roleBadgeClass: Record<string, string> = { structural_support: "border-sky-300 bg-sky-50 text-sky-900", required_companion: "border-emerald-300 bg-emerald-50 text-emerald-900", optional_accessory: "border-zinc-300 bg-zinc-50 text-zinc-700" };
/** Compact relationship badge plus a Role select that edits only the item's role metadata. */
function OptionItemRoleControl({ item, groupType, onRoleChange }: { item: { role?: "normal" | "companion" | "structural_support"; displayName?: string | null; label?: string | null; id: string }; groupType: ReturnType<typeof optionGroupRelationshipType>; onRoleChange: (role: "normal" | "companion" | "structural_support") => void }) {
  const type = optionItemRelationshipType(item, groupType);
  return <span className="mt-1 flex flex-wrap items-center gap-1 text-[10px]"><span className={`rounded border px-1.5 py-0.5 font-semibold ${roleBadgeClass[type]}`}>{SMART_OPTION_RELATIONSHIP_LABELS[type]}</span><label className="flex items-center gap-1 text-zinc-500">Role<select aria-label={`Role for ${item.displayName || item.label || item.id}`} value={item.role ?? "normal"} onChange={(event) => onRoleChange(event.target.value as "normal" | "companion" | "structural_support")} className="h-6 rounded border border-zinc-300 bg-white px-1 text-[10px] text-zinc-800"><option value="normal">Normal</option><option value="companion">Companion</option><option value="structural_support">Structural Support</option></select></label></span>;
}

/**
 * Structural Support -> Compatible Main Product picker. Deliberately separate from
 * ApplicableModelsAuthoring: it only ever reads/writes item.compatibleTargets, never
 * conditionalConfiguration applicability. Opening the picker never mutates the item;
 * only an explicit "Save Compatibility" click does.
 */
function StructuralSupportCompatibilityControl({ groups, item, onChange }: { groups: BaseModelPricingGroup[]; item: { id: string; displayName?: string | null; label?: string | null; compatibleTargets?: StructuralSupportCompatibleTarget[] }; onChange: (compatibleTargets: StructuralSupportCompatibleTarget[] | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const [pendingRowIds, setPendingRowIds] = useState<Set<string>>(new Set());
  const itemLabel = item.displayName || item.label || item.id;
  const { selectedRowIds, unresolvedTargets } = expandStructuralSupportSelection(groups, item.compatibleTargets ?? []);
  const openPicker = () => { setPendingRowIds(new Set(selectedRowIds)); setOpen(true); };
  const save = () => { onChange(collapseStructuralSupportSelection(groups, pendingRowIds).length ? collapseStructuralSupportSelection(groups, pendingRowIds) : undefined); setOpen(false); };
  useEffect(() => { if (!open) return; const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); }; document.addEventListener("keydown", escape); return () => document.removeEventListener("keydown", escape); }, [open]);
  return <div className="mt-1 max-w-sm rounded border border-sky-200 bg-sky-50/60 p-2 text-[11px]">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-semibold text-sky-950">Compatible Main Products<span className="ml-1 font-normal text-sky-800">{selectedRowIds.size} selected</span></p>
      <button type="button" onClick={openPicker} className="rounded border border-sky-300 bg-white px-2 py-0.5 font-semibold text-sky-900">Edit Compatibility</button>
    </div>
    {unresolvedTargets.length ? <p className="mt-1 font-semibold text-red-700">Compatibility needs review - {unresolvedTargets.length} unresolved target{unresolvedTargets.length === 1 ? "" : "s"}</p> : null}
    {open ? <div role="dialog" aria-modal="true" aria-label={`Compatible main products for ${itemLabel}`} className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-950/40 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
      <div className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-xl bg-white p-4 shadow-xl">
        <h3 className="font-semibold">Compatible Main Products</h3>
        <p className="mt-1 text-xs text-zinc-500">Choose which Base/Model rows or subgroups {itemLabel} is compatible with.</p>
        <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto border-y border-zinc-100 py-2">
          {!groups.length ? <p className="p-2 text-xs text-zinc-500">No Base/Model rows are routed yet.</p> : null}
          {groups.map((group) => {
            const grouped = new Set((group.subgroups ?? []).flatMap((subgroup) => subgroup.row_ids));
            const ungrouped = group.items.filter((row) => row.id && !grouped.has(row.id));
            return <div key={group.id}>
              <p className="px-2 text-[10px] font-bold uppercase text-zinc-500">{group.group_name}</p>
              {(group.subgroups ?? []).map((subgroup) => {
                const checked = subgroup.row_ids.length > 0 && subgroup.row_ids.every((id) => pendingRowIds.has(id));
                return <label key={subgroup.id} className="flex cursor-pointer items-center gap-2 rounded p-2 text-sm font-medium hover:bg-zinc-50">
                  <input type="checkbox" checked={checked} onChange={(event) => setPendingRowIds((current) => { const next = new Set(current); subgroup.row_ids.forEach((id) => event.target.checked ? next.add(id) : next.delete(id)); return next; })} />
                  {subgroup.subgroup_name}
                </label>;
              })}
              {ungrouped.map((row) => row.id ? <label key={row.id} className="flex cursor-pointer items-center gap-2 rounded p-2 pl-6 text-sm hover:bg-zinc-50">
                <input type="checkbox" checked={pendingRowIds.has(row.id)} onChange={(event) => setPendingRowIds((current) => { const next = new Set(current); const rowId = row.id!; if (event.target.checked) next.add(rowId); else next.delete(rowId); return next; })} />
                {row.display_name ?? row.variant_name ?? row.id}
              </label> : null)}
            </div>;
          })}
          {unresolvedTargets.length ? <div className="rounded border border-red-200 bg-red-50 p-2"><p className="font-semibold text-red-800">Unresolved (no longer exists)</p>{unresolvedTargets.map((target, index) => <p key={index} className="mt-1 text-red-700">{target.kind === "base_model_subgroup" ? "Subgroup" : "Row"} {target.row_id} in group {target.group_id}</p>)}<p className="mt-1 text-red-700">Saving without re-selecting these removes them.</p></div> : null}
        </div>
        <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setOpen(false)} className="rounded border border-zinc-300 px-3 py-2 text-sm font-semibold">Cancel</button><button type="button" onClick={save} className="rounded bg-emerald-900 px-3 py-2 text-sm font-semibold text-white">Save Compatibility</button></div>
      </div>
    </div> : null}
  </div>;
}

function AccessoryReviewNotice({ item, canExclude, onConfirm, onExclude }: { item: { reviewStatus?: "confirmed" | "needs_review"; reviewReason?: string }; canExclude: boolean; onConfirm: () => void; onExclude: () => void }) {
  if (item.reviewStatus !== "needs_review") return null;
  return <div role="status" className="mt-1 max-w-sm rounded border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-950">
    <p className="font-semibold">Needs applicability review</p>
    {item.reviewReason ? <p className="mt-0.5">{item.reviewReason}</p> : null}
    <div className="mt-1.5 flex gap-2">
      <button type="button" onClick={onConfirm} className="rounded border border-amber-400 bg-white px-2 py-0.5 font-semibold text-amber-900">Confirm Applicable</button>
      <button type="button" disabled={!canExclude} onClick={onExclude} className="rounded border border-amber-400 bg-white px-2 py-0.5 font-semibold text-red-800 disabled:opacity-40">Exclude</button>
    </div>
    {!canExclude ? <p>Keep at least one item in this group.</p> : null}
  </div>;
}

/** Compact row/table editor for direct-priced modular rows: no category columns, one scalar price plus role. */
function DirectModularRowsEditor({ composition, imageScope, images, onChange, onImageChange, rows, onAddRow, onMoveRow, onRemoveRow }: { imageScope: string; images: ReviewImages; onImageChange: ReviewImageChange; composition: ProductTemplateDraftModularComposition | null; onChange: (rows: ProductTemplateDraftModularDirectRow[]) => void; rows: ProductTemplateDraftModularDirectRow[]; onAddRow?: (input: ManualPricedRow) => void; onMoveRow?: (index: number, direction: -1 | 1) => void; onRemoveRow?: (rowId: string) => void }) {
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const update = (rowId: string, patch: Partial<ProductTemplateDraftModularDirectRow>) => onChange(rows.map((row) => row.id === rowId ? { ...row, ...patch } : row));
  return <div>
    <p className="mb-2 text-[11px] font-semibold uppercase text-zinc-500">Direct-priced modules{composition ? ` — starters ${composition.minStarters}–${composition.maxStarters ?? "∞"}` : ""}</p>
    <div className="overflow-x-auto"><table className="min-w-full text-left text-xs">
      <thead className="border-b border-zinc-200 text-zinc-500"><tr>
        <th className="w-16 px-2 py-2 font-semibold" title={ROW_DIAGRAM_HINT}>Row diagram</th>
        <th className="min-w-56 px-2 py-2 font-semibold">Display Name</th>
        <th className="min-w-32 px-2 py-2 font-semibold">Supplier Code</th>
        <th className="min-w-40 px-2 py-2 font-semibold">Dimension</th>
        <th className="w-1/4 min-w-40 px-2 py-2 font-semibold">Specification</th>
        <th className="min-w-28 px-2 py-2 font-semibold">Price</th>
        <th className="min-w-32 px-2 py-2 font-semibold">Role</th>
        <th className="min-w-28 px-2 py-2 font-semibold">Action</th>
      </tr></thead>
      <tbody>{rows.map((row) => {
        const expanded = Boolean(expandedRows[row.id]);
        const rowLabel = row.displayName || row.label || row.id;
        return <Fragment key={row.id}>
          <tr className="border-b border-zinc-100">
            <td className="px-2 py-2 align-top"><StagedPricingRowReferenceImage sourceKey={imageScope} rowId={row.id} image={images[reviewedRowImageKey(imageScope, row.id)] ?? null} onChange={(image) => onImageChange(imageScope, row.id, image)} /></td>
            <td className="px-2 py-2 align-top"><input aria-label="Display name" value={row.displayName ?? row.label ?? ""} onChange={(event) => update(row.id, { displayName: nullableText(event.target.value) })} className="h-8 w-full rounded border border-zinc-300 bg-white px-2 outline-none focus:border-emerald-700" /></td>
            <td className="px-2 py-2 align-top"><input aria-label={`${rowLabel} supplier code`} value={row.supplierCodes[0] ?? ""} onChange={(event) => update(row.id, { supplierCodes: event.target.value.trim() ? [event.target.value.trim()] : [] })} className="h-8 w-28 rounded border border-zinc-300 bg-white px-2 outline-none focus:border-emerald-700" /></td>
            <td className="px-2 py-2 align-top text-zinc-600">{row.dimensions ? formatDraftDimensions(row.dimensions) : "-"}</td>
            <SpecificationPreviewCell row={row} />
            <td className="px-2 py-2 align-top"><input aria-label={`${rowLabel} price`} type="number" step="0.01" value={row.price ?? ""} onChange={(event) => update(row.id, { price: event.target.value === "" ? null : Number(event.target.value) })} className="h-8 w-24 rounded border border-zinc-300 bg-white px-2 outline-none focus:border-emerald-700" /></td>
            <td className="px-2 py-2 align-top"><select aria-label={`${rowLabel} role`} value={row.role ?? ""} onChange={(event) => update(row.id, { role: (event.target.value || undefined) as ProductTemplateDraftModularDirectRow["role"] })} className="h-8 rounded border border-zinc-300 bg-white px-1"><option value="">None</option><option value="starter">Starter</option><option value="intermediate">Intermediate</option><option value="terminal">Terminal</option></select></td>
            <td className="px-2 py-2 align-top"><button type="button" aria-expanded={expanded} aria-controls={`modular-direct-row-${row.id}`} onClick={() => setExpandedRows((current) => ({ ...current, [row.id]: !current[row.id] }))} className="rounded border border-zinc-300 px-2 py-1 font-semibold text-emerald-900">{expanded ? "Hide details" : "Edit / Details"}</button>{onMoveRow && onRemoveRow ? <div className="mt-1"><RowControls name={rowLabel} index={rows.findIndex((item) => item.id === row.id)} count={rows.length} onMove={onMoveRow} onRemove={() => onRemoveRow(row.id)} /></div> : null}</td>
          </tr>
          {expanded ? <tr id={`modular-direct-row-${row.id}`} className="border-b border-zinc-200 bg-zinc-50"><td colSpan={8} className="p-3"><div className="grid gap-3 md:grid-cols-2">
            <TextField label="Label" value={row.label} onChange={(value) => update(row.id, { label: nullableText(value) })} />
            <TextField label="Supplier codes" value={row.supplierCodes.join(", ")} onChange={(value) => update(row.id, { supplierCodes: reviewCodeList(value) })} />
            <TextField label="Reference codes" value={row.referenceCodes.join(", ")} onChange={(value) => update(row.id, { referenceCodes: reviewCodeList(value) })} />
            <TextField label="Dimensions / raw text" value={row.dimensions?.rawText ?? ""} onChange={(value) => update(row.id, { dimensions: reviewDimensionRawText(row.dimensions, value) })} />
            <label><span className="mb-1 block text-xs font-medium text-zinc-600">Currency</span><CurrencyField value={row.currency} onChange={(currency) => update(row.id, { currency })} /></label>
            <div className="md:col-span-2"><TextField multiline label="Specification" value={row.specification} onChange={(value) => update(row.id, { specification: nullableText(value) })} /></div>
            <ImportantRequirementsField value={row.importantRequirements} onChange={(value) => update(row.id, { importantRequirements: value })} />
          </div></td></tr> : null}
        </Fragment>;
      })}</tbody>
    </table></div>
    {onRemoveRow && rows.length <= 1 ? <p className="mt-2 text-[11px] text-zinc-500">A group needs at least one item. Remove the whole group instead.</p> : null}
    {onAddRow ? <AddPricedRowForm workstation={false} label="Item" buttonLabel="Add item" onAdd={onAddRow} /> : null}
  </div>;
}

function CurrencyField({ onChange, value }: { onChange: (value: ProductTemplateDraftCurrency | null) => void; value: ProductTemplateDraftCurrency | null }) {
  return <select value={value ?? ""} onChange={(event) => onChange((event.target.value || null) as ProductTemplateDraftCurrency | null)} className={inputClass}><option value="">None</option>{currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}</select>;
}

function PriceField({ label, onChange, value }: { label: string; onChange: (value: number | null) => void; value: number | null }) {
  return <label className="block"><span className="mb-1 block text-xs font-medium text-zinc-600">{label}</span><input type="number" step="any" value={value ?? ""} onChange={(event) => onChange(nullableReviewNumber(event.target.value))} className={inputClass} /></label>;
}

type ReviewImages = Record<string, StagedReviewedRowImage>;
type ReviewImageChange = (sourceKey: string, rowId: string, image: StagedReviewedRowImage | null) => void;

function CommercialMarker({ findings, label, locationKey = label, openLocationKey, onOpenLocationChange }: { findings: CommercialValidationFinding[]; label: string; locationKey?: string; openLocationKey?: string | null; onOpenLocationChange?: (key: string | null) => void }) {
  const warnings = findings.filter((finding) => finding.severity === "warning").length;
  const markerRef = useRef<HTMLSpanElement>(null);
  const [localOpenLocationKey, setLocalOpenLocationKey] = useState<string | null>(null);
  const activeLocationKey = openLocationKey ?? localOpenLocationKey;
  const setActiveLocationKey = onOpenLocationChange ?? setLocalOpenLocationKey;
  const open = activeLocationKey === locationKey;
  const [position, setPosition] = useState({ left: 16, top: 16 });
  const updatePosition = () => { const rect = markerRef.current?.getBoundingClientRect(); if (!rect) return; const width = Math.min(288, window.innerWidth - 32); const left = Math.max(16, Math.min(rect.left, window.innerWidth - width - 16)); const below = rect.bottom + 8; setPosition({ left, top: below + 220 > window.innerHeight ? Math.max(16, rect.top - 8) : below }); };
  useEffect(() => { if (!open) return; updatePosition(); const outside = (event: PointerEvent) => { if (!markerRef.current?.contains(event.target as Node)) setActiveLocationKey(null); }; const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setActiveLocationKey(null); }; const scroll = () => setActiveLocationKey(null); const anotherMarker = (event: Event) => { if ((event as CustomEvent<string>).detail !== locationKey) setActiveLocationKey(null); }; document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape); document.addEventListener("scroll", scroll, true); document.addEventListener("commercial-validation-marker-open", anotherMarker); return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); document.removeEventListener("scroll", scroll, true); document.removeEventListener("commercial-validation-marker-open", anotherMarker); }; }, [open, locationKey, setActiveLocationKey]);
  if (!findings.length) return null;
  return <span ref={markerRef} className="inline-block align-middle"><button type="button" aria-expanded={open} aria-label={`${findings.length} commercial validation finding${findings.length === 1 ? "" : "s"} for ${label}`} onClick={(event) => { event.stopPropagation(); if (open) setActiveLocationKey(null); else { updatePosition(); document.dispatchEvent(new CustomEvent("commercial-validation-marker-open", { detail: locationKey })); setActiveLocationKey(locationKey); } }} className={`ml-1 inline-flex items-center rounded px-1 text-xs font-bold ${warnings ? "bg-amber-100 text-amber-800" : "bg-sky-100 text-sky-800"}`}>{warnings ? "[warning]" : "[info]"}{findings.length > 1 ? ` ${findings.length}` : ""}</button>{open ? <span role="dialog" aria-label={`Commercial validation details for ${label}`} style={{ left: position.left, top: position.top }} className="fixed z-40 max-h-[calc(100vh-4rem)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded border border-zinc-200 bg-white p-3 text-xs text-zinc-800 shadow-lg"><p className="break-words font-semibold">{label}</p>{findings.map((finding, index) => <span key={`${finding.code}-${index}`} className="mt-2 block border-t border-zinc-100 pt-2 first:mt-1"><span className="block break-words font-semibold">{finding.title}</span><span className="mt-1 block break-words whitespace-normal">{finding.message}</span><span className="mt-1 block break-words whitespace-normal text-zinc-600">{commercialValidationActionLabel(finding)}</span></span>)}</span> : null}</span>;
}

function VisualSubgroupCards<TRow extends { id: string }>({ itemLabel, renderRows, rows, subgroups, singleExpand = false, onImportMore }: { itemLabel: string; renderRows: (rows: TRow[]) => ReactNode; rows: TRow[]; subgroups: SmartReviewedPricingSubgroups[string]; singleExpand?: boolean; onImportMore?: (subgroupId: string) => void }) {
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const sections = visualSubgroupRowSections(rows, subgroups).filter((section) => section.rows.length);
  // Accordion mode (singleExpand): only one subgroup card open at a time, first one open by default.
  // Multi-open mode (default, used by Modular/Matrix): unchanged from before, any number can be open.
  const [singleExpandedKey, setSingleExpandedKey] = useState<string | null>(() => (singleExpand ? sections[0]?.subgroup?.id ?? (sections[0] ? "__ungrouped__" : null) : null));
  return <div className="space-y-3">{sections.map((section) => { const sectionKey = section.subgroup?.id ?? "__ungrouped__"; const expanded = singleExpand ? singleExpandedKey === sectionKey : !collapsedSections[sectionKey]; const label = section.subgroup?.subgroup_name ?? "Ungrouped"; const toggle = () => singleExpand ? setSingleExpandedKey((current) => current === sectionKey ? null : sectionKey) : setCollapsedSections((current) => ({ ...current, [sectionKey]: !current[sectionKey] })); return <section key={sectionKey} className="rounded-lg border border-zinc-200 bg-white"><div className="flex items-start justify-between gap-3 p-3"><button type="button" aria-expanded={expanded} onClick={toggle} className="min-w-0 flex-1 rounded p-1 text-left hover:bg-zinc-50"><p className="text-sm font-semibold text-zinc-900">{label}</p><p className="mt-1 text-xs text-zinc-500">{section.rows.length} {itemLabel}{section.rows.length === 1 ? "" : "s"}</p></button><div className="flex items-center gap-2">{onImportMore && section.subgroup ? <button type="button" onClick={() => onImportMore(section.subgroup!.id)} className="rounded border border-emerald-200 bg-white px-2 py-1 text-xs font-semibold text-emerald-900">+ Import More JSON</button> : null}<button type="button" aria-expanded={expanded} onClick={toggle} className="rounded border border-zinc-300 px-2 py-1 text-xs font-semibold text-emerald-900">{expanded ? "Hide" : "Show"}</button></div></div>{expanded ? <div className="border-t border-zinc-200">{renderRows(section.rows)}</div> : null}</section>; })}</div>;
}

function MatrixEditor({ imageScope, images, matrix, onChange, onAddModel, onMoveModel, onRemoveModel, onImageChange, commercialFindings, openLocationKey, onOpenLocationChange, originalImportedJsonSources, templateName, rowType, subgroups, groupedSubgroupCards = false }: { imageScope: string; images: ReviewImages; matrix: ProductTemplateDraftPriceMatrix; onChange: (matrix: ProductTemplateDraftPriceMatrix) => void; onAddModel?: (input: { id: string; name: string; code: string; specification: string; prices: Record<string, string> }) => void; onMoveModel?: (index: number, direction: -1 | 1) => void; onRemoveModel?: (rowId: string) => void; onImageChange: ReviewImageChange; commercialFindings: ReturnType<typeof commercialValidationFindingsLookup>; openLocationKey: string | null; onOpenLocationChange: (key: string | null) => void; originalImportedJsonSources: OriginalImportedJsonSource[]; templateName: string | null; rowType: string; subgroups?: SmartReviewedPricingSubgroups[string]; groupedSubgroupCards?: boolean }) {
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [addingModel, setAddingModel] = useState(false);
  const [modelName, setModelName] = useState("");
  const [modelCode, setModelCode] = useState("");
  const [modelSpecification, setModelSpecification] = useState("");
  const [modelPrices, setModelPrices] = useState<Record<string, string>>({});
  const [removeModelId, setRemoveModelId] = useState<string | null>(null);
  const [modelNotice, setModelNotice] = useState("");
  const addModel = () => {
    if (!modelName.trim()) { setModelNotice("Enter a model name."); return; }
    if (matrix.columns.some((column) => { const value = modelPrices[column.id]?.trim(); return value && (!Number.isFinite(Number(value)) || Number(value) < 0); })) { setModelNotice("Enter valid prices or leave them empty."); return; }
    onAddModel?.({ id: crypto.randomUUID(), name: modelName, code: modelCode, specification: modelSpecification, prices: modelPrices });
    setModelName(""); setModelCode(""); setModelSpecification(""); setModelPrices({}); setAddingModel(false); setModelNotice("");
  };
  const setRow = (rowIndex: number, patch: Partial<ProductTemplateDraftPriceMatrix["rows"][number]>) => onChange({ ...matrix, rows: matrix.rows.map((row, index) => index === rowIndex ? { ...row, ...patch } : row) });
  const rowSections = visualSubgroupRowSections(matrix.rows, subgroups ?? []);
  const renderRowsTable = (rows: ProductTemplateDraftPriceMatrix["rows"], showSubgroupDividers = false) => {
    const sections = showSubgroupDividers ? rowSections : [{ subgroup: null, rows }];
    return <div className="overflow-x-auto"><table className="min-w-full text-left text-xs"><thead className="border-b border-zinc-200 text-zinc-500"><tr><th className="w-16 px-2 py-2 font-semibold" title={ROW_DIAGRAM_HINT}>Row diagram</th><th className="sticky left-0 z-10 min-w-64 bg-white px-2 py-2 font-semibold">Model / Code</th><th className="w-1/4 min-w-40 px-2 py-2 font-semibold">Specification</th>{matrix.columns.map((column) => <th key={column.id} className="min-w-28 px-2 py-2 font-semibold">{column.label || column.id}</th>)}{onMoveModel ? <th className="min-w-32 px-2 py-2 font-semibold">Action</th> : null}</tr></thead><tbody>{sections.flatMap((section) => [
      ...(showSubgroupDividers && subgroups?.length ? [<tr key={`subgroup:${section.subgroup?.id ?? "ungrouped"}`} className="border-y border-zinc-200 bg-zinc-50"><td colSpan={matrix.columns.length + 3 + (onMoveModel ? 1 : 0)} className="px-2 py-2"><p className="font-semibold text-emerald-950">{section.subgroup?.subgroup_name ?? "Ungrouped"}</p><p className="text-[10px] text-emerald-800">{section.rows.length} model{section.rows.length === 1 ? "" : "s"}</p></td></tr>] : []),
      ...section.rows.map((row) => { const rowIndex = matrix.rows.findIndex((item) => item.id === row.id); return <Fragment key={row.id}>
      <tr className="border-b border-zinc-100"><td className="px-2 py-2 align-top"><StagedPricingRowReferenceImage sourceKey={imageScope} rowId={row.id} image={images[reviewedRowImageKey(imageScope, row.id)] ?? null} onChange={(image) => onImageChange(imageScope, row.id, image)} /></td><td className="sticky left-0 z-10 bg-white px-2 py-2 align-top"><button type="button" onClick={() => setExpandedRows((current) => ({ ...current, [row.id]: !current[row.id] }))} className="text-left font-semibold text-emerald-900">{expandedRows[row.id] ? "-" : "+"} {row.displayName || row.label || row.id}</button><p className="mt-1 text-zinc-500">{[...row.supplierCodes, ...row.referenceCodes].join(", ") || " - "}</p>{row.dimensions ? <p className="mt-1 text-zinc-500">{formatDraftDimensions(row.dimensions)}</p> : null}</td><SpecificationPreviewCell row={row} />{matrix.columns.map((column) => { const unavailable = row.unavailableCategoryIds?.includes(column.id); return <td key={column.id} className="px-2 py-2 align-top"><div className="flex gap-1"><input aria-label={`${row.displayName || row.label || row.id} ${column.label || column.id} price`} disabled={unavailable} type="number" step="any" value={row.prices[column.id] ?? ""} onChange={(event) => setRow(rowIndex, { prices: { ...row.prices, [column.id]: nullableReviewNumber(event.target.value) } })} className="h-8 w-24 rounded border border-zinc-300 px-2 disabled:bg-zinc-100" /><button type="button" aria-pressed={unavailable} onClick={() => setRow(rowIndex, { prices: { ...row.prices, [column.id]: unavailable ? row.prices[column.id] : null }, unavailableCategoryIds: unavailable ? (row.unavailableCategoryIds ?? []).filter((id) => id !== column.id) : [...(row.unavailableCategoryIds ?? []), column.id] })} className="rounded border border-zinc-300 px-1 text-[10px] font-semibold">{unavailable ? "N/A" : "Set N/A"}</button></div></td>; })}{onMoveModel && onRemoveModel ? <td className="px-2 py-2 align-top"><div className="flex flex-wrap items-center gap-1"><button type="button" disabled={rowIndex === 0} onClick={() => onMoveModel(rowIndex, -1)} aria-label={`Move ${row.displayName || row.label || row.id} up`} title="Move up" className="h-8 w-8 rounded border border-zinc-300 text-xs disabled:opacity-40">&#8593;</button><button type="button" disabled={rowIndex === matrix.rows.length - 1} onClick={() => onMoveModel(rowIndex, 1)} aria-label={`Move ${row.displayName || row.label || row.id} down`} title="Move down" className="h-8 w-8 rounded border border-zinc-300 text-xs disabled:opacity-40">&#8595;</button>{removeModelId === row.id ? <span className="inline-flex items-center gap-1 whitespace-nowrap text-red-800">Remove? <button type="button" onClick={() => { onRemoveModel(row.id); setRemoveModelId(null); setModelNotice(""); }} className="h-8 rounded border border-red-300 px-2 font-semibold">Yes</button><button type="button" onClick={() => setRemoveModelId(null)} className="h-8 rounded border border-zinc-300 px-2">Cancel</button></span> : <button type="button" onClick={() => { if (matrix.rows.length === 1) { setModelNotice("Keep at least one model in this matrix."); return; } setRemoveModelId(row.id); setModelNotice(""); }} aria-label={`Remove ${row.displayName || row.label || row.id}`} title="Remove model" className="h-8 w-8 rounded border border-red-200 text-xs text-red-800">&#215;</button>}</div></td> : null}</tr>
      {expandedRows[row.id] ? <tr key={`${row.id}-details`} className="border-b border-zinc-200 bg-zinc-50"><td colSpan={matrix.columns.length + 3 + (onMoveModel ? 1 : 0)} className="p-3"><div className="grid gap-3 md:grid-cols-2"><TextField label="Label" value={row.label} onChange={(value) => setRow(rowIndex, { label: nullableText(value) })} /><TextField label="Display name" value={row.displayName} onChange={(value) => setRow(rowIndex, { displayName: nullableText(value) })} /><TextField label="Supplier codes (comma/newline separated)" value={row.supplierCodes.join(", ")} onChange={(value) => setRow(rowIndex, { supplierCodes: reviewCodeList(value) })} /><TextField label="Reference codes (comma/newline separated)" value={row.referenceCodes.join(", ")} onChange={(value) => setRow(rowIndex, { referenceCodes: reviewCodeList(value) })} /><TextField label="Dimensions / raw text" value={row.dimensions?.rawText ?? ""} onChange={(value) => setRow(rowIndex, { dimensions: reviewDimensionRawText(row.dimensions, value) })} /><label><span className="mb-1 block text-xs font-medium text-zinc-600">Currency</span><CurrencyField value={row.currency} onChange={(currency) => setRow(rowIndex, { currency })} /></label><div className="md:col-span-2"><TextField multiline label="Product Specification" value={row.specification} onChange={(value) => setRow(rowIndex, { specification: nullableText(value) })} /></div><ImportantRequirementsField value={row.importantRequirements} onChange={(importantRequirements) => setRow(rowIndex, { importantRequirements })} /><SpecificationEnrichmentControl row={row} context={{ templateName, groupLabel: matrix.label, rowType }} originalImportedJsonSources={originalImportedJsonSources} onUse={(patch) => setRow(rowIndex, patch)} /></div></td></tr> : null}
    </Fragment>; })])}</tbody></table></div>;
  };
  return <div className="space-y-3">
    <TextField label="Matrix label" value={matrix.label} onChange={(value) => onChange({ ...matrix, label: nullableText(value) })} />
    <div className="flex flex-wrap gap-2 text-xs">{matrix.columns.map((column) => { const location = { kind: "price_matrix_column" as const, groupId: matrix.id, columnId: column.id, field: "label" }; return <span key={column.id} className="inline-flex items-center">{column.label ?? column.id}<CommercialMarker label={`Category ${column.label ?? column.id}`} locationKey={commercialValidationLocationKey(location)} openLocationKey={openLocationKey} onOpenLocationChange={onOpenLocationChange} findings={commercialFindings.get(commercialValidationLocationKey(location)) ?? []} /></span>; })}</div>
    <div className="flex flex-wrap gap-2">{matrix.columns.map((column, columnIndex) => <label key={column.id} className="min-w-32 flex-1"><span className="mb-1 block text-[10px] font-semibold text-zinc-500">Category {columnIndex + 1}</span><input value={column.label ?? ""} onChange={(event) => onChange({ ...matrix, columns: matrix.columns.map((item, index) => index === columnIndex ? { ...item, label: nullableText(event.target.value) } : item) })} className={inputClass} /></label>)}</div>
    {groupedSubgroupCards && subgroups?.length ? <VisualSubgroupCards itemLabel="model" rows={matrix.rows} subgroups={subgroups} renderRows={renderRowsTable} /> : renderRowsTable(matrix.rows, Boolean(subgroups?.length))}
    {onAddModel ? <div><button type="button" aria-expanded={addingModel} onClick={() => { setAddingModel((current) => !current); setModelNotice(""); }} className="min-h-9 rounded-md border border-emerald-700 bg-white px-3 text-xs font-semibold text-emerald-900">+ Add model</button>{addingModel ? <div className="mt-2 grid gap-3 rounded-md border border-emerald-200 bg-white p-3 sm:grid-cols-2"><TextField label="Name" value={modelName} onChange={setModelName} /><TextField label="Code" value={modelCode} onChange={setModelCode} /><div className="sm:col-span-2"><TextField label="Specification (optional)" value={modelSpecification} onChange={setModelSpecification} /></div>{matrix.columns.map((column) => <label key={column.id} className="text-xs font-medium text-zinc-600">{column.label || column.id} price (EUR, empty means missing)<input type="number" min="0" step="any" value={modelPrices[column.id] ?? ""} onChange={(event) => setModelPrices((current) => ({ ...current, [column.id]: event.target.value }))} className={`${inputClass} mt-1`} /></label>)}<div className="flex flex-wrap gap-2 sm:col-span-2"><button type="button" onClick={addModel} className="min-h-9 rounded-md bg-emerald-900 px-3 text-xs font-semibold text-white">Add model</button><button type="button" onClick={() => { setAddingModel(false); setModelNotice(""); }} className="min-h-9 rounded-md border border-zinc-300 px-3 text-xs font-semibold">Cancel</button></div></div> : null}{modelNotice ? <p role="status" className="mt-2 text-xs font-medium text-amber-900">{modelNotice}</p> : null}</div> : null}
    <div className="flex flex-wrap gap-2 text-xs">{matrix.rows.flatMap((row) => matrix.columns.map((column) => ({ row, column }))).map(({ row, column }) => { const location = { kind: "price_matrix_cell" as const, groupId: matrix.id, rowId: row.id, columnId: column.id, field: `prices.${column.id}` }; const key = commercialValidationLocationKey(location); return <CommercialMarker key={`${row.id}:${column.id}`} label={`${row.displayName ?? row.label ?? row.id}  -  ${column.label ?? column.id} price`} locationKey={key} openLocationKey={openLocationKey} onOpenLocationChange={onOpenLocationChange} findings={commercialFindings.get(key) ?? commercialFindings.get(commercialValidationLocationKey({ ...location, kind: "modular_item" })) ?? []} />; })}</div>
  </div>;
}

function RowControls({ name, index, count, onMove, onRemove, removeLabel = "Remove", minimumNote = "At least one row is required" }: { name: string; index: number; count: number; onMove?: (index: number, direction: -1 | 1) => void; onRemove: () => void; removeLabel?: string; minimumNote?: string }) {
  const [confirming, setConfirming] = useState(false);
  const button = "min-h-8 rounded border border-zinc-300 bg-white px-2 text-xs font-semibold text-zinc-800 disabled:opacity-40";
  return <span className="flex flex-wrap items-center gap-1">
    {onMove ? <><button type="button" aria-label={`Move ${name} up`} disabled={index <= 0} onClick={() => onMove(index, -1)} className={button}>↑</button>
    <button type="button" aria-label={`Move ${name} down`} disabled={index < 0 || index >= count - 1} onClick={() => onMove(index, 1)} className={button}>↓</button></> : null}
    {confirming ? <><span className="text-xs font-medium text-zinc-700">Remove?</span><button type="button" onClick={() => { setConfirming(false); onRemove(); }} className="min-h-8 rounded bg-red-700 px-2 text-xs font-semibold text-white">Yes</button><button type="button" onClick={() => setConfirming(false)} className={button}>Cancel</button></>
      : <button type="button" aria-label={`Remove ${name}`} disabled={count <= 1} title={count <= 1 ? minimumNote : undefined} onClick={() => setConfirming(true)} className={`${button} text-red-800`}>{removeLabel}</button>}
  </span>;
}

function AddPricedRowForm({ workstation, label, onAdd, buttonLabel = "Add row", withGroupName = false }: { workstation: boolean; label: string; onAdd: (input: ManualPricedRow & { groupName?: string }) => void; buttonLabel?: string; withGroupName?: boolean }) {
  const [open, setOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [specification, setSpecification] = useState("");
  const [price, setPrice] = useState("");
  const [additionalPrice, setAdditionalPrice] = useState("");
  const [notice, setNotice] = useState("");
  const invalid = (value: string) => { const text = value.trim(); return Boolean(text) && (!Number.isFinite(Number(text)) || Number(text) < 0); };
  const submit = () => {
    if (withGroupName && !groupName.trim()) { setNotice("Enter a group name."); return; }
    if (!name.trim()) { setNotice("Enter a name."); return; }
    if (invalid(price) || (workstation && invalid(additionalPrice))) { setNotice("Enter valid prices or leave them empty."); return; }
    onAdd({ id: crypto.randomUUID(), name, code, specification, price, additionalPrice: workstation ? additionalPrice : undefined, ...(withGroupName ? { groupName } : {}) });
    setGroupName(""); setName(""); setCode(""); setSpecification(""); setPrice(""); setAdditionalPrice(""); setOpen(false); setNotice("");
  };
  return <div className="mt-3"><button type="button" aria-expanded={open} onClick={() => { setOpen((current) => !current); setNotice(""); }} className="min-h-9 rounded-md border border-emerald-700 bg-white px-3 text-xs font-semibold text-emerald-900">+ {buttonLabel}</button>
    {open ? <div className="mt-2 grid gap-3 rounded-md border border-emerald-200 bg-white p-3 sm:grid-cols-2">{withGroupName ? <div className="sm:col-span-2"><TextField label="Group name" value={groupName} onChange={setGroupName} /></div> : null}<TextField label="Name" value={name} onChange={setName} /><TextField label="Code" value={code} onChange={setCode} /><div className="sm:col-span-2"><TextField label="Specification (optional)" value={specification} onChange={setSpecification} /></div>
      <label className="text-xs font-medium text-zinc-600">{label} price (EUR, empty means missing)<input type="number" min="0" step="any" value={price} onChange={(event) => setPrice(event.target.value)} className={`${inputClass} mt-1`} /></label>
      {workstation ? <label className="text-xs font-medium text-zinc-600">Additional price (EUR, empty means missing)<input type="number" min="0" step="any" value={additionalPrice} onChange={(event) => setAdditionalPrice(event.target.value)} className={`${inputClass} mt-1`} /></label> : null}
      <div className="flex flex-wrap gap-2 sm:col-span-2"><button type="button" onClick={submit} className="min-h-9 rounded-md bg-emerald-900 px-3 text-xs font-semibold text-white">{buttonLabel}</button><button type="button" onClick={() => { setOpen(false); setNotice(""); }} className="min-h-9 rounded-md border border-zinc-300 px-3 text-xs font-semibold">Cancel</button></div></div> : null}
    {notice ? <p role="status" className="mt-2 text-xs font-medium text-amber-900">{notice}</p> : null}</div>;
}

function LegacyPricedRowsEditor({ imageScope, images, onChange, onImageChange, originalImportedJsonSources, templateName, groupLabel, rowType, rows, workstation = false, compact = false, dense = false, findingsForRow, subgroups, onImportMoreForSubgroup, onAddRow, onMoveRow, onRemoveRow }: { imageScope: string; images: ReviewImages; onChange: (rows: (ProductTemplateDraftPricedRow | ProductTemplateDraftWorkstationRow)[]) => void; onImageChange: ReviewImageChange; originalImportedJsonSources: OriginalImportedJsonSource[]; templateName: string | null; groupLabel: string | null; rowType: string; rows: (ProductTemplateDraftPricedRow | ProductTemplateDraftWorkstationRow)[]; workstation?: boolean; compact?: boolean; dense?: boolean; findingsForRow?: (row: ProductTemplateDraftPricedRow | ProductTemplateDraftWorkstationRow) => CommercialValidationFinding[]; subgroups?: SmartReviewedPricingSubgroups[string]; onImportMoreForSubgroup?: (subgroupId: string) => void; onAddRow?: (input: ManualPricedRow) => void; onMoveRow?: (index: number, direction: -1 | 1) => void; onRemoveRow?: (rowId: string) => void }) {
  // Dense (Base/Model) review keeps at most one row's Details open at a time, so the compact list
  // never grows tall again from several rows being expanded simultaneously.
  const [denseExpandedRowId, setDenseExpandedRowId] = useState<string | null>(null);
  const rowControls = (row: ProductTemplateDraftPricedRow | ProductTemplateDraftWorkstationRow) => onMoveRow && onRemoveRow ? <RowControls name={row.displayName || row.label || row.id} index={rows.findIndex((item) => item.id === row.id)} count={rows.length} onMove={onMoveRow} onRemove={() => onRemoveRow(row.id)} /> : null;
  const setRow = (rowId: string, patch: Partial<ProductTemplateDraftWorkstationRow>) => onChange(rows.map((row) => row.id === rowId ? { ...row, ...patch } : row));
  const renderRows = (sectionRows: (ProductTemplateDraftPricedRow | ProductTemplateDraftWorkstationRow)[]) => dense ? <div className="overflow-x-auto"><table className="min-w-full text-left text-xs">
    <thead className="border-b border-zinc-200 text-zinc-500"><tr>
      <th className="w-16 px-2 py-2 font-semibold" title={ROW_DIAGRAM_HINT}>Row diagram</th>
      <th className="min-w-56 px-2 py-2 font-semibold">Model</th>
      <th className="min-w-32 px-2 py-2 font-semibold">Supplier Code</th>
      <th className="min-w-40 px-2 py-2 font-semibold">Dimension</th>
      <th className="w-1/4 min-w-40 px-2 py-2 font-semibold">Specification</th>
      <th className="min-w-28 px-2 py-2 font-semibold">Price</th>
      <th className="min-w-24 px-2 py-2 font-semibold">Currency</th>
      <th className="min-w-28 px-2 py-2 font-semibold">Details</th>
    </tr></thead>
    <tbody>{sectionRows.map((row) => { const code = row.supplierCodes[0] ?? ""; const findings = findingsForRow?.(row) ?? []; const expanded = denseExpandedRowId === row.id; return <Fragment key={row.id}>
      <tr className="border-b border-zinc-100">
        <td className="px-2 py-2 align-top"><StagedPricingRowReferenceImage sourceKey={imageScope} rowId={row.id} image={images[reviewedRowImageKey(imageScope, row.id)] ?? null} onChange={(image) => onImageChange(imageScope, row.id, image)} /></td>
        <td className="px-2 py-2 align-top font-medium text-zinc-800">{row.displayName || row.label || row.id}<CommercialMarker label={row.displayName ?? row.label ?? row.id} findings={findings} /></td>
        <td className="px-2 py-2 align-top text-zinc-600">{code || "-"}</td>
        <td className="px-2 py-2 align-top text-zinc-600">{row.dimensions ? formatDraftDimensions(row.dimensions) : "-"}</td>
        <SpecificationPreviewCell row={row} />
        <td className="px-2 py-2 align-top"><label className="block"><span className="sr-only">{row.displayName || row.label || row.id} price</span><input aria-label={`${row.displayName || row.label || row.id} price`} type="number" step="any" value={row.price ?? ""} onChange={(event) => setRow(row.id, { price: nullableReviewNumber(event.target.value) })} className="h-8 w-24 rounded border border-zinc-300 bg-white px-2 outline-none focus:border-emerald-700" /></label></td>
        <td className="px-2 py-2 align-top text-zinc-600">{row.currency ?? "No currency"}</td>
        <td className="px-2 py-2 align-top"><button type="button" aria-expanded={expanded} aria-controls={`priced-row-${row.id}`} onClick={() => setDenseExpandedRowId((current) => current === row.id ? null : row.id)} className="rounded border border-zinc-300 px-2 py-1 font-semibold text-emerald-900">{expanded ? "Hide details" : "Edit / Details"}</button>{onMoveRow ? <div className="mt-1">{rowControls(row)}</div> : null}</td>
      </tr>
      {expanded ? <tr id={`priced-row-${row.id}`} className="border-b border-zinc-200 bg-zinc-50"><td colSpan={8} className="p-3"><div className="grid gap-3 md:grid-cols-2"><TextField label="Label" value={row.label} onChange={(value) => setRow(row.id, { label: nullableText(value) })} /><TextField label="Display name" value={row.displayName} onChange={(value) => setRow(row.id, { displayName: nullableText(value) })} /><TextField label="Supplier codes" value={row.supplierCodes.join(", ")} onChange={(value) => setRow(row.id, { supplierCodes: reviewCodeList(value) })} /><TextField label="Reference codes" value={row.referenceCodes.join(", ")} onChange={(value) => setRow(row.id, { referenceCodes: reviewCodeList(value) })} /><TextField label="Dimensions / raw text" value={row.dimensions?.rawText ?? ""} onChange={(value) => setRow(row.id, { dimensions: reviewDimensionRawText(row.dimensions, value) })} /><label><span className="mb-1 block text-xs font-medium text-zinc-600">Currency</span><CurrencyField value={row.currency} onChange={(currency) => setRow(row.id, { currency })} /></label><PriceField label="Price" value={row.price} onChange={(price) => setRow(row.id, { price })} /><div className="md:col-span-2"><TextField multiline label="Product Specification" value={row.specification} onChange={(value) => setRow(row.id, { specification: nullableText(value) })} /></div><ImportantRequirementsField value={row.importantRequirements} onChange={(importantRequirements) => setRow(row.id, { importantRequirements })} /><SpecificationEnrichmentControl row={row} context={{ templateName, groupLabel, rowType }} originalImportedJsonSources={originalImportedJsonSources} onUse={(patch) => setRow(row.id, patch)} /></div></td></tr> : null}
    </Fragment>; })}</tbody>
  </table></div> : <div className="space-y-2">{sectionRows.map((row) => { const code = row.supplierCodes[0] ?? ""; const price = row.price === null ? "No price" : `${row.currency ?? ""}${row.currency ? " " : ""}${row.price}`; const findings = findingsForRow?.(row) ?? []; return <details key={row.id} className="rounded-md border border-zinc-200 p-3" open={!compact}><summary className="cursor-pointer text-sm font-semibold text-zinc-800"><span className="flex flex-wrap items-start gap-x-3 gap-y-1"><span className="inline-flex items-center gap-2"><span className="text-xs text-emerald-900">{compact ? "Edit" : ""}</span><StagedPricingRowReferenceImage sourceKey={imageScope} rowId={row.id} image={images[reviewedRowImageKey(imageScope, row.id)] ?? null} onChange={(image) => onImageChange(imageScope, row.id, image)} /><span>{row.displayName || row.label || row.id}</span></span>{compact ? <span className="text-xs font-normal text-zinc-500">{code ? `Code ${code} - ` : ""}{price}<CommercialMarker label={row.displayName ?? row.label ?? row.id} findings={findings} /></span> : null}</span><span className="mt-1 block max-w-3xl truncate whitespace-nowrap text-xs font-normal text-zinc-600" title={row.specification?.trim() || undefined}>{specificationPreviewOf(row) ?? <span className="text-zinc-300" aria-label="No specification">—</span>}</span>{onMoveRow ? <span className="mt-2 block">{rowControls(row)}</span> : null}</summary><div className="mt-3 grid gap-3 md:grid-cols-2"><TextField label="Label" value={row.label} onChange={(value) => setRow(row.id, { label: nullableText(value) })} /><TextField label="Display name" value={row.displayName} onChange={(value) => setRow(row.id, { displayName: nullableText(value) })} /><TextField label="Supplier codes" value={row.supplierCodes.join(", ")} onChange={(value) => setRow(row.id, { supplierCodes: reviewCodeList(value) })} /><TextField label="Reference codes" value={row.referenceCodes.join(", ")} onChange={(value) => setRow(row.id, { referenceCodes: reviewCodeList(value) })} /><TextField label="Dimensions / raw text" value={row.dimensions?.rawText ?? ""} onChange={(value) => setRow(row.id, { dimensions: reviewDimensionRawText(row.dimensions, value) })} /><label><span className="mb-1 block text-xs font-medium text-zinc-600">Currency</span><CurrencyField value={row.currency} onChange={(currency) => setRow(row.id, { currency })} /></label><PriceField label="Price" value={row.price} onChange={(price) => setRow(row.id, { price })} />{workstation && "additionalPrice" in row ? <PriceField label="Additional price" value={row.additionalPrice} onChange={(additionalPrice) => setRow(row.id, { additionalPrice })} /> : null}{workstation && "layoutType" in row ? <label><span className="mb-1 block text-xs font-medium text-zinc-600">Layout type</span><select value={row.layoutType ?? ""} onChange={(event) => setRow(row.id, { layoutType: (event.target.value || null) as ProductTemplateDraftWorkstationRow["layoutType"] })} className={inputClass}><option value="">None</option><option value="linear">Linear</option><option value="cluster">Cluster</option><option value="both">Both</option></select></label> : null}<div className="md:col-span-2"><TextField multiline label="Product Specification" value={row.specification} onChange={(value) => setRow(row.id, { specification: nullableText(value) })} /></div><ImportantRequirementsField value={row.importantRequirements} onChange={(importantRequirements) => setRow(row.id, { importantRequirements })} /><SpecificationEnrichmentControl row={row} context={{ templateName, groupLabel, rowType }} originalImportedJsonSources={originalImportedJsonSources} onUse={(patch) => setRow(row.id, patch)} /></div></details>; })}</div>;
  const list = subgroups?.length ? <VisualSubgroupCards itemLabel={dense ? "model" : "item"} rows={rows} subgroups={subgroups} renderRows={renderRows} singleExpand={dense} onImportMore={onImportMoreForSubgroup} /> : renderRows(rows);
  return onAddRow ? <>{list}<AddPricedRowForm workstation={workstation} label={workstation ? "Workstation" : "Model"} onAdd={onAddRow} /></> : list;
}

type PricedRowsEditorProps = Parameters<typeof LegacyPricedRowsEditor>[0] & {
  lineControls?: OptionLineControls;
  priceCategories?: ProductTemplateDraft["optionGroups"][number]["priceCategories"];
  onPriceCategoriesChange?: (categories: NonNullable<ProductTemplateDraft["optionGroups"][number]["priceCategories"]>) => void;
  /** Base/Model review hierarchy for the Compatible Main Products picker; only meaningful for rowType "accessory". */
  compatibilityGroups?: BaseModelPricingGroup[];
};

type SmartAccessoryItem = ProductTemplateDraft["optionGroups"][number]["items"][number];

function AccessoryItemRolesEditor({ rows, onChange }: { rows: SmartAccessoryItem[]; onChange: (rows: SmartAccessoryItem[]) => void }) {
  const accessoryRows = rows;
  const setRow = (rowId: string, patch: Partial<SmartAccessoryItem>) => onChange(accessoryRows.map((row) => row.id === rowId ? { ...row, ...patch } : row));
  return <div className="mt-3 rounded-md border border-zinc-200 bg-white p-3">
    <p className="text-xs font-semibold text-zinc-900">Item roles</p>
    <div className="mt-2 space-y-2">{accessoryRows.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-100 p-2 text-xs">
      <div><p className="font-medium text-zinc-800">{row.displayName || row.label || row.id}</p><p className="text-zinc-500">{row.supplierCodes.join(", ") || "—"}</p></div>
      <OptionItemRoleControl item={row} groupType={optionGroupRelationshipType({ items: accessoryRows })} onRoleChange={(role) => setRow(row.id, optionItemRolePatch(role))} />
    </div>)}</div>
  </div>;
}

type OptionLineControls = {
  group: ProductTemplateDraft["optionGroups"][number]; singleChoice: boolean; removeId: string | null;
  setDefault: (id: string) => void; move: (id: string, direction: -1 | 1) => void;
  requestRemove: (id: string) => void; confirmRemove: (id: string) => void; cancelRemove: () => void;
};

function OptionLineDefaultControl({ item, controls }: { item: SmartAccessoryItem; controls: OptionLineControls }) {
  const label = item.displayName || item.label || item.id;
  return <input type={controls.singleChoice ? "radio" : "checkbox"} name={controls.singleChoice ? `default-${controls.group.id}` : undefined} aria-label={`Set ${label} as default`} checked={controls.group.selection.defaultItemIds.includes(item.id)} onChange={() => controls.setDefault(item.id)} className="size-4 accent-emerald-800" />;
}

function OptionLineActionControls({ item, controls, detailsButton }: { item: SmartAccessoryItem; controls?: OptionLineControls; detailsButton: ReactNode }) {
  if (!controls) return detailsButton;
  const label = item.displayName || item.label || item.id;
  const index = controls.group.items.findIndex((row) => row.id === item.id);
  return <div className="flex flex-wrap items-center gap-1">{detailsButton}
    <button type="button" title={`Move ${label} up`} aria-label={`Move ${label} up`} disabled={index <= 0} onClick={() => controls.move(item.id, -1)} className="h-7 w-7 rounded border border-zinc-300 text-sm disabled:opacity-40">↑</button>
    <button type="button" title={`Move ${label} down`} aria-label={`Move ${label} down`} disabled={index >= controls.group.items.length - 1} onClick={() => controls.move(item.id, 1)} className="h-7 w-7 rounded border border-zinc-300 text-sm disabled:opacity-40">↓</button>
    {controls.removeId === item.id ? <span className="inline-flex flex-wrap items-center gap-1 text-xs text-red-800">Remove? <button type="button" onClick={() => controls.confirmRemove(item.id)} className="h-7 rounded border border-red-400 px-2 font-semibold">Yes</button><button type="button" onClick={controls.cancelRemove} className="h-7 rounded border border-zinc-300 px-2">Cancel</button></span> : <button type="button" title={`Remove ${label}`} aria-label={`Remove ${label}`} onClick={() => controls.requestRemove(item.id)} className="h-7 w-7 rounded border border-red-200 text-base text-red-800">×</button>}
  </div>;
}

function OptionGroupLineManager({ draft, groupIndex, onChange, onRemoved, renderRows, advancedControls }: { draft: ProductTemplateDraft; groupIndex: number; onChange: (draft: ProductTemplateDraft) => void; onRemoved?: (id: string) => void; renderRows: (controls: OptionLineControls) => ReactNode; advancedControls?: ReactNode }) {
  const group = draft.optionGroups[groupIndex];
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [supplierCode, setSupplierCode] = useState("");
  const [price, setPrice] = useState("");
  const [specification, setSpecification] = useState("");
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const singleChoice = group.selection.maxSelections === 1 || group.conditionalConfiguration?.selection === "exactly_one";
  const add = () => {
    if (!name.trim()) { setNotice("Enter an item name."); return; }
    if (price.trim() && (!Number.isFinite(Number(price)) || Number(price) < 0)) { setNotice("Enter a valid price or leave it empty."); return; }
    onChange(addReviewedOptionLine(draft, groupIndex, { id: crypto.randomUUID(), name, supplierCode, price, specification }));
    setName(""); setSupplierCode(""); setPrice(""); setSpecification(""); setAdding(false); setNotice("");
  };
  const controls: OptionLineControls = {
    group, singleChoice, removeId,
    setDefault: (id) => onChange(toggleReviewedOptionDefault(draft, groupIndex, id)),
    move: (id, direction) => onChange(moveReviewedOptionLine(draft, groupIndex, group.items.findIndex((item) => item.id === id), direction)),
    requestRemove: (id) => { if (group.items.length === 1) { setNotice("Keep at least one item in this group."); return; } setRemoveId(id); setNotice(""); },
    confirmRemove: (id) => { onChange(removeReviewedOptionLine(draft, groupIndex, id)); onRemoved?.(id); setRemoveId(null); setNotice(""); },
    cancelRemove: () => setRemoveId(null),
  };
  return <>{renderRows(controls)}<div className="mt-2 flex flex-wrap items-start gap-2">{advancedControls}<button type="button" aria-expanded={adding} onClick={() => { setAdding((current) => !current); setNotice(""); }} className="min-h-8 rounded border border-emerald-700 bg-white px-2 text-xs font-semibold text-emerald-900">+ Add item</button>{group.selection.defaultItemIds.length ? <button type="button" onClick={() => onChange(toggleReviewedOptionDefault(draft, groupIndex, group.selection.defaultItemIds[0]))} className="min-h-8 px-1 text-xs font-medium text-zinc-600 underline">Clear default</button> : null}</div>
    {adding ? <div className="mt-2 grid gap-3 rounded-md border border-emerald-200 bg-white p-3 sm:grid-cols-2"><TextField label="Name" value={name} onChange={setName} /><TextField label="Supplier code (optional)" value={supplierCode} onChange={setSupplierCode} /><label className="text-xs font-medium text-zinc-600">Price (EUR, empty means missing)<input type="number" min="0" step="any" value={price} onChange={(event) => setPrice(event.target.value)} className={`${inputClass} mt-1`} /></label><TextField multiline label="Specification / Notes (optional)" value={specification} onChange={setSpecification} /><div className="flex flex-wrap gap-2 sm:col-span-2"><button type="button" onClick={add} className="min-h-9 rounded-md bg-emerald-900 px-3 text-xs font-semibold text-white">Add line</button><button type="button" onClick={() => { setAdding(false); setNotice(""); }} className="min-h-9 rounded-md border border-zinc-300 bg-white px-3 text-xs font-semibold">Cancel</button></div></div> : null}
    {notice ? <p role="status" className="mt-2 text-xs font-medium text-amber-900">{notice}</p> : null}
  </>;
}

function SmartAccessoryRowsEditor({ compatibilityGroups = [], findingsForRow, groupLabel, imageScope, images, lineControls, onChange, onImageChange, onPriceCategoriesChange, originalImportedJsonSources, priceCategories = [], rowType, rows, subgroups, templateName }: PricedRowsEditorProps) {
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [editingCategories, setEditingCategories] = useState(false);
  const accessoryRows = rows as SmartAccessoryItem[];
  const setRow = (rowId: string, patch: Partial<SmartAccessoryItem>) => onChange(accessoryRows.map((row) => row.id === rowId ? { ...row, ...patch } : row));
  const sections = visualSubgroupRowSections(accessoryRows, subgroups ?? []);
  const columnCount = priceCategories.length + 5 + (lineControls ? 1 : 0);
  return <div>
    <div className="mb-3">
      <p className="text-sm font-semibold text-zinc-900">{groupLabel || "Accessories"}</p>
      <p className="mt-1 text-xs text-zinc-500">Category Pricing · {priceCategories.length} categories · {accessoryRows.length} items</p>
      {onPriceCategoriesChange ? <button type="button" aria-expanded={editingCategories} onClick={() => setEditingCategories((current) => !current)} className="mt-2 rounded border border-zinc-300 px-2 py-1 text-xs font-semibold text-emerald-900">{editingCategories ? "Hide categories" : "Edit categories"}</button> : null}
      {editingCategories ? <div className="mt-2 flex flex-wrap gap-2 rounded-md border border-zinc-200 bg-zinc-50 p-2" aria-label="Price Categories">{priceCategories.map((category, categoryIndex) => <label key={category.id} className="block min-w-48 flex-1"><span className="mb-1 block text-[10px] font-medium text-zinc-500">{category.id}</span><input aria-label={`Category ${category.id} label`} value={category.label} onChange={(event) => onPriceCategoriesChange?.(priceCategories.map((item, index) => index === categoryIndex ? { ...item, label: event.target.value } : item))} className={inputClass} /></label>)}</div> : null}
    </div>
    <div className="overflow-x-auto">
      <table className="min-w-max text-left text-xs">
        <thead className="border-b border-zinc-200 text-zinc-500"><tr><th className="min-w-56 px-2 py-2 font-semibold">Accessory</th><th className="min-w-32 px-2 py-2 font-semibold">Supplier Code</th><th className="min-w-48 px-2 py-2 font-semibold">Dimension</th><th className="w-1/4 min-w-40 px-2 py-2 font-semibold">Specification</th>{priceCategories.map((category) => <th key={category.id} className="min-w-28 px-2 py-2 font-semibold">{category.label || category.id}</th>)}{lineControls ? <th className="w-14 px-1 py-2 text-center font-semibold">Default</th> : null}<th className="min-w-28 px-2 py-2 font-semibold">Action</th></tr></thead>
        <tbody>{sections.flatMap((section) => [
          ...(subgroups?.length ? [<tr key={`subgroup:${section.subgroup?.id ?? "ungrouped"}`} className="border-y border-zinc-200 bg-zinc-50"><td colSpan={columnCount} className="px-2 py-2 font-semibold text-emerald-950">{section.subgroup?.subgroup_name ?? "Ungrouped"}</td></tr>] : []),
          ...section.rows.map((row) => {
            const expanded = Boolean(expandedRows[row.id]);
            const findings = findingsForRow?.(row) ?? [];
            return <Fragment key={row.id}>
              <tr className="border-b border-zinc-100">
                <td className="px-2 py-2 align-top font-medium text-zinc-800">{row.displayName || row.label || row.id}{lineControls?.group.selection.defaultItemIds.includes(row.id) ? <span className="ml-1 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-900">Default</span> : null}<CommercialMarker label={row.displayName ?? row.label ?? row.id} findings={findings} /><AccessoryReviewNotice item={row} canExclude={accessoryRows.length > 1} onConfirm={() => setRow(row.id, { reviewStatus: "confirmed", reviewConfirmedFingerprint: optionItemReviewFingerprint(row) })} onExclude={() => onChange(accessoryRows.filter((item) => item.id !== row.id))} />{row.role === "structural_support" ? <StructuralSupportCompatibilityControl item={row} groups={compatibilityGroups} onChange={(compatibleTargets) => setRow(row.id, { compatibleTargets })} /> : null}</td>
                <td className="px-2 py-2 align-top text-zinc-600">{row.supplierCodes.join(", ") || "-"}</td>
                <td className="px-2 py-2 align-top text-zinc-600">{row.dimensions ? formatDraftDimensions(row.dimensions) : "-"}</td>
                <SpecificationPreviewCell row={row} />
                {priceCategories.map((category) => {
                  const unavailable = row.unavailablePriceCategoryIds?.includes(category.id) ?? false;
                  return <td key={category.id} className="px-2 py-2 align-top"><input aria-label={`${row.displayName || row.label || row.id} ${category.label || category.id} price`} disabled={unavailable} type="number" step="any" value={row.prices?.[category.id] ?? ""} onChange={(event) => setRow(row.id, { prices: { ...row.prices, [category.id]: nullableReviewNumber(event.target.value) } })} className="h-8 w-24 rounded border border-zinc-300 bg-white px-2 outline-none focus:border-emerald-700 disabled:bg-zinc-100" />{unavailable ? <span className="mt-1 block text-[10px] font-semibold text-zinc-500">N/A</span> : null}</td>;
                })}
                {lineControls ? <td className="px-1 py-2 text-center align-top"><OptionLineDefaultControl item={row} controls={lineControls} /></td> : null}
                <td className="px-2 py-2 align-top"><OptionLineActionControls item={row} controls={lineControls} detailsButton={<button type="button" aria-expanded={expanded} aria-controls={`accessory-row-${row.id}`} onClick={() => setExpandedRows((current) => ({ ...current, [row.id]: !current[row.id] }))} className="rounded border border-zinc-300 px-2 py-1 font-semibold text-emerald-900">{expanded ? "Hide details" : "Edit / Details"}</button>} /></td>
              </tr>
              {expanded ? <tr id={`accessory-row-${row.id}`} className="border-b border-zinc-200 bg-zinc-50"><td colSpan={columnCount} className="p-3"><div className="grid gap-3 md:grid-cols-2"><div className="md:col-span-2"><StagedPricingRowReferenceImage sourceKey={imageScope} rowId={row.id} image={images[reviewedRowImageKey(imageScope, row.id)] ?? null} onChange={(image) => onImageChange(imageScope, row.id, image)} /></div><TextField label="Label" value={row.label} onChange={(value) => setRow(row.id, { label: nullableText(value) })} /><TextField label="Display name" value={row.displayName} onChange={(value) => setRow(row.id, { displayName: nullableText(value) })} /><TextField label="Supplier codes" value={row.supplierCodes.join(", ")} onChange={(value) => setRow(row.id, { supplierCodes: reviewCodeList(value) })} /><TextField label="Reference codes" value={row.referenceCodes.join(", ")} onChange={(value) => setRow(row.id, { referenceCodes: reviewCodeList(value) })} /><TextField label="Dimensions / raw text" value={row.dimensions?.rawText ?? ""} onChange={(value) => setRow(row.id, { dimensions: reviewDimensionRawText(row.dimensions, value) })} /><label><span className="mb-1 block text-xs font-medium text-zinc-600">Currency</span><CurrencyField value={row.currency} onChange={(currency) => setRow(row.id, { currency })} /></label><div className="md:col-span-2"><TextField multiline label="Product Specification" value={row.specification} onChange={(value) => setRow(row.id, { specification: nullableText(value) })} /></div><ImportantRequirementsField value={row.importantRequirements} onChange={(importantRequirements) => setRow(row.id, { importantRequirements })} /><SpecificationEnrichmentControl row={row} context={{ templateName, groupLabel, rowType }} originalImportedJsonSources={originalImportedJsonSources} onUse={(patch) => setRow(row.id, patch)} /></div></td></tr> : null}
            </Fragment>;
          }),
        ])}</tbody>
      </table>
    </div>
  </div>;
}

function SmartScalarAccessoryRowsEditor({ compatibilityGroups = [], findingsForRow, groupLabel, imageScope, images, lineControls, onChange, onImageChange, originalImportedJsonSources, rowType, rows, subgroups, templateName }: PricedRowsEditorProps) {
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const accessoryRows = rows as SmartAccessoryItem[];
  const setRow = (rowId: string, patch: Partial<SmartAccessoryItem>) => onChange(accessoryRows.map((row) => row.id === rowId ? { ...row, ...patch } : row));
  const renderRows = (sectionRows: SmartAccessoryItem[]) => <div className="overflow-x-auto"><table className="min-w-full text-left text-xs">
    <thead className="border-b border-zinc-200 text-zinc-500"><tr><th className="min-w-56 px-2 py-2 font-semibold">Accessory</th><th className="min-w-32 px-2 py-2 font-semibold">Supplier Code</th><th className="min-w-48 px-2 py-2 font-semibold">Dimension</th><th className="min-w-32 px-2 py-2 font-semibold">Price</th><th className="w-1/4 min-w-40 px-2 py-2 font-semibold">Specification / Notes</th>{lineControls ? <th className="w-14 px-1 py-2 text-center font-semibold">Default</th> : null}<th className="min-w-28 px-2 py-2 font-semibold">Action</th></tr></thead>
    <tbody>{sectionRows.map((row) => {
      const expanded = Boolean(expandedRows[row.id]);
      const findings = findingsForRow?.(row) ?? [];
      return <Fragment key={row.id}>
        <tr className="border-b border-zinc-100">
          <td className="px-2 py-2 align-top font-medium text-zinc-800">{row.displayName || row.label || row.id}{lineControls?.group.selection.defaultItemIds.includes(row.id) ? <span className="ml-1 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-900">Default</span> : null}<CommercialMarker label={row.displayName ?? row.label ?? row.id} findings={findings} /><AccessoryReviewNotice item={row} canExclude={accessoryRows.length > 1} onConfirm={() => setRow(row.id, { reviewStatus: "confirmed", reviewConfirmedFingerprint: optionItemReviewFingerprint(row) })} onExclude={() => onChange(accessoryRows.filter((item) => item.id !== row.id))} />{row.role === "structural_support" ? <StructuralSupportCompatibilityControl item={row} groups={compatibilityGroups} onChange={(compatibleTargets) => setRow(row.id, { compatibleTargets })} /> : null}</td>
          <td className="px-2 py-2 align-top text-zinc-600">{row.supplierCodes.join(", ") || "-"}</td>
          <td className="px-2 py-2 align-top text-zinc-600">{row.dimensions ? formatDraftDimensions(row.dimensions) : "-"}</td>
          <td className="px-2 py-2 align-top"><label className="flex min-w-28 items-center gap-1"><span className="text-zinc-500">{row.currency ?? ""}</span><input aria-label={`${row.displayName || row.label || row.id} price`} type="number" step="any" value={row.price ?? ""} onChange={(event) => setRow(row.id, { price: nullableReviewNumber(event.target.value) })} className="h-8 w-24 rounded border border-zinc-300 bg-white px-2 outline-none focus:border-emerald-700" /></label></td>
          <td className="w-1/4 max-w-0 overflow-hidden px-2 py-2 align-top text-zinc-600" data-specification-preview><p className="min-w-0 truncate whitespace-nowrap" title={row.specification?.trim() || row.importantRequirements?.join(" ") || undefined}>{specificationPreviewOf(row) ?? smartSetupSpecificationPreview(row.importantRequirements?.join(" ")) ?? <span className="text-zinc-300" aria-label="No specification">—</span>}</p></td>
          {lineControls ? <td className="px-1 py-2 text-center align-top"><OptionLineDefaultControl item={row} controls={lineControls} /></td> : null}
          <td className="px-2 py-2 align-top"><OptionLineActionControls item={row} controls={lineControls} detailsButton={<button type="button" aria-expanded={expanded} aria-controls={`accessory-row-${row.id}`} onClick={() => setExpandedRows((current) => ({ ...current, [row.id]: !current[row.id] }))} className="rounded border border-zinc-300 px-2 py-1 font-semibold text-emerald-900">{expanded ? "Hide details" : "Edit / Details"}</button>} /></td>
        </tr>
        {expanded ? <tr id={`accessory-row-${row.id}`} className="border-b border-zinc-200 bg-zinc-50"><td colSpan={lineControls ? 7 : 6} className="p-3"><div className="grid gap-3 md:grid-cols-2"><div className="md:col-span-2"><StagedPricingRowReferenceImage sourceKey={imageScope} rowId={row.id} image={images[reviewedRowImageKey(imageScope, row.id)] ?? null} onChange={(image) => onImageChange(imageScope, row.id, image)} /></div><TextField label="Label" value={row.label} onChange={(value) => setRow(row.id, { label: nullableText(value) })} /><TextField label="Display name" value={row.displayName} onChange={(value) => setRow(row.id, { displayName: nullableText(value) })} /><TextField label="Supplier codes" value={row.supplierCodes.join(", ")} onChange={(value) => setRow(row.id, { supplierCodes: reviewCodeList(value) })} /><TextField label="Reference codes" value={row.referenceCodes.join(", ")} onChange={(value) => setRow(row.id, { referenceCodes: reviewCodeList(value) })} /><TextField label="Dimensions / raw text" value={row.dimensions?.rawText ?? ""} onChange={(value) => setRow(row.id, { dimensions: reviewDimensionRawText(row.dimensions, value) })} /><label><span className="mb-1 block text-xs font-medium text-zinc-600">Currency</span><CurrencyField value={row.currency} onChange={(currency) => setRow(row.id, { currency })} /></label><div className="md:col-span-2"><TextField multiline label="Product Specification" value={row.specification} onChange={(value) => setRow(row.id, { specification: nullableText(value) })} /></div><ImportantRequirementsField value={row.importantRequirements} onChange={(importantRequirements) => setRow(row.id, { importantRequirements })} /><SpecificationEnrichmentControl row={row} context={{ templateName, groupLabel, rowType }} originalImportedJsonSources={originalImportedJsonSources} onUse={(patch) => setRow(row.id, patch)} /></div></td></tr> : null}
      </Fragment>;
    })}</tbody>
  </table></div>;
  return <div><div className="mb-3"><p className="text-sm font-semibold text-zinc-900">{groupLabel || "Accessories"}</p><p className="mt-1 text-xs text-zinc-500">Single Price · {accessoryRows.length} items</p></div>{subgroups?.length ? <VisualSubgroupCards itemLabel="item" rows={accessoryRows} subgroups={subgroups} renderRows={renderRows} /> : renderRows(accessoryRows)}</div>;
}

function PricedRowsEditor(props: PricedRowsEditorProps) {
  const categoryPriced = props.rowType === "accessory" && Boolean(props.priceCategories?.length) && props.rows.some((row) => "prices" in row && row.prices && Object.keys(row.prices).length > 0);
  if (categoryPriced) return <SmartAccessoryRowsEditor {...props} />;
  return props.rowType === "accessory" ? <SmartScalarAccessoryRowsEditor {...props} /> : <LegacyPricedRowsEditor {...props} />;
}

/** Row pictures in Smart Setup are price list diagrams; the main product photo is Image 1 in Product Images. */
const ROW_DIAGRAM_HINT = "Diagram of this row from the price list. The main product photo goes in Product Images (Image 1).";
const destinationLabels: Record<SmartReviewDestination, string> = {
  base_model: "Base / Model Pricing", workstation: "Workstation Pricing", category_matrix: "Category / Matrix Pricing",
  modular: "Modular Pricing", accessory: "Accessory / Configuration", skip: "Skip / Do Not Apply",
};
const roleLabels: Record<SmartReviewAccessoryConfiguration["role"], string> = { accessory: "Normal Accessory", conditional_option: "Conditional Option", companion: "Required Companion" };
const selectionLabels: Record<SmartReviewAccessoryConfiguration["selection"], string> = { optional_multiple: "Optional / Multiple", optional_exactly_one: "Optional / Exactly One", required_exactly_one: "Required / Exactly One", required_at_least_one: "Required / At Least One", multiple: "Multiple" };

// targetSubgroupId is accepted (and forwarded to the caller's onAdd via the returned addedRowsByTarget,
// which the caller correlates back to the subgroup it launched from) but not read inside this dialog:
// the dialog only ever needs to know the target ROUTE for compatibility/merge purposes; subgroup row_id
// assignment happens one level up, in the component that owns reviewedSubgroups state.
function AdditionalJsonDialog({ currentDraft, currentPlan, onAdd, onClose, targetRouteKey, targetLabel }: { currentDraft: ProductTemplateDraft; currentPlan: SmartSetupReviewRoutingPlan; onAdd: (draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan, rawJson: string, partialExtraction: PartialExtractionStatus | null, addedRowsByTarget: Record<string, string[]>) => void; onClose: () => void; targetRouteKey?: string; targetSubgroupId?: string; targetLabel?: string }) {
  const [rawJson, setRawJson] = useState("");
  const [result, setResult] = useState<SmartProductJsonImportResult | null>(null);
  const [quoteRepaired, setQuoteRepaired] = useState(false);
  const [wrapperRemoved, setWrapperRemoved] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, SmartAdditionalGroupDecision>>({});
  const incomingDraft = result?.kind === "valid" && result.validation.draft ? createReviewedProductTemplateDraft(result.validation.draft) : null;
  const groups = incomingDraft ? smartAdditionalJsonGroups(currentDraft, currentPlan, incomingDraft) : [];
  // Targeted mode: launched from one specific group/subgroup header ("+ Import More JSON"). Only
  // rows compatible with that one existing route may merge; every other incoming route is rejected
  // outright (never added as a new group, never merged elsewhere). Top-level "+ Add More JSON"
  // (no targetRouteKey) keeps its full, unconstrained Add/Merge/Skip behavior exactly as before.
  const targeted = Boolean(targetRouteKey);
  const targetRoute = targetRouteKey ? currentPlan.routes.find((route) => route.key === targetRouteKey) : undefined;
  const validate = () => {
    const { result: next, finalText, wrapperRemoved: didExtractWrapper, quoteRepaired: didRepairQuotes } = parseSmartProductJsonWithFallback(rawJson);
    setResult(next);
    setWrapperRemoved(didExtractWrapper);
    setQuoteRepaired(didRepairQuotes);
    if (finalText) setRawJson(finalText);
    if (next.kind !== "valid" || !next.validation.draft) return;
    const preparedIncoming = createReviewedProductTemplateDraft(next.validation.draft);
    const incomingGroups = smartAdditionalJsonGroups(currentDraft, currentPlan, preparedIncoming);
    if (targeted && targetRoute) {
      setDecisions(Object.fromEntries(incomingGroups.map(({ route }) => {
        const isCompatible = compatible(currentDraft, preparedIncoming, targetRoute, route);
        return [route.key, { action: isCompatible ? "merge" : "skip", destination: route.recommendedDestination, targetKey: isCompatible ? targetRouteKey! : null, duplicateChoices: {} } satisfies SmartAdditionalGroupDecision];
      })));
      return;
    }
    setDecisions(Object.fromEntries(incomingGroups.map(({ route, compatibleTargets, match }) => [route.key, { action: (["workstation", "base_model"].includes(route.sourceKind) && match.recommendedAction === "add" && compatibleTargets.length ? "skip" : match.recommendedAction), destination: route.recommendedDestination, targetKey: match.recommendedAction === "merge" ? match.bestMatch?.key ?? null : null, duplicateChoices: {} } satisfies SmartAdditionalGroupDecision])));
  };
  const updateDecision = (key: string, patch: Partial<SmartAdditionalGroupDecision>) => setDecisions((current) => ({ ...current, [key]: { ...current[key], ...patch } }));
  const compatibleGroups = groups.filter(({ route }) => decisions[route.key]?.action === "merge");
  const rejectedGroups = groups.filter(({ route }) => decisions[route.key]?.action !== "merge");
  const rulesReport = incomingDraft ? smartAdditionalRulesReport(currentDraft, currentPlan, incomingDraft, decisions) : { errors: [], previews: {} };
  const commit = () => {
    if (!incomingDraft) return;
    const validationWarnings = result?.kind === "valid" ? result.validation.warnings.map((warning) => warning.message) : [];
    const enrichedIncoming = { ...incomingDraft, extractionWarnings: [...new Set([...incomingDraft.extractionWarnings, ...validationWarnings])] };
    const merged = applySmartAdditionalJson(currentDraft, currentPlan, enrichedIncoming, decisions); onAdd(merged.draft, merged.plan, rawJson, partialExtractionStatus(enrichedIncoming.extractionWarnings), merged.addedRowsByTarget); window.dispatchEvent(new CustomEvent("smart-product-partial-extraction", { detail: partialExtractionStatus(enrichedIncoming.extractionWarnings) }));
  };
  return <div role="dialog" aria-modal="true" aria-label={targeted ? "Import More JSON" : "Add More JSON"} className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-950/50 p-4"><div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-xl"><div className="flex items-center justify-between border-b border-zinc-200 p-4"><div><h3 className="font-semibold">{targeted ? "Import More JSON" : "Add More JSON"}</h3><p className="text-xs text-zinc-500">The current reviewed workspace remains unchanged until you confirm.</p>{targeted ? <p className="mt-1 text-xs font-semibold text-emerald-800">Target: {targetLabel ?? targetRoute?.groupName ?? "Selected group"}</p> : null}</div><button type="button" onClick={onClose} className="text-sm font-medium">Close</button></div><div className="min-h-0 flex-1 overflow-y-auto p-4">{!incomingDraft ? <><textarea value={rawJson} onChange={(event) => { setRawJson(event.target.value); setResult(null); setQuoteRepaired(false); setWrapperRemoved(false); }} aria-label="Additional AI JSON" className="min-h-64 w-full rounded-md border border-zinc-300 p-3 font-mono text-xs" /><SyntaxRepairNotice result={result} /><ParseFallbackNotice quoteRepaired={quoteRepaired} wrapperRemoved={wrapperRemoved} />{result && result.kind !== "valid" ? <ValidationErrorPanel rawJson={rawJson} result={result} /> : null}<button type="button" onClick={validate} className="mt-3 rounded-md bg-emerald-900 px-3 py-2 text-sm font-semibold text-white">Validate JSON</button></> : <><div className="rounded-md border border-zinc-200 bg-white p-3 text-sm"><p className="font-semibold">Validated ProductTemplateDraft v1</p><p className="mt-1 text-xs">{groups.length} logical groups  -  {incomingDraft.materialSuggestions.length} materials  -  {incomingDraft.sources.length} sources</p></div>{targeted ? <div className="mt-3 rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs"><p className="font-semibold text-zinc-800">Targeted import summary</p><p className="mt-1 text-zinc-600">Target: {targetLabel ?? targetRoute?.groupName ?? "Selected group"}</p><p className="mt-1 text-zinc-600">Compatible groups: {compatibleGroups.length}  -  Rejected (wrong target): {rejectedGroups.length}</p>{!compatibleGroups.length ? <p className="mt-2 font-semibold text-red-700">This JSON does not contain rows compatible with the selected target group.</p> : null}</div> : null}{groups.length ? <div className="mt-3 space-y-3">{groups.map(({ route, compatibleTargets, match }) => { const decision = decisions[route.key]; const target = compatibleTargets.find((item) => item.key === decision?.targetKey); const duplicates = target ? smartAdditionalDuplicateRows(currentDraft, incomingDraft, route, target) : []; const flatAlreadyExists = ["workstation", "base_model"].includes(route.sourceKind) && compatibleTargets.length > 0; const preview = rulesReport.previews[route.key]; const matchLabel = match.classification === "NEW_GROUP" ? "New group" : match.classification === "POSSIBLE_MATCH" ? "Possible match" : "Likely existing"; return <section key={route.key} className="rounded-md border border-zinc-200 p-3"><div className="flex flex-wrap justify-between gap-2"><div><p className="font-semibold">{route.sourceName}</p><p className="text-xs text-zinc-500">{route.sourceKind.replace("_", " / ")}  -  {route.rowCount} rows/items{route.columnCount !== null ? `  -  ${route.columnCount} columns` : ""}</p></div><p className="text-xs text-emerald-800">Recommended: {destinationLabels[route.recommendedDestination]}</p></div><p className="mt-1 text-xs text-zinc-600">{matchLabel}{match.bestMatch ? `: ${match.bestMatch.groupName}` : ""}</p><p className="mt-1 text-xs text-zinc-500">{match.evidence.text}</p>{targeted ? <p className={`mt-1 text-xs font-semibold ${decision?.action === "merge" ? "text-emerald-800" : "text-red-700"}`}>{decision?.action === "merge" ? `Compatible - will merge into ${targetLabel ?? targetRoute?.groupName ?? "the selected target"}` : "Rejected - not compatible with the selected target group"}</p> : <><p className="mt-1 text-xs font-semibold text-emerald-800">Recommended action: {match.recommendedAction === "skip" ? "Skip" : match.recommendedAction === "merge" ? "Merge Into Existing Group" : "Add as New Group"}</p><div className="mt-3 grid gap-2 sm:grid-cols-3"><label className="text-xs">Action<select className={`${inputClass} mt-1`} value={decision?.action ?? "skip"} onChange={(event) => updateDecision(route.key, { action: event.target.value as SmartAdditionalGroupDecision["action"], targetKey: null, duplicateChoices: {}, updateRules: false })}><option value="add" disabled={flatAlreadyExists}>Add as New Group</option><option value="merge" disabled={!compatibleTargets.length}>Merge Into Existing Group</option><option value="skip">Skip</option></select></label>{decision?.action === "add" ? <label className="text-xs sm:col-span-2">Apply As<select className={`${inputClass} mt-1`} value={decision.destination} onChange={(event) => updateDecision(route.key, { destination: event.target.value as SmartReviewDestination })}>{SMART_REVIEW_DESTINATIONS.map((destination) => <option key={destination} value={destination} disabled={!route.supportedDestinations.includes(destination)}>{destinationLabels[destination]}</option>)}</select></label> : null}{decision?.action === "merge" ? <label className="text-xs sm:col-span-2">Existing group<select className={`${inputClass} mt-1`} value={decision.targetKey ?? ""} onChange={(event) => updateDecision(route.key, { targetKey: event.target.value || null, duplicateChoices: {}, updateRules: false })}><option value="">Choose target...</option>{compatibleTargets.map((item) => <option key={item.key} value={item.key}>{item.groupName}</option>)}</select></label> : null}</div>{decision?.action === "merge" && target?.sourceKind === "option" ? <div className="mt-2 text-xs"><label className="flex items-center gap-2 font-semibold text-zinc-800"><input type="checkbox" checked={decision.updateRules === true} onChange={(event) => updateDecision(route.key, { updateRules: event.target.checked })} className="h-4 w-4 rounded border-zinc-300" />Also update this group&apos;s rules and label</label>{preview ? <p role="status" className="mt-1 text-zinc-700">Rules will change: {preview.before} targets before, {preview.after} after; items +{preview.added}</p> : null}{preview?.unnamedExisting ? <p className="mt-1 text-amber-800">{preview.unnamedExisting} item{preview.unnamedExisting === 1 ? " is" : "s are"} not named by the new rules and will be offered on every target.</p> : null}</div> : null}</>}{duplicates.length ? <div className="mt-3 space-y-2 rounded border border-amber-200 bg-amber-50 p-2"><p className="text-xs font-semibold text-amber-950">{duplicates.length} potential duplicate/conflict{duplicates.length === 1 ? "" : "s"}</p>{duplicates.map(({ key, existing, incoming, fields }) => <div key={key} className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-100 pt-2 text-xs"><div><p className="font-medium">{smartSubgroupRowLabel(incoming)}</p>{fields.length ? <p className="text-amber-900">Changed: {fields.join(", ")}</p> : null}<p className="text-amber-900">Existing: {"price" in existing ? String(existing.price) : JSON.stringify(existing.prices)}  -  Incoming: {"price" in incoming ? String(incoming.price) : JSON.stringify(incoming.prices)}</p></div><select value={decision.duplicateChoices[key] ?? "existing"} onChange={(event) => updateDecision(route.key, { duplicateChoices: { ...decision.duplicateChoices, [key]: event.target.value as "existing" | "incoming" } })} className="h-8 rounded border border-amber-300 bg-white px-2"><option value="existing">Keep Existing</option><option value="incoming">Use Incoming</option></select></div>)}</div> : null}</section>; })}</div> : <p className="mt-3 text-sm text-zinc-600">No pricing/accessory groups were found. Supplemental materials, sources, and warnings can still be added.</p>}</>}</div>{rulesReport.errors.length ? <div role="alert" className="max-h-32 overflow-y-auto border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800"><p className="font-semibold">The rules update cannot be applied. Nothing has changed.</p><ul className="mt-1 list-disc pl-5">{rulesReport.errors.map((message) => <li key={message}>{message}</li>)}</ul></div> : null}{incomingDraft ? <div className="flex justify-end gap-2 border-t border-zinc-200 p-4"><button type="button" onClick={() => { setResult(null); setQuoteRepaired(false); setWrapperRemoved(false); setDecisions({}); }} className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-semibold">Back to JSON</button><button type="button" onClick={commit} disabled={rulesReport.errors.length > 0 || (targeted ? !compatibleGroups.length : groups.some(({ route }) => decisions[route.key]?.action === "merge" && !decisions[route.key]?.targetKey))} className="rounded-md bg-emerald-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{targeted ? "Import Selected Rows" : "Add Selected Data"}</button></div> : null}</div></div>;
}

function routeItems(draft: ProductTemplateDraft, route: SmartReviewRoute) {
  if (route.sourceKind === "option") return draft.optionGroups.find((group) => group.id === route.sourceId)?.items ?? [];
  if (route.sourceKind === "matrix") return draft.pricing.priceMatrices.find((matrix) => matrix.id === route.sourceId)?.rows ?? [];
  if (route.sourceKind === "base_model") return draftUngroupedBaseModelRows(draft.pricing);
  if (route.sourceKind === "base_model_group") return draftBaseModelGroupRows(draft.pricing, route.sourceId);
  if (route.sourceKind === "workstation") return draft.pricing.workstationRows;
  if (route.sourceKind === "modular") return draft.pricing.modularGroups.filter((group) => group.id === route.sourceId).flatMap((group) => draftModularRows(group));
  return [];
}

type ApplicableModelChoice = { key: string; kindLabel: string; groupName: string; code: string; label: string; target: { kind: "base_model" | "price_matrix" | "modular"; group_id: string; row_id: string } };

function applicableModelChoices(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan): ApplicableModelChoice[] {
  const choice = (kind: "base_model" | "price_matrix" | "modular", groupId: string, groupName: string, row: ProductTemplateDraftPricedRow | ProductTemplateDraftPriceMatrix["rows"][number]) => {
    const label = row.displayName ?? row.label ?? row.id;
    const supplierCode = row.supplierCodes[0]?.trim() ?? "";
    const sourceLabel = row.label?.trim() ?? "";
    const code = supplierCode || (sourceLabel && sourceLabel !== label && !/^(?:row|matrix-item|category|item)[-_]?\d+$/i.test(sourceLabel) ? sourceLabel : "");
    return { key: `${kind}\u0000${groupId}\u0000${row.id}`, kindLabel: kind === "base_model" ? "BASE / MODEL" : kind === "price_matrix" ? "CATEGORY / MATRIX" : "MODULAR", groupName, code, label, target: { kind, group_id: groupId, row_id: row.id } };
  };
  const flat = plan.routes.find((route) => route.key === "base_model:rows");
  return [
    ...(flat?.destination === "base_model" ? draftUngroupedBaseModelRows(draft.pricing).map((row) => choice("base_model", LEGACY_BASE_MODEL_GROUP_ID, flat.groupName, row)) : []),
    ...draftBaseModelGroupIds(draft.pricing).flatMap((groupId) => {
      const route = plan.routes.find((item) => item.key === baseModelGroupRouteKey(groupId));
      return route?.destination === "base_model" ? draftBaseModelGroupRows(draft.pricing, groupId).map((row) => choice("base_model", groupId, route.groupName, row)) : [];
    }),
    ...draft.pricing.priceMatrices.flatMap((matrix) => {
      const route = plan.routes.find((item) => item.key === `matrix:${matrix.id}`);
      const kind = route?.destination === "base_model" ? "base_model" : route?.destination === "category_matrix" ? "price_matrix" : null;
      return kind && route ? matrix.rows.map((row) => choice(kind, matrix.id, route.groupName, row)) : [];
    }),
    ...draft.pricing.modularGroups.flatMap((group) => {
      const route = plan.routes.find((item) => item.key === `modular:${group.id}`);
      return route?.destination === "modular" ? draftModularRows(group).map((row) => choice("modular", group.id, route.groupName, row)) : [];
    }),
  ];
}

function ApplicableModelsAuthoring({ draft, plan, route, onRouteChange }: { draft: ProductTemplateDraft; plan: SmartSetupReviewRoutingPlan; route: SmartReviewRoute; onRouteChange: (update: (route: SmartReviewRoute) => SmartReviewRoute) => void }) {
  const [modelSelectionError, setModelSelectionError] = useState<string | null>(null);
  const [open, setOpen] = useState(false); const [specificFor, setSpecificFor] = useState<ApplicableModelChoice | null>(null); const [pendingKeys, setPendingKeys] = useState<Set<string>>(new Set()); const [pendingItems, setPendingItems] = useState<Set<string>>(new Set()); const [collapsed, setCollapsed] = useState(route.accessory?.rules.length ? true : false); const [search, setSearch] = useState(""); const [pickerMode, setPickerMode] = useState<"include" | "exclude">("include");
  const accessory = route.accessory!; const choices = applicableModelChoices(draft, plan); const choiceByKey = new Map(choices.map((choice) => [choice.key, choice]));
  const query = search.trim().toLowerCase(); const visibleChoices = query ? choices.filter((choice) => `${choice.code} ${choice.label} ${choice.groupName}`.toLowerCase().includes(query)) : choices;
  const ruleKey = (rule: SmartReviewAccessoryConfiguration["rules"][number]) => { const target = smartReviewRuleTarget(rule); return target ? `${target.kind}\u0000${target.group_id}\u0000${target.row_id}` : ""; };
  const selected = accessory.rules.flatMap((rule) => { const key = ruleKey(rule); const choice = choiceByKey.get(key); return choice ? [{ choice, rule }] : []; });
  const ordinary = accessory.role === "accessory";
  const modelRuleCount = modelApplicabilityRules(accessory.rules).length;
  const openModels = (mode: "include" | "exclude" = "include") => {
    setModelSelectionError(null); setSearch(""); setPickerMode(mode);
    const selectedKeys = new Set(selected.map(({ choice }) => choice.key));
    // Excluded mode edits the complement. With no rules (All Models) nothing is excluded yet.
    setPendingKeys(mode === "exclude" ? new Set(modelRuleCount ? choices.filter((choice) => !selectedKeys.has(choice.key)).map((choice) => choice.key) : []) : selectedKeys);
    setOpen(true);
  };
  const allModels = () => {
    try {
      const rules = rebuildApplicableModelRules(accessory, choices, new Set());
      const unmanagedModels = modelApplicabilityRules(rules);
      if (unmanagedModels.length) { setModelSelectionError(`${unmanagedModels.length} rule${unmanagedModels.length === 1 ? "" : "s"} target items this selector cannot manage (unsupported or unresolved targets), so All Models would not be accurate. Resolve them first.`); return; }
      onRouteChange((current) => ({ ...current, accessory: { ...current.accessory!, rules } }));
      setModelSelectionError(null);
    } catch (error) { setModelSelectionError(error instanceof Error ? error.message : "This selection cannot be saved safely."); }
  };
  const doneModels = () => {
    try {
      let keys = pendingKeys;
      if (pickerMode === "exclude") {
        if (pendingKeys.size >= choices.length && choices.length) throw new Error("Excluding every model would leave no applicable model. Keep at least one model, or remove the accessory.");
        keys = new Set(pendingKeys.size ? choices.filter((choice) => !pendingKeys.has(choice.key)).map((choice) => choice.key) : []);
      } else if (ordinary && pendingKeys.size === 0) throw new Error("No models selected. Choose at least one model, or use All Models.");
      const rules = rebuildApplicableModelRules(accessory, choices, keys);
      onRouteChange((current) => ({ ...current, accessory: { ...current.accessory!, rules } }));
      setModelSelectionError(null); setOpen(false);
    } catch (error) {
      setModelSelectionError(error instanceof Error ? error.message : "This selection cannot be saved safely.");
    }
  };
  useEffect(() => { if (!open && !specificFor) return; const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); setSpecificFor(null); } }; document.addEventListener("keydown", escape); return () => document.removeEventListener("keydown", escape); }, [open, specificFor]);
  const itemRows = routeItems(draft, route);
  const modelNote = optionApplicabilityText(draft, accessory, choices.length).modelNote;
  const modelPlan = accessory.rules.some((rule) => rule.target?.kind === "option_item") ? { ...plan, routes: plan.routes.map((entry) => entry.key === route.key ? { ...entry, accessory: { ...accessory, rules: accessory.rules.filter((rule) => rule.target?.kind !== "option_item") } } : entry) } : plan;
  const requiredCount = selected.filter(({ rule }) => rule.required).length; const issueCount = validateSmartSetupReviewRouting(draft, modelPlan).errors.filter((error) => error.includes(route.sourceName)).length; const summaryCodes = selected.slice(0, 3).map(({ choice }) => choice.code || choice.label).join(", ");
  const issueText = issueCount ? ` · [warning] ${issueCount} issue${issueCount === 1 ? "" : "s"}` : "";
  const summaryText = modelNote ?? (ordinary ? (modelRuleCount === 0 ? "Optional accessory — available for all models" : `Optional accessory — ${selected.length} of ${choices.length} models selected`) : `${selected.length} of ${choices.length} selected · ${requiredCount} required${summaryCodes ? ` · ${summaryCodes}` : ""}${selected.length > 3 ? ` +${selected.length - 3} more` : ""}`);
  const titleText = ordinary ? "Availability" : "Applicable Models";
  const segment = (active: boolean) => `px-2.5 py-1 ${active ? "bg-zinc-900 text-white" : "bg-white text-zinc-700 hover:bg-zinc-50"}`;
  return <div id={applicabilityElementId(route.key)} className="rounded-lg border border-zinc-200 bg-white p-3"><div className="flex flex-wrap items-center justify-between gap-2">{selected.length ? <button type="button" aria-expanded={!collapsed} onClick={() => setCollapsed((value) => !value)} className="min-w-0 flex-1 cursor-pointer rounded p-1 text-left hover:bg-zinc-50"><p className="text-xs font-semibold text-zinc-900">{titleText}</p><p className="text-[11px] text-zinc-600">{summaryText}{issueText}</p></button> : <div className="min-w-0 flex-1 p-1"><p className="text-xs font-semibold text-zinc-900">{titleText}</p><p className="text-[11px] text-zinc-600">{summaryText}{issueText}</p></div>}<span className="flex flex-wrap items-center gap-2">{ordinary ? <span role="group" aria-label="Availability" className="inline-flex overflow-hidden rounded-md border border-zinc-300 text-xs font-semibold"><button type="button" aria-pressed={modelRuleCount === 0} onClick={allModels} className={segment(modelRuleCount === 0)}>All Models</button><button type="button" aria-pressed={modelRuleCount > 0} onClick={() => openModels("include")} className={`border-l border-zinc-300 ${segment(modelRuleCount > 0)}`}>Selected Models</button><button type="button" aria-pressed={false} onClick={() => openModels("exclude")} className={`border-l border-zinc-300 ${segment(false)}`}>Excluded</button></span> : <button type="button" onClick={() => openModels("include")} className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs font-semibold text-zinc-800 hover:bg-zinc-50">{selected.length ? "Edit" : "Choose models"}</button>}{selected.length ? <button type="button" aria-expanded={!collapsed} onClick={() => setCollapsed((value) => !value)} className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs font-semibold text-zinc-800 hover:bg-zinc-50">{collapsed ? "Show" : "Hide"}</button> : null}</span></div>{modelSelectionError && !open ? <p role="alert" className="mt-2 rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800">{modelSelectionError}</p> : null}
    {selected.length && !collapsed ? <div className="mt-3 space-y-2 border-t border-emerald-100 pt-3">{selected.map(({ choice, rule }) => <div key={choice.key} className="grid gap-2 rounded border border-zinc-200 bg-white p-2 text-xs sm:grid-cols-4"><p className="font-medium text-zinc-800 sm:col-span-1">{choice.code ? <>{choice.code} — </> : null}{choice.label}<span className="mt-0.5 block text-[10px] text-zinc-500">{choice.groupName}</span></p><label className="flex items-center gap-1">Required<input type="checkbox" checked={rule.required} onChange={(event) => onRouteChange((current) => ({ ...current, accessory: { ...current.accessory!, rules: current.accessory!.rules.map((item) => ruleKey(item) === choice.key ? { ...item, required: event.target.checked } : item) } }))} /></label><label>Allowed Items<select value={rule.allowedItemIds ? "specific" : "all"} onChange={(event) => { if (event.target.value === "all") onRouteChange((current) => ({ ...current, accessory: { ...current.accessory!, rules: current.accessory!.rules.map((item) => ruleKey(item) === choice.key ? { ...item, allowedItemIds: undefined } : item) } })); else { setPendingItems(new Set(rule.allowedItemIds ?? [])); setSpecificFor(choice); } }} className="ml-1 h-7 rounded border border-zinc-300 bg-white px-1"><option value="all">All Items</option><option value="specific">Specific Items</option></select></label><label>Fixed Quantity<input type="number" min="1" step="1" value={rule.fixedQuantity ?? ""} onChange={(event) => onRouteChange((current) => ({ ...current, accessory: { ...current.accessory!, rules: current.accessory!.rules.map((item) => ruleKey(item) === choice.key ? { ...item, fixedQuantity: event.target.value === "" ? undefined : Number(event.target.value) } : item) } }))} className="ml-1 h-7 w-14 rounded border border-zinc-300 px-1" /></label>{choice.target.kind === "modular" ? <label className="flex items-center gap-1">Scale with module quantity<input type="checkbox" checked={rule.scaleWithTargetQuantity === true} onChange={(event) => onRouteChange((current) => ({ ...current, accessory: { ...current.accessory!, rules: current.accessory!.rules.map((item) => ruleKey(item) === choice.key ? { ...item, scaleWithTargetQuantity: event.target.checked || undefined } : item) } }))} /></label> : null}</div>)}</div> : null}
    {open ? <div role="dialog" aria-modal="true" aria-label="Choose applicable models" className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-950/40 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}><div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl bg-white p-4 shadow-xl"><div><h3 className="font-semibold">Applicable Models</h3><p className="mt-1 text-xs text-zinc-500">Choose Base / Model, Category / Matrix, or Modular rows for this configuration.</p>{modelSelectionError ? <p role="alert" className="mt-2 rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800">{modelSelectionError}</p> : null}{ordinary ? <p className="mt-2 text-xs font-medium text-zinc-700">{pickerMode === "exclude" ? "Tick the models this accessory is NOT available for." : "Tick the models this accessory is available for."}</p> : null}<div className="mt-3 flex flex-wrap items-center gap-2"><input type="search" aria-label="Search models" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search model code or name" className="h-8 min-w-48 flex-1 rounded-md border border-zinc-300 px-2 text-xs outline-none focus:border-zinc-500" /><button type="button" onClick={() => setPendingKeys((current) => { const next = new Set(current); visibleChoices.forEach((choice) => next.add(choice.key)); return next; })} className="h-8 rounded-md border border-zinc-300 bg-white px-2 text-xs font-semibold text-zinc-800">Select All</button><button type="button" onClick={() => setPendingKeys((current) => { const next = new Set(current); visibleChoices.forEach((choice) => next.delete(choice.key)); return next; })} className="h-8 rounded-md border border-zinc-300 bg-white px-2 text-xs font-semibold text-zinc-800">Clear</button><span className="text-xs font-semibold text-zinc-700" aria-live="polite">{pendingKeys.size} of {choices.length} {pickerMode === "exclude" ? "excluded" : "selected"}</span></div>{query ? <p className="mt-1 text-[11px] text-zinc-500">Select All and Clear apply to the {visibleChoices.length} shown model{visibleChoices.length === 1 ? "" : "s"}; hidden selections are kept.</p> : null}</div><div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto border-y border-zinc-100 py-2">{!visibleChoices.length ? <p className="p-2 text-xs text-zinc-500">No models match your search.</p> : null}{[...new Map(visibleChoices.map((choice) => [`${choice.kindLabel}\u0000${choice.groupName}`, [choice.kindLabel, choice.groupName]])).values()].map(([kindLabel, groupName]) => <div key={`${kindLabel}:${groupName}`}><p className="px-2 text-[10px] font-bold uppercase text-zinc-500">{kindLabel} — {groupName}</p>{visibleChoices.filter((choice) => choice.kindLabel === kindLabel && choice.groupName === groupName).map((choice) => <label key={choice.key} className="flex cursor-pointer items-start gap-2 rounded p-2 text-sm hover:bg-zinc-50"><input type="checkbox" checked={pendingKeys.has(choice.key)} onChange={(event) => setPendingKeys((current) => { const next = new Set(current); if (event.target.checked) next.add(choice.key); else next.delete(choice.key); return next; })} /><span>{choice.code ? <><strong>{choice.code}</strong>{choice.label !== choice.code ? ` — ${choice.label}` : ""}</> : choice.label}</span></label>)}</div>)}</div><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setOpen(false)} className="rounded border border-zinc-300 px-3 py-2 text-sm font-semibold">Cancel</button><button type="button" onClick={doneModels} className="rounded bg-emerald-900 px-3 py-2 text-sm font-semibold text-white">Save</button></div></div></div> : null}
    {specificFor ? <div role="dialog" aria-modal="true" aria-label={`Allowed items for ${specificFor.label}`} className="fixed inset-0 z-[75] flex items-center justify-center bg-zinc-950/40 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setSpecificFor(null); }}><div className="w-full max-w-md rounded-xl bg-white p-4 shadow-xl"><h3 className="font-semibold">Allowed items for {specificFor.code ? `${specificFor.code} — ${specificFor.label}` : specificFor.label}</h3><div className="mt-3 space-y-1 border-y border-zinc-100 py-2">{itemRows.map((item) => <label key={item.id} className="flex items-center gap-2 rounded p-2 text-sm hover:bg-zinc-50"><input type="checkbox" checked={pendingItems.has(item.id)} onChange={(event) => setPendingItems((current) => { const next = new Set(current); if (event.target.checked) next.add(item.id); else next.delete(item.id); return next; })} />{item.displayName ?? item.label ?? item.id}</label>)}</div><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setSpecificFor(null)} className="rounded border border-zinc-300 px-3 py-2 text-sm font-semibold">Cancel</button><button type="button" onClick={() => { onRouteChange((current) => ({ ...current, accessory: { ...current.accessory!, rules: current.accessory!.rules.map((rule) => ruleKey(rule) === specificFor.key ? { ...rule, allowedItemIds: [...pendingItems] } : rule) } })); setSpecificFor(null); }} className="rounded bg-emerald-900 px-3 py-2 text-sm font-semibold text-white">Done</button></div></div></div> : null}
  </div>;
}

function LocalRouteControls({ draft, route, plan, onChange, isAccessoriesFocus = false, extra, advancedContent, alwaysAdvancedSetup = false, panelSettings = false }: { draft: ProductTemplateDraft; route: SmartReviewRoute; routeIndex: number; plan: SmartSetupReviewRoutingPlan; onChange: (plan: SmartSetupReviewRoutingPlan) => void; /** Accessories focus only: collapses this block (plus `extra`) behind "Advanced Setup", starting collapsed. Never affects any other focus. */ isAccessoriesFocus?: boolean; /** Additional existing controls (for example SYSTEM / BASE + Manage row roles) that share this same Advanced Setup panel for the current route/group, rendered exactly as before when not collapsed. */ extra?: ReactNode; /** Option-group presentation content that shares the existing Advanced Setup disclosure. */ advancedContent?: ReactNode; /** Makes the existing disclosure available to option groups regardless of extraction focus. */ alwaysAdvancedSetup?: boolean; panelSettings?: boolean }) {
  const moveState = smartRouteMoveState(plan, route.key);
  const update = (patch: Partial<SmartReviewRoute>) => onChange({ routes: plan.routes.map((item) => item.key === route.key ? { ...item, ...patch, ...(patch.destination === "accessory" && !item.accessory ? { accessory: { role: "accessory", selection: "optional_multiple", rules: [] } } : {}) } : item) });
  const accessory = route.destination === "accessory" ? route.accessory ?? { role: "accessory" as const, selection: "optional_multiple" as const, rules: [] } : null;
  const [advancedSetupOpen, setAdvancedSetupOpen] = useState(false);
  useEffect(() => { if (panelSettings) return; const reveal = (event: Event) => { if ((event as CustomEvent<{ routeKey: string }>).detail?.routeKey !== route.key) return; setAdvancedSetupOpen(true); window.setTimeout(() => document.getElementById(applicabilityElementId(route.key))?.scrollIntoView({ behavior: "smooth", block: "center" }), 50); }; window.addEventListener("smart-setup-review-applicability", reveal); return () => window.removeEventListener("smart-setup-review-applicability", reveal); }, [route.key, panelSettings]);
  const controls = <div className="mb-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs"><div className="flex flex-wrap items-end gap-2"><div className="min-w-40 flex-1"><p className="font-semibold text-zinc-900">{route.sourceName}</p><p className="text-zinc-600">{route.destination === "skip" ? "Skipped" : `${destinationLabels[route.destination]} - ${route.rowCount} ${route.sourceKind === "option" ? "items" : "models"}`}</p></div><label className="min-w-36"><span className="mb-1 block font-medium text-zinc-600">Apply As</span><select value={route.destination} onChange={(event) => update({ destination: event.target.value as SmartReviewDestination })} className="h-8 w-full rounded border border-zinc-300 bg-white px-2">{SMART_REVIEW_DESTINATIONS.map((destination) => <option key={destination} value={destination} disabled={!route.supportedDestinations.includes(destination)}>{destinationLabels[destination]}</option>)}</select></label>{route.destination !== "skip" ? <label className="min-w-40 flex-1"><span className="mb-1 block font-medium text-zinc-600">Destination Group</span><input value={route.groupName} onChange={(event) => update({ groupName: event.target.value })} className="h-8 w-full rounded border border-zinc-300 bg-white px-2" /></label> : null}{accessory ? <><label className="min-w-36"><span className="mb-1 block font-medium text-zinc-600">Configuration Type</span><select value={accessory.role} onChange={(event) => update({ accessory: { ...accessory, role: event.target.value as SmartReviewAccessoryConfiguration["role"] } })} className="h-8 w-full rounded border border-zinc-300 bg-white px-2">{Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="min-w-36"><span className="mb-1 block font-medium text-zinc-600">Selection Rule</span><select value={accessory.selection} onChange={(event) => update({ accessory: { ...accessory, selection: event.target.value as SmartReviewAccessoryConfiguration["selection"] } })} className="h-8 w-full rounded border border-zinc-300 bg-white px-2">{Object.entries(selectionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></> : null}<button type="button" onClick={() => update({ destination: route.destination === "skip" ? route.recommendedDestination : "skip" })} className="h-8 rounded border border-zinc-300 bg-white px-2 font-semibold text-zinc-700">{route.destination === "skip" ? "Restore" : "Skip"}</button><button type="button" disabled={!moveState.canMoveUp} onClick={() => onChange(reorderSmartSetupReviewRoutesWithinKind(plan, route.key, "up"))} className="h-8 rounded border border-zinc-300 bg-white px-2 font-semibold disabled:opacity-40" aria-label={`Move ${route.sourceName} up`}>^</button><button type="button" disabled={!moveState.canMoveDown} onClick={() => onChange(reorderSmartSetupReviewRoutesWithinKind(plan, route.key, "down"))} className="h-8 rounded border border-zinc-300 bg-white px-2 font-semibold disabled:opacity-40" aria-label={`Move ${route.sourceName} down`}>v</button></div>{accessory && !panelSettings ? <div className="mt-3"><ApplicableModelsAuthoring draft={draft} plan={plan} route={route} onRouteChange={(transform) => onChange({ routes: plan.routes.map((item) => item.key === route.key ? transform(item) : item) })} /></div> : null}{accessory ? <ConnectedOptionQuantityNotice accessory={accessory} onUseAtLeastOne={() => update({ accessory: { ...accessory, selection: "required_at_least_one" } })} /> : null}{extra}</div>;
  if (panelSettings || (!isAccessoriesFocus && !alwaysAdvancedSetup)) return controls;
  return <div className="mb-3"><button type="button" aria-expanded={advancedSetupOpen} onClick={() => setAdvancedSetupOpen((value) => !value)} className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs font-semibold text-zinc-700">{advancedSetupOpen ? "Hide Advanced Setup" : "Advanced Setup"}</button>{advancedSetupOpen ? <div className="mt-2">{controls}{advancedContent}</div> : null}</div>;
}

/** Dispatches the same event the top-level "+ Add More JSON" trigger uses, with an explicit target so AdditionalJsonDialog opens in constrained targeted-merge mode for exactly one existing route (and, for a Base/Model visual subgroup, one subgroup within it). */
function applicabilityElementId(routeKey: string) { return `applicability-${routeKey}`; }

/** Concise availability summary from the route's existing accessory rules; never derived from anything but the route and the counted model choices. */
function accessoryAvailabilitySummary(draft: ProductTemplateDraft, route: SmartReviewRoute, totalModels: number, needsReview: number) {
  const accessory = route.destination === "accessory" ? route.accessory : undefined;
  if (!accessory) return null;
  const label = accessory.role === "accessory" ? "Optional accessory" : roleLabels[accessory.role];
  const availability = optionApplicabilityText(draft, accessory, totalModels).availability;
  return `${needsReview ? `${needsReview} accessor${needsReview === 1 ? "y needs" : "ies need"} review · ` : ""}${label} — ${availability}`;
}

function openGroupImportMoreJson(targetRouteKey: string, targetSubgroupId?: string) {
  window.dispatchEvent(new CustomEvent("smart-product-add-more-json", { detail: { targetRouteKey, targetSubgroupId } }));
}

function ReviewDestinationSection({ children, expanded, onExpandedChange, route, summary, warningCount, onImportMore, availabilitySummary, optionPanel }:  { children: ReactNode; expanded: boolean; onExpandedChange: (expanded: boolean) => void; route?: SmartReviewRoute; summary?: string; warningCount: number; onImportMore?: () => void; availabilitySummary?: string | null; optionPanel?: { destination: string; notice?: ReactNode; tabs: Record<OptionPanelTab, ReactNode> } }) {
  const [panelTab, setPanelTab] = useState<OptionPanelTab | null>(null);
  useEffect(() => {
    if (!optionPanel || !route) return;
    const reveal = (event: Event) => { if ((event as CustomEvent<{ routeKey: string }>).detail?.routeKey === route.key) setPanelTab("applies"); };
    window.addEventListener("smart-setup-review-applicability", reveal);
    return () => window.removeEventListener("smart-setup-review-applicability", reveal);
  }, [optionPanel, route]);
  if (!route) return <>{children}</>;
  const itemLabel = route.sourceKind === "option" ? "items" : "models";
  const status = route.destination === "skip" ? "Skipped" : warningCount ? `${warningCount} warning${warningCount === 1 ? "" : "s"}` : "Ready";
  const role = route.destination === "accessory" && route.accessory ? roleLabels[route.accessory.role] : null;
  const applicableCount = route.accessory?.rules.length ?? 0;
  return <section className="rounded-lg border border-zinc-200 bg-white p-3 shadow-sm"><div className="flex flex-wrap items-start justify-between gap-3"><button type="button" aria-expanded={optionPanel ? panelTab !== null : expanded} onClick={() => optionPanel ? setPanelTab("items") : onExpandedChange(!expanded)} className="min-w-0 flex-1 cursor-pointer rounded p-1 text-left hover:bg-zinc-50"><h4 className="text-sm font-semibold text-zinc-900">{route.sourceName}</h4><p className={`mt-1 text-xs ${warningCount ? "font-semibold text-amber-800" : "text-zinc-500"}`}>{availabilitySummary ? <>{availabilitySummary}{" · "}{status}</> : summary ? `${summary} · ${status}${warningCount ? ` - [warning] ${warningCount}` : ""}` : <>{destinationLabels[route.destination]} - {role ? `${role} - ` : ""}{route.rowCount} {itemLabel}{role ? ` - ${applicableCount} applicable model${applicableCount === 1 ? "" : "s"}` : ""} - {status}{warningCount ? ` - [warning] ${warningCount}` : ""}</>}</p></button><div className="flex flex-wrap items-center gap-2">{availabilitySummary ? <button type="button" onClick={() => { if (optionPanel) { setPanelTab("applies"); return; } onExpandedChange(true); window.setTimeout(() => window.dispatchEvent(new CustomEvent("smart-setup-review-applicability", { detail: { routeKey: route.key } })), 0); }} className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs font-semibold text-zinc-800 hover:bg-zinc-50">Review applicability</button> : null}{optionPanel ? <button type="button" onClick={() => setPanelTab("settings")} className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-semibold">Advanced Setup</button> : null}{onImportMore ? <button type="button" onClick={onImportMore} className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs font-semibold text-zinc-800 hover:bg-zinc-50">+ Import More JSON</button> : null}<button type="button" aria-expanded={optionPanel ? panelTab !== null : expanded} onClick={() => optionPanel ? setPanelTab("items") : onExpandedChange(!expanded)} className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs font-semibold text-zinc-700 hover:bg-zinc-50">{!optionPanel && expanded ? "Hide" : "Show"}</button></div></div>{optionPanel?.notice}{optionPanel ? <OptionGroupPanel title={route.sourceName} summary={availabilitySummary ? `${availabilitySummary} - ${status}` : `${route.rowCount} items - ${status}`} tab={panelTab} onTabChange={setPanelTab} onClose={() => setPanelTab(null)} tabs={optionPanel.tabs} /> : expanded ? <div className="mt-3">{children}</div> : null}</section>;
}

function SmartSubgroupEditor({ draft, images, onChange, onImageChange, route, subgroups }: { draft: ProductTemplateDraft; images: ReviewImages; onChange: (subgroups: SmartReviewedPricingSubgroups[string]) => void; onImageChange: ReviewImageChange; route: SmartReviewRoute; subgroups: SmartReviewedPricingSubgroups[string] }) {
  // System / Base rows are never Main Product subgroup members.
  const rows = routeItems(draft, route).filter((row) => (row as { role?: string }).role !== "system_base"); const [collapsed, setCollapsed] = useState<Record<string, boolean>>({}); const [assigningId, setAssigningId] = useState<string | null>(null); const [pendingRowIds, setPendingRowIds] = useState<Set<string>>(new Set());
  const assigned = new Map(subgroups.flatMap((subgroup) => subgroup.row_ids.map((rowId) => [rowId, subgroup.id] as const)));
  const assigning = subgroups.find((subgroup) => subgroup.id === assigningId) ?? null;
  // Native System groups present compact, collapsed-by-default "Main Product families"; other routes keep the original layout.
  // The whole native "Main Product Families" section is collapsed by default (heading + counts only); family data is untouched.
  const [familiesOpen, setFamiliesOpen] = useState(false);
  const native = route.sourceKind === "base_model_group"; const itemLabel = route.sourceKind === "matrix" || native ? "models" : "items"; const isCollapsed = (id: string) => collapsed[id] ?? native;
  const openAssignment = (subgroup: SmartReviewedPricingSubgroups[string][number]) => { setAssigningId(subgroup.id); setPendingRowIds(new Set(rows.filter((row) => assigned.get(row.id) === subgroup.id).map((row) => row.id))); };
  const closeAssignment = () => { setAssigningId(null); setPendingRowIds(new Set()); };
  useEffect(() => { if (!assigning) return; const escape = (event: KeyboardEvent) => { if (event.key === "Escape") closeAssignment(); }; document.addEventListener("keydown", escape); return () => document.removeEventListener("keydown", escape); }, [assigning]);
  return <div className="mt-3 rounded-md border border-emerald-100 bg-white p-3"><div className="flex items-center justify-between gap-2"><div><p className="text-xs font-semibold text-emerald-950">{native ? "MAIN PRODUCT FAMILIES" : "Visual subgroups"}</p><p className="text-[10px] text-emerald-800">{native ? (familiesOpen ? "Groups are for selection/display only. Model rows remain pricing-authoritative." : nativeFamiliesSummaryLabel(nativeSystemGroupSummary(rows, subgroups))) : "Optional. Rows remain pricing-authoritative."}</p></div><button type="button" onClick={() => { const id = crypto.randomUUID(); onChange([...subgroups, { id, subgroup_name: "New Subgroup", sort_order: subgroups.length, is_active: true, row_ids: [] }]); }} hidden={native && !familiesOpen} className="rounded-md border border-emerald-200 bg-white px-2 py-1 text-xs font-semibold text-emerald-900">{native ? "+ Add family" : "+ Add Subgroup"}</button>{native ? <button type="button" aria-expanded={familiesOpen} onClick={() => setFamiliesOpen((current) => !current)} className="rounded-md border border-emerald-200 bg-white px-2 py-1 text-xs font-semibold text-emerald-900">{familiesOpen ? "Hide" : "Show"}</button> : null}</div>
    <div className={`mt-3 space-y-2${native && !familiesOpen ? " hidden" : ""}`}>{subgroups.map((subgroup) => { const subgroupRows = rows.filter((row) => assigned.get(row.id) === subgroup.id);
      if (native) { const open = !isCollapsed(subgroup.id); const toggle = () => setCollapsed((current) => ({ ...current, [subgroup.id]: open })); return <div key={subgroup.id} className="rounded-md border border-zinc-200 bg-white p-2"><div className="flex items-center justify-between gap-2"><button type="button" aria-expanded={open} onClick={toggle} className="min-w-0 flex-1 text-left"><span className="text-xs font-semibold text-zinc-900">{subgroup.subgroup_name}</span><span className="ml-2 text-[10px] text-zinc-500">{subgroupRows.length} models</span></button><button type="button" aria-expanded={open} onClick={toggle} className="text-xs font-semibold text-emerald-900">{open ? "Hide" : "Show"}</button></div>{open ? <div className="mt-2 space-y-2 border-t border-zinc-100 pt-2"><div className="flex flex-wrap items-start gap-2"><StagedPricingRowReferenceImage sourceKey={`subgroup:${route.key}`} rowId={subgroup.id} image={images[reviewedSubgroupImageKey(route.key, subgroup.id)] ?? null} onChange={(image) => onImageChange(`subgroup:${route.key}`, subgroup.id, image)} /><div className="min-w-48 flex-1"><input aria-label="Family name" value={subgroup.subgroup_name} onChange={(event) => onChange(subgroups.map((entry) => entry.id === subgroup.id ? { ...entry, subgroup_name: event.target.value } : entry))} className={inputClass} /></div><button type="button" onClick={() => openAssignment(subgroup)} className="rounded border border-emerald-200 px-2 py-1 text-xs font-semibold text-emerald-900">Edit models</button><button type="button" onClick={() => onChange(subgroups.filter((entry) => entry.id !== subgroup.id))} className="text-xs font-semibold text-red-700">Remove</button></div><div className="space-y-1">{subgroupRows.map((row) => <p key={row.id} className="text-xs text-zinc-700">{smartSubgroupRowLabel(row)}</p>)}{!subgroupRows.length ? <p className="text-xs text-zinc-400">No models assigned.</p> : null}</div></div> : null}</div>; }
      return <div key={subgroup.id} className="rounded-md border border-zinc-200 bg-white p-2"><div className="flex flex-wrap items-start gap-2"><button type="button" onClick={() => setCollapsed((current) => ({ ...current, [subgroup.id]: !current[subgroup.id] }))} className="h-7 w-7 rounded border border-zinc-200 text-xs">{collapsed[subgroup.id] ? ">" : "v"}</button><StagedPricingRowReferenceImage sourceKey={`subgroup:${route.key}`} rowId={subgroup.id} image={images[reviewedSubgroupImageKey(route.key, subgroup.id)] ?? null} onChange={(image) => onImageChange(`subgroup:${route.key}`, subgroup.id, image)} /><div className="min-w-48 flex-1"><input value={subgroup.subgroup_name} onChange={(event) => onChange(subgroups.map((entry) => entry.id === subgroup.id ? { ...entry, subgroup_name: event.target.value } : entry))} className={inputClass} /><p className="mt-1 text-[10px] text-zinc-500">{subgroupRows.length} {itemLabel}</p></div><button type="button" onClick={() => openAssignment(subgroup)} className="rounded border border-emerald-200 px-2 py-1 text-xs font-semibold text-emerald-900">Assign {itemLabel}</button><button type="button" onClick={() => onChange(subgroups.filter((entry) => entry.id !== subgroup.id))} className="text-xs font-semibold text-red-700">Remove</button></div>{!collapsed[subgroup.id] ? <div className="mt-2 space-y-1 border-t border-zinc-100 pt-2">{subgroupRows.map((row) => <p key={row.id} className="text-xs text-zinc-700">{smartSubgroupRowLabel(row)}</p>)}{!subgroupRows.length ? <p className="text-xs text-zinc-400">No {itemLabel} assigned.</p> : null}</div> : null}</div>; })}</div>
    {rows.filter((row) => !assigned.has(row.id)).length ? <p className={`mt-3 border-t border-emerald-100 pt-3 text-xs text-emerald-900${native && !familiesOpen ? " hidden" : ""}`}>{native ? "Other models" : "Ungrouped"}: {rows.filter((row) => !assigned.has(row.id)).length} {itemLabel}</p> : null}
    {assigning ? <div role="dialog" aria-modal="true" aria-label={`Assign ${itemLabel} to ${assigning.subgroup_name}`} className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-950/40 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) closeAssignment(); }}><div className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-xl bg-white p-4 shadow-xl"><div><h3 className="font-semibold">{native ? `Edit models: ${assigning.subgroup_name}` : `Assign ${itemLabel} to ${assigning.subgroup_name}`}</h3><p className="mt-1 text-xs text-zinc-500">{native ? "Choose which model rows belong to this Main Product family. Selecting a model already in another family moves it here." : `Selecting an ${route.sourceKind === "matrix" ? "model" : "item"} already in another subgroup moves it here.`}</p></div><div className="mt-3 flex gap-2"><button type="button" onClick={() => setPendingRowIds(new Set(rows.map((row) => row.id)))} className="text-xs font-semibold text-emerald-900">Select all</button><button type="button" onClick={() => setPendingRowIds(new Set())} className="text-xs font-semibold text-zinc-700">Clear</button></div><div className="mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto border-y border-zinc-100 py-2">{rows.map((row) => { const currentSubgroup = subgroups.find((subgroup) => subgroup.id === assigned.get(row.id)); return <label key={row.id} className="flex cursor-pointer items-start gap-2 rounded p-2 text-sm hover:bg-zinc-50"><input type="checkbox" checked={pendingRowIds.has(row.id)} onChange={(event) => setPendingRowIds((current) => { const next = new Set(current); if (event.target.checked) next.add(row.id); else next.delete(row.id); return next; })} /><span><span className="font-medium">{smartSubgroupRowLabel(row)}</span>{currentSubgroup && currentSubgroup.id !== assigning.id ? <span className="ml-1 text-xs text-zinc-500">Currently in {currentSubgroup.subgroup_name}</span> : null}</span></label>; })}</div><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={closeAssignment} className="rounded border border-zinc-300 px-3 py-2 text-sm font-semibold">Cancel</button><button type="button" onClick={() => { onChange(assignVisualSubgroupRows<{ id: string }, SmartReviewedPricingSubgroups[string][number]>(rows, subgroups, assigning.id, pendingRowIds)); closeAssignment(); }} className="rounded bg-emerald-900 px-3 py-2 text-sm font-semibold text-white">Done</button></div></div></div> : null}
  </div>;
}

/** Compact per-row Role control for a native Base/Model System group. Changing role changes ONLY role. */
function BaseModelRoleControls({ onChange, rows }: { onChange: (rowId: string, role: ProductTemplateDraftBaseModelRole | null) => void; rows: ProductTemplateDraftBaseModelRow[] }) {
  const { systemRows } = splitNativeGroupRows(rows);
  return <div className="mt-3 rounded-md border border-emerald-100 bg-white p-3">
    <p className="text-xs font-semibold text-emerald-950">SYSTEM / BASE</p>
    <p className="text-[10px] text-emerald-800">{systemRows.length} row{systemRows.length === 1 ? "" : "s"} · separately priced first-stage selection, never part of Main Product families</p>
    <div className="mt-2 space-y-1">{systemRows.map((row) => <div key={row.id} className="rounded bg-white p-2 text-xs"><p className="font-medium text-zinc-900">{smartSubgroupRowLabel(row)}</p><p className="text-[11px] text-zinc-600">{[row.supplierCodes[0], row.price !== null && row.price !== undefined ? `${row.currency ?? ""} ${row.price}`.trim() : null].filter(Boolean).join(" · ")}</p></div>)}{!systemRows.length ? <p className="text-[11px] text-zinc-500">No System / Base row identified. Use Manage row roles if one of the rows below is the System / Base.</p> : null}</div>
    <details className="mt-2"><summary className="cursor-pointer text-[11px] font-semibold text-emerald-900">Manage row roles</summary>
      <div className="mt-2 max-h-60 space-y-1 overflow-y-auto">{rows.map((row) => <label key={row.id} className="flex items-center justify-between gap-2 rounded bg-white p-2 text-xs"><span className="min-w-0 flex-1 truncate">{smartSubgroupRowLabel(row)}</span><select aria-label={`Role for ${smartSubgroupRowLabel(row)}`} value={row.role ?? ""} onChange={(event) => onChange(row.id, event.target.value === "system_base" ? "system_base" : null)} className="h-7 rounded border border-zinc-300 bg-white px-1"><option value="">Main Product</option><option value="system_base">System / Base</option></select></label>)}</div>
    </details>
  </div>;
}

/** Read-only "Relationship / Details" for option_item applicability rules (target editing stays out of scope). */
function OptionRelationshipDetails({ rows }: { rows: ReturnType<typeof describeOptionItemRelationships> }) {
  if (!rows.length) return null;
  return <div className="rounded-md border border-sky-100 bg-sky-50/50 p-2 text-xs"><p className="font-semibold text-sky-950">Relationship / Details</p>{rows.map((row, index) => <dl key={index} className={`mt-1 grid grid-cols-[auto_1fr] gap-x-2 ${row.resolved ? "text-zinc-700" : "text-red-700"}`}><dt className="text-zinc-500">Triggered by</dt><dd className="font-medium">{row.triggeredBy}</dd><dt className="text-zinc-500">Required</dt><dd>{row.required ? "Yes" : "No"}</dd><dt className="text-zinc-500">Fixed quantity</dt><dd>{row.fixedQuantity ?? "-"}{row.scaled ? " (scales with target quantity)" : ""}</dd><dt className="text-zinc-500">Target kind</dt><dd>{row.targetKind}</dd></dl>)}</div>;
}

function SmartRoutingReview({ draft, images, onChange, onImageChange, onSubgroupsChange, plan, subgroups }: { draft: ProductTemplateDraft; images: ReviewImages; onChange: (plan: SmartSetupReviewRoutingPlan) => void; onImageChange: ReviewImageChange; onSubgroupsChange: (subgroups: SmartReviewedPricingSubgroups) => void; plan: SmartSetupReviewRoutingPlan; subgroups: SmartReviewedPricingSubgroups }) {
  const validation = validateSmartSetupReviewRouting(draft, plan);
  const updateRoute = (key: string, update: (route: SmartReviewRoute) => SmartReviewRoute) => onChange({ routes: plan.routes.map((route) => route.key === key ? update(route) : route) });
  const moveRoute = (key: string, direction: "up" | "down") => onChange(reorderSmartSetupReviewRoutes(plan, key, direction));
  const summary = smartSetupRoutingSummary(plan).filter((item) => item.count > 0).map((item) => `${item.count} ${destinationLabels[item.destination]}`).join("  -  ");
  return <section className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm"><details className="group"><summary className="flex cursor-pointer list-none items-center justify-between gap-3"><div><h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-900"><span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-zinc-50 text-sm text-zinc-600">▤</span>Review destinations</h3><p className="mt-1 text-xs text-zinc-600">{summary}  -  {validation.valid ? "Ready" : `${validation.errors.length} issues`}</p></div><span className="text-xs font-semibold text-zinc-600 group-open:hidden">Show</span><span className="hidden text-xs font-semibold text-zinc-600 group-open:inline">Hide</span></summary><div className="mt-3"><p className="text-xs text-zinc-600">Recommendations are suggestions. Apply uses your selections below.</p>
    <div className="mt-4 grid gap-3 xl:grid-cols-2">{orderSmartOptionRoutes(plan.routes, draft).map((route, orderedIndex, orderedRoutes) => {
      const routeIndex = plan.routes.findIndex((item) => item.key === route.key);
      const sectionType = route.sourceKind === "option" ? optionGroupRelationshipType(draft.optionGroups.find((group) => group.id === route.sourceId), route) : null;
      const previousOption = orderedRoutes.slice(0, orderedIndex).reverse().find((item) => item.sourceKind === "option");
      const startsSection = sectionType !== null && (!previousOption || optionGroupRelationshipType(draft.optionGroups.find((group) => group.id === previousOption.sourceId), previousOption) !== sectionType);
      const items = routeItems(draft, route);
      const accessory = route.accessory;
      const conditional = accessory && accessory.role !== "accessory";
      const subgroupCount = (subgroups[route.key] ?? []).length;
      const issueCount = validation.errors.filter((error) => error.includes(route.sourceName)).length;
      return <Fragment key={route.key}>{startsSection && sectionType ? <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-600 xl:col-span-2">{SMART_OPTION_SECTION_LABELS[sectionType]}</p> : null}<article id={smartRouteElementId(route.key)} className="rounded-lg border border-zinc-200 bg-white p-4 transition-shadow"><details className="group"><summary className="flex cursor-pointer list-none flex-wrap items-start justify-between gap-2"><div><p className="font-semibold text-zinc-900">{route.sourceName}</p><p className={`text-xs ${issueCount ? "font-semibold text-red-700" : "text-zinc-500"}`}>{destinationLabels[route.destination]}{route.sourceKind === "option" && route.destination === "accessory" ? `  ·  ${SMART_OPTION_RELATIONSHIP_LABELS[optionGroupRelationshipType(draft.optionGroups.find((group) => group.id === route.sourceId), route)]}` : ""}  -  {route.rowCount} {route.sourceKind === "option" ? "items" : "models"}{subgroupCount ? `  -  ${subgroupCount} subgroup${subgroupCount === 1 ? "" : "s"}` : ""}{accessory && accessory.role !== "accessory" ? `  -  ${accessory.rules.length} applicable models` : ""}  -  {issueCount ? `${issueCount} issue${issueCount === 1 ? "" : "s"}` : accessory && accessory.role !== "accessory" ? roleLabels[accessory.role] : "Ready"}</p></div><span className="flex items-center gap-1"><button type="button" disabled={routeIndex === 0} onClick={(event) => { event.preventDefault(); event.stopPropagation(); moveRoute(route.key, "up"); }} className="rounded border border-zinc-200 px-1.5 py-0.5 text-xs disabled:opacity-40" aria-label={`Move ${route.sourceName} up`}>^</button><button type="button" disabled={routeIndex === plan.routes.length - 1} onClick={(event) => { event.preventDefault(); event.stopPropagation(); moveRoute(route.key, "down"); }} className="rounded border border-zinc-200 px-1.5 py-0.5 text-xs disabled:opacity-40" aria-label={`Move ${route.sourceName} down`}>v</button><span className="text-xs font-semibold text-emerald-900 group-open:hidden">Show</span><span className="hidden text-xs font-semibold text-emerald-900 group-open:inline">Hide</span></span></summary>
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold text-zinc-900">{route.sourceName}</p><p className="text-xs text-zinc-500">{route.sourceKind.replace("_", " / ")}  -  {route.rowCount} rows/items{route.columnCount !== null ? `  -  ${route.columnCount} price columns` : ""}</p></div><p className="text-xs font-medium text-emerald-800">Recommended: {destinationLabels[route.recommendedDestination]}</p></div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2"><label><span className="mb-1 block text-xs font-medium text-zinc-600">Apply As</span><select className={inputClass} value={route.destination} onChange={(event) => updateRoute(route.key, (current) => smartRouteWithDestination(draft, current, event.target.value as SmartReviewDestination))}>{SMART_REVIEW_DESTINATIONS.map((destination) => <option key={destination} value={destination} disabled={smartRouteDestinationBlockReason(draft, route, destination) !== null}>{destinationLabels[destination]}</option>)}</select>{(() => { const conversion = smartRouteConversionDestination(route); const reason = conversion && !route.supportedDestinations.includes(conversion) ? smartRouteDestinationBlockReason(draft, route, conversion) : null; return reason ? <span className="mt-1 block text-[11px] text-amber-800">{destinationLabels[conversion!]} unavailable: {reason}</span> : null; })()}</label><TextField label="Destination group name" value={route.groupName} onChange={(groupName) => updateRoute(route.key, (current) => ({ ...current, groupName }))} /></div>
        {route.destination !== "skip" && items.length ? <SmartSubgroupEditor draft={draft} images={images} onImageChange={onImageChange} route={route} subgroups={subgroups[route.key] ?? []} onChange={(next) => onSubgroupsChange({ ...subgroups, [route.key]: next })} /> : null}
        {route.destination === "accessory" && accessory ? <div className="mt-3 space-y-3 border-t border-zinc-100 pt-3"><div className="grid gap-3 sm:grid-cols-2"><label><span className="mb-1 block text-xs font-medium text-zinc-600">Configuration Type</span><select className={inputClass} value={accessory.role} onChange={(event) => updateRoute(route.key, (current) => ({ ...current, accessory: { ...current.accessory!, role: event.target.value as SmartReviewAccessoryConfiguration["role"] } }))}>{Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label><span className="mb-1 block text-xs font-medium text-zinc-600">Selection Rule</span><select className={inputClass} value={accessory.selection} onChange={(event) => updateRoute(route.key, (current) => ({ ...current, accessory: { ...current.accessory!, selection: event.target.value as SmartReviewAccessoryConfiguration["selection"] } }))}>{Object.entries(selectionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
          <OptionRelationshipDetails rows={describeOptionItemRelationships(draft, accessory.rules)} />
          {conditional ? <ApplicableModelsAuthoring draft={draft} plan={plan} route={route} onRouteChange={(transform) => updateRoute(route.key, transform)} /> : null}
        </div> : null}
      </details></article></Fragment>;
    })}</div></div>
  </details></section>;
}

type SmartSetupSourcePdfMeta = { sourcePdfStoragePath?: string; sourcePdfFileName?: string };
type SmartSetupWorkspace = ManufacturerUpdateWorkspace & SmartSetupSourcePdfMeta;
type SmartProductReviewProps = { imageHints?: SourceImageHint[]; editMode?: boolean; onCropAvailabilityChange?: (available: boolean) => void; /** See SmartProductJsonImport's `focus` prop; threaded through unchanged for the accessories-focused Advanced Setup presentation. */ focus?: ExtractionPromptFocus | null; draft: ProductTemplateDraft; originalImportedJsonSources: OriginalImportedJsonSource[]; images: ReviewImages; onChange: (draft: ProductTemplateDraft) => void; onImageChange: ReviewImageChange; validationWarnings: string[]; plan?: SmartSetupReviewRoutingPlan; onPlanChange?: (plan: SmartSetupReviewRoutingPlan) => void; subgroups?: SmartReviewedPricingSubgroups; onSubgroupsChange?: (subgroups: SmartReviewedPricingSubgroups) => void; onSourcePdfChange?: (meta?: SmartSetupSourcePdfMeta) => void };

function SmartProductReview(props: SmartProductReviewProps) {
  const [partialExtraction, setPartialExtraction] = useState(() => partialExtractionStatus(props.draft.extractionWarnings));
  // The uploaded Source QA PDF's own page set is independent ground truth for which pages were
  // actually supplied; it is only known once a PDF has been uploaded in this review session.
  const [suppliedPageNumbers, setSuppliedPageNumbers] = useState<number[] | null>(null);
  useEffect(() => { const update = (event: Event) => setPartialExtraction((event as CustomEvent<PartialExtractionStatus | null>).detail); window.addEventListener("smart-product-partial-extraction", update); return () => window.removeEventListener("smart-product-partial-extraction", update); }, []);
  return <div className="space-y-4"><div className="grid gap-3 lg:grid-cols-2">{props.editMode ? null : <ExtractionCoverageCard draft={props.draft} sourceBatchCount={Math.max(props.originalImportedJsonSources.length, 1)} partialExtraction={partialExtraction} suppliedPageNumbers={suppliedPageNumbers} onAddMore={() => window.dispatchEvent(new Event("smart-product-add-more-json"))} />}<SourceQaPanel imageHints={props.imageHints} draft={props.draft} editMode={props.editMode} onCropAvailabilityChange={props.onCropAvailabilityChange} originalImportedJsonSources={props.originalImportedJsonSources} subgroups={props.subgroups} images={props.images} onSourcePdfChange={props.onSourcePdfChange} onSuppliedPagesChange={setSuppliedPageNumbers} onImageChange={(sourceKey, rowId, image) => props.onImageChange(sourceKey, rowId, image)} /></div><SmartProductReviewBody {...props} partialExtraction={partialExtraction} onAddMore={() => window.dispatchEvent(new Event("smart-product-add-more-json"))} /></div>;
}

function ExtractionCoverageCard({ draft, sourceBatchCount, partialExtraction, suppliedPageNumbers, onAddMore }: { draft: ProductTemplateDraft; sourceBatchCount: number; partialExtraction: PartialExtractionStatus | null; suppliedPageNumbers: number[] | null; onAddMore: () => void }) {
  const coverage = smartProductExtractionCoverage(draft, sourceBatchCount, suppliedPageNumbers);
  const warningPendingPages = partialExtraction?.remainingPages?.replace(/^Printed pages?\s+/i, "") ?? null;
  const pendingPages = [warningPendingPages, coverage.missingSuppliedPages].filter((value): value is string => Boolean(value)).join(", ") || null;
  const partial = pendingPages !== null;
  return <section className={`rounded-lg border p-3 text-sm shadow-sm ${partial ? "border-amber-200 bg-amber-50 text-amber-950" : "border-zinc-200 bg-white text-zinc-900"}`}><p className="flex items-center gap-2 font-semibold"><span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-sm text-zinc-600">▁▃▅</span>EXTRACTION COVERAGE<span className={`ml-auto text-xs font-semibold ${partial ? "text-amber-800" : "text-emerald-700"}`}>{partial ? "⚠ Partial" : "✓ Complete"}</span></p><div className="mt-2 grid gap-1 text-xs sm:grid-cols-2"><p><b>Extracted:</b> {coverage.extractedPages || "Unavailable"}</p><p><b>Pending:</b> {pendingPages ?? "None"}</p><p><b>Status:</b> {partial ? "PARTIAL" : "COMPLETE"}</p><p><b>Source batches:</b> {sourceBatchCount}</p></div>{partial ? <button type="button" onClick={onAddMore} className="mt-3 rounded-md bg-amber-900 px-3 py-2 text-xs font-semibold text-white">Add More JSON</button> : null}</section>;
}

function SmartProductReviewBody({ draft, focus, editMode, originalImportedJsonSources, images, onChange, onImageChange, validationWarnings, partialExtraction, onAddMore, plan, onPlanChange, subgroups, onSubgroupsChange }: SmartProductReviewProps & { partialExtraction: PartialExtractionStatus | null; onAddMore: () => void }) {
  // Advanced routing/System controls (Apply As, Destination Group, Skip, ordering, SYSTEM / BASE,
  // Manage row roles) collapse behind "Advanced Setup" only for the Accessories / Electrification
  // focus, using the caller-supplied focus metadata only — never inferred from product/template/
  // supplier names or row content. All other focuses (including missing/null) keep current behavior.
  const isAccessoriesFocus = focus === "accessories";
  const [openValidationLocationKey, setOpenValidationLocationKey] = useState<string | null>(null);
  const [collapsedDestinations, setCollapsedDestinations] = useState<Record<string, boolean>>({});
  // Base/Model group-management controls (rename/Assign/Remove) are hidden by default so normal
  // pricing review is not preceded by a large administrative block; "Manage groups" reveals them.
  const [baseModelManageGroupsOpen, setBaseModelManageGroupsOpen] = useState(false);
  const warningSummary = smartProductWarningSummary(draft, validationWarnings);
  const detectedSections = getSmartProductReviewSections(draft);
  const commercialFindings = validateCommercialDraft(draft);
  const commercialWarnings = commercialFindings.filter((finding) => finding.severity === "warning").length;
  const commercialInfos = commercialFindings.length - commercialWarnings;
  const commercialFindingsByLocation = commercialValidationFindingsLookup(commercialFindings);
  const groupedCommercialFindings = commercialFindings.reduce<Record<string, CommercialValidationFinding[]>>((groups, finding) => { const group = commercialValidationGroup(finding); (groups[group] ??= []).push(finding); return groups; }, {});
  const destinationWarningCount = (route: SmartReviewRoute) => commercialFindings.filter((finding) => finding.location.groupId === route.sourceId).length;
  const destinationExpanded = (route: SmartReviewRoute) => reviewDestinationExpanded(route.destination, collapsedDestinations, route.key);
  const workstationRoute = plan?.routes.find((route) => route.key === "workstation:rows");
  const baseModelRoute = plan?.routes.find((route) => route.key === "base_model:rows");
  const ungroupedBaseModelRows = draftUngroupedBaseModelRows(draft.pricing);
  const accessoryReviewCount = accessoryNeedsReviewCount(draft);
  const accessoryGroupCount = draft.optionGroups.length;
  const accessoriesTitle = "Options / Accessories";
  const applicableChoiceCount = plan ? applicableModelChoices(draft, plan).length : 0;
  const accessoriesStatus = accessoryReviewCount > 0 ? `${accessoryReviewCount} accessor${accessoryReviewCount === 1 ? "y needs" : "ies need"} review` : `${accessoryGroupCount} group${accessoryGroupCount === 1 ? "" : "s"}`;
  const compatibilityGroups = plan ? structuralSupportReviewBaseModelGroups(draft.pricing, plan.routes, subgroups ?? {}) : [];
  const unresolvedCompatibility = plan ? structuralSupportUnresolvedCompatibility(draft, plan.routes, subgroups ?? {}) : [];
  // Cross-option-group option_item dependency issues (for example a Required Companion cover still
  // targeting a Custom Modules group that was skipped/re-routed) must stay visible next to the
  // dependent group even while its Advanced Setup panel is collapsed; blocking the Apply button is
  // already handled by the same validateSmartSetupReviewRouting errors feeding smartSetupBlockingIssues.
  const optionGroupRoutingIssues = plan ? validateSmartSetupReviewRouting(draft, plan).errors : [];
  const renderNativeGroup = (groupId: string, placement: "system" | "accessories") => {
      const route = plan?.routes.find((item) => item.key === baseModelGroupRouteKey(groupId));
      const groupRows = draftBaseModelGroupRows(draft.pricing, groupId);
      const groupTitle = route?.groupName || draftBaseModelGroupLabel(draft.pricing, groupId);
      const mainRows = groupRows.filter((row) => row.role !== "system_base");
      const setGroupRows = (rows: ProductTemplateDraftBaseModelRow[]) => onChange({ ...draft, pricing: { ...draft.pricing, baseModelRows: replaceDraftBaseModelScopeRows(draft.pricing.baseModelRows, groupId, rows) } });
      const changeRole = (rowId: string, role: ProductTemplateDraftBaseModelRole | null) => {
        setGroupRows(groupRows.map((row) => row.id === rowId ? withDraftBaseModelRole(row, role) : row));
        // A System / Base row can never stay in a Main Product subgroup; drop the review-only membership.
        if (role && route && subgroups && onSubgroupsChange) onSubgroupsChange({ ...subgroups, [route.key]: removeRowFromReviewSubgroups(subgroups[route.key] ?? [], rowId) });
      };
      const nativeCard = <ReviewDestinationSection route={route} summary={(() => { const counts = nativeSystemGroupSummary(groupRows, route ? subgroups?.[route.key] ?? [] : []); return `${counts.systemCount} System/Base · ${counts.mainCount} Main models · ${counts.familyCount} Main Product families`; })()} warningCount={route ? destinationWarningCount(route) : 0} expanded={route ? destinationExpanded(route) : true} onExpandedChange={(expanded) => { if (route) setCollapsedDestinations((current) => setReviewDestinationExpanded(current, route.key, expanded)); }} onImportMore={route ? () => openGroupImportMoreJson(route.key) : undefined}>{route && plan && onPlanChange ? <LocalRouteControls draft={draft} route={route} routeIndex={plan.routes.indexOf(route)} plan={plan} onChange={onPlanChange} isAccessoriesFocus={isAccessoriesFocus} extra={<BaseModelRoleControls rows={groupRows} onChange={changeRole} />} /> : <BaseModelRoleControls rows={groupRows} onChange={changeRole} />}{route && subgroups && onSubgroupsChange && route.destination !== "skip" && mainRows.length ? <SmartSubgroupEditor draft={draft} images={images} onImageChange={onImageChange} route={route} subgroups={subgroups[route.key] ?? []} onChange={(next) => onSubgroupsChange({ ...subgroups, [route.key]: next })} /> : null}<PricedRowsEditor originalImportedJsonSources={originalImportedJsonSources} templateName={draft.template.templateName} groupLabel={groupTitle} rowType="base_model" compact dense subgroups={route ? subgroups?.[route.key] : undefined} onImportMoreForSubgroup={route ? (subgroupId) => openGroupImportMoreJson(route.key, subgroupId) : undefined} imageScope={route?.key ?? baseModelGroupRouteKey(groupId)} images={images} onImageChange={onImageChange} rows={groupRows} onChange={(rows) => setGroupRows(rows as ProductTemplateDraftBaseModelRow[])} /></ReviewDestinationSection>;
      return placement === "system" ? <Fragment key={groupId}>{section({ title: `System Group: ${groupTitle}`, children: nativeCard })}</Fragment> : <Fragment key={groupId}>{nativeCard}</Fragment>;
  };
  const renderOptionGroup = ({ item: group, index: groupIndex }: { item: ProductTemplateDraft["optionGroups"][number]; index: number }, placement: "system" | "accessories") => {
      const route = plan?.routes.find((item) => item.key === `option:${group.id}`);
      const onImportMore = route ? () => openGroupImportMoreJson(route.key) : undefined;
      const groupSubgroups = route ? subgroups?.[route.key] ?? [] : [];
      const ungroupedItemCount = group.items.filter((item) => !groupSubgroups.some((subgroup) => subgroup.row_ids.includes(item.id))).length;
      const groupMarker = <CommercialMarker label={group.label ?? group.id} findings={commercialFindingsByLocation.get(commercialValidationLocationKey({ kind: "option_group", groupId: group.id, field: "selection" })) ?? []} />;
      const optionGroupLabelEditor = <TextField label="Option group label" value={group.label} onChange={(value) => onChange({ ...draft, optionGroups: draft.optionGroups.map((item, index) => index === groupIndex ? { ...item, label: nullableText(value) } : item) })} />;
      const extractedSelectionRule = <p className="mt-1 text-xs text-zinc-500">Extracted selection rule: {formatSelectionRule(group.selection)}</p>;
      const structuralSupportStatus = (() => { const structuralSupportItems = group.items.filter((item) => item.role === "structural_support"); if (!structuralSupportItems.length) return null; const groupUnresolved = unresolvedCompatibility.some((entry) => entry.groupId === group.id); const configuredCount = structuralSupportItems.filter((item) => item.compatibleTargets?.length).length; return <p className={`mt-1 text-xs font-semibold ${groupUnresolved ? "text-red-700" : "text-sky-800"}`}>Structural Support · {structuralSupportItems.length} item{structuralSupportItems.length === 1 ? "" : "s"} · {groupUnresolved ? "Needs compatibility review" : configuredCount ? "Compatibility configured" : "No compatibility set"}</p>; })();
      const itemFindingsSummary = <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">{group.items.map((item) => { const findings = ["price", "specification"].flatMap((field) => commercialFindingsByLocation.get(commercialValidationLocationKey({ kind: "option_item", groupId: group.id, itemId: item.id, field })) ?? []); return <span key={item.id} className="inline-flex items-center">{item.displayName ?? item.label ?? item.id}<CommercialMarker label={item.displayName ?? item.label ?? item.id} findings={findings} /></span>; })}</div>;
      const subgroupEditor = route && subgroups && onSubgroupsChange && route.destination !== "skip" && routeItems(draft, route).length ? <SmartSubgroupEditor draft={draft} images={images} onImageChange={onImageChange} route={route} subgroups={groupSubgroups} onChange={(next) => onSubgroupsChange({ ...subgroups, [route.key]: next })} /> : null;
      const itemRows = (lineControls: OptionLineControls) => <div className="mt-3"><PricedRowsEditor lineControls={lineControls} originalImportedJsonSources={originalImportedJsonSources} templateName={draft.template.templateName} groupLabel={group.label} rowType="accessory" compatibilityGroups={compatibilityGroups} priceCategories={group.priceCategories} onPriceCategoriesChange={(priceCategories) => onChange({ ...draft, optionGroups: draft.optionGroups.map((item, index) => index === groupIndex ? { ...item, priceCategories } : item) })} compact subgroups={route ? groupSubgroups : undefined} imageScope={optionImageScope(group.id)} images={images} onImageChange={onImageChange} rows={group.items} findingsForRow={(item) => ["price", "specification"].flatMap((field) => commercialFindingsByLocation.get(commercialValidationLocationKey({ kind: "option_item", groupId: group.id, itemId: item.id, field })) ?? [])} onChange={(items) => onChange({ ...draft, optionGroups: draft.optionGroups.map((item, index) => index === groupIndex ? { ...item, items, selection: { ...item.selection, defaultItemIds: item.selection.defaultItemIds.filter((id) => items.some((row) => row.id === id)) } } : item) })} /></div>;
      const compactConfigurationSummary = route?.accessory ? <p className="mt-1 text-xs font-medium text-zinc-700">{roleLabels[route.accessory.role]} · {selectionLabels[route.accessory.selection]} · {optionApplicabilityText(draft, route.accessory, applicableChoiceCount).items}</p> : null;
      const advancedContent = <><AccessoryItemRolesEditor rows={group.items} onChange={(items) => onChange({ ...draft, optionGroups: draft.optionGroups.map((item, index) => index === groupIndex ? { ...item, items, selection: { ...item.selection, defaultItemIds: item.selection.defaultItemIds.filter((id) => items.some((row) => row.id === id)) } } : item) })} /><div className="mb-3 rounded-md border border-emerald-100 bg-zinc-50 p-2 text-xs"><p className="font-semibold text-emerald-950">Subgroups: {groupSubgroups.length ? groupSubgroups.length : "None"} · {ungroupedItemCount} ungrouped item{ungroupedItemCount === 1 ? "" : "s"}</p></div>{subgroupEditor}</>;
      // Surfaced next to the dependent group, outside Advanced Setup, so a skipped/re-routed source group
      // never silently breaks this group's option_item Required Companion until the hard Apply-time error.
      const dependentLabel = group.label ?? group.id;
      const dependencyWarnings = optionGroupRoutingIssues.filter((message) => message.includes(`but "${dependentLabel}" still depends on it.`));
      const dependencyWarning = dependencyWarnings.length ? <div className="mb-2 space-y-1">{dependencyWarnings.map((message, index) => <p key={index} role="alert" className="rounded-md border border-red-200 bg-red-50 p-2 text-xs font-semibold text-red-800">⚠ {message}</p>)}</div> : null;
      const managedItems = <OptionGroupLineManager draft={draft} groupIndex={groupIndex} onChange={(next) => { onChange(next); if (route && plan && onPlanChange) { const before = group.items.map((item) => item.id), after = next.optionGroups[groupIndex].items.map((item) => item.id); const synced = syncReviewedOptionItemLists(plan, group.id, { added: after.filter((id) => !before.includes(id)), removed: before.filter((id) => !after.includes(id)) }); onPlanChange({ ...synced, routes: synced.routes.map((entry) => entry.key === route.key ? { ...entry, rowCount: after.length } : entry) }); } }} onRemoved={(id) => { if (route && subgroups && onSubgroupsChange) onSubgroupsChange({ ...subgroups, [route.key]: groupSubgroups.map((subgroup) => ({ ...subgroup, row_ids: subgroup.row_ids.filter((rowId) => rowId !== id) })) }); }} renderRows={itemRows} />;
      const optionCard = <ReviewDestinationSection key={`${group.id}:${route?.destination ?? "unrouted"}`}  route={route} availabilitySummary={route ? accessoryAvailabilitySummary(draft, route, applicableChoiceCount, group.items.filter((item) => item.reviewStatus === "needs_review").length) : null} warningCount={route ? destinationWarningCount(route) : 0} expanded={route ? destinationExpanded(route) : true} onExpandedChange={(expanded) => { if (route) setCollapsedDestinations((current) => setReviewDestinationExpanded(current, route.key, expanded)); }} onImportMore={onImportMore} optionPanel={route && plan && onPlanChange ? { destination: route.destination, notice: dependencyWarning, tabs: {
        items: <>{dependencyWarning}{compactConfigurationSummary}{groupMarker}{structuralSupportStatus}{itemFindingsSummary}{managedItems}</>,
        applies: route.destination === "accessory" && route.accessory ? <><ApplicableModelsAuthoring draft={draft} plan={plan} route={route} onRouteChange={(transform) => onPlanChange({ routes: plan.routes.map((item) => item.key === route.key ? transform(item) : item) })} /><ConnectedOptionsAuthoring draft={draft} plan={plan} route={route} onRouteChange={(transform) => onPlanChange({ routes: plan.routes.map((item) => item.key === route.key ? transform(item) : item) })} /></> : <p className="text-sm">Applicability is available when Apply As is Options / Accessories.</p>,
        settings: <><LocalRouteControls draft={draft} route={route} routeIndex={plan.routes.indexOf(route)} plan={plan} onChange={onPlanChange} panelSettings />{optionGroupLabelEditor}{extractedSelectionRule}<div className="mb-2 flex justify-end"><RowControls name={group.label ?? group.id} index={0} count={accessoryGroupCount} removeLabel="Remove group" minimumNote="At least one group is required" onRemove={() => { const next = removeReviewedOptionGroup(draft, plan, group.id); onChange(next.draft); if (next.plan && onPlanChange) onPlanChange(next.plan); if (route && subgroups && onSubgroupsChange) onSubgroupsChange(Object.fromEntries(Object.entries(subgroups).filter(([key]) => key !== route.key))); }} /></div></>,
        subgroups: advancedContent,
      } } : undefined}>{route ? null : managedItems}</ReviewDestinationSection>;
      return placement === "system" ? <Fragment key={group.id}>{section({ title: `System Group: ${plan?.routes.find((item) => item.key === `option:${group.id}`)?.groupName || group.label || group.id}`, children: optionCard })}</Fragment> : <Fragment key={group.id}>{optionCard}</Fragment>;
  };
  // Section placement follows the effective, user-selected destination; editors stay source-specific.
  const routePosition = (key: string) => { const at = plan ? plan.routes.findIndex((item) => item.key === key) : -1; return at < 0 ? Number.MAX_SAFE_INTEGER : at; };
  const routeDestination = (key: string) => plan?.routes.find((item) => item.key === key)?.destination;
  const placedEntries = [
    ...orderItemsByRoute(draftBaseModelGroupIds(draft.pricing), (id) => baseModelGroupRouteKey(id), plan).map(({ item: groupId }) => ({ key: baseModelGroupRouteKey(groupId), placement: smartReviewCardPlacement("base_model_group", routeDestination(baseModelGroupRouteKey(groupId))), render: (placement: "system" | "accessories") => renderNativeGroup(groupId, placement) })),
    ...orderItemsByRoute(draft.optionGroups, (item) => `option:${item.id}`, plan).map((entry) => ({ key: `option:${entry.item.id}`, placement: smartReviewCardPlacement("option", routeDestination(`option:${entry.item.id}`)), render: (placement: "system" | "accessories") => renderOptionGroup(entry, placement) })),
  ].sort((left, right) => routePosition(left.key) - routePosition(right.key));
  const systemEntries = placedEntries.filter((entry) => entry.placement === "system");
  const accessoryEntries = placedEntries.filter((entry) => entry.placement === "accessories");
  return <div className="space-y-4">{partialExtraction ? <section role="status" className="rounded-lg border-2 border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><p className="font-semibold">PARTIAL EXTRACTION</p><div className="mt-2 grid gap-1 text-xs"><p><b>Extracted through:</b> {partialExtraction.extractedThrough ?? "See extraction warning"}</p><p><b>Still required:</b> {partialExtraction.remainingPages ?? "See extraction warning"}</p><p>Continue the existing product family; do not create a new template.</p><p className="font-semibold">Status: MORE EXTRACTION REQUIRED</p></div><button type="button" onClick={onAddMore} className="mt-3 rounded-md bg-amber-900 px-3 py-2 text-xs font-semibold text-white">Add More JSON</button></section> : null}<section className="rounded-lg border border-zinc-200 bg-white p-4 text-sm text-zinc-900 shadow-sm"><p className="font-semibold">EDITABLE SMART SETUP REVIEW</p><div className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1"><p className="text-base font-semibold">{draft.template.templateName || "Unnamed product"}</p><p>{warningSummary.count} extraction warnings</p><p>Extraction: {partialExtraction ? "PARTIAL" : "COMPLETE"}</p></div>{detectedSections.length ? <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">{detectedSections.map(([label, count]) => <li key={label}>- {count} {label}</li>)}</ul> : null}{warningSummary.count ? <details className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-2"><summary className="cursor-pointer font-semibold text-amber-900">Review warnings</summary><ul className="mt-2 space-y-1 text-xs text-amber-950">{warningSummary.warnings.map((warning, index) => <li key={`${warning}-${index}`}>[warning] {warning}</li>)}</ul></details> : null}</section>
    <section className="rounded-lg border border-zinc-200 bg-white p-4 text-sm text-zinc-900 shadow-sm"><details className="group"><summary className="flex cursor-pointer list-none items-center justify-between gap-3"><div><h3 className="flex items-center gap-2 font-semibold"><span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-zinc-50 text-sm text-zinc-600">☰</span>Commercial Data Validation</h3><p className={`mt-1 text-xs ${commercialFindings.length ? "font-medium text-amber-700" : "text-zinc-500"}`}>{commercialFindings.length ? <>{commercialWarnings ? `${commercialWarnings} warning${commercialWarnings === 1 ? "" : "s"}` : "No warnings"}{commercialInfos ? `  -  ${commercialInfos} info` : ""}  -  {commercialFindings.length} item{commercialFindings.length === 1 ? "" : "s"} need review</> : "No commercial validation findings."}</p></div><span className="text-xs font-semibold group-open:hidden">Show</span><span className="hidden text-xs font-semibold group-open:inline">Hide</span></summary>{commercialFindings.length ? <div className="mt-3 space-y-3">{Object.entries(groupedCommercialFindings).map(([group, findings]) => <div key={group}><p className="text-xs font-semibold uppercase tracking-wide text-amber-900">{group}</p><ul className="mt-1 space-y-2">{findings.map((finding, index) => <li key={`${finding.code}-${index}`} className={`rounded border p-2 text-xs ${finding.severity === "warning" ? "border-amber-200 bg-white" : "border-sky-200 bg-sky-50 text-sky-950"}`}><p className="font-semibold">{finding.title}</p><p className="mt-1 break-words">{finding.message}</p><p className="mt-1 break-words text-zinc-600">{commercialValidationLocationLabel(draft, finding)}  -  {commercialValidationActionLabel(finding)}</p></li>)}</ul></div>)}</div> : null}</details></section>
    {section({ title: "Template Details", status: "Complete", tone: "ok", children: <div className="grid gap-3 md:grid-cols-2"><TextField label="Template name" value={draft.template.templateName} onChange={(value) => onChange(updateReviewedTemplate(draft, { templateName: nullableText(value) }))} /><TextField label="Template code" value={draft.template.templateCode} onChange={(value) => onChange(updateReviewedTemplate(draft, { templateCode: nullableText(value) }))} /><TextField label="Item code" value={draft.template.itemCode} onChange={(value) => onChange(updateReviewedTemplate(draft, { itemCode: nullableText(value) }))} /><TextField label="Internal selection name" value={draft.template.internalSelectionName} onChange={(value) => onChange(updateReviewedTemplate(draft, { internalSelectionName: nullableText(value) }))} /><TextField label="Origin" value={draft.template.origin} onChange={(value) => onChange(updateReviewedTemplate(draft, { origin: nullableText(value) }))} /><TextField label="Supplier name" value={draft.template.supplierName} onChange={(value) => onChange(updateReviewedTemplate(draft, { supplierName: nullableText(value) }))} /><div className="md:col-span-2"><TextField multiline label="Description" value={draft.template.description} onChange={(value) => onChange(updateReviewedTemplate(draft, { description: nullableText(value) }))} /></div><div className="md:col-span-2"><TextField multiline label="Master specification" value={draft.template.specification} onChange={(value) => onChange(updateReviewedTemplate(draft, { specification: nullableText(value) }))} /></div></div> })}
    {draft.pricing.workstationRows.length ? section({ title: "Workstation Pricing", status: `${draft.pricing.workstationRows.length} rows`, children: <ReviewDestinationSection route={workstationRoute} warningCount={workstationRoute ? destinationWarningCount(workstationRoute) : 0} expanded={workstationRoute ? destinationExpanded(workstationRoute) : true} onExpandedChange={(expanded) => { if (workstationRoute) setCollapsedDestinations((current) => setReviewDestinationExpanded(current, workstationRoute.key, expanded)); }} onImportMore={workstationRoute ? () => openGroupImportMoreJson(workstationRoute.key) : undefined}>{workstationRoute && plan && onPlanChange ? <LocalRouteControls draft={draft} route={workstationRoute} routeIndex={plan.routes.indexOf(workstationRoute)} plan={plan} onChange={onPlanChange} isAccessoriesFocus={isAccessoriesFocus} /> : null}{workstationRoute && subgroups && onSubgroupsChange && workstationRoute.destination !== "skip" && routeItems(draft, workstationRoute).length ? <SmartSubgroupEditor draft={draft} images={images} onImageChange={onImageChange} route={workstationRoute} subgroups={subgroups[workstationRoute.key] ?? []} onChange={(next) => onSubgroupsChange({ ...subgroups, [workstationRoute.key]: next })} /> : null}<PricedRowsEditor originalImportedJsonSources={originalImportedJsonSources} templateName={draft.template.templateName} groupLabel="Workstation Pricing" rowType="workstation" workstation subgroups={workstationRoute ? subgroups?.[workstationRoute.key] : undefined} imageScope={WORKSTATION_IMAGE_SCOPE} images={images} onImageChange={onImageChange} rows={draft.pricing.workstationRows} onChange={(rows) => onChange({ ...draft, pricing: { ...draft.pricing, workstationRows: rows as ProductTemplateDraftWorkstationRow[] } })} onAddRow={(input) => { const next = addReviewedWorkstationRow(draft, input); onChange(next); if (next !== draft && plan && onPlanChange) onPlanChange({ ...plan, routes: plan.routes.map((item) => item.key === "workstation:rows" ? { ...item, rowCount: item.rowCount + 1 } : item) }); }} onMoveRow={(index, direction) => onChange(moveReviewedWorkstationRow(draft, index, direction))} onRemoveRow={(rowId) => { const next = removeReviewedWorkstationRow(draft, plan, rowId); onChange(next.draft); if (next.plan && onPlanChange) onPlanChange(next.plan); if (workstationRoute && subgroups && onSubgroupsChange) onSubgroupsChange({ ...subgroups, [workstationRoute.key]: removeRowFromReviewSubgroups(subgroups[workstationRoute.key] ?? [], rowId) }); }} /></ReviewDestinationSection> }) : null}
    {ungroupedBaseModelRows.length ? section({ title: "Base / Model Pricing", status: `${ungroupedBaseModelRows.length} models`, tone: "ok", children: <ReviewDestinationSection route={baseModelRoute} warningCount={baseModelRoute ? destinationWarningCount(baseModelRoute) : 0} expanded={baseModelRoute ? destinationExpanded(baseModelRoute) : true} onExpandedChange={(expanded) => { if (baseModelRoute) setCollapsedDestinations((current) => setReviewDestinationExpanded(current, baseModelRoute.key, expanded)); }} onImportMore={baseModelRoute ? () => openGroupImportMoreJson(baseModelRoute.key) : undefined}>{baseModelRoute && plan && onPlanChange ? <LocalRouteControls draft={draft} route={baseModelRoute} routeIndex={plan.routes.indexOf(baseModelRoute)} plan={plan} onChange={onPlanChange} isAccessoriesFocus={isAccessoriesFocus} /> : null}{baseModelRoute && subgroups && onSubgroupsChange && baseModelRoute.destination !== "skip" && routeItems(draft, baseModelRoute).length ? <div className="mb-3"><div className="flex items-center justify-end"><button type="button" aria-expanded={baseModelManageGroupsOpen} onClick={() => setBaseModelManageGroupsOpen((current) => !current)} className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs font-semibold text-zinc-800 hover:bg-zinc-50">{baseModelManageGroupsOpen ? "Hide group management" : "Manage groups"}</button></div>{baseModelManageGroupsOpen ? <SmartSubgroupEditor draft={draft} images={images} onImageChange={onImageChange} route={baseModelRoute} subgroups={subgroups[baseModelRoute.key] ?? []} onChange={(next) => onSubgroupsChange({ ...subgroups, [baseModelRoute.key]: next })} /> : null}</div> : null}<PricedRowsEditor originalImportedJsonSources={originalImportedJsonSources} templateName={draft.template.templateName} groupLabel="Base / Model Pricing" rowType="base_model" compact dense subgroups={baseModelRoute ? subgroups?.[baseModelRoute.key] : undefined} onImportMoreForSubgroup={baseModelRoute ? (subgroupId) => openGroupImportMoreJson(baseModelRoute.key, subgroupId) : undefined} imageScope={UNGROUPED_BASE_MODEL_IMAGE_SCOPE} images={images} onImageChange={onImageChange} rows={ungroupedBaseModelRows} onChange={(rows) => onChange({ ...draft, pricing: { ...draft.pricing, baseModelRows: replaceDraftBaseModelScopeRows(draft.pricing.baseModelRows, null, rows as ProductTemplateDraftBaseModelRow[]) } })} onAddRow={(input) => { const next = addReviewedBaseModelRow(draft, input); onChange(next); if (next !== draft && plan && onPlanChange) onPlanChange({ ...plan, routes: plan.routes.map((item) => item.key === "base_model:rows" ? { ...item, rowCount: item.rowCount + 1 } : item) }); }} onMoveRow={(index, direction) => onChange(moveReviewedBaseModelRow(draft, index, direction))} onRemoveRow={(rowId) => { const next = removeReviewedBaseModelRow(draft, plan, rowId); onChange(next.draft); if (next.plan && onPlanChange) onPlanChange(next.plan); if (baseModelRoute && subgroups && onSubgroupsChange) onSubgroupsChange({ ...subgroups, [baseModelRoute.key]: removeRowFromReviewSubgroups(subgroups[baseModelRoute.key] ?? [], rowId) }); }} /></ReviewDestinationSection> }) : null}
    {systemEntries.map((entry) => <Fragment key={entry.key}>{entry.render("system")}</Fragment>)}
    {draft.pricing.priceMatrices.length ? section({ title: "Category / Matrix Pricing", status: `${draft.pricing.priceMatrices.length} matri${draft.pricing.priceMatrices.length === 1 ? "x" : "ces"}`, children: <div className="space-y-5">{orderItemsByRoute(draft.pricing.priceMatrices, (item) => `matrix:${item.id}`, plan).map(({ item: matrix, index: matrixIndex }) => { const route = plan?.routes.find((item) => item.key === `matrix:${matrix.id}`); return <ReviewDestinationSection key={matrix.id} route={route} warningCount={route ? destinationWarningCount(route) : 0} expanded={route ? destinationExpanded(route) : true} onExpandedChange={(expanded) => { if (route) setCollapsedDestinations((current) => setReviewDestinationExpanded(current, route.key, expanded)); }} onImportMore={route ? () => openGroupImportMoreJson(route.key) : undefined}>{route && plan && onPlanChange ? <LocalRouteControls draft={draft} route={route} routeIndex={plan.routes.indexOf(route)} plan={plan} onChange={onPlanChange} isAccessoriesFocus={isAccessoriesFocus} /> : null}{route && subgroups && onSubgroupsChange && route.destination !== "skip" && routeItems(draft, route).length ? <SmartSubgroupEditor draft={draft} images={images} onImageChange={onImageChange} route={route} subgroups={subgroups[route.key] ?? []} onChange={(next) => onSubgroupsChange({ ...subgroups, [route.key]: next })} /> : null}<MatrixEditor originalImportedJsonSources={originalImportedJsonSources} templateName={draft.template.templateName} rowType="category_matrix" groupedSubgroupCards imageScope={matrixImageScope(matrix.id)} images={images} onImageChange={onImageChange} matrix={matrix} subgroups={route ? subgroups?.[route.key] : undefined} commercialFindings={commercialFindingsByLocation} openLocationKey={openValidationLocationKey} onOpenLocationChange={setOpenValidationLocationKey} onChange={(nextMatrix) => onChange(updateReviewedMatrix(draft, matrixIndex, nextMatrix))} onAddModel={(input) => { const next = addReviewedMatrixModel(draft, matrixIndex, input); onChange(next); if (plan && onPlanChange) onPlanChange({ ...plan, routes: plan.routes.map((item) => item.key === `matrix:${matrix.id}` ? { ...item, rowCount: matrix.rows.length + 1 } : item) }); }} onMoveModel={(rowIndex, direction) => onChange(moveReviewedMatrixModel(draft, matrixIndex, rowIndex, direction))} onRemoveModel={(rowId) => { const next = removeReviewedMatrixModel(draft, plan, matrixIndex, rowId); onChange(next.draft); if (next.plan && onPlanChange) onPlanChange(next.plan); if (route && subgroups && onSubgroupsChange) onSubgroupsChange({ ...subgroups, [route.key]: removeRowFromReviewSubgroups(subgroups[route.key] ?? [], rowId) }); }} /></ReviewDestinationSection>; })}</div> }) : null}
    {draft.pricing.modularGroups.length ? section({ title: "Modular Item Pricing", status: `${draft.pricing.modularGroups.length} group${draft.pricing.modularGroups.length === 1 ? "" : "s"}`, children: <div className="space-y-4">{orderItemsByRoute(draft.pricing.modularGroups, (item) => `modular:${item.id}`, plan).map(({ item: group, index: groupIndex }) => { const route = plan?.routes.find((item) => item.key === `modular:${group.id}`); return <ReviewDestinationSection key={group.id} route={route} warningCount={route ? destinationWarningCount(route) : 0} expanded={route ? destinationExpanded(route) : true} onExpandedChange={(expanded) => { if (route) setCollapsedDestinations((current) => setReviewDestinationExpanded(current, route.key, expanded)); }} onImportMore={route ? () => openGroupImportMoreJson(route.key) : undefined}>{route && plan && onPlanChange ? <LocalRouteControls draft={draft} route={route} routeIndex={plan.routes.indexOf(route)} plan={plan} onChange={onPlanChange} isAccessoriesFocus={isAccessoriesFocus} /> : null}{route && subgroups && onSubgroupsChange && route.destination !== "skip" && routeItems(draft, route).length ? <SmartSubgroupEditor draft={draft} images={images} onImageChange={onImageChange} route={route} subgroups={subgroups[route.key] ?? []} onChange={(next) => onSubgroupsChange({ ...subgroups, [route.key]: next })} /> : null}<div className="rounded-md border border-zinc-200 p-3"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-zinc-700">{group.label || group.id}</p><RowControls name={group.label || group.id} index={0} count={draft.pricing.modularGroups.length} onRemove={() => { const next = removeReviewedModularGroup(draft, plan, group.id); onChange(next.draft); if (next.plan && onPlanChange) onPlanChange(next.plan); if (route && subgroups && onSubgroupsChange) onSubgroupsChange(Object.fromEntries(Object.entries(subgroups).filter(([key]) => key !== route.key))); }} /></div><div className="grid gap-3 md:grid-cols-2"><TextField label="Modular group label" value={group.label} onChange={(value) => onChange({ ...draft, pricing: { ...draft.pricing, modularGroups: draft.pricing.modularGroups.map((item, index) => index === groupIndex ? { ...item, label: nullableText(value) } : item) } })} /><TextField label="Default specification" value={group.defaultSpecification} onChange={(value) => onChange({ ...draft, pricing: { ...draft.pricing, modularGroups: draft.pricing.modularGroups.map((item, index) => index === groupIndex ? { ...item, defaultSpecification: nullableText(value) } : item) } })} /></div><div className="mt-3">{group.matrix ? <MatrixEditor originalImportedJsonSources={originalImportedJsonSources} templateName={draft.template.templateName} rowType="modular" groupedSubgroupCards imageScope={modularImageScope(group.id)} images={images} onImageChange={onImageChange} matrix={group.matrix} subgroups={route ? subgroups?.[route.key] : undefined} commercialFindings={commercialFindingsByLocation} openLocationKey={openValidationLocationKey} onOpenLocationChange={setOpenValidationLocationKey} onChange={(matrix) => onChange({ ...draft, pricing: { ...draft.pricing, modularGroups: draft.pricing.modularGroups.map((item, index) => index === groupIndex ? { ...item, matrix } : item) } })} onAddModel={(input) => { const next = addReviewedModularItem(draft, groupIndex, { ...input, price: "" }); onChange(next); if (next !== draft && route && plan && onPlanChange) onPlanChange({ ...plan, routes: plan.routes.map((item) => item.key === route.key ? { ...item, rowCount: item.rowCount + 1 } : item) }); }} onMoveModel={(rowIndex, direction) => onChange(moveReviewedModularItem(draft, groupIndex, rowIndex, direction))} onRemoveModel={(rowId) => { const next = removeReviewedModularItem(draft, plan, groupIndex, rowId); onChange(next.draft); if (next.plan && onPlanChange) onPlanChange(next.plan); if (route && subgroups && onSubgroupsChange) onSubgroupsChange({ ...subgroups, [route.key]: removeRowFromReviewSubgroups(subgroups[route.key] ?? [], rowId) }); }} /> : <DirectModularRowsEditor imageScope={modularImageScope(group.id)} images={images} onImageChange={onImageChange} rows={group.directRows ?? []} composition={group.composition ?? null} onChange={(directRows) => onChange({ ...draft, pricing: { ...draft.pricing, modularGroups: draft.pricing.modularGroups.map((item, index) => index === groupIndex ? { ...item, directRows } : item) } })} onAddRow={(input) => { const next = addReviewedModularItem(draft, groupIndex, input); onChange(next); if (next !== draft && route && plan && onPlanChange) onPlanChange({ ...plan, routes: plan.routes.map((item) => item.key === route.key ? { ...item, rowCount: item.rowCount + 1 } : item) }); }} onMoveRow={(rowIndex, direction) => onChange(moveReviewedModularItem(draft, groupIndex, rowIndex, direction))} onRemoveRow={(rowId) => { const next = removeReviewedModularItem(draft, plan, groupIndex, rowId); onChange(next.draft); if (next.plan && onPlanChange) onPlanChange(next.plan); if (route && subgroups && onSubgroupsChange) onSubgroupsChange({ ...subgroups, [route.key]: removeRowFromReviewSubgroups(subgroups[route.key] ?? [], rowId) }); }} />}</div></div></ReviewDestinationSection>; })}<AddPricedRowForm workstation={false} label="First item" buttonLabel="Add group" withGroupName onAdd={(input) => { const next = addReviewedModularGroup(draft, plan, { ...input, groupId: crypto.randomUUID(), groupName: input.groupName ?? "" }); onChange(next.draft); if (next.plan && next.plan !== plan && onPlanChange) onPlanChange(next.plan); }} /></div> }) : null}
    {accessoryEntries.length || accessoryGroupCount ? section({ title: accessoriesTitle, status: accessoriesStatus, tone: accessoryReviewCount > 0 ? "warn" : "neutral", children: <div className="space-y-4">{accessoryEntries.map((entry) => <Fragment key={entry.key}>{entry.render("accessories")}</Fragment>)}<AddPricedRowForm workstation={false} label="First item" buttonLabel="Add group" withGroupName onAdd={(input) => { const next = addReviewedOptionGroup(draft, plan, { id: input.id, groupId: crypto.randomUUID(), groupName: input.groupName ?? "", name: input.name, supplierCode: input.code, price: input.price, specification: input.specification }); if (next.draft === draft) return; onChange(next.draft); if (next.plan && next.plan !== plan && onPlanChange) onPlanChange(next.plan); }} /></div> }) : null}
    {draft.materialSuggestions.length ? section({ title: "Material Suggestions", status: `${draft.materialSuggestions.length} suggestion${draft.materialSuggestions.length === 1 ? "" : "s"}`, children: <div className="space-y-3">{draft.materialSuggestions.map((item, index) => <div key={item.id} className="grid gap-3 rounded-md border border-zinc-200 p-3 md:grid-cols-2"><TextField label="Material label" value={item.label} onChange={(value) => onChange({ ...draft, materialSuggestions: draft.materialSuggestions.map((entry, entryIndex) => entryIndex === index ? { ...entry, label: nullableText(value) } : entry) })} /><TextField multiline label="Notes" value={item.notes} onChange={(value) => onChange({ ...draft, materialSuggestions: draft.materialSuggestions.map((entry, entryIndex) => entryIndex === index ? { ...entry, notes: nullableText(value) } : entry) })} /></div>)}</div> }) : null}
    {draft.linkedFamilySuggestions.length ? section({ title: "Linked Family Suggestions", children: <div className="space-y-3">{draft.linkedFamilySuggestions.map((item, index) => <div key={item.id} className="grid gap-3 rounded-md border border-zinc-200 p-3 md:grid-cols-2"><TextField label="Template name" value={item.templateName} onChange={(value) => onChange({ ...draft, linkedFamilySuggestions: draft.linkedFamilySuggestions.map((entry, entryIndex) => entryIndex === index ? { ...entry, templateName: nullableText(value) } : entry) })} /><TextField label="Template code" value={item.templateCode} onChange={(value) => onChange({ ...draft, linkedFamilySuggestions: draft.linkedFamilySuggestions.map((entry, entryIndex) => entryIndex === index ? { ...entry, templateCode: nullableText(value) } : entry) })} /><PriceField label="Default quantity" value={item.defaultQuantity} onChange={(defaultQuantity) => onChange({ ...draft, linkedFamilySuggestions: draft.linkedFamilySuggestions.map((entry, entryIndex) => entryIndex === index ? { ...entry, defaultQuantity } : entry) })} /><TextField multiline label="Notes" value={item.notes} onChange={(value) => onChange({ ...draft, linkedFamilySuggestions: draft.linkedFamilySuggestions.map((entry, entryIndex) => entryIndex === index ? { ...entry, notes: nullableText(value) } : entry) })} /></div>)}</div> }) : null}
    <BatchSpecificationEnrichmentControl draft={draft} originalImportedJsonSources={originalImportedJsonSources} onApply={onChange} editMode={editMode} />
    <DimensionShorteningControl draft={draft} onApply={onChange} />
    <SpecificationCleanupControl draft={draft} onApply={onChange} />
  </div>;
}

export function SmartProductJsonImport(props: Parameters<typeof SmartProductJsonImportInner>[0]) {
  return <SmartSetupErrorBoundary><SmartProductJsonImportInner {...props} /></SmartSetupErrorBoundary>;
}

function SmartProductJsonImportInner({ selectedBrandId = "", brands = [], savedBrandId, onBrandChange, buttonLabel = "* Import from AI JSON", mode = "import", templateId, templateName, focus = null, loadInitialWorkspace, onApplyManufacturerFields, onApplyManufacturerPrices, priceHistoryBrandId, onRequestApply, restoreAppliedJson, saveFeedback, subCategoryContext, initialRawJson, initialPricesOnlyJson, initialSelectedSectionsJson, imageHints, draftImages, claudeChanges }: { /** Edit-existing only: a Claude "changes" draft for this saved product (small changes by id and row photos). Opens Edit in Smart Setup once with a Changes from Claude list; ticking, Use ticked and Save Changes stay with the person. */ claudeChanges?: ClaudeTemplateChanges; /** Opens Selected Sections once on first render with this edited product JSON already pasted and compared (a template update draft Claude saved). Ticking and Save stay with the person. */ initialSelectedSectionsJson?: string; /** Photos Claude cropped and uploaded for this draft (short-lived private links), placed on their rows after the automatic check. */ draftImages?: Array<{ rowId: string; url: string }>; restoreAppliedJson?: boolean; /** Where Claude saw each row's photo in the price list; offered as a one-step crop in PDF Crop. */ imageHints?: SourceImageHint[]; /** Opens Prices Only once on first render with these new prices already pasted (a price draft Claude saved). Review and Apply stay with the person. */ initialPricesOnlyJson?: string; /** Opens the importer once on first render with this JSON already pasted (a draft Claude saved), checks it right away, and applies it to the form when nothing blocks it. */ initialRawJson?: string; /** Used to check sub category names in the file against the form's selected main category (warning only). */ subCategoryContext?: SubCategoryImportContext; /** Edit-existing only: the form's report of the running Save Changes (the form does the saving). */ saveFeedback?: SmartSetupSaveFeedback; /** Brand of the Product Template being set up; enables the read-only Supplier Price Verification. */ selectedBrandId?: string; /** Brand options of the template editor; enables the Manufacturer / Brand selector. */ brands?: Array<{ id: string; name: string }>; /** Brand already saved on the template being edited; changing away from it needs confirmation. */ savedBrandId?: string | null; /** Receives the chosen brand only when Apply succeeds. */ onBrandChange?: (brandId: string) => void; buttonLabel?: string; mode?: "import" | "edit_existing"; /** Edit-existing only: loads the template's saved row pictures for read-only display. */ templateId?: string; templateName?: string | null; /** The extraction/planning focus the pasted JSON was generated for, when already known by the caller (for example "accessories"). Purely a UI-presentation hint; omitted/null preserves current behavior. */ focus?: ExtractionPromptFocus | null; loadInitialWorkspace?: () => SmartSetupWorkspace | null; onApplyManufacturerFields?: (patches: ManufacturerFieldPatch[], actions: ManufacturerItemAction[]) => { ok: true } | { ok: false; message: string }; priceHistoryBrandId?: string; onApplyManufacturerPrices?: (patches: ManufacturerPriceDifference[], checkRelease: string | null) => { ok: true } | { ok: false; message: string }; onRequestApply?: (draft: ProductTemplateDraft, routingPlan: SmartSetupReviewRoutingPlan, confirmed?: boolean, pendingImages?: PendingProductTemplateRowImage[], subgroupAssignments?: SmartAppliedPricingSubgroups[], pendingSubgroupImages?: PendingProductTemplateSubgroupImage[], sourcePdfMeta?: SmartSetupSourcePdfMeta) => true | "pending" | SmartSetupPricingSection[] }) {
  const [open, setOpen] = useState(false);
  const [editCropReady, setEditCropReady] = useState(false);
  const [pendingBrandId, setPendingBrandId] = useState<string | null>(null);
  const [rawJson, setRawJson] = useState("");
  const lastAppliedJson = useRef("");
  const [originalImportedJsonSources, setOriginalImportedJsonSources] = useState<OriginalImportedJsonSource[]>([]);
  const [result, setResult] = useState<SmartProductJsonImportResult | null>(null);
  const [quoteRepaired, setQuoteRepaired] = useState(false);
  const [wrapperRemoved, setWrapperRemoved] = useState(false);
  const [reviewedDraft, setReviewedDraft] = useState<ProductTemplateDraft | null>(null);
  const [routingPlan, setRoutingPlan] = useState<SmartSetupReviewRoutingPlan | null>(null);
  const [reviewIsDirty, setReviewIsDirty] = useState(false);
  const [conflicts, setConflicts] = useState<SmartSetupPricingSection[]>([]);
  const [reviewedSubgroups, setReviewedSubgroups] = useState<SmartReviewedPricingSubgroups>({});
  const [stagedImages, setStagedImages] = useState<ReviewImages>({});
  const [addMoreOpen, setAddMoreOpen] = useState(false);
  const [rulesDialogOpen, setRulesDialogOpen] = useState(false);
  const [rulesUpdatedCount, setRulesUpdatedCount] = useState(0);
  // Set only when "+ Import More JSON" is launched from one specific group/subgroup header;
  // absent for the top-level "+ Add More JSON" trigger, which keeps its existing unconstrained behavior.
  const [addMoreTarget, setAddMoreTarget] = useState<{ targetRouteKey: string; targetSubgroupId?: string } | null>(null);
  const [importCount, setImportCount] = useState(0);
  const [sourcePdfMeta, setSourcePdfMeta] = useState<SmartSetupSourcePdfMeta | undefined>(undefined);
  const [scopeWorkspace, setScopeWorkspace] = useState<SmartSetupWorkspace | null>(null);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [pricesOnlyOpen, setPricesOnlyOpen] = useState(false);
  const [selectedSectionsOpen, setSelectedSectionsOpen] = useState(false);
  const stagedImagesRef = useRef<ReviewImages>({});
  const revokeImages = (images: ReviewImages) => disposeStagedReviewedRowImages(images, URL.revokeObjectURL);
  const clearReview = () => { setEditCropReady(false); setOpen(false); setPendingBrandId(null); setRawJson(""); setOriginalImportedJsonSources([]); setResult(null); setQuoteRepaired(false); setWrapperRemoved(false); setReviewedDraft(null); setRoutingPlan(null); setReviewIsDirty(false); setConflicts([]); setReviewedSubgroups({}); setSourcePdfMeta(undefined); setAddMoreOpen(false); setAddMoreTarget(null); setImportCount(0); };
  // Edit-existing: closing returns to the Product Template form without applying; only Smart Setup edits (if any) are discarded.
  const discardTemporarySource = () => { if (sourcePdfMeta?.sourcePdfStoragePath) void deleteTemporaryProductSource(sourcePdfMeta.sourcePdfStoragePath); };
  const backToTemplate = () => { if (reviewIsDirty && !window.confirm("Discard your Smart Setup changes? The Product Template form keeps its current values.")) return; discardTemporarySource(); revokeImages(stagedImagesRef.current); stagedImagesRef.current = {}; setStagedImages({}); clearReview(); };
  const close = () => { if (reviewedDraft && !window.confirm("Discard the current reviewed and merged workspace? Staged images and subgroup assignments will also be discarded.")) return; discardTemporarySource(); revokeImages(stagedImagesRef.current); stagedImagesRef.current = {}; setStagedImages({}); clearReview(); };
  useEffect(() => () => revokeImages(stagedImagesRef.current), []);
  const initialJsonOpened = useRef(false);
  useEffect(() => { if (initialJsonOpened.current || !initialRawJson) return; initialJsonOpened.current = true; setRawJson(initialRawJson); setOpen(true); }, [initialRawJson]);
  const initialPricesOpened = useRef(false);
  const [pricesDraftJson, setPricesDraftJson] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (initialPricesOpened.current || !initialPricesOnlyJson || !loadInitialWorkspace || !onApplyManufacturerPrices) return;
    // The form's hidden pricing fields fill in after its first render, so read the workspace on the next tick.
    const timer = window.setTimeout(() => { const workspace = loadInitialWorkspace(); if (!workspace) return; initialPricesOpened.current = true; setPricesDraftJson(initialPricesOnlyJson); setScopeWorkspace(workspace); setPricesOnlyOpen(true); }, 0);
    return () => window.clearTimeout(timer);
  }, [initialPricesOnlyJson, loadInitialWorkspace, onApplyManufacturerPrices]);
  const initialSectionsOpened = useRef(false);
  const [sectionsDraftJson, setSectionsDraftJson] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (initialSectionsOpened.current || !initialSelectedSectionsJson || !loadInitialWorkspace || !onApplyManufacturerFields) return;
    // Same next-tick read as Prices Only: the form's hidden fields fill in after its first render.
    const timer = window.setTimeout(() => { const workspace = loadInitialWorkspace(); if (!workspace) return; initialSectionsOpened.current = true; setSectionsDraftJson(initialSelectedSectionsJson); setScopeWorkspace(workspace); setSelectedSectionsOpen(true); }, 0);
    return () => window.clearTimeout(timer);
  }, [initialSelectedSectionsJson, loadInitialWorkspace, onApplyManufacturerFields]);
  useEffect(() => { const openAdditionalJson = (event: Event) => { const detail = (event as CustomEvent<{ targetRouteKey?: string; targetSubgroupId?: string } | undefined>).detail; setAddMoreTarget(detail?.targetRouteKey ? { targetRouteKey: detail.targetRouteKey, targetSubgroupId: detail.targetSubgroupId } : null); setAddMoreOpen(true); }; window.addEventListener("smart-product-add-more-json", openAdditionalJson); return () => window.removeEventListener("smart-product-add-more-json", openAdditionalJson); }, []);
  const transferAndClearImages = (pendingImages: Array<{ previewUrl: string }>) => {
    if (restoreAppliedJson !== undefined) lastAppliedJson.current = rawJson;
    const transferred = new Set(pendingImages.map((image) => image.previewUrl));
    Object.values(stagedImagesRef.current).forEach((image) => { if (!transferred.has(image.previewUrl)) URL.revokeObjectURL(image.previewUrl); });
    stagedImagesRef.current = {}; setStagedImages({}); clearReview();
  };
  const changeStagedImage: ReviewImageChange = (sourceKey, rowId, image) => {
    setStagedImages((current) => {
      const next = updateStagedReviewedRowImage(current, sourceKey, rowId, image, URL.revokeObjectURL);
      stagedImagesRef.current = next;
      return next;
    });
    setReviewIsDirty(true); setConflicts([]);
  };
  const validate = () => {
    const { result: nextResult, finalText, wrapperRemoved: didExtractWrapper, quoteRepaired: didRepairQuotes } = parseSmartProductJsonWithFallback(rawJson);
    const effectiveRawJson = finalText ?? rawJson;
    setResult(nextResult);
    setWrapperRemoved(didExtractWrapper);
    setQuoteRepaired(didRepairQuotes);
    if (finalText) setRawJson(finalText);
    const nextDraft = nextResult.kind === "valid" && nextResult.validation.draft ? createReviewedProductTemplateDraft(nextResult.validation.draft) : null;
    setReviewedDraft(nextDraft);
    setRoutingPlan(nextDraft ? createSmartSetupReviewRouting(nextDraft) : null);
    // Images staged before "Back to JSON" stay for rows that are still in the JSON; the rest are released.
    if (nextDraft && Object.keys(stagedImagesRef.current).length) { const kept = keepStagedImagesForDraft(stagedImagesRef.current, nextDraft, URL.revokeObjectURL); stagedImagesRef.current = kept; setStagedImages(kept); }
    // Initial review-only organization: only pre-populates Base/Model visual subgroups (no explicit
    // subgroup metadata exists yet at this point), and only when at least one family label repeats.
    // The user can still freely edit/remove/reassign afterward via the existing manual controls.
    if (nextDraft) {
      setReviewedSubgroups(initialSmartSetupReviewSubgroups(nextDraft, mode));
    } else {
      setReviewedSubgroups({});
    }
    setReviewIsDirty(false);
    setConflicts([]);
    setImportCount(nextDraft ? 1 : 0);
    if (nextDraft) { const sourceId = crypto.randomUUID(); setOriginalImportedJsonSources((current) => captureInitialOriginalImportedJsonSource(current, effectiveRawJson, sourceId)); }
  };
  const [applyProblem, setApplyProblem] = useState<SmartSetupApplyProblem | null>(null);
  const requestApply = () => {
    if (!reviewedDraft || !routingPlan || !validateSmartSetupReviewRouting(reviewedDraft, routingPlan).valid || deriveSmartProductReviewCurrencyState(reviewedDraft).hasUnresolvedPricedRows || hasUnresolvedAccessoryReview(reviewedDraft) || structuralSupportUnresolvedCompatibility(reviewedDraft, routingPlan.routes, reviewedSubgroups).length > 0) return;
    const outcome = runGuardedSmartSetupApply(() => {
      const pendingImages = pendingRowImagesForSmartSetupApply(reviewedDraft, routingPlan, stagedImagesRef.current);
      const subgroupAssignments = canonicalSubgroupsForSmartSetupApply(reviewedDraft, routingPlan, reviewedSubgroups);
      const pendingSubgroupImages = pendingSubgroupImagesForSmartSetupApply(reviewedDraft, routingPlan, reviewedSubgroups, stagedImagesRef.current);
      const response = onRequestApply?.(reviewedProductTemplateDraftForApply(reviewedDraft), routingPlan, false, pendingImages, subgroupAssignments, pendingSubgroupImages, sourcePdfMeta) ?? true;
      if (Array.isArray(response)) setConflicts(response);
      // "pending" (edit-existing Save Changes): stay open until the form hands off to the update action; nothing is cleared yet.
      else { commitBrand(); /* the chosen brand reaches the editor only when Apply succeeds */ if (response !== "pending") transferAndClearImages(onRequestApply ? [...pendingImages, ...pendingSubgroupImages] : []); }
    }); // the window stays open on error; the form maps everything before it changes any state
    setApplyProblem(outcome.ok ? null : outcome.problem);
  };
  const [saveStarting, setSaveStarting] = useState(false);
  const [startSave] = useState(() => createSaveStartGate(setSaveStarting));
  const saveStatus: SmartSaveStatus = saveStarting ? { state: "saving", step: "Preparing changes..." } : saveFeedback?.status ?? { state: "idle" };
  const saving = saveStatus.state === "saving";
  const pressApply = () => { if (!saveFeedback) { requestApply(); return; } if (saving) return; saveFeedback.reset(); void startSave(requestApply); };
  // Leaving during a save keeps the staged pictures and source file: the form may still be using them.
  const closeWhileSaving = () => { if (!window.confirm(SMART_SAVE_CLOSE_CONFIRM_MESSAGE)) return; stagedImagesRef.current = {}; setStagedImages({}); clearReview(); };
  const confirmApply = () => { const outcome = runGuardedSmartSetupApply(() => { if (reviewedDraft && (deriveSmartProductReviewCurrencyState(reviewedDraft).hasUnresolvedPricedRows || hasUnresolvedAccessoryReview(reviewedDraft) || (routingPlan && structuralSupportUnresolvedCompatibility(reviewedDraft, routingPlan.routes, reviewedSubgroups).length > 0))) return; const pendingImages = reviewedDraft && routingPlan ? pendingRowImagesForSmartSetupApply(reviewedDraft, routingPlan, stagedImagesRef.current) : []; const subgroupAssignments = reviewedDraft && routingPlan ? canonicalSubgroupsForSmartSetupApply(reviewedDraft, routingPlan, reviewedSubgroups) : []; const pendingSubgroupImages = reviewedDraft && routingPlan ? pendingSubgroupImagesForSmartSetupApply(reviewedDraft, routingPlan, reviewedSubgroups, stagedImagesRef.current) : []; if (reviewedDraft && routingPlan) { onRequestApply?.(reviewedProductTemplateDraftForApply(reviewedDraft), routingPlan, true, pendingImages, subgroupAssignments, pendingSubgroupImages, sourcePdfMeta); commitBrand(); } transferAndClearImages(onRequestApply ? [...pendingImages, ...pendingSubgroupImages] : []); }); setApplyProblem(outcome.ok ? null : outcome.problem); };
  const brandId = effectiveSmartSetupBrandId(pendingBrandId, selectedBrandId);
  const commitBrand = () => { const next = smartSetupBrandToCommit(pendingBrandId, selectedBrandId); if (next) onBrandChange?.(next); };
  const chooseBrand = (next: string) => {
    if (!next || next === brandId) return;
    if (smartSetupBrandChangeNeedsConfirmation(savedBrandId, next) && !window.confirm("Change the manufacturer / brand of this saved Product Template? Its pricing is not changed, and nothing is saved until you save the template.")) return;
    setPendingBrandId(next);
  };
  const labels = getSmartSetupConflictLabels(conflicts);
  const subCategoryWarnings = reviewedDraft?.subCategories?.length && subCategoryContext ? resolveImportedSubCategories(reviewedDraft.subCategories, subCategoryContext).warnings : [];
  const validationWarnings = [...(result?.kind === "valid" ? result.validation.warnings.map((warning) => warning.message) : []), ...subCategoryWarnings];
  const routingValidation = reviewedDraft && routingPlan ? validateSmartSetupReviewRouting(reviewedDraft, routingPlan) : { valid: false, errors: [] };
  const [issuesOpen, setIssuesOpen] = useState(false);
  const summary = routingPlan ? smartSetupRoutingSummary(routingPlan).filter((item) => item.count > 0) : [];
  const currencyState = reviewedDraft ? deriveSmartProductReviewCurrencyState(reviewedDraft) : null;
  const currencyValue = currencyState?.kind === "mixed" ? "mixed" : currencyState?.hasUnresolvedPricedRows ? "" : currencyState?.currency ?? "";
  const accessoryReviewBlocked = reviewedDraft ? hasUnresolvedAccessoryReview(reviewedDraft) : false;
  // Same list Claude's draft check uses (lib/products/smart-setup-apply-gate.ts): routing, structural support, the Apply dry run, currency and accessory review.
  const blockingIssues = useMemo(() => reviewedDraft && routingPlan ? smartSetupApplyBlockingIssues(reviewedDraft, routingPlan, reviewedSubgroups) : [], [reviewedDraft, routingPlan, reviewedSubgroups]);
  // When many issues come from one wrong destination, show that cause once with a one-click fix.
  const rootCauses = useMemo(() => reviewedDraft && routingPlan && blockingIssues.length ? smartSetupRootCauses(reviewedDraft, routingPlan, reviewedSubgroups) : { causes: [], fixAll: null, explainedIssueTexts: [] as string[] }, [reviewedDraft, routingPlan, reviewedSubgroups, blockingIssues.length]);
  const fixAllRootCauses = () => { if (!rootCauses.fixAll) return; setRoutingPlan(rootCauses.fixAll); setReviewIsDirty(true); setConflicts([]); };
  const addMoreTargetRoute = addMoreTarget ? routingPlan?.routes.find((route) => route.key === addMoreTarget.targetRouteKey) : undefined;
  const addMoreTargetSubgroup = addMoreTarget?.targetSubgroupId ? (reviewedSubgroups[addMoreTarget.targetRouteKey] ?? []).find((subgroup) => subgroup.id === addMoreTarget.targetSubgroupId) : undefined;
  const addMoreTargetLabel = addMoreTargetRoute ? (addMoreTargetSubgroup ? `${addMoreTargetRoute.groupName} - ${addMoreTargetSubgroup.subgroup_name}` : addMoreTargetRoute.groupName) : undefined;
  const overrideCurrency = (currency: ProductTemplateDraftCurrency) => { if (!reviewedDraft) return; setReviewedDraft(applySmartProductReviewCurrencyOverride(reviewedDraft, currency)); setReviewIsDirty(true); setConflicts([]); };

  // A draft Claude saved: check it as soon as it is pasted and place Claude's photos on their rows. The window stays
  // open so the person can review it (Try a configuration included) and press Apply; nothing is saved here.
  const draftAuto = useRef<{ validated: boolean; imagesPlaced: boolean }>({ validated: false, imagesPlaced: false });
  const [draftImagesState, setDraftImagesState] = useState<{ done: boolean; placed: number; failed: number }>({ done: false, placed: 0, failed: 0 });
  useEffect(() => {
    if (draftAuto.current.validated || !initialRawJson || !open || rawJson !== initialRawJson) return;
    draftAuto.current.validated = true;
    validate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRawJson, open, rawJson]);
  useEffect(() => {
    if (!draftAuto.current.validated || draftAuto.current.imagesPlaced || !reviewedDraft) return;
    draftAuto.current.imagesPlaced = true;
    const wanted = draftImages ?? [];
    if (!wanted.length) { setDraftImagesState({ done: true, placed: 0, failed: 0 }); return; }
    const targets = sourceCropTargets(reviewedDraft, reviewedSubgroups);
    void Promise.all(wanted.map(async (image) => {
      const target = targets.find((item) => item.rowId === image.rowId);
      if (!target) return false;
      try {
        const response = await fetch(image.url);
        if (!response.ok) return false;
        const blob = await response.blob();
        const extension = blob.type === "image/png" ? "png" : blob.type === "image/jpeg" ? "jpg" : "webp";
        const file = new File([blob], `claude-${target.rowId}.${extension}`, { type: blob.type || "image/webp" });
        changeStagedImage(target.sourceKey, target.rowId, { file, previewUrl: URL.createObjectURL(file), sourceKey: target.sourceKey, sourceRowId: target.rowId });
        return true;
      } catch {
        return false;
      }
    })).then((results) => setDraftImagesState({ done: true, placed: results.filter(Boolean).length, failed: results.filter((ok) => !ok).length }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewedDraft, reviewedSubgroups, draftImages]);
  const editMode = mode === "edit_existing";
  const [savedRowPictures, setSavedRowPictures] = useState<Record<string, ProductTemplateRowReferencePreview>>({});
  useEffect(() => {
    if (!editMode || !templateId) return;
    let active = true;
    listProductTemplateRowReferences(templateId)
      .then((references) => { if (active) setSavedRowPictures(Object.fromEntries(references.map((reference) => [productTemplateRowReferenceKey(reference.pricingType, reference.groupId, reference.rowId), reference]))); })
      .catch((error) => { console.error("SMART SETUP SAVED ROW PICTURES LOAD ERROR", error); });
    return () => { active = false; };
  }, [editMode, templateId]);
  const applyClaudeChanges = async (nextDraft: ProductTemplateDraft | null, images: Array<{ rowId: string; url: string; sourceKey: string }>, rules: ApplicabilityResult[] = []) => {
    if (rules.length && reviewedDraft) {
      // Rules live on the option group and on its review route; Save Changes reads the route.
      const base = structuredClone(nextDraft ?? reviewedDraft);
      base.optionGroups = base.optionGroups.map((group) => { const rule = rules.find((item) => item.groupId === group.id); return rule ? { ...group, conditionalConfiguration: rule.conditionalConfiguration } : group; });
      nextDraft = base;
      setRoutingPlan((current) => current ? { ...current, routes: current.routes.map((route) => { const rule = rules.find((item) => route.key === `option:${item.groupId}`); return rule ? { ...route, accessory: rule.accessory } : route; }) } : current);
    }
    if (nextDraft) { setReviewedDraft(nextDraft); setReviewIsDirty(true); setConflicts([]); }
    const results = await Promise.all(images.map(async (image) => {
      try {
        const response = await fetch(image.url);
        if (!response.ok) return false;
        const blob = await response.blob();
        const extension = blob.type === "image/png" ? "png" : blob.type === "image/jpeg" ? "jpg" : "webp";
        const file = new File([blob], `claude-${image.rowId}.${extension}`, { type: blob.type || "image/webp" });
        changeStagedImage(image.sourceKey, image.rowId, { file, previewUrl: URL.createObjectURL(file), sourceKey: image.sourceKey, sourceRowId: image.rowId });
        return true;
      } catch {
        return false;
      }
    }));
    return { placed: results.filter(Boolean).length, failed: results.filter((ok) => !ok).length };
  };
  const startGeneralImport = (workspace = loadInitialWorkspace?.(), openAddMore = true) => { saveFeedback?.reset(); setRulesUpdatedCount(0); setRulesDialogOpen(false); if (workspace) { setReviewedDraft(createReviewedProductTemplateDraft(workspace.draft)); setRoutingPlan(workspace.plan); setReviewedSubgroups(workspace.subgroups ?? {}); setSourcePdfMeta(workspace.sourcePdfStoragePath || workspace.sourcePdfFileName ? { sourcePdfStoragePath: workspace.sourcePdfStoragePath, sourcePdfFileName: workspace.sourcePdfFileName } : undefined); setImportCount(1); setReviewIsDirty(false); setOpen(true); setAddMoreOpen(openAddMore); return; } setOpen(true); };
  // A Claude "changes" draft: open Edit in Smart Setup once (next tick: the form's hidden fields fill in after its first render).
  // The parent passes new function and object props on every render, so the latest ones are read from refs and the
  // opening is retried a few times (every 250 ms, about 5 s) until the form can hand over its workspace.
  const claudeChangesOpened = useRef(false);
  const latestLoadWorkspace = useRef(loadInitialWorkspace);
  const latestStartImport = useRef<((workspace: SmartSetupWorkspace) => void) | null>(null);
  useEffect(() => { latestLoadWorkspace.current = loadInitialWorkspace; latestStartImport.current = (workspace) => startGeneralImport(workspace, false); });
  const hasClaudeChanges = Boolean(claudeChanges);
  useEffect(() => {
    if (claudeChangesOpened.current || !hasClaudeChanges || !editMode) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      const workspace = latestLoadWorkspace.current?.();
      if (workspace && latestStartImport.current) { claudeChangesOpened.current = true; latestStartImport.current(workspace); }
      if (claudeChangesOpened.current || tries >= 20) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [hasClaudeChanges, editMode]);
  const openImporter = () => { if (editMode) { const workspace = loadInitialWorkspace?.(); if (workspace) startGeneralImport(workspace, false); return; } if (loadInitialWorkspace && onApplyManufacturerPrices) { const workspace = loadInitialWorkspace(); if (workspace) { setScopeWorkspace(workspace); setScopeOpen(true); return; } } if (restoreAppliedJson) setRawJson(lastAppliedJson.current); startGeneralImport(); };
  if (scopeOpen && scopeWorkspace) return <><button type="button" onClick={openImporter} className="rounded-md border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-900">{buttonLabel}</button><div role="dialog" aria-modal="true" aria-label="Choose AI JSON update scope" className="fixed inset-0 z-[75] flex items-center justify-center bg-zinc-950/50 p-4"><div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"><div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">Add / Update from AI JSON</h2><p className="mt-1 text-sm text-zinc-600">Choose how the incoming ProductTemplateDraft should be reviewed.</p></div><button type="button" onClick={() => { setScopeOpen(false); setScopeWorkspace(null); }} className="text-sm font-semibold text-zinc-700">Cancel</button></div><div className="mt-4 grid gap-3"><button type="button" onClick={() => { setScopeOpen(false); startGeneralImport(scopeWorkspace); setScopeWorkspace(null); }} className="rounded-lg border border-zinc-200 p-4 text-left"><span className="block text-sm font-semibold">Import / Add Data</span><span className="mt-1 block text-xs text-zinc-500">Use Add, Merge, Skip, routing, and full editable review.</span></button><button type="button" onClick={() => { setScopeOpen(false); setPricesOnlyOpen(true); }} className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-left"><span className="block text-sm font-semibold text-emerald-950">Prices Only</span><span className="mt-1 block text-xs text-emerald-800">Compare and apply selected numeric price fields while locking all other data.</span></button>{onApplyManufacturerFields ? <button type="button" onClick={() => { setScopeOpen(false); setSelectedSectionsOpen(true); }} className="rounded-lg border border-sky-200 bg-sky-50 p-4 text-left"><span className="block text-sm font-semibold text-sky-950">Selected Sections</span><span className="mt-1 block text-xs text-sky-800">Review and explicitly accept individual fields in selected sections.</span></button> : null}</div></div></div></>;
  if (pricesOnlyOpen && scopeWorkspace && onApplyManufacturerPrices) return <><button type="button" onClick={openImporter} className="rounded-md border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-900">{buttonLabel}</button><ManufacturerPriceUpdateDialog initialRawJson={pricesDraftJson} current={scopeWorkspace} historyBrandId={priceHistoryBrandId} onApply={onApplyManufacturerPrices} onClose={() => { setPricesOnlyOpen(false); setScopeWorkspace(null); setPricesDraftJson(undefined); }} /></>;
  if (selectedSectionsOpen && scopeWorkspace && onApplyManufacturerFields) return <><button type="button" onClick={openImporter} className="rounded-md border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-900">{buttonLabel}</button><ManufacturerSelectedSectionsDialog current={scopeWorkspace} initialRawJson={sectionsDraftJson} onApply={onApplyManufacturerFields} onClose={() => { setSelectedSectionsOpen(false); setScopeWorkspace(null); setSectionsDraftJson(undefined); }} /></>;
  const cropAvailability = !editMode ? true : editCropReady && reviewedDraft ? new Set(editSourceCropTargets(reviewedDraft, reviewedSubgroups).map((target) => reviewedRowImageKey(target.sourceKey, target.rowId))) : false;
  return <SmartSetupCropAvailableContext.Provider value={cropAvailability}><SmartSetupSavedPicturesContext.Provider value={savedRowPictures}><><button type="button" onClick={openImporter} className="rounded-md border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-900">{buttonLabel}</button>{open ? <div role="dialog" aria-modal="true" aria-label="Smart Product Setup" className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-zinc-950/40 p-3 sm:p-4"><div className="flex max-h-[92vh] w-[95vw] max-w-none flex-col overflow-hidden rounded-xl bg-zinc-50 shadow-xl"><div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white px-5 py-4 shadow-sm"><div><h2 className="text-lg font-semibold">Smart Product Setup</h2>{editMode ? <p className="text-sm font-medium text-zinc-700">Editing: {templateName || "Product Template"}</p> : null}{reviewedDraft ? <div className="mt-1 flex flex-wrap items-end gap-3"><p className="pb-2 text-xs text-zinc-500">{editMode ? "Editing saved template data" : `Imported JSON sources: ${importCount}`}</p><label className="text-xs font-medium text-zinc-700">Currency<select aria-label="Imported pricing currency" value={currencyValue} onChange={(event) => { const value = event.target.value; if (value && value !== "mixed") overrideCurrency(value as ProductTemplateDraftCurrency); }} className="ml-2 h-8 rounded-md border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-700"><option value="">Select currency</option>{currencyState?.kind === "mixed" ? <option value="mixed" disabled>Mixed currencies</option> : null}{currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}</select><span className="mt-1 block text-[10px] font-normal text-zinc-500">Label only; prices are not converted.</span></label>{brands.length ? <label className="text-xs font-medium text-zinc-700">Manufacturer / Brand<select aria-label="Manufacturer / Brand" value={brandId} onChange={(event) => chooseBrand(event.target.value)} className="ml-2 h-8 rounded-md border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-700"><option value="" disabled={Boolean(brandId)}>Select brand</option>{brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select>{jsonManufacturerHint(reviewedDraft.template.supplierName, brands.find((brand) => brand.id === brandId)?.name) ? <span className="mt-1 block text-[10px] font-normal text-zinc-500">JSON manufacturer: {jsonManufacturerHint(reviewedDraft.template.supplierName, brands.find((brand) => brand.id === brandId)?.name)} (not applied)</span> : null}</label> : null}</div> : null}</div><div className="flex items-center gap-2">{reviewedDraft && routingPlan ? <button type="button" disabled={saving} onClick={() => setAddMoreOpen(true)} className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50">+ Add More JSON</button> : null}{editMode && reviewedDraft && routingPlan ? <button type="button" disabled={saving} onClick={() => setRulesDialogOpen(true)} className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50">Update Rules from JSON</button> : null}<button type="button" onClick={() => { if (saving) { closeWhileSaving(); return; } (editMode ? backToTemplate : close)(); }} className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50">Close</button></div></div>{reviewedDraft && routingPlan ? <div data-smart-review-scroll className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">{initialRawJson && rawJson === initialRawJson ? <p className="rounded-md border border-emerald-400 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-950" role="status">Draft from Claude, already checked{draftImagesState.placed ? `, ${draftImagesState.placed} photo${draftImagesState.placed === 1 ? "" : "s"} placed` : ""}{draftImagesState.failed ? `, ${draftImagesState.failed} photo${draftImagesState.failed === 1 ? "" : "s"} could not be placed` : ""}. Review it here, then press Apply to Product Template.</p> : null}{editMode && claudeChanges ? <ClaudeTemplateChangesPanel changes={claudeChanges} draft={reviewedDraft} plan={routingPlan} savedPictures={savedRowPictures} onUse={applyClaudeChanges} /> : null}<SmartSetupConfigurationPreview draft={reviewedDraft} plan={routingPlan} /><SmartRoutingReview draft={reviewedDraft} images={stagedImages} onImageChange={changeStagedImage} plan={routingPlan} subgroups={reviewedSubgroups} onSubgroupsChange={(next) => { setReviewedSubgroups(next); setReviewIsDirty(true); setConflicts([]); }} onChange={(plan) => { setRoutingPlan(plan); setReviewIsDirty(true); setConflicts([]); }} /><SmartProductReview imageHints={imageHints} editMode={editMode} onCropAvailabilityChange={editMode ? setEditCropReady : undefined} focus={focus} draft={reviewedDraft} originalImportedJsonSources={originalImportedJsonSources} images={stagedImages} onSourcePdfChange={setSourcePdfMeta} onImageChange={changeStagedImage} onChange={(draft) => { setReviewedDraft(draft); setReviewIsDirty(true); setConflicts([]); }} validationWarnings={validationWarnings}
              plan={routingPlan}
              onPlanChange={(nextPlan) => { setRoutingPlan(nextPlan); setReviewIsDirty(true); setConflicts([]); }}
              subgroups={reviewedSubgroups}
              onSubgroupsChange={(nextSubgroups) => { setReviewedSubgroups(nextSubgroups); setReviewIsDirty(true); setConflicts([]); }}
            /></div> : <div className="min-h-0 flex-1 overflow-y-auto p-5"><textarea value={rawJson} onChange={(event) => { setRawJson(event.target.value); setResult(null); setQuoteRepaired(false); setWrapperRemoved(false); setReviewedDraft(null); setRoutingPlan(null); setReviewIsDirty(false); }} className="min-h-72 w-full rounded-md border border-zinc-300 bg-white p-3 font-mono text-xs" aria-label="AI JSON" /><SyntaxRepairNotice result={result} /><ParseFallbackNotice quoteRepaired={quoteRepaired} wrapperRemoved={wrapperRemoved} />{result && result.kind !== "valid" ? <ValidationErrorPanel rawJson={rawJson} result={result} /> : null}<button type="button" onClick={validate} className="mt-3 rounded-md bg-emerald-900 px-3 py-2 text-sm font-semibold text-white">Validate JSON</button></div>}{reviewedDraft && routingPlan ? <div className="shrink-0 space-y-3 border-t border-zinc-200 bg-white p-4 shadow-[0_-2px_8px_rgba(0,0,0,0.05)] sm:p-5">{rulesUpdatedCount ? <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">Rules updated in {rulesUpdatedCount} group{rulesUpdatedCount === 1 ? "" : "s"}. Press Save Changes to keep them.</p> : null}{conflicts.length ? <SmartSetupSupplierVerification key={brandId} draft={reviewedDraft} routingPlan={routingPlan} brandId={brandId} templateId={editMode ? templateId : undefined} /> : null}{conflicts.length ? <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm"><p className="font-semibold">Replace existing pricing data?</p><p className="mt-1">The reviewed draft contains data for sections that already contain existing/unsaved values:</p><ul className="mt-2 list-disc pl-5">{labels.map((label) => <li key={label}>{label}</li>)}</ul><p className="mt-2">Nothing will be saved until you manually select Save Template.</p>{applyProblem ? <div role="alert" className="mt-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800"><p className="font-semibold">{applyProblem.message}</p><p className="mt-1">The window is still open and nothing was changed.</p>{applyProblem.details !== applyProblem.message ? <details className="mt-1"><summary className="cursor-pointer">Details</summary><p className="mt-1 break-words font-mono">{applyProblem.details}</p></details> : null}</div> : null}<div className="mt-3 flex justify-end gap-2"><button type="button" onClick={() => setConflicts([])} className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-semibold">Cancel</button><button type="button" onClick={confirmApply} className="rounded-md bg-emerald-900 px-3 py-2 text-sm font-semibold text-white">Continue</button></div></div> : <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] lg:items-center"><div className="max-h-48 min-w-0 overflow-y-auto"><SmartSetupSupplierVerification key={brandId} draft={reviewedDraft} routingPlan={routingPlan} brandId={brandId} templateId={editMode ? templateId : undefined} /></div><div className="min-w-0"><p className="text-xs font-semibold text-zinc-700">Apply summary</p><p className="mt-1 text-xs text-zinc-600">{summary.map((item) => `${item.count}  ->  ${destinationLabels[item.destination]}`).join("  -  ")}</p>{applyProblem ? <div role="alert" className="mt-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800"><p className="font-semibold">{applyProblem.message}</p><p className="mt-1">The window is still open and nothing was changed.</p>{applyProblem.details !== applyProblem.message ? <details className="mt-1"><summary className="cursor-pointer">Details</summary><p className="mt-1 break-words font-mono">{applyProblem.details}</p></details> : null}</div> : null}{blockingIssues.length ? <div className="mt-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs" role="status"><p className="font-semibold text-red-700">Cannot apply — {blockingIssues.length} issue{blockingIssues.length === 1 ? "" : "s"} need{blockingIssues.length === 1 ? "s" : ""} attention <button type="button" aria-expanded={issuesOpen} onClick={() => setIssuesOpen((open) => !open)} className="ml-1 rounded-md border border-red-300 bg-white px-2 py-0.5 font-semibold text-red-800">{issuesOpen ? "Hide issues" : "Review issues"}</button></p><p className="mt-1 text-zinc-600">Apply is blocked by {blockingIssues.length} unresolved issue{blockingIssues.length === 1 ? "" : "s"}.</p>{rootCauses.causes.length ? <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-amber-900" data-testid="smart-setup-root-causes"><p className="font-semibold">Main cause{rootCauses.causes.length === 1 ? "" : "s"}</p><ul className="mt-1 space-y-1">{rootCauses.causes.map((cause) => <li key={cause.text}>{cause.text} <span className="text-zinc-600">({cause.explainedIssueCount} issue{cause.explainedIssueCount === 1 ? "" : "s"})</span></li>)}</ul>{rootCauses.fixAll ? <button type="button" onClick={fixAllRootCauses} className="mt-2 rounded-md bg-amber-700 px-3 py-1 font-semibold text-white">Fix all</button> : null}</div> : null}{issuesOpen ? <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded border border-red-200 bg-red-50 p-2">{blockingIssues.filter((issue) => !rootCauses.explainedIssueTexts.includes(issue.text)).map((issue) => { const route = issue.routeKey ? routingPlan.routes.find((item) => item.key === issue.routeKey) : null; return <li key={issue.text} className="flex items-start justify-between gap-2 text-red-800"><span>{route ? <span className="block font-semibold">{route.sourceName}</span> : null}{issue.text}</span>{route ? <button type="button" onClick={() => { if (!revealSmartSetupGroup(document, route.key)) setIssuesOpen(true); }} className="shrink-0 rounded border border-red-300 bg-white px-2 py-0.5 font-semibold">Go to group</button> : null}</li>; })}</ul> : null}</div> : <p className="mt-2 text-xs font-semibold text-emerald-700" role="status">✓ Ready to apply</p>}</div><div className="flex flex-wrap gap-2 lg:justify-end"><button type="button" disabled={saving} onClick={() => { if ((reviewIsDirty || importCount > 1) && !window.confirm("Discard the current reviewed and merged workspace? Subgroup assignments will be discarded. Staged images are kept for rows that are still in the JSON when you check it again.")) return; setReviewedSubgroups({}); setReviewedDraft(null); setRoutingPlan(null); setReviewIsDirty(false); setResult(null); setQuoteRepaired(false); setWrapperRemoved(false); }} className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold text-zinc-900 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50">Back to JSON</button>{editMode ? <button type="button" disabled={saving} onClick={backToTemplate} className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold text-zinc-800 disabled:cursor-not-allowed disabled:opacity-50">Back to Template</button> : null}<SmartSetupSaveButton saving={saving} blocked={!routingValidation.valid || Boolean(currencyState?.hasUnresolvedPricedRows) || accessoryReviewBlocked || blockingIssues.length > 0} onPress={pressApply} className="rounded-md bg-emerald-900 px-3 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{editMode && saveFeedback ? "Save Changes" : "Apply to Product Template"}</SmartSetupSaveButton>{saveFeedback ? <SmartSetupSaveNotice status={saveStatus} /> : null}</div></div>}</div> : null}</div></div> : null}{rulesDialogOpen && reviewedDraft && routingPlan ? <SmartRulesUpdateDialog draft={reviewedDraft} plan={routingPlan} parse={parseSmartProductJsonWithFallback} renderParseProblems={(text, outcome) => <><SyntaxRepairNotice result={outcome.result} /><ParseFallbackNotice quoteRepaired={outcome.quoteRepaired} wrapperRemoved={outcome.wrapperRemoved} />{outcome.result.kind !== "valid" ? <ValidationErrorPanel rawJson={text} result={outcome.result} /> : null}</>} onClose={() => setRulesDialogOpen(false)} onApply={(draft, plan, updatedCount) => { setReviewedDraft(draft); setRoutingPlan(plan); setReviewIsDirty(true); setConflicts([]); setRulesUpdatedCount(updatedCount); setRulesDialogOpen(false); }} /> : null}{addMoreOpen && reviewedDraft && routingPlan ? <AdditionalJsonDialog currentDraft={reviewedDraft} currentPlan={routingPlan} targetRouteKey={addMoreTarget?.targetRouteKey} targetSubgroupId={addMoreTarget?.targetSubgroupId} targetLabel={addMoreTargetLabel} onClose={() => { setAddMoreOpen(false); setAddMoreTarget(null); }} onAdd={(draft, plan, acceptedRawJson, partialExtraction, addedRowsByTarget) => {
              setReviewedDraft(draft); setRoutingPlan(plan);
              // Targeted "+ Import More JSON" into a family: flat Base/Model and native System groups; system_base rows never join a family.
              const targetedKey = addMoreTarget?.targetSubgroupId && (addMoreTarget.targetRouteKey === "base_model:rows" || addMoreTarget.targetRouteKey.startsWith("base_model_group:")) ? addMoreTarget.targetRouteKey : null;
              if (targetedKey) {
                const systemIds = new Set(draft.pricing.baseModelRows.flatMap((row) => row.role === "system_base" ? [row.id] : []));
                const newRowIds = (addedRowsByTarget[targetedKey] ?? []).filter((id) => !systemIds.has(id));
                if (newRowIds.length) setReviewedSubgroups((current) => ({ ...current, [targetedKey]: (current[targetedKey] ?? []).map((subgroup) => subgroup.id === addMoreTarget?.targetSubgroupId ? { ...subgroup, row_ids: [...new Set([...subgroup.row_ids, ...newRowIds])] } : subgroup) }));
              }
              // Untargeted Add More into a native group: new rows join a matching family (or a new one when several share it); otherwise they stay in Other models.
              Object.entries(addedRowsByTarget).forEach(([key, ids]) => { if (!key.startsWith("base_model_group:") || key === targetedKey || !ids.length) return; setReviewedSubgroups((current) => ({ ...current, [key]: assignNewRowsToNativeFamilies(current[key] ?? [], draftBaseModelGroupRows(draft.pricing, key.slice("base_model_group:".length)), ids) })); });
              setOriginalImportedJsonSources((current) => appendOriginalImportedJsonSource(current, acceptedRawJson, crypto.randomUUID())); setImportCount((count) => count + 1); setReviewIsDirty(true); setConflicts([]); setAddMoreOpen(false); setAddMoreTarget(null);
            }} /> : null}</></SmartSetupSavedPicturesContext.Provider></SmartSetupCropAvailableContext.Provider>;
}
