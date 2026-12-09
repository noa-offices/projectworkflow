import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { groupedStandardCategoryPricingRows } from "./category-pricing-groups";
import { categoryPricingValue } from "./category-pricing-value";
import type { CategoryPricingRow } from "./configuration-price";
import { normalizeProductTemplateDraft } from "./product-template-draft";
import { mapDraftPriceMatricesToCategoryGroups } from "./product-template-draft-category-adapter";
import { productTemplateFormSmartWorkspace } from "./product-template-form-smart-workspace";

test("the optional matrix heading survives import, save and reopen", () => {
  for (const [categoryLabel, expected] of [["  Top finish  ", "Top finish"], [undefined, undefined], ["  ", null], [null, null]] as const) {
    const result = normalizeProductTemplateDraft({
      version: 1,
      template: { templateName: "Table" },
      defaultCurrency: "EUR",
      pricing: { priceMatrices: [{
        id: "matrix",
        label: "Finishes",
        ...(categoryLabel !== undefined ? { categoryLabel } : {}),
        columns: [{ id: "a", label: "A" }],
        rows: [{ id: "table", label: "Table", prices: { a: 100 } }],
      }] },
    });
    assert.ok(result.draft, JSON.stringify(result.errors));
    assert.equal(result.draft.pricing.priceMatrices[0].categoryLabel, expected);
    const imported = mapDraftPriceMatricesToCategoryGroups(result.draft).groups;
    const saved = categoryPricingValue(JSON.stringify(imported), "", "");
    const [group] = groupedStandardCategoryPricingRows<CategoryPricingRow>(saved);
    assert.equal(group?.category_label, expected ?? undefined);
    const reopened = productTemplateFormSmartWorkspace({ category_pricing: JSON.stringify(saved), currency: "EUR" });
    assert.equal(reopened.draft.pricing.priceMatrices[0].categoryLabel, expected ?? undefined);
  }
  const selector = readFileSync(new URL("../../components/quotations/product-library-selector.tsx", import.meta.url), "utf8");
  assert.match(selector, /selectedCategoryGroup\?\.category_label \?\? "Fabric \/ Leather Category"/);
});
