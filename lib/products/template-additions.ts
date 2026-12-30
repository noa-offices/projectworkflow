import { createReviewedProductTemplateDraft } from "./smart-product-review";
import { parseSmartProductJsonImport } from "./smart-product-json-import";
import type { ProductTemplateDraft } from "./product-template-draft";
import type { SmartReviewDestination, SmartSetupReviewRoutingPlan } from "./smart-product-review-routing";
import { applySmartAdditionalJson, smartAdditionalDuplicateRows, smartAdditionalJsonGroups, smartAdditionalRulesReport, type SmartAdditionalGroupDecision } from "./smart-product-additional-json";

/**
 * "Add More JSON" on a saved product without the browser: the same groups, recommendations and merge as the dialog
 * (components/products/smart-product-json-import.tsx AdditionalJsonDialog, top-level mode). Pure. A changes draft keeps
 * the JSON and the choices; apply_draft runs this on the saved workspace and saves with the form's own save code.
 */
export type AdditionChoice = { route_key: string; action?: "add" | "merge" | "skip"; target_key?: string; destination?: SmartReviewDestination; update_rules?: boolean; duplicates?: "keep_existing" | "use_incoming" };
export type TemplateAddition = { json: Record<string, unknown>; groups?: AdditionChoice[] };

export function parseAdditionJson(json: Record<string, unknown> | string): { draft: ProductTemplateDraft } | { errors: string[] } {
  const parsed = parseSmartProductJsonImport(typeof json === "string" ? json : JSON.stringify(json));
  if (parsed.kind !== "valid" || !parsed.validation.draft) {
    return { errors: parsed.kind === "validation" ? parsed.validation.errors.map((issue) => `${issue.path}: ${issue.message}`) : ["message" in parsed ? String(parsed.message) : "Invalid JSON."] };
  }
  const warnings = parsed.validation.warnings.map((warning) => warning.message);
  const incoming = createReviewedProductTemplateDraft(parsed.validation.draft);
  return { draft: { ...incoming, extractionWarnings: [...new Set([...incoming.extractionWarnings, ...warnings])] } };
}

/** The dialog's own starting choices, with the caller's choices on top; each checked as the dialog's selects allow. */
export function additionDecisions(current: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan, incoming: ProductTemplateDraft, choices: AdditionChoice[] = []) {
  const groups = smartAdditionalJsonGroups(current, plan, incoming);
  const problems: string[] = [];
  const decisions: Record<string, SmartAdditionalGroupDecision> = {};
  for (const { route, compatibleTargets, match } of groups) {
    const flatAlreadyExists = ["workstation", "base_model"].includes(route.sourceKind) && compatibleTargets.length > 0;
    let decision: SmartAdditionalGroupDecision = { action: flatAlreadyExists && match.recommendedAction === "add" ? "skip" : match.recommendedAction, destination: route.recommendedDestination, targetKey: match.recommendedAction === "merge" ? match.bestMatch?.key ?? null : null, duplicateChoices: {} };
    const choice = choices.find((item) => item.route_key === route.key);
    if (choice) {
      const action = choice.action ?? decision.action;
      if (action === "add" && flatAlreadyExists) problems.push(`${route.sourceName}: this product already has these rows, so they can only be merged or skipped.`);
      if (action === "merge") {
        const target = choice.target_key ?? (decision.action === "merge" ? decision.targetKey : null);
        if (!target || !compatibleTargets.some((item) => item.key === target)) problems.push(`${route.sourceName}: choose a target_key from its compatible groups.`);
        decision = { ...decision, action, targetKey: target ?? null, updateRules: choice.update_rules === true };
      } else decision = { ...decision, action, targetKey: null };
      if (action === "add" && choice.destination) {
        if (!route.supportedDestinations.includes(choice.destination)) problems.push(`${route.sourceName}: it can't be applied as ${choice.destination}.`);
        decision = { ...decision, destination: choice.destination };
      }
    }
    if (decision.action === "merge" && !decision.targetKey) problems.push(`${route.sourceName}: choose a target_key to merge into.`);
    if (decision.action === "merge" && decision.targetKey && choice?.duplicates === "use_incoming") {
      const target = compatibleTargets.find((item) => item.key === decision.targetKey);
      if (target) decision = { ...decision, duplicateChoices: Object.fromEntries(smartAdditionalDuplicateRows(current, incoming, route, target).map((row) => [row.key, "incoming" as const])) };
    }
    decisions[route.key] = decision;
  }
  for (const choice of choices) if (!groups.some((group) => group.route.key === choice.route_key)) problems.push(`${choice.route_key}: no such group in this JSON.`);
  const report = smartAdditionalRulesReport(current, plan, incoming, decisions);
  problems.push(...report.errors.map((message) => `Rules: ${message}`));
  return { groups, decisions, problems };
}

/** What a group of the JSON will do, in plain words for the preview. */
export function additionSummary(current: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan, incoming: ProductTemplateDraft, choices: AdditionChoice[] = []) {
  const { groups, decisions, problems } = additionDecisions(current, plan, incoming, choices);
  return {
    problems,
    groups: groups.map(({ route, compatibleTargets, match }) => {
      const decision = decisions[route.key];
      const target = compatibleTargets.find((item) => item.key === decision.targetKey);
      const duplicates = target ? smartAdditionalDuplicateRows(current, incoming, route, target) : [];
      return {
        route_key: route.key, group: route.sourceName, kind: route.sourceKind, rows: route.rowCount,
        action: decision.action, ...(decision.action === "add" ? { as: decision.destination } : {}), ...(target ? { into: target.groupName, target_key: target.key } : {}),
        ...(duplicates.length ? { duplicates: duplicates.length, duplicates_use: Object.keys(decision.duplicateChoices).length ? "incoming" : "existing" } : {}),
        recommended: match.recommendedAction, ...(match.bestMatch ? { best_match: match.bestMatch.groupName } : {}),
        compatible_targets: compatibleTargets.map((item) => ({ target_key: item.key, group: item.groupName })).slice(0, 10),
      };
    }),
  };
}

/** Adds every addition, in order, to the saved workspace exactly as the dialog's Add Selected Data does. Throws on a rules error. */
export function applyTemplateAdditions(current: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan, additions: TemplateAddition[]) {
  let draft = current, next = plan;
  const problems: string[] = [];
  for (const [index, addition] of additions.entries()) {
    const parsed = parseAdditionJson(addition.json);
    if ("errors" in parsed) { problems.push(`Added JSON ${index + 1} no longer passes the import checks: ${parsed.errors.slice(0, 3).join("; ")}`); continue; }
    const { decisions, problems: own } = additionDecisions(draft, next, parsed.draft, addition.groups);
    if (own.length) { problems.push(...own.map((problem) => `Added JSON ${index + 1}: ${problem}`)); continue; }
    const merged = applySmartAdditionalJson(draft, next, parsed.draft, decisions);
    draft = merged.draft; next = merged.plan;
  }
  return { draft, plan: next, problems };
}
