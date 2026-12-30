import assert from "node:assert/strict";
import test from "node:test";
import { priceRecipe } from "./gallery-price";
import { completeGalleryRecipe, neutralSpecOverrides } from "./gallery";
import { evaluateSetup } from "../saved-setups/replay";
import { simulateConfiguration } from "../configuration-simulation";

// A desk (base row) -> modesty panels (accessory A, picked per desk) -> stirrups (required accessory B that follows
// each panel: option_item target, fixed 1, scale_with_target_quantity), like OXI Comby's a449 -> a452.
const template = {
  id: "11111111-1111-4111-8111-111111111111", brand_id: "b", template_name: "Desk", currency: "EUR", default_unit_price: 0,
  is_active: true, lifecycle_status: "active", category_pricing: [], desking_size_pricing: [],
  variant_pricing: [{ id: "desks", group_name: "Desks", is_active: true, sort_order: 0, pricing_type: "base_model_group", items: [{ id: "d1", variant_name: "Desk 160", display_name: "Desk 160", price: 300, currency: "EUR", is_active: true, sort_order: 0, supplier_price_list_code: "111 548" }] }],
  accessory_pricing: [
    { id: "modesty", group_name: "Modesty Panel", is_active: true, sort_order: 0, group_is_required: false,
      items: [{ id: "panel", item_name: "Modesty panel 160", price: 40, currency: "EUR", is_active: true, sort_order: 0, supplier_price_list_code: "111 449" }],
      conditional_configuration: { role: "accessory", selection: "unrestricted", applicability: [{ target: { kind: "base_model", group_id: "desks", row_id: "d1" }, visible: true, required: false }] } },
    { id: "stirrup", group_name: "Modesty Panel Stirrups", is_active: true, sort_order: 1, group_is_required: false,
      items: [{ id: "stir", item_name: "Stirrup kit", price: 16, currency: "EUR", is_active: true, sort_order: 0, supplier_price_list_code: "111 452" }],
      conditional_configuration: { role: "companion", selection: "at_least_one", applicability: [{ target: { kind: "option_item", group_id: "modesty", row_id: "panel" }, visible: true, required: true, fixed_quantity: 1, scale_with_target_quantity: true }] } },
  ],
};

const recipe = (accessories: Record<string, number>) => ({
  recipe_version: 1, template_id: template.id,
  selections: { variant_row_id: "d1", modular_quantities: {}, pricing_accessory_quantities: accessories, component_accessory_quantities: {}, skipped_accessory_group_ids: [], required_overrides: {}, component_option_selections: {}, accessory_category_choices: {} },
  finishes: [], selected_image: null, linked: { instances: {}, selections: {} },
});

test("chained rules: the configurator adds 2 stirrups for 2 panels, and the quotation check prices the same", () => {
  const simulated = simulateConfiguration({ template: template as never, selection: { variant_row_id: "d1" }, ticks: [{ item_id: "panel", quantity: 2 }] }) as { accessory_quantities: Record<string, number>; add_to_local_workspace: { enabled: boolean }; price: { totals: unknown } };
  assert.deepEqual(simulated.accessory_quantities, { panel: 2, stir: 2 });
  assert.equal(simulated.add_to_local_workspace.enabled, true);
  assert.deepEqual(simulated.price.totals, [{ currency: "EUR", amount: 412 }]);

  const replay = evaluateSetup(completeGalleryRecipe(recipe(simulated.accessory_quantities), template.id)!, neutralSpecOverrides(), template as never, { componentIds: [], linkedFamilyIds: [], materialIds: [] });
  assert.deepEqual(replay.validation.problems, []);
  assert.deepEqual(priceRecipe(template as never, recipe(simulated.accessory_quantities)), { status: "priced", sourceTotals: [{ currency: "EUR", amount: 412 }] });
});

test("the quotation check says why it refuses: a stirrup with no panel to follow", () => {
  const price = priceRecipe(template as never, recipe({ stir: 1 }));
  assert.equal(price.status, "needs_configure");
  assert.equal(price.status === "needs_configure" && price.reason, "unresolved_choices");
  assert.ok(price.status === "needs_configure" && price.problems?.some((problem) => /not applicable/i.test(problem)), JSON.stringify(price));
});
