import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { canMergeHistory, nextHistoryGroup, runInHistoryBatch, withHistoryBatch, type HistoryGroup, type HistoryOptions } from "../local/history-batch";
import { recalculateWorkspace, type LocalQuotationItem, type LocalQuotationWorkspace } from "../local/quotation-workspace";
import {
  clientBrandChoiceFor,
  clientBrandMessage,
  clientBrandNote,
  clientBrandPatch,
  clientBrandPreview,
  clientBrandSuggestions,
  clientBrandTextWarning,
  clientBrandUpdates,
  eligibleClientBrandRows,
  sentQuotationWarning,
  sharedSupplierWarnings,
  type ClientBrandChoice,
} from "./client-brand-bulk";
import { withClientFacing } from "./client-facing-brand";

const item = (id: string, extra: Partial<LocalQuotationItem> = {}) => ({
  id, item_type: "product", line_style: "normal", source_component_data: null, is_active: true,
  item_name_snapshot: id, item_code_snapshot: null, model_snapshot: null, specification_snapshot: null, finish_snapshot: null,
  size_snapshot: null, notes: null, brand_name_snapshot: "Realbrand", origin_snapshot: "Realland", supplier_name_snapshot: "Realsupplier",
  qty: 1, unit_price: 100, discount_type: "amount", discount_value: 0, net_price: 100, net_total: 100, sort_order: 0,
  is_optional: false, parent_item_id: null, include_in_total: true, is_rate_only: false, section_id: "s1", ...extra,
}) as LocalQuotationItem;

const choice = (patch: Partial<ClientBrandChoice>): ClientBrandChoice => ({ brand: "keep", brandText: "", origin: "keep", originText: "", ...patch });
const brandStates = [["keep", "", { mode: "original" }], ["custom", " LAS Projects ", { mode: "custom", value: "LAS Projects" }], ["hidden", "", { mode: "hidden" }]] as const;
const originStates = [["keep", "", { mode: "original" }], ["custom", "Italy", { mode: "custom", value: "Italy" }], ["hidden", "", { mode: "hidden" }]] as const;

test("every choice combination builds the patch and keeps the other keys", () => {
  for (const [brand, brandText, brandValue] of brandStates) {
    for (const [origin, originText, originValue] of originStates) {
      const patch = clientBrandPatch(choice({ brand, brandText, origin, originText }));
      assert.deepEqual(patch, { brand: brandValue, origin: originValue });
      const data = withClientFacing({ other: 1 }, patch!);
      assert.equal(data.other, 1);
      assert.equal("client_facing" in data, !(brand === "keep" && origin === "keep"));
    }
  }
  assert.equal(clientBrandPatch(choice({ brand: "custom", brandText: "   " })), null);
  assert.equal(clientBrandPatch(choice({ origin: "custom" })), null);
});

test("note, blank, heading and subtotal rows are skipped and counted", () => {
  const rows = [item("a"), item("n", { item_type: "note" }), item("b", { item_type: "blank" }), item("s", { item_type: "subtotal" }), item("h", { line_style: "heading" }), item("c")];
  assert.deepEqual(eligibleClientBrandRows(rows).map((row) => row.id), ["a", "c"]);
  const set = clientBrandPatch(choice({ brand: "hidden" }))!;
  assert.equal(clientBrandMessage(set, 2, 4), "Client brand set on 2 rows (4 skipped: no brand on that row type).");
  assert.equal(clientBrandMessage(set, 1, 0), "Client brand set on 1 row.");
  assert.equal(clientBrandMessage(clientBrandPatch(choice({}))!, 5, 0), "Client brand cleared on 5 rows.");
});

test("only rows whose override really changes are written", () => {
  const rows = [item("a"), item("b", { source_component_data: { client_facing: { brand: { mode: "hidden" } } } })];
  assert.deepEqual(clientBrandUpdates(rows, clientBrandPatch(choice({}))!).map((update) => update.id), ["b"]);
  assert.deepEqual(clientBrandUpdates(rows, clientBrandPatch(choice({ brand: "hidden" }))!).map((update) => update.id), ["a"]);
});

test("a sent quotation warns, a draft does not", () => {
  assert.equal(sentQuotationWarning("draft"), null);
  for (const status of ["submitted", "approved", "rejected", "converted"]) assert.ok(sentQuotationWarning(status), status);
  assert.equal(sentQuotationWarning("pending_approval"), "This quotation is already pending approval. The client may have seen the real brand. Documents downloaded from now on will show the new brand.");
});

