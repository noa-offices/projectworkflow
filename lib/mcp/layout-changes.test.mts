import assert from "node:assert/strict";
import test from "node:test";
import { planLayoutChanges, type EditLine } from "./quotation-edit";
import { duplicateSectionTitles } from "../products/quote-picks-draft";

const line = (id: string, section: string, name: string, qty: number, extra: Partial<EditLine> = {}) =>
  ({ id, section_id: section, item_name_snapshot: name, qty, is_active: true, parent_item_id: null, ...extra }) as unknown as EditLine;
const sections = [{ id: "s-reception", section_title: "Reception" }, { id: "s-pantry", section_title: "Pantry" }];
const lines = [line("l1", "s-reception", "Caterpillar", 1), line("l2", "s-reception", "Clay Lounge", 3), line("l3", "s-pantry", "Plate", 2), line("opt", "s-reception", "Cushion", 1, { parent_item_id: "l1" })];

test("a picks section with a name already in the quotation is caught, ignoring case and spaces", () => {
  assert.deepEqual(duplicateSectionTitles(["Reception", " waiting  area", "Lobby"], ["RECEPTION", "Waiting Area", null]), ["Reception", "waiting  area"]);
  assert.deepEqual(duplicateSectionTitles(["Lobby"], ["Reception"]), []);
});

test("replacements stay in the old line's section, keep the old qty unless a new one is given, and removals need no pick", () => {
  const { picks, list } = planLayoutChanges(lines, sections, [
    { type: "replace", line_id: "l1", item: { template_id: "moon" } },
    { type: "replace", line_id: "l2", item: { template_id: "melody", qty: 4 } },
    { type: "add", section_id: "s-pantry", item: { template_id: "lolly", qty: 2 } },
    { type: "remove", line_id: "l3" },
  ]);
  assert.deepEqual(picks.map((pick) => [pick.title, pick.items[0].template_id, pick.items[0].qty]), [["Reception", "moon", 1], ["Reception", "melody", 4], ["Pantry", "lolly", 2]]);
  assert.deepEqual(list, [
    { type: "replace", line_id: "l1", old_name: "Caterpillar", old_qty: 1, section: 0 },
    { type: "replace", line_id: "l2", old_name: "Clay Lounge", old_qty: 3, section: 1 },
    { type: "add", section_id: "s-pantry", section: 2 },
    { type: "remove", line_id: "l3", old_name: "Plate", old_qty: 2 },
  ]);
});

test("unclear layout changes are refused", () => {
  assert.throws(() => planLayoutChanges(lines, sections, [{ type: "remove", line_id: "l3" }]), /preview_quotation_edit/);
  assert.throws(() => planLayoutChanges(lines, sections, [{ type: "replace", line_id: "nope", item: { template_id: "x" } }]), /not an active line/);
  assert.throws(() => planLayoutChanges(lines, sections, [{ type: "replace", line_id: "opt", item: { template_id: "x" } }]), /option row/);
  assert.throws(() => planLayoutChanges(lines, sections, [{ type: "add", section_id: "s-other", item: { template_id: "x", qty: 1 } }]), /not in this quotation/);
  assert.throws(() => planLayoutChanges(lines, sections, [{ type: "replace", line_id: "l1", item: { template_id: "x" } }, { type: "remove", line_id: "l1" }]), /twice/);
  assert.throws(() => planLayoutChanges(lines, sections, []), /Give 1 to/);
});
