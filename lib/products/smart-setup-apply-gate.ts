import type { ProductTemplateDraft } from "./product-template-draft";
import { baseModelGroupRouteKey, draftBaseModelGroupIds, draftBaseModelGroupRows, draftUngroupedBaseModelRows } from "./base-model-draft-groups";
import { inferBaseModelVisualSubgroups, inferNativeMainProductFamilies } from "./smart-product-base-model-auto-subgroups";
import { ACCESSORY_REVIEW_REQUIRED_MESSAGE, createReviewedProductTemplateDraft, deriveSmartProductReviewCurrencyState, hasUnresolvedAccessoryReview, reviewedProductTemplateDraftForApply } from "./smart-product-review";
import { smartSetupBlockingIssues, type SmartSetupBlockingIssue } from "./smart-product-review-issues";
import { createSmartSetupReviewRouting, validateSmartSetupReviewRouting, type SmartSetupReviewRoutingPlan } from "./smart-product-review-routing";
import { canonicalSubgroupsForSmartSetupApply, type SmartReviewedPricingSubgroups } from "./smart-product-row-images";
import { describeSmartSetupApplyError, previewSmartSetupApply } from "./smart-setup-apply-preview";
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

/** Same checks, in the same order, that disable Apply on the Smart Setup screen. `draft` is the reviewed draft. */
export function smartSetupApplyBlockingIssues(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan, subgroups: SmartReviewedPricingSubgroups): SmartSetupBlockingIssue[] {
  const routing = validateSmartSetupReviewRouting(draft, plan);
  const structural = structuralSupportUnresolvedCompatibility(draft, plan.routes, subgroups)
    .map((entry) => `${plan.routes.find((route) => route.key === `option:${entry.groupId}`)?.sourceName ?? "Structural Support"} has an unresolved Compatible Main Products target on "${entry.itemLabel}".`);
  // Dry run of Apply: the same mapping, only once routing itself is valid.
  let preview: ReturnType<typeof previewSmartSetupApply> = null;
  if (routing.valid) {
    try { preview = previewSmartSetupApply(reviewedProductTemplateDraftForApply(draft), plan, canonicalSubgroupsForSmartSetupApply(draft, plan, subgroups)); }
    catch (error) { preview = describeSmartSetupApplyError(error); }
  }
  const previewMessages = preview ? [preview.message === preview.details ? preview.message : `${preview.message} Details: ${preview.details}`] : [];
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
  return { draft, plan, issues: smartSetupApplyBlockingIssues(draft, plan, initialSmartSetupReviewSubgroups(draft, mode)) };
}
