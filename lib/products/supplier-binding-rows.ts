import type { PriceTarget } from "./supplier-price-contracts";
import { sharedBaselineDrift } from "./supplier-price-matching";

export type SupplierBindingProposal = { code: string; price_field: string; source_dimension: string; kind: "alias" | "shared" | "disambiguation"; target_keys: string[]; expected_targets: Array<{ key: string; pricing_version: string; price: number | null; currency: string }> };

/**
 * The rows the database writer saves for confirmed mappings, after the checks of the Supplier price lines window: every target is a
 * live target of the Brand with exactly the price, currency and pricing version that was shown. Pure; used by the window's server
 * action and by the connector, so both save the same rows under the same rules.
 */
export function supplierBindingRows(targets: PriceTarget[], brandId: string, proposals: SupplierBindingProposal[]) {
  const index = new Map(targets.map((target) => [target.key, target]));
  return proposals.map((proposal) => {
    if (!proposal.code || !["alias", "shared", "disambiguation"].includes(proposal.kind) || !proposal.target_keys.length || new Set(proposal.target_keys).size !== proposal.target_keys.length) throw Error("Invalid explicit binding.");
    const selected = proposal.target_keys.map((key) => { const target = index.get(key); if (!target) throw Error("Binding target unavailable in this Brand."); return target; });
    if (!Array.isArray(proposal.expected_targets) || selected.some((target) => !proposal.expected_targets.some((expected) => expected.key === target.key && expected.pricing_version === target.pricing_version && expected.price === target.price && expected.currency === target.currency))) throw Error("Displayed target baseline changed or is missing. Refresh before confirming.");
    // A row priced from several supplier codes (its parts) is checked by its parts only; linking one code to it would let one code's price be written to the whole row.
    const partsRow = selected.find((target) => target.components || target.components_invalid);
    if (partsRow) throw Error(`${partsRow.label || partsRow.raw_code || "This row"} is priced from several supplier codes (its parts), so it cannot be linked to one supplier code.`);
    if (proposal.kind !== "shared" && selected.length !== 1) throw Error("Alias/disambiguation requires exactly one target; use explicit shared approval for multiple targets.");
    if (selected.some((target) => target.price_field !== proposal.price_field)) throw Error("Binding price-field mismatch.");
    if (proposal.kind === "shared" && (selected.length < 2 || sharedBaselineDrift(selected))) throw Error("Shared baseline drift requires individual review.");
    return { ...proposal, brand_id: brandId, baseline_snapshot: selected };
  });
}