test("a supplier still printed on unselected rows warns, ignoring case and spaces", () => {
  const rows = [
    item("a"), item("b", { supplier_name_snapshot: " REALSUPPLIER " }), item("c", { supplier_name_snapshot: "realsupplier" }),
    item("d", { source_component_data: { client_facing: { brand: { mode: "hidden" } } } }),
    item("n", { item_type: "note" }), item("x", { supplier_name_snapshot: "Other" }),
  ];
  assert.deepEqual(sharedSupplierWarnings(rows, ["a"]), [
    'The supplier "Realsupplier" is also on 2 other rows that still show the real brand. The Delivery Note heading will still show the real supplier for those rows. Select all of that supplier\'s rows to hide it.',
  ]);
  assert.match(sharedSupplierWarnings(rows, ["a", "b"])[0], /on 1 other row that still shows the real brand.*for that row\./);
  assert.deepEqual(sharedSupplierWarnings(rows, ["a", "b", "c"]), []);
});

test("the real brand written in row text warns; short and empty brands are ignored", () => {
  for (const field of ["item_name_snapshot", "model_snapshot", "item_code_snapshot", "specification_snapshot", "finish_snapshot", "size_snapshot", "notes"] as const) {
    assert.equal(clientBrandTextWarning([item("a", { [field]: "Chair by REALBRAND" })]),
      "1 selected row mentions the real brand in its text (item name or specification). The client will still see it there.", field);
  }
  assert.match(clientBrandTextWarning([item("a", { notes: "realbrand" }), item("b", { specification_snapshot: "Realbrand" })])!, /^2 selected rows mention/);
  assert.equal(clientBrandTextWarning([item("a")]), null);
  assert.equal(clientBrandTextWarning([item("a", { brand_name_snapshot: "HP", notes: "HP chair" })]), null);
  assert.equal(clientBrandTextWarning([item("a", { brand_name_snapshot: null, notes: "chair" })]), null);
});

const expected = {
  "keep/keep": ["Realbrand - Realland", null, null],
  "custom/keep": ["LAS Projects - Realland", "Client sees: LAS Projects - Realland", "Shown to client as: LAS Projects, Realland"],
  "hidden/keep": ["Realland", "Client sees: Realland", "Shown to client as: no brand, Realland"],
  "keep/custom": ["Realbrand - Italy", "Client sees: Realbrand - Italy", "Shown to client as: Realbrand, Italy"],
  "keep/hidden": ["Realbrand", "Client sees: Realbrand", "Shown to client as: Realbrand, no country"],
  "custom/custom": ["LAS Projects - Italy", "Client sees: LAS Projects - Italy", "Shown to client as: LAS Projects, Italy"],
  "hidden/hidden": ["nothing", "Client sees: nothing", "Shown to client as: no brand, no country"],
} as const;

test("preview, Client View caption and Internal View marker follow the states", () => {
  for (const [key, [preview, client, internal]] of Object.entries(expected)) {
    const [brand, origin] = key.split("/") as [ClientBrandChoice["brand"], ClientBrandChoice["origin"]];
    const patch = clientBrandPatch(choice({ brand, origin, brandText: "LAS Projects", originText: "Italy" }))!;
    assert.equal(clientBrandPreview(item("a"), patch), `Client will see: ${preview}`, key);
    const stored = item("a", { source_component_data: withClientFacing(null, patch) });
    assert.equal(clientBrandNote(stored, "client"), client, key);
    assert.equal(clientBrandNote(stored, "internal"), internal, key);
  }
});

test("suggestions come from the saved list and this quotation; a shared override prefills the dialog", () => {
  const shown = withClientFacing(null, { brand: { mode: "custom", value: "LAS Projects" }, origin: { mode: "custom", value: "Italy" } });
  const rows = [item("a", { source_component_data: shown }), item("b", { source_component_data: shown }), item("c")];
  assert.deepEqual(clientBrandSuggestions(rows, [{ name: "Studio One" }, { name: "las projects" }]), {
    brands: ["Studio One", "las projects"], countries: ["Italy", "Realland"],
  });
  assert.deepEqual(clientBrandSuggestions(rows, []).brands, ["LAS Projects"]);
  assert.deepEqual(clientBrandChoiceFor([rows[0], rows[1]]), { brand: "custom", brandText: "LAS Projects", origin: "custom", originText: "Italy" });
  assert.deepEqual(clientBrandChoiceFor([rows[0], rows[2]]), choice({}));
});

