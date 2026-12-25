import assert from "node:assert/strict";
import test from "node:test";
import { parseSourceImageHints, sourceImageHintRect } from "./source-image-hints";

test("image hints keep only well-formed boxes inside the page", () => {
  const hints = parseSourceImageHints([
    { rowId: "mo100", page: 3, box: { x: 0.1, y: 0.2, width: 0.3, height: 0.25 } },
    { rowId: "bad-page", page: 0, box: { x: 0.1, y: 0.2, width: 0.3, height: 0.25 } },
    { rowId: "outside", page: 2, box: { x: 0.8, y: 0.2, width: 0.3, height: 0.25 } },
    { rowId: "", page: 2, box: { x: 0.1, y: 0.2, width: 0.3, height: 0.25 } },
    "nonsense",
  ]);
  assert.deepEqual(hints.map((hint) => hint.rowId), ["mo100"]);
  assert.deepEqual(parseSourceImageHints(null), []);
});

test("an image hint becomes a pixel rectangle on the rendered page", () => {
  const [hint] = parseSourceImageHints([{ rowId: "a", page: 1, box: { x: 0.25, y: 0.5, width: 0.5, height: 0.25 } }]);
  assert.deepEqual(sourceImageHintRect(hint, 1000, 2000), { x: 250, y: 1000, width: 500, height: 500 });
});
