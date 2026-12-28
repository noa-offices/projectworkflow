import type { ProductTemplateDraft } from "./product-template-draft";
import { baseModelGroupRouteKey, draftBaseModelGroupIds, draftBaseModelGroupRows, draftUngroupedBaseModelRows } from "./base-model-draft-groups";
import { inferBaseModelVisualSubgroups, inferNativeMainProductFamilies } from "./smart-product-base-model-auto-subgroups";
import { ACCESSORY_REVIEW_REQUIRED_MESSAGE, createReviewedProductTemplateDraft, deriveSmartProductReviewCurrencyState, hasUnresolvedAccessoryReview, reviewedProductTemplateDraftForApply } from "./smart-product-review";
import { smartSetupBlockingIssues, type SmartSetupBlockingIssue } from "./smart-product-review-issues";
import { createSmartSetupReviewRouting, validateSmartSetupReviewRouting, type SmartSetupReviewRoutingPlan } from "./smart-product-review-routing";
import { canonicalSubgroupsForSmartSetupApply, type SmartReviewedPricingSubgroups } from "./smart-product-row-images";
import { describeSmartSetupApplyError, mapSmartDraftForApply, type SmartSetupApplyProblem } from "./smart-setup-apply-preview";
import { smartSetupLostRowMessages, smartSetupRowAccounting, type SmartSetupRowAccounting } from "./smart-setup-row-accounting";
import { structuralSupportUnresolvedCompatibility } from "./structural-support-compatibility";

/**
 * The one list of problems that blocks Smart Setup Apply. The Apply screen and Claude's draft check
 * (check_product_json / save_product_draft) both use it, so a draft that passes the check opens with
 * nothing to clear by hand.
 */

/** Review-only Base / Model visual subgroups Smart Setup starts with right after a JSON is checked. */
export function initialSmartSetupReviewSubgroups(draft: ProductTemplateDraft, mode: "import" | "edit_existing" = "import"): SmartReviewedPricingSubgroups {
  const baseModelRows = draftUngroupedBaseModelRows(draft.pricing);
  return {
    "base_model:rows": mode === "edit_existing"
      ? inferBaseModelVisualSubgroups(baseModelRows)
      : inferBaseModelVisualSubgroups(baseModelRows, undefined, { includeSingleRowFamilies: true }),
    ...Object.fromEntries(draftBaseModelGroupIds(draft.pricing).map((groupId) => [baseModelGroupRouteKey(groupId), inferNativeMainProductFamilies(draftBaseModelGroupRows(draft.pricing, groupId))])),
  };
}

/** Runs Apply's own mapping without changing anything, and counts the rows it would put in the template. */
export function smartSetupApplyDryRun(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan, subgroups: SmartReviewedPricingSubgroups): { problem: SmartSetupApplyProblem | null; accounting: SmartSetupRowAccounting | null; mapped: ReturnType<typeof mapSmartDraftForApply> | null } {
  try {
    const mapped = mapSmartDraftForApply(reviewedProductTemplateDraftForApply(draft), plan, canonicalSubgroupsForSmartSetupApply(draft, plan, subgroups));
    return { problem: null, accounting: smartSetupRowAccounting(draft, plan, mapped), mapped };
  } catch (error) { return { problem: describeSmartSetupApplyError(error), accounting: null, mapped: null }; }
}

/** Same checks, in the same order, that disable Apply on the Smart Setup screen. `draft` is the reviewed draft. */
export function smartSetupApplyBlockingIssues(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan, subgroups: SmartReviewedPricingSubgroups): SmartSetupBlockingIssue[] {
  const routing = validateSmartSetupReviewRouting(draft, plan);
  const structural = structuralSupportUnresolvedCompatibility(draft, plan.routes, subgroups)
    .map((entry) => `${plan.routes.find((route) => route.key === `option:${entry.groupId}`)?.sourceName ?? "Structural Support"} has an unresolved Compatible Main Products target on "${entry.itemLabel}".`);
  // Dry run of Apply: the same mapping, only once routing itself is valid.
  const { problem: preview, accounting } = routing.valid ? smartSetupApplyDryRun(draft, plan, subgroups) : { problem: null, accounting: null };
  const previewMessages = preview ? [preview.message === preview.details ? preview.message : `${preview.message} Details: ${preview.details}`] : [];
  // Rows that are not set to Skip but would not reach the template block Apply, by name.
  if (accounting) previewMessages.push(...smartSetupLostRowMessages(accounting));
  return smartSetupBlockingIssues({
    routes: plan.routes,
    routingErrors: [...routing.errors, ...structural, ...previewMessages],
    currencyBlocked: deriveSmartProductReviewCurrencyState(draft).hasUnresolvedPricedRows,
    accessoryReviewMessage: hasUnresolvedAccessoryReview(draft) ? ACCESSORY_REVIEW_REQUIRED_MESSAGE : null,
  });
}

/** What Apply would show for a freshly opened draft: the reviewed draft with its default routing and subgroups. */
export function smartSetupDraftApplyCheck(parsedDraft: ProductTemplateDraft, mode: "import" | "edit_existing" = "import") {
  const draft = createReviewedProductTemplateDraft(parsedDraft);
  const plan = createSmartSetupReviewRouting(draft);
  const subgroups = initialSmartSetupReviewSubgroups(draft, mode);
  const issues = smartSetupApplyBlockingIssues(draft, plan, subgroups);
  const dryRun = validateSmartSetupReviewRouting(draft, plan).valid ? smartSetupApplyDryRun(draft, plan, subgroups) : { problem: null, accounting: null, mapped: null };
  return { draft, plan, issues, accounting: dryRun.accounting, mapped: dryRun.mapped };
}
