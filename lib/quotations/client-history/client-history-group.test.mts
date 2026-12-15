import assert from "node:assert/strict";
import test from "node:test";
import { configurationSpecPreviews, groupClientHistory } from "./client-history-group";
import type { ClientHistoryListItem } from "./client-history";

function historyEntry(id: string, overrides: Partial<ClientHistoryListItem> = {}): ClientHistoryListItem {
  return {
    id,
    kind: "configured",
    itemName: "OXI_P",
    brand: "LAS MOBILI",
    itemCode: "",
    specShort: "",
    unitLabel: "",
    qty: 1,
    currency: "AED",
    lastUnitPrice: 100,
    listUnitPrice: null,
    discountType: null,
    discountValue: null,
    lastQuotedAt: "2026-12-02T08:00:00Z",
    lastQuotationNo: null,
    hasRecipe: true,
    templateId: "oxi-template",
    picture: null,
    priceHistory: [],
    ...overrides,
  };
}

function groupsOfIds(items: ClientHistoryListItem[]) {
  return groupClientHistory(items).map(({ entries }) => entries.map(({ id }) => id));
}

test("a single entry is preserved as the original item", () => {
  const entry = historyEntry("only");
  const [group] = groupClientHistory([entry]);
  assert.equal(group.entries.length, 1);
  assert.equal(group.entries[0], entry);
});

test("groups configured and library entries only when template, name and brand match", () => {
  const entries = [
    historyEntry("configured"),
    historyEntry("library", { kind: "library", hasRecipe: false }),
    historyEntry("other-template", { templateId: "other" }),
    historyEntry("other-name", { itemName: "OXI_P variant" }),
    historyEntry("other-brand", { brand: "Another brand" }),
    historyEntry("custom-1", { kind: "custom", templateId: null }),
    historyEntry("custom-2", { kind: "custom", templateId: null }),
    historyEntry("custom-with-template", { kind: "custom" }),
    historyEntry("no-template-1", { templateId: null }),
    historyEntry("no-template-2", { templateId: null }),
  ];
  assert.deepEqual(groupsOfIds(entries), [
    ["configured", "library"], ["other-template"], ["other-name"], ["other-brand"],
    ["custom-1"], ["custom-2"], ["custom-with-template"], ["no-template-1"], ["no-template-2"],
  ]);
});

test("orders groups by their newest entry and entries newest first", () => {
  const older = historyEntry("older", { lastQuotedAt: "2026-12-01T08:00:00Z" });
  const otherProduct = historyEntry("other-product", { templateId: "other" });
  const newer = historyEntry("newer", { lastQuotedAt: "2026-12-03T08:00:00Z" });
  const items = [older, otherProduct, newer];
  assert.deepEqual(groupsOfIds(items), [["newer", "older"], ["other-product"]]);
  assert.deepEqual(items, [older, otherProduct, newer]);
});

test("groups the entries left after applying search and kind filters", () => {
  const entries = [
    historyEntry("configured-1", { itemCode: "BENCH" }),
    historyEntry("configured-2", { itemCode: "BENCH" }),
    historyEntry("library", { kind: "library", itemCode: "BENCH" }),
    historyEntry("configured-3", { itemCode: "CLUSTER" }),
  ];
  const matched = entries.filter((item) => item.kind === "configured" && item.itemCode === "BENCH");
  assert.deepEqual(groupsOfIds(matched), [["configured-1", "configured-2"]]);
});

test("loading more grows an existing group under the same key", () => {
  const firstPage = [historyEntry("first"), historyEntry("other", { templateId: "other" })];
  const older = historyEntry("older", { lastQuotedAt: "2026-12-01T08:00:00Z" });
  const [before] = groupClientHistory(firstPage);
  const [after] = groupClientHistory([...firstPage, older]);
  assert.equal(after.key, before.key);
  assert.deepEqual(after.entries, [firstPage[0], older]);
});

test("removes common leading wording, including the prefix shared by near-identical siblings", () => {
  const shared = "A versatile desk system. ".repeat(8);
  assert.deepEqual(configurationSpecPreviews([
    `${shared}Bench desk system. Oak finish.`,
    `${shared}Cluster of four workstations.`,
    `${shared}Bench desk system. Walnut finish.`,
  ]), ["Oak finish.", "Cluster of four workstations.", "Walnut finish."]);
});

test("identical and empty specifications get a usable preview without inventing differences", () => {
  assert.deepEqual(configurationSpecPreviews(["Oak\n  top", "", "Oak top", "   "]), ["Oak top", "", "Oak top", ""]);
  assert.deepEqual(configurationSpecPreviews(["Oak top", "Oak top with black legs"]), ["Oak top", "with black legs"]);
});
