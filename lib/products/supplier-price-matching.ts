import type { DimensionRule, DurableBinding, MatchPart, PriceMatch, PriceTarget, SourceComponent, SourceIdentity } from "./supplier-price-contracts";
import { priceComponentsTotal } from "./price-components";
import { plainSupplierDimension, supplierDimensionFamily, supplierFamilyKey } from "./supplier-price-import";

/** Comparison identity only: whitespace is formatting ("1AF 044" and "1AF044" are the same article). Stored and display codes are never changed. */
export const comparisonCode = (code: string) => code.replace(/\s+/g, "");

export function sharedBaselineDrift(targets: PriceTarget[]) {
  return targets.some((target) => target.price === null) || new Set(targets.map((target) => JSON.stringify([target.price, target.currency, target.dimension, target.price_field]))).size !== 1;
}
// Retained physical finishes are evidence, not automatically a price tier.
const isFinishTier = (source: SourceIdentity) => source.finishes.length > 0 && source.dimension !== (source.raw_dimension ?? source.dimension);
function applicableRules(source: SourceIdentity, target: PriceTarget, rules: DimensionRule[]) {
  const finishTier = isFinishTier(source);
  // A finish-set rule resolves a price tier; a target with no dimension has no tier to resolve, so it must not remap the source.
  return rules.filter((rule) => rule.brand_id === target.brand_id && (!rule.finish_codes.length || Boolean(target.dimension)) && (!rule.template_id || rule.template_id === target.template_id) && (!rule.group_id || rule.group_id === target.group_id) && (!rule.raw_labels.length || rule.raw_labels.includes(source.raw_dimension ?? source.dimension)) && (rule.finish_codes.length ? source.finishes.length > 0 && source.finishes.every((finish) => rule.finish_codes.includes(finish)) : !finishTier) && (rule.raw_labels.length > 0 || rule.finish_codes.length > 0));
}
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase() && a.trim() !== "";
/**
 * Exact, unsaved match: only when no explicit vocabulary rule applies, the Supplier tier equals the target's internal dimension code or its
 * displayed pricing-column label (trim + case only; no fuzzy or partial matching). It never creates a rule and never renames anything.
 */
function directTierMatch(source: SourceIdentity, target: PriceTarget, rules: DimensionRule[]) {
  if (isFinishTier(source) || applicableRules(source, target, rules).length) return false;
  const tier = source.raw_dimension ?? source.dimension;
  return same(tier, target.dimension) || same(tier, target.dimension_label ?? "");
}
function mappedDimension(source: SourceIdentity, target: PriceTarget, rules: DimensionRule[]): string | null {
  if (!source.dimension && !source.finishes.length) return "";
  const matching = applicableRules(source, target, rules);
  if (!matching.length && !source.dimension) return "";
  const specificity = Math.max(-1, ...matching.map((rule) => (rule.template_id ? 2 : 0) + (rule.group_id ? 1 : 0)));
  const dimensions = new Set(matching.filter((rule) => (rule.template_id ? 2 : 0) + (rule.group_id ? 1 : 0) === specificity).map((rule) => rule.dimension_code));
  return dimensions.size === 1 ? [...dimensions][0] : null;
}
/**
 * `familyScope` (template id -> allowed family keys) is optional. A template with no entry, or an empty one, matches exactly as before.
 * A template with chosen families only takes identities that carry a family tag for one of them; identities with no family tag stay
 * candidates. Two chosen families that give the same code and price field different prices are never resolved: those lines are "ambiguous".
 * Saved bindings are explicit and are not filtered by the scope.
 * `openedTemplateId` (optional, used only by the Supplier price lines window) limits the candidates of an UNBOUND supplier line to that product, so a row of
 * another product never makes it ambiguous. Saved bindings still resolve against ALL targets (a cross-product shared binding stays "shared"). Without it, matching is as before.
 */
