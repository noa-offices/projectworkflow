import { LEGACY_BASE_MODEL_GROUP_ID } from "./base-model-pricing-groups";
import { baseModelGroupRouteKey } from "./base-model-draft-groups";
import type { ProductTemplateDraft } from "./product-template-draft";
import { createSmartSetupReviewRouting, smartReviewRuleTarget, smartRouteDestinationBlockReason, smartRouteWithDestination, type SmartReviewDestination, type SmartReviewRoute, type SmartSetupReviewRoutingPlan } from "./smart-product-review-routing";
import type { SmartReviewedPricingSubgroups } from "./smart-product-row-images";
import { smartSetupApplyBlockingIssues } from "./smart-setup-apply-gate";

/**
 * Many Apply errors often come from one wrong destination (Enosi: 3 desk matrices set to Accessory gave
 * 9 errors). This finds those destinations, says once what to change, and builds the one-click "Fix all".
 * A fix only changes a group's destination to one the group supports; it never changes prices, rows or rules.
 */
export const SMART_DESTINATION_LABELS: Record<SmartReviewDestination, string> = {
  base_model: "Base / Model Pricing", workstation: "Workstation Pricing", category_matrix: "Category / Matrix Pricing",
  modular: "Modular Pricing", accessory: "Accessory / Configuration", skip: "Skip / Do Not Apply",
};

type RouteFix = { key: string; name: string; from: SmartReviewDestination; to: SmartReviewDestination; reason: "unsupported" | "pointed_at" };
export type SmartSetupRootCause = { text: string; routeKeys: string[]; explainedIssueCount: number };
export type SmartSetupRootCauseReport = { causes: SmartSetupRootCause[]; fixAll: SmartSetupReviewRoutingPlan | null; explainedIssueTexts: string[] };

const canUse = (draft: ProductTemplateDraft, route: SmartReviewRoute, destination: SmartReviewDestination) => smartRouteDestinationBlockReason(draft, route, destination) === null;

/** Route that owns the rows a rule target points at, and the destination that target needs. */
function targetRoute(plan: SmartSetupReviewRoutingPlan, target: { kind: string; group_id: string }): { route: SmartReviewRoute; needs: SmartReviewDestination } | null {
  const find = (key: string) => plan.routes.find((route) => route.key === key);
  if (target.kind === "price_matrix") { const route = find(`matrix:${target.group_id}`); return route ? { route, needs: "category_matrix" } : null; }
  if (target.kind === "modular") { const route = find(`modular:${target.group_id}`); return route ? { route, needs: "modular" } : null; }
  if (target.kind === "base_model") {
    const route = target.group_id === LEGACY_BASE_MODEL_GROUP_ID ? find("base_model:rows") : find(baseModelGroupRouteKey(target.group_id)) ?? find(`matrix:${target.group_id}`) ?? find(`option:${target.group_id}`);
    return route ? { route, needs: "base_model" } : null;
  }
  return null;
}

function routeFixes(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan): RouteFix[] {
  const fixes = new Map<string, RouteFix>();
  // 1. Groups that other groups' rules point at must be routed where those rows can be targeted.
  plan.routes.forEach((route) => {
    if (route.destination !== "accessory") return;
    route.accessory?.rules.forEach((rule) => {
      const target = smartReviewRuleTarget(rule);
      const owner = target ? targetRoute(plan, target) : null;
      if (!owner || owner.route.destination === owner.needs || fixes.has(owner.route.key) || !canUse(draft, owner.route, owner.needs)) return;
      fixes.set(owner.route.key, { key: owner.route.key, name: owner.route.sourceName, from: owner.route.destination, to: owner.needs, reason: "pointed_at" });
    });
  });
  // 2. Groups set to a destination they cannot use go back to the default their data shape gives.
  const defaults = new Map(createSmartSetupReviewRouting(draft).routes.map((route) => [route.key, route.destination]));
  plan.routes.forEach((route) => {
    if (fixes.has(route.key) || canUse(draft, route, route.destination)) return;
    const fallback = defaults.get(route.key);
    const to = fallback && fallback !== route.destination && canUse(draft, route, fallback) ? fallback : route.supportedDestinations.find((destination) => destination !== "skip" && destination !== route.destination);
    if (to) fixes.set(route.key, { key: route.key, name: route.sourceName, from: route.destination, to, reason: "unsupported" });
  });
  return [...fixes.values()];
}

function applyFixes(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan, fixes: RouteFix[]): SmartSetupReviewRoutingPlan {
  const byKey = new Map(fixes.map((fix) => [fix.key, fix]));
  return { ...plan, routes: plan.routes.map((route) => { const fix = byKey.get(route.key); return fix ? smartRouteWithDestination(draft, route, fix.to) : route; }) };
}

const list = (names: string[]) => names.length <= 3 ? names.map((name) => `"${name}"`).join(", ") : `${names.slice(0, 3).map((name) => `"${name}"`).join(", ")} and ${names.length - 3} more`;

function causeText(fixes: RouteFix[]) {
  const [first] = fixes; const many = fixes.length > 1;
  const groups = `${fixes.length} group${many ? "s" : ""} (${list(fixes.map((fix) => fix.name))})`;
  const from = SMART_DESTINATION_LABELS[first.from]; const to = SMART_DESTINATION_LABELS[first.to];
  return first.reason === "pointed_at"
    ? `${groups} ${many ? "are" : "is"} set to ${from}, but other groups' rules point at ${many ? "their" : "its"} rows. Change ${many ? "them" : "it"} to ${to}.`
    : `${groups} ${many ? "are" : "is"} set to ${from}, which ${many ? "they" : "it"} cannot use. Change ${many ? "them" : "it"} to ${to}.`;
}

/** Root causes of the current Apply blockers. Empty when nothing can be fixed by changing destinations. */
export function smartSetupRootCauses(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan, subgroups: SmartReviewedPricingSubgroups): SmartSetupRootCauseReport {
  const fixes = routeFixes(draft, plan);
  if (!fixes.length) return { causes: [], fixAll: null, explainedIssueTexts: [] };
  const before = smartSetupApplyBlockingIssues(draft, plan, subgroups).map((issue) => issue.text);
  const remainingAfter = (next: SmartSetupReviewRoutingPlan) => new Set(smartSetupApplyBlockingIssues(draft, next, subgroups).map((issue) => issue.text));
  const fixAll = applyFixes(draft, plan, fixes);
  const afterAll = remainingAfter(fixAll);
  const explainedIssueTexts = before.filter((text) => !afterAll.has(text));
  if (!explainedIssueTexts.length) return { causes: [], fixAll: null, explainedIssueTexts: [] };
  const grouped = new Map<string, RouteFix[]>();
  fixes.forEach((fix) => { const key = `${fix.reason}:${fix.from}:${fix.to}`; grouped.set(key, [...(grouped.get(key) ?? []), fix]); });
  const causes = [...grouped.values()].map((group) => {
    const after = remainingAfter(applyFixes(draft, plan, group));
    return { text: causeText(group), routeKeys: group.map((fix) => fix.key), explainedIssueCount: before.filter((text) => !after.has(text)).length };
  });
  return { causes, fixAll, explainedIssueTexts };
}
