import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { priceConfiguration, type ConfigurationPriceInput } from "./configuration-price";
import {
  linkedAccessoriesToKeep,
  linkedDefaultRuleMatchesParent,
  normalizeLinkedDefaultAccessories,
  type LinkedDefaultAccessoryRule,
  type LinkedParentRow,
} from "./linked-default-accessories";
import { configurationPriceFixtures } from "./testing/configuration-price-fixtures";

// A universal Screen linked to a desk, like OXI Desk v2 + "Fabric Front Screen": the front stirrup group is required
// (exactly one kit per screen) and allows several kits, so the screen alone can't know which one fits.
const input = configurationPriceFixtures().find(({ name }) =>
  name.startsWith("Oxi_R screen ") && name.includes("cat-b") && name.endsWith("x undefined, add true, other brand false"),
)!.input;
const family = input.context.linked![0];
const chosen = family.instances[0];
const frontRule = (allowed: string[]) => ({
  target: { kind: "price_matrix" as const, group_id: "fabric-front", row_id: "s2-l140" },
  required: true, visible: true, fixed_quantity: 1, allowed_item_ids: allowed,
});
const child = {
  ...family.childTemplate!,
  accessory_pricing: [
    {
      id: "us-og-front-stirrups-880", group_name: "Front Stirrups",
      conditional_configuration: { role: "companion" as const, selection: "exactly_one" as const, applicability: [frontRule(["880", "883", "885"])] },
      items: [{ id: "880", item_name: "Front Stirrups Kit Art.880", price: 25 }, { id: "883", item_name: "Central Stirrups Kit Art.883", price: 35 }, { id: "885", item_name: "Central Bar Stirrups Kit Art.885", price: 30 }, { id: "887", item_name: "Felt only kit", price: 40 }],
    },
    {
      id: "pins", group_name: "Pins",
      conditional_configuration: { role: "companion" as const, selection: "exactly_one" as const, applicability: [{ ...frontRule(["pin"]) }] },
      items: [{ id: "pin", item_name: "Pin kit", price: 2 }],
    },
    { id: "raisers", group_name: "Glass raisers", items: [{ id: "raiser", item_name: "Glass raiser", price: 4 }] },
  ],
};
type Instance = NonNullable<ConfigurationPriceInput["context"]["linked"]>[number]["instances"][number];
const instance = (quantity: number, extra: Partial<Instance> = {}): Instance => ({ ...chosen, instance: { id: "a", label: "" }, quantity, accessoryQuantities: undefined, perScreenFixedQuantities: undefined, ...extra });
const OXI_RULES: LinkedDefaultAccessoryRule[] = [
  { group_id: "us-og-front-stirrups-880", item_id: "883", parent_name_contains: "bench" },
  { group_id: "us-og-front-stirrups-880", item_id: "880" },
];
const singleDesk: LinkedParentRow = { groupId: "pdesk", rowId: "r005", name: "P Desk W160 D70" };
const benchDesk: LinkedParentRow = { groupId: "pdesk", rowId: "pd70-067-n2", name: "P Bench 2 Persons W160 D145.2" };
const price = (inst: Instance, rules: unknown = OXI_RULES, parentRow: LinkedParentRow = singleDesk) =>
  priceConfiguration({
    ...input,
    context: { ...input.context, linked: [{ ...family, link: { ...family.link, default_accessories: rules }, childTemplate: child, parentRow, instances: [inst] }] },
  }).linked[0];
const picks = (line: ReturnType<typeof price>) => line.selectedAccessories.map(({ id, qty }) => [id, qty]);

test("3 linked screens on a single desk get 3 Art.880 kits (and the required single pin kit) without opening Edit accessories", () => {
  const line = price(instance(3));
  assert.deepEqual(picks(line), [["880", 3], ["pin", 3]]);
  assert.deepEqual(line.autoAccessoryQuantities, { "880": 1, pin: 1 });
  assert.deepEqual(line.missingRequiredAccessories, []);
  assert.equal(line.accessoryTotal, 3 * 25 + 3 * 2);
});

test("a bench desk gets Art.883 from the first matching rule; the quantity follows the screens", () => {
  assert.deepEqual(picks(price(instance(2), OXI_RULES, benchDesk)), [["883", 2], ["pin", 2]]);
  assert.deepEqual(picks(price(instance(1), OXI_RULES, benchDesk)), [["883", 1], ["pin", 1]]);
});

test("without a default the required group stays empty and blocks the line with a clear message", () => {
  const line = price(instance(3), []);
  assert.deepEqual(picks(line), [["pin", 3]]);
  assert.deepEqual(line.missingRequiredAccessories, [{ groupId: "us-og-front-stirrups-880", groupName: "Front Stirrups", message: "Choose Front Stirrups" }]);
});

test("a screen that is not added (qty 0) is never blocked", () => {
  const line = price(instance(0), []);
  assert.deepEqual(line.missingRequiredAccessories, []);
  assert.deepEqual(line.selectedAccessories, []);
});

