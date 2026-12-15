import assert from "node:assert/strict";
import test from "node:test";
import { groupPictures, pickerNameDifferences } from "../product-picker-groups";

test("the first pictured entry is the cover and duplicate paths or missing pictures add no thumbnails", () => {
  const entries = [
    { id: "missing", ref: null },
    { id: "newest-picture", ref: "products/bench.png" },
    { id: "same", ref: "products/bench.png" },
    { id: "other", ref: "products/workstation.png" },
    { id: "blank", ref: "" },
  ];
  const select = (entry: (typeof entries)[number]) => entry.ref;
  const pictures = groupPictures(entries, select);
  assert.equal(pictures.cover, entries[1]);
  assert.deepEqual(pictures.extras.map(({ entry }) => entry), [entries[3]]);
  assert.equal(pictures.remaining, 0);
  const shared = groupPictures(entries.slice(0, 3), select);
  assert.deepEqual(shared.extras, []);
  assert.equal(shared.cover, entries[1]);
  assert.equal(groupPictures([entries[0]], select).cover, entries[0]);
});

test("signed URLs with different tokens are one picture and the strip caps extras at three", () => {
  const entries = [
    "https://example.com/bench.png?token=first",
    "https://example.com/bench.png?token=second",
    "https://example.com/desk.png?token=a",
    "https://example.com/cluster.png?token=b",
    "https://example.com/table.png?token=c",
    "https://example.com/finish.png?token=d",
    "https://example.com/layout.png?token=e",
  ];
  const pictures = groupPictures(entries, (entry) => entry);
  assert.equal(pictures.cover, entries[0]);
  assert.deepEqual(pictures.extras.map(({ entry }) => entry), entries.slice(2, 5));
  assert.equal(pictures.remaining, 2);
});

test("a name adds a distinguishing line only when the shorter words are different", () => {
  assert.deepEqual(pickerNameDifferences(["Every Oak", "Every Walnut", "Jera"]), ["Oak", "Walnut", ""]);
  assert.deepEqual(pickerNameDifferences(["Every Oak", "Every  Oak", "Every Walnut", ""]), ["", "", "Walnut", ""]);
  assert.deepEqual(pickerNameDifferences(["Every", "Every"]), ["", ""]);
});