export function matchSupplierPrices(sources: SourceIdentity[], targets: PriceTarget[], rules: DimensionRule[] = [], bindings: DurableBinding[] = [], familyScope?: ReadonlyMap<string, ReadonlySet<string>>, openedTemplateId?: string): PriceMatch[] {
  const index = new Map<string, PriceTarget[]>(); const byKey = new Map(targets.map((target) => [target.key, target]));
  // A row priced from parts never stands for one supplier code: it is matched only by its parts (below), so a single desk with the
  // same starter code is matched on its own.
  const hasParts = (target: PriceTarget) => Boolean(target.components || target.components_invalid);
  for (const target of targets) { if (hasParts(target) || (openedTemplateId !== undefined && target.template_id !== openedTemplateId)) continue; const key = JSON.stringify([comparisonCode(target.code), target.price_field]); const bucket = index.get(key) ?? []; bucket.push(target); index.set(key, bucket); }
  // Bindings whose codes differ only by whitespace would be two answers for one identity: neither is used, so the row stays unresolved.
  const bindingGroups = new Map<string, DurableBinding[]>();
  for (const binding of bindings.filter((item) => item.confirmed)) { const key = JSON.stringify([comparisonCode(binding.code), binding.price_field, binding.source_dimension]); bindingGroups.set(key, [...(bindingGroups.get(key) ?? []), binding]); }
  const bindingIndex = new Map([...bindingGroups].filter(([, group]) => group.length === 1).map(([key, group]) => [key, group[0]]));
  const represented = new Set<string>();
  const boundKeys = new Set(bindings.filter((item) => item.confirmed).flatMap((item) => item.target_keys ?? []));
  const viaBinding = new Set<string>();
  const viaAlias = new Map<string, string>();
  const matches = sources.map<PriceMatch>((source) => {
    const base = { key: source.key, source, targets: [] as PriceTarget[], candidate_shared: false };
    const sourceFamily = familyScope?.size ? supplierDimensionFamily(source.dimension) : null;
    const familyKey = sourceFamily ? supplierFamilyKey(sourceFamily.family) : null;
    const candidates = (index.get(JSON.stringify([comparisonCode(source.code), source.price_field])) ?? [])
      .filter((target) => familyKey === null || !familyScope?.get(target.template_id)?.size || familyScope.get(target.template_id)!.has(familyKey));
    // For a product that chose this family, the family tag only selects the identity; the tier is the plain category, as for a profile without families.
    const chosen = (target: PriceTarget) => familyKey !== null && Boolean(familyScope?.get(target.template_id)?.size);
    const plainSource: SourceIdentity = familyKey !== null ? { ...source, dimension: plainSupplierDimension(source.dimension) } : source;
    const view = (target: PriceTarget) => chosen(target) ? plainSource : source;
    // Missing means no Supplier identity exists for the code: any identity with this code represents its Products, whatever mapping remains unresolved.
    candidates.forEach((target) => represented.add(target.key));
    if (source.issues.length || source.price === null) return { ...base, classification: "invalid_source" };
    const saved = bindingIndex.get(JSON.stringify([comparisonCode(source.code), source.price_field, source.dimension]));
    // Window only: a saved link whose rows are all gone (archived product, row off or removed) is free, so the opened product can link the line again.
    const binding = saved && openedTemplateId !== undefined && candidates.length && !saved.target_keys.some((key) => byKey.has(key)) ? undefined : saved;
    let found: PriceTarget[];
    if (binding) {
      viaBinding.add(source.key);
      found = binding.target_keys.flatMap((key) => byKey.has(key) ? [byKey.get(key)!] : []);
      // Window only: the saved link reaches other products while the opened one has rows of this code. List them as unclear, never leave them out,
      // and offer one shared link over the linked rows and this product's rows in the same price column (same dimension), when all read one price.
      if (openedTemplateId !== undefined && !found.some((target) => target.template_id === openedTemplateId) && candidates.length) {
        // Same price column and the same price: a code with two finish variants (black / white, normal / chromed) shares each variant with its own row.
        const alike = found.length === binding.target_keys.length && !found.some(hasParts)
          ? candidates.filter((target) => found.some((linked) => linked.dimension === target.dimension && linked.price === target.price && linked.currency === target.currency)) : [];
        // A finish variant this product has no row for: its rows already follow their own saved lines, so this line is not this product's.
        if (!alike.length && candidates.every((target) => boundKeys.has(target.key))) {
          if (found.length !== binding.target_keys.length || !found.length || found.some(hasParts)) return { ...base, classification: "ambiguous", targets: found };
          const comparison = found[0].currency !== source.currency || found[0].price === null ? "changed" : source.price === found[0].price ? "unchanged" : source.price! > found[0].price ? "increased" : "decreased";
          return found.length > 1 ? { ...base, targets: found, comparison, classification: binding.kind === "shared" ? "shared" : "ambiguous", candidate_shared: false } : { ...base, targets: found, comparison, classification: comparison };
        }
        candidates.forEach((target) => represented.add(target.key));
        const shareTargets = alike.length ? [...found, ...alike] : [];
        const shareable = shareTargets.length >= 2 && !source.issues.length && source.price !== null && !sharedBaselineDrift(shareTargets) && shareTargets.every((target) => target.currency === source.currency);
        return { ...base, classification: "ambiguous", targets: [...found, ...candidates], linked_elsewhere: [...new Set(found.map((target) => target.template_name))], ...(shareable ? { share_targets: shareTargets } : {}) };
      }
      if (found.length !== binding.target_keys.length || !found.length) return { ...base, classification: "ambiguous", targets: found };
      // A saved link to a row priced from parts would compare (and apply) one code against the whole row: never resolve it.
      if (found.some(hasParts)) return { ...base, classification: "ambiguous", targets: found };
    } else {
      const direct = new Set<string>();
      found = candidates.filter((target) => {
        if (mappedDimension(view(target), target, rules) === target.dimension) return true;
        if (!directTierMatch(view(target), target, rules)) return false;
        direct.add(target.key); return true;
      });
      // Two columns of one row that read the same to the Supplier tier: never pick one for the user.
      if (found.length > 1 && found.every((target) => direct.has(target.key)) && new Set(found.map((target) => JSON.stringify([target.template_id, target.group_id, target.row_id, target.physical_field]))).size === 1) return { ...base, classification: "ambiguous", targets: found };
      if (!found.length && candidates.length && candidates.some((target) => view(target).dimension || target.dimension)) {
        // The article exists in the Supplier source and only needs a mapping; its Products must not also be reported as missing from it.
        candidates.forEach((target) => represented.add(target.key));
        return { ...base, classification: "needs_dimension_mapping", targets: candidates };
      }
    }
    found.forEach((target) => represented.add(target.key));
    if (!found.length) return { ...base, classification: source.companion_notes?.length ? "referenced_companion" : "unmatched" };
    if (found.length > 1) {
      const drift = sharedBaselineDrift(found);
      const comparison = drift || found[0].currency !== source.currency ? "changed" : source.price === found[0].price ? "unchanged" : source.price > found[0].price! ? "increased" : "decreased";
      return { ...base, targets: found, comparison, classification: drift ? "baseline_drift" : binding?.kind === "shared" ? "shared" : "ambiguous", candidate_shared: !drift && found.every((target) => target.currency === source.currency) };
    }
    const target = found[0];
    if (binding?.kind === "alias" && binding.target_keys.length === 1) viaAlias.set(source.key, binding.id);
    const comparison = target.currency !== source.currency || target.price === null ? "changed" : source.price === target.price ? "unchanged" : source.price > target.price ? "increased" : "decreased";
    return { ...base, targets: found, comparison, classification: comparison };
  });
  if (familyScope?.size || viaAlias.size) {
    // Several chosen families for one target with different prices: never pick one.
    const groups = new Map<string, Array<{ index: number; family: string }>>();
    matches.forEach((match, index) => {
      if (!match.source || match.targets.length !== 1 || viaBinding.has(match.key) || !["unchanged", "increased", "decreased", "changed"].includes(match.classification)) return;
      const target = match.targets[0];
      if (!familyScope?.get(target.template_id)?.size) return;
      const family = supplierDimensionFamily(match.source.dimension);
      if (family) groups.set(target.key, [...(groups.get(target.key) ?? []), { index, family: supplierFamilyKey(family.family) }]);
    });
    for (const group of groups.values()) {
      if (new Set(group.map((item) => item.family)).size < 2) continue;
      if (new Set(group.map((item) => JSON.stringify([matches[item.index].source!.price, matches[item.index].source!.currency]))).size < 2) continue;
      for (const { index } of group) { const { key, source, targets: found, candidate_shared } = matches[index]; matches[index] = { key, source, targets: found, candidate_shared, classification: "ambiguous" }; }
    }
    // Saved aliases are a separate case: do not mix them with family or shared matches.
    const aliases = new Map<string, number[]>();
    matches.forEach((match, index) => {
      if (viaAlias.has(match.key)) aliases.set(match.targets[0].key, [...(aliases.get(match.targets[0].key) ?? []), index]);
    });
    for (const group of aliases.values()) {
      if (new Set(group.map((index) => viaAlias.get(matches[index].key))).size < 2) continue;
      const aliasSources = group.map((index) => {
        const source = matches[index].source!;
        return { key: source.key, tier: plainSupplierDimension(source.raw_dimension ?? source.dimension), price: source.price!, currency: source.currency };
      });
      const conflict = new Set(aliasSources.map((source) => JSON.stringify([source.price, source.currency]))).size > 1;
      for (const index of group) {
        const match = matches[index];
        matches[index] = conflict
          ? { key: match.key, source: match.source, targets: match.targets, candidate_shared: false, classification: "ambiguous", aliasSources }
          : { ...match, aliasSources };
      }
    }
  }
  const bySourceCode = new Map<string, SourceIdentity[]>();
  for (const source of sources) { const key = JSON.stringify([comparisonCode(source.code), source.price_field]); bySourceCode.set(key, [...(bySourceCode.get(key) ?? []), source]); }
  for (const target of targets) {
    if (!hasParts(target) || (openedTemplateId !== undefined && target.template_id !== openedTemplateId)) continue;
    represented.add(target.key);
    matches.push(partsMatch(target, bySourceCode, rules, familyScope));
  }
  for (const target of targets) if (!represented.has(target.key) && (openedTemplateId === undefined || target.template_id === openedTemplateId)) matches.push({ key: `target:${target.key}`, source: null, targets: [target], classification: "target_not_represented", candidate_shared: false });
  return matches;
}
/**
 * One row priced from parts: every part must resolve to exactly one valid supplier line (same rules as a single code: price field,
 * chosen family, tier). Only then is the row compared with the sum of part price x quantity. A missing part makes the row "not in the
 * supplier list"; an unclear or invalid part makes it unclear. No partial sum is ever given as the supplier price.
 */