test("the user's own pick wins over the default, and the user can still change the quantity", () => {
  const line = price(instance(3, { accessoryQuantities: { "885": 1 }, perScreenFixedQuantities: true }));
  assert.deepEqual(picks(line), [["885", 3], ["pin", 3]]);
  assert.deepEqual(line.missingRequiredAccessories, []);
  const typed = price(instance(3, { accessoryQuantities: { "885": 1, pin: 1, raiser: 2 }, perScreenFixedQuantities: true }));
  assert.deepEqual(picks(typed), [["885", 3], ["pin", 3], ["raiser", 2]]);
});

test("optional accessories are never added, even if a rule names them", () => {
  const line = price(instance(2), [...OXI_RULES, { group_id: "raisers", item_id: "raiser" }]);
  assert.ok(!line.selectedAccessories.some(({ id }) => id === "raiser"));
});

test("a default the screen's own rules don't allow is ignored", () => {
  const line = price(instance(2), [{ group_id: "us-og-front-stirrups-880", item_id: "887" }]);
  assert.ok(!line.selectedAccessories.some(({ id }) => id === "887"));
  assert.equal(line.missingRequiredAccessories.length, 1);
});

test("rules can match the parent's group, exact rows or name text; all given conditions must match", () => {
  const rule = (extra: Partial<LinkedDefaultAccessoryRule>): LinkedDefaultAccessoryRule => ({ group_id: "g", item_id: "i", ...extra });
  assert.equal(linkedDefaultRuleMatchesParent(rule({}), null), true);
  assert.equal(linkedDefaultRuleMatchesParent(rule({ parent_group_ids: ["pdesk"] }), singleDesk), true);
  assert.equal(linkedDefaultRuleMatchesParent(rule({ parent_group_ids: ["qdesk"] }), singleDesk), false);
  assert.equal(linkedDefaultRuleMatchesParent(rule({ parent_row_ids: ["r005"] }), singleDesk), true);
  assert.equal(linkedDefaultRuleMatchesParent(rule({ parent_name_contains: "BENCH" }), benchDesk), true);
  assert.equal(linkedDefaultRuleMatchesParent(rule({ parent_group_ids: ["pdesk"], parent_name_contains: "Bench" }), singleDesk), false);
  assert.equal(linkedDefaultRuleMatchesParent(rule({ parent_name_contains: "Bench" }), null), false);
});

test("stored rules are read leniently", () => {
  assert.deepEqual(normalizeLinkedDefaultAccessories(null), []);
  assert.deepEqual(normalizeLinkedDefaultAccessories([{ group_id: " g ", item_id: "i", parent_row_ids: ["r1", "r1", ""], parent_name_contains: " " }, { item_id: "x" }, "bad"]),
    [{ group_id: "g", item_id: "i", parent_row_ids: ["r1"] }]);
});

test("saved setups keep the picks plus the defaults in the per-screen format; older absolute picks stay as they were", () => {
  assert.deepEqual(linkedAccessoriesToKeep(undefined, undefined, { "880": 1 }), { accessoryQuantities: { "880": 1 }, perScreenFixedQuantities: true });
  assert.deepEqual(linkedAccessoriesToKeep({ raiser: 2 }, true, { "880": 1 }), { accessoryQuantities: { raiser: 2, "880": 1 }, perScreenFixedQuantities: true });
  assert.deepEqual(linkedAccessoriesToKeep({ raiser: 2 }, undefined, { "880": 1 }), { accessoryQuantities: { raiser: 2 }, perScreenFixedQuantities: undefined });
  assert.deepEqual(linkedAccessoriesToKeep(undefined, undefined, {}), { accessoryQuantities: {}, perScreenFixedQuantities: undefined });
});

test("Product Library: a linked product with a missing required accessory can't be added, saved or updated, and says why", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    "const missingRequiredLinkedAccessory = linkedMissingMessages.length > 0;",
    "missingRequiredAccessorySelection || missingRequiredLinkedAccessory || needsUpdatedPriceDecision || hasUnavailableSelectedPrice}",
    "missingRequiredAccessorySelection || missingRequiredLinkedAccessory || needsUpdatedPriceDecision || hasUnavailableSelectedPrice || blockServerFinishAdd}",
    "blockedReason={missingRequiredLinkedAccessory ? linkedMissingMessages[0] : null}",
    "const existingAddBlocked = missingExchangeRate || price.status === \"needs\" || needsUpdatedPriceDecision || missingRequiredLinkedAccessory;",
    "link, childTemplate: templateById.get(link.linked_template_id), parentRow: linkedParentRow,",
    "{line.missingRequiredAccessories.map((missing) => (",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected wiring: ${expected}`));
  const button = readFileSync("components/quotations/save-to-my-collection-button.tsx", "utf8");
  assert.ok(button.includes("disabled={Boolean(blockedReason)}"));
  assert.ok(button.includes("if (blockedReason) return;"));
});
