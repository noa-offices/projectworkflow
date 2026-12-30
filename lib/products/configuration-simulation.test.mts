import assert from "node:assert/strict";
import test from "node:test";
import { simulateConfiguration } from "./configuration-simulation";
import { applyChangesToSavedPricing } from "./template-changes-simulation";
import { productTemplateFormSmartWorkspace } from "./product-template-form-smart-workspace";
import { lockersTemplate } from "./testing/universal-lockers-fixture";

type Template = ReturnType<typeof lockersTemplate>;
const run = (template: Template, modular: Record<string, number>, ticks: Array<{ item_id: string; checked?: boolean; quantity?: number }>) =>
  simulateConfiguration({ template: template as never, selection: { modular_quantities: modular }, ticks });
const doors = (result: ReturnType<typeof simulateConfiguration>) => result.groups.find((group) => group.group_id === "doors")!;

function workspaceOf(template: Template) {
  const snapshot = {
    template_name: template.template_name, internal_selection_name: "", template_code: "", item_code: "", description: "", default_specification: "", origin: "", supplier_name: "", currency: template.currency,
    variant_pricing: JSON.stringify(template.variant_pricing), desking_size_pricing: JSON.stringify(template.desking_size_pricing),
    category_pricing: JSON.stringify(template.category_pricing), modular_item_pricing: "[]", accessory_pricing: JSON.stringify(template.accessory_pricing),
  };
  return productTemplateFormSmartWorkspace(snapshot, template);
}

test("Universal Lockers today: a ticked door gets quantity 1 in a locked box while the group needs 6", () => {
  for (const modular of [{ l482: 3 }, { l483: 2 }]) {
    const result = run(lockersTemplate(), modular, [{ item_id: "a548" }]);
    assert.equal(result.selection.mode, "modular");
    assert.equal(doors(result).fixed_quantity, 6);
    assert.deepEqual(result.ticks[0], { step: 1, item_id: "a548", item: "Door with mechanical lock", group: "Locker Doors (1 per compartment)", result: "ticked", filled_quantity: 1, quantity: 1, editable: false });
    assert.equal(doors(result).message, "Selected quantity must equal 6.");
    assert.equal(result.add_to_local_workspace.enabled, false);
    assert.deepEqual(result.add_to_local_workspace.blocked_by, ["Locker Doors (1 per compartment): Selected quantity must equal 6."]);
  }
});

test("a quantity typed into a locked box is not used", () => {
  const result = run(lockersTemplate(), { l482: 3 }, [{ item_id: "a548", quantity: 6 }]);
  assert.equal(result.ticks[0].quantity, 1);
  assert.match(String(result.ticks[0].note), /locked/);
});

test("the saved suggested rules: the tick fills the row's suggestion (not multiplied by the locker qty) and stays editable", () => {
  const result = run(lockersTemplate("suggested"), { l482: 3 }, [{ item_id: "a548" }]);
  assert.equal(doors(result).fixed_quantity, undefined);
  assert.equal(result.ticks[0].quantity, 2);
  assert.equal(result.ticks[0].editable, true);
  assert.equal(result.add_to_local_workspace.enabled, true);
  const typed = run(lockersTemplate("suggested"), { l482: 3 }, [{ item_id: "a548", quantity: 6 }]);
  assert.equal(typed.ticks[0].quantity, 6);
});

test("price lines carry supplier codes and the total adds up", () => {
  const result = run(lockersTemplate("suggested"), { l482: 3 }, [{ item_id: "a548", quantity: 6 }, { item_id: "a499" }]);
  assert.deepEqual(result.price.lines.map((line) => [line.kind, line.code, line.qty, line.total]), [
    ["module", "1AG 482", 3, 306],
    ["accessory", "1AG 548", 6, 180],
    ["accessory", "1AG 499", 1, 26],
  ]);
  assert.deepEqual(result.price.totals, [{ currency: "EUR", amount: 512 }]);
  assert.equal(result.price.status, "priced");
});

test("unticking takes the item off", () => {
  const result = run(lockersTemplate("suggested"), { l482: 1 }, [{ item_id: "a548" }, { item_id: "a548", checked: false }]);
  assert.deepEqual(doors(result).selected, []);
  assert.equal(result.ticks[1].quantity, 0);
});

test("required companions are added by the configurator and listed", () => {
  const template = lockersTemplate("suggested");
  template.accessory_pricing.push({ id: "plinth", is_active: true, group_name: "Plinth", sort_order: 2, group_is_required: false,
    items: [{ id: "p1", price: 10, currency: "EUR", is_active: true, item_name: "Plinth W45", sort_order: 0, supplier_price_list_code: "1AG 700" }],
    conditional_configuration: { role: "companion", selection: "unrestricted", applicability: [{ target: { kind: "modular", group_id: "lockers", row_id: "l482" }, visible: true, required: true, fixed_quantity: 1, scale_with_target_quantity: true }] } } as never);
  const result = run(template, { l482: 3 }, []);
  assert.deepEqual(result.added_by_the_configurator, [{ item_id: "p1", item: "Plinth W45", code: "1AG 700", group: "Plinth", quantity: 3 }]);
  assert.equal(result.groups.find((group) => group.group_id === "plinth")?.section, "Required Components");
  assert.ok(result.price.lines.some((line) => line.kind === "required" && line.code === "1AG 700" && line.qty === 3));
  assert.equal(result.add_to_local_workspace.enabled, true);
});

test("no row chosen: Add stays disabled and says what to pick", () => {
  const result = run(lockersTemplate("suggested"), {}, []);
  assert.equal(result.add_to_local_workspace.enabled, false);
  assert.ok(result.add_to_local_workspace.blocked_by?.some((message) => /modular item/.test(message)));
});

test("a pending changes draft is tried in memory before Save Changes", () => {
  const saved = lockersTemplate("suggested");
  const fixedRules = lockersTemplate("fixed").accessory_pricing[0].conditional_configuration!.applicability;
  const applied = applyChangesToSavedPricing(saved, workspaceOf(saved), [
    { op: "set_applicability", group_id: "doors", rules: fixedRules as never[] },
    { op: "set_price", row_id: "a548", price: 31 },
  ]);
  assert.deepEqual(applied.leftOut, []);
  assert.deepEqual(applied.used, ["set_price a548", "set_applicability doors"]);
  // The saved product is not changed.
  assert.equal(saved.accessory_pricing[0].items[0].price, 30);
  const result = run({ ...saved, ...applied.pricing } as Template, { l482: 3 }, [{ item_id: "a548" }]);
  assert.equal(doors(result).fixed_quantity, 6);
  assert.equal(result.ticks[0].quantity, 1);
  assert.equal(result.price.lines.find((line) => line.code === "1AG 548")?.unit_price, 31);
});

test("a draft change that does not fit is left out and said so", () => {
  const saved = lockersTemplate("suggested");
  const applied = applyChangesToSavedPricing(saved, workspaceOf(saved), [{ op: "set_price", row_id: "nope", price: 1 }]);
  assert.deepEqual(applied.used, []);
  assert.match(applied.leftOut[0], /no saved row/);
});