// The builder's commit() history bookkeeping, driven by the same lib helpers it uses (as in bulk-row-actions.test.mts).
function history(initial: LocalQuotationWorkspace) {
  const state = { workspace: initial, past: [] as LocalQuotationWorkspace[], future: [] as LocalQuotationWorkspace[], group: null as HistoryGroup };
  const batchRef = { current: null as string | null };
  const commit = (next: (current: LocalQuotationWorkspace) => LocalQuotationWorkspace, options: HistoryOptions) => {
    const effective = withHistoryBatch(batchRef.current, options);
    const canMerge = canMergeHistory(state.group, effective, 0, 1200);
    if (!canMerge) state.past.push(state.workspace);
    state.future = [];
    state.group = nextHistoryGroup(state.group, effective, canMerge, 0);
    state.workspace = recalculateWorkspace({ ...next(state.workspace), has_unsaved_changes: true });
  };
  const apply = (ids: string[], value: ClientBrandChoice) => {
    const rows = eligibleClientBrandRows(state.workspace.items.filter((row) => ids.includes(row.id)));
    runInHistoryBatch(batchRef, () => {
      for (const update of clientBrandUpdates(rows, clientBrandPatch(value)!)) {
        commit((current) => ({ ...current, items: current.items.map((row) => (row.id === update.id ? { ...row, source_component_data: update.source_component_data } : row)) }), { groupKey: `item:${update.id}`, mode: "merge" });
      }
    });
  };
  const undo = () => { state.future.unshift(state.workspace); state.workspace = state.past.pop()!; };
  const redo = () => { state.past.push(state.workspace); state.workspace = state.future.shift()!; };
  return { state, apply, undo, redo };
}

test("one Undo restores every row, Redo re-applies, and the real values never change", () => {
  const initial = recalculateWorkspace({ items: [item("a"), item("b"), item("c")], sections: [], layout_settings: {}, metadata: {}, vat_percent: 5, overall_discount_type: "amount", overall_discount_value: 0, has_unsaved_changes: false } as never);
  const { state, apply, undo, redo } = history(initial);
  const real = (ws: LocalQuotationWorkspace) => ws.items.map((row) => [row.brand_name_snapshot, row.origin_snapshot, row.supplier_name_snapshot]);
  const stored = () => state.workspace.items.map((row) => JSON.stringify(row.source_component_data));
  apply(["a", "b", "c"], choice({ brand: "custom", brandText: "LAS Projects", origin: "custom", originText: "Italy" }));
  assert.equal(state.past.length, 1, "one history step");
  assert.equal(state.workspace.has_unsaved_changes, true);
  assert.notEqual(JSON.stringify(state.workspace.items), JSON.stringify(initial.items), "the workspace signature changes");
  const applied = stored();
  assert.deepEqual(real(state.workspace), real(initial));
  undo();
  assert.deepEqual(stored(), ["null", "null", "null"]);
  assert.deepEqual(real(state.workspace), real(initial));
  redo();
  assert.deepEqual(stored(), applied);
});

const require = createRequire(import.meta.url);
const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the dialog shows its texts, choices, warnings and the apply count", () => {
  const { ClientBrandDialog } = require("../../components/quotations/client-brand-dialog");
  const rows = [item("a", { notes: "Realbrand" }), item("n", { item_type: "note" })];
  const html = renderToStaticMarkup(createElement(ClientBrandDialog, {
    rows, allItems: [...rows, item("z")], status: "submitted", savedBrands: [], onApply: () => undefined, onClose: () => undefined,
  }));
  for (const text of [
    "Client brand and country", "What the client sees on quotations and documents. Procurement always sees the real brand.",
    "Keep the real brand", "Show a different brand", "Do not show a brand", "Keep the real country", "Show a different country", "Do not show a country",
    "Client will see: Realbrand - Realland", "Apply to 1 row", "Cancel", "This quotation is already submitted.",
  ]) assert.ok(html.includes(text), text);
  assert.match(html, /<dialog[^>]*role="dialog"[^>]*aria-labelledby=|<dialog[^>]*aria-labelledby=[^>]*role="dialog"/);
  assert.doesNotMatch(html, /other row|mention the real brand|mentions the real brand/, "keeping the real brand raises no brand warnings");
});

test("the bar has the button and the builder applies in one history step", () => {
  assert.match(source("components/quotations/local-bulk-action-bar.tsx"), /onClick=\{onClientBrand\}>Client brand</);
  const builder = source("components/quotations/local-quotation-builder.tsx");
  assert.match(builder, /runInHistoryBatch\(historyBatchRef, \(\) => \{\s*for \(const update of clientBrandUpdates\(eligible, patch\)\) updateItem\(update\.id, \{ source_component_data: update\.source_component_data \}\);/);
  assert.match(builder, /savedBrands=\{\[\.\.\.savedBrands, \.\.\.addedBrands\]\}/);
});