function columnNamesTier(label: string, tier: string) {
  const wanted = tier.trim().toLowerCase();
  return wanted !== "" && label.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).at(-1) === wanted;
}
function partsMatch(target: PriceTarget, bySourceCode: Map<string, SourceIdentity[]>, rules: DimensionRule[], familyScope?: ReadonlyMap<string, ReadonlySet<string>>): PriceMatch {
  const key = `parts:${target.key}`;
  const base = { key, source: null, targets: [target], candidate_shared: false };
  if (!target.components) return { ...base, classification: "ambiguous", parts: [], parts_note: target.components_invalid ?? "The row's parts are not valid." };
  const scope = familyScope?.get(target.template_id);
  const parts: MatchPart[] = []; const found: Array<{ source: SourceIdentity; quantity: number }> = [];
  for (const component of target.components) {
    const candidates = (bySourceCode.get(JSON.stringify([comparisonCode(component.code), target.price_field])) ?? []).filter((source) => {
      const family = scope?.size ? supplierDimensionFamily(source.dimension) : null;
      return !family || scope!.has(supplierFamilyKey(family.family));
    });
    const view = (source: SourceIdentity): SourceIdentity => scope?.size && supplierDimensionFamily(source.dimension) ? { ...source, dimension: plainSupplierDimension(source.dimension) } : source;
    const exact = candidates.filter((source) => mappedDimension(view(source), target, rules) === target.dimension || directTierMatch(view(source), target, rules));
    // A category cell ("CAT B") takes the part's tier named by its column label (tier "B"), when exactly one tier fits.
    const byColumn = !exact.length && target.column_id && target.dimension_label ? candidates.filter((source) => columnNamesTier(target.dimension_label!, plainSupplierDimension(view(source).raw_dimension ?? view(source).dimension))) : [];
    const fits = exact.length ? exact : byColumn;
    const part = { code: component.raw_code, quantity: component.quantity };
    if (!candidates.length) { parts.push({ ...part, price: null, currency: null, found: "missing" }); continue; }
    if (fits.length !== 1) { parts.push({ ...part, price: null, currency: null, found: "unclear" }); continue; }
    const source = fits[0];
    if (source.issues.length || source.price === null || !Number.isFinite(source.price) || source.price < 0) { parts.push({ ...part, price: null, currency: source.currency, found: "invalid" }); continue; }
    parts.push({ ...part, price: source.price, currency: source.currency, found: "ok" });
    found.push({ source, quantity: component.quantity });
  }
  const missing = parts.filter((part) => part.found === "missing").map((part) => part.code);
  if (missing.length) return { ...base, classification: "target_not_represented", parts, parts_note: `Not in the price list: ${missing.join(", ")}.` };
  const unclear = parts.filter((part) => part.found !== "ok").map((part) => part.code);
  if (unclear.length) return { ...base, classification: "ambiguous", parts, parts_note: `More than one or no usable price in the list for: ${unclear.join(", ")}.` };
  const currencies = new Set(found.map((item) => item.source.currency));
  if (currencies.size !== 1) return { ...base, classification: "ambiguous", parts, parts_note: "The parts are priced in different currencies." };
  const currency = found[0].source.currency;
  const components: SourceComponent[] = found.map(({ source, quantity }) => ({ key: source.key, code: source.code, price_field: source.price_field, price: source.price!, currency: source.currency, quantity }));
  const price = priceComponentsTotal(components);
  const source: SourceIdentity = { key, code: target.raw_code || target.code, price_field: target.price_field, dimension: "", finishes: [], price, currency, row_keys: [...new Set(found.flatMap((item) => item.source.row_keys))], issues: [], components };
  const comparison = target.currency !== currency || target.price === null ? "changed" : price === target.price ? "unchanged" : price > target.price ? "increased" : "decreased";
  return { ...base, source, parts, comparison, classification: comparison };
}
export function templateReviewUnits(matches: PriceMatch[], templateIds?: string[]) {
  const units = new Map<string, { template_id: string; template_name: string; matched: number; changed: number; unchanged: number; unresolved: number; state: string }>();
  for (const match of matches) for (const id of new Set(match.targets.map((target) => target.template_id))) {
    if (templateIds && !templateIds.includes(id)) continue;
    const target = match.targets.find((target) => target.template_id === id)!;
    const unit = units.get(id) ?? { template_id: id, template_name: target.template_name, matched: 0, changed: 0, unchanged: 0, unresolved: 0, state: "NOT_REVIEWED" };
    if (["increased", "decreased", "changed", "unchanged", "shared"].includes(match.classification)) {
      unit.matched++; if (match.comparison === "unchanged" || match.classification === "unchanged") unit.unchanged++; else unit.changed++;
    } else unit.unresolved++;
    unit.state = unit.unresolved ? "NEEDS_MAPPING" : "READY"; units.set(id, unit);
  }
  return [...units.values()];
}
