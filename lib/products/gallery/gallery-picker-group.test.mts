import assert from "node:assert/strict";
import test from "node:test";
import { groupGalleryPickerItems, pickerVersionLabels } from "./gallery-picker";

const first = { id: "bench-oak", templateId: "bench", displayName: "Bench Oak", quotedCount: 8 };
const second = { id: "desk", templateId: "desk", displayName: "Desk", quotedCount: 5 };
const third = { id: "bench-walnut", templateId: "bench", displayName: "Bench Walnut", quotedCount: 2 };

test("Gallery groups by template and retains display order and the original entries", () => {
  const groups = groupGalleryPickerItems([first, second, third]);
  assert.deepEqual(groups.map(({ entries }) => entries), [[first, third], [second]]);
  assert.equal(groups[1].entries[0], second);
  assert.deepEqual(groupGalleryPickerItems([third, second, first]).map(({ entries }) => entries), [[third, first], [second]]);
});

test("Gallery keeps entries without templates separate", () => {
  const entries = [{ ...first, templateId: null }, { ...third, templateId: null }];
  assert.deepEqual(groupGalleryPickerItems(entries).map(({ entries }) => entries), entries.map((entry) => [entry]));
});

test("Gallery groups the filtered page and grows an existing group after loading more", () => {
  const filtered = [first, second, third].filter((item) => item.displayName.startsWith("Bench"));
  const [before] = groupGalleryPickerItems(filtered.slice(0, 1));
  const [after] = groupGalleryPickerItems(filtered);
  assert.equal(before.key, after.key);
  assert.deepEqual(after.entries, [first, third]);
});

test("expanded Gallery rows use the entry's own tags when present", () => {
  assert.equal(pickerVersionLabels({ tags: ["Oak", "Four seats"] }), "Oak · Four seats");
  assert.equal(pickerVersionLabels({ tags: [] }), "");
});
