import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { floatingToolbarPosition } from "./floating-toolbar-position.js";

const viewport = { width: 800, height: 600 };
const toolbar = { width: 160, height: 32 };

test("centers the toolbar below the entire picture", () => {
  assert.deepEqual(floatingToolbarPosition({ left: 200, right: 320, top: 100, bottom: 186 }, toolbar, viewport), {
    left: 180,
    top: 190,
    maxHeight: 402,
  });
});

test("flips above near the bottom and clamps the right edge", () => {
  assert.deepEqual(floatingToolbarPosition({ left: 670, right: 800, top: 502, bottom: 588 }, toolbar, viewport), {
    left: 632,
    top: 466,
    maxHeight: 490,
  });
});

test("clamps the left edge and constrains a tall toolbar to avoid covering the image", () => {
  assert.deepEqual(floatingToolbarPosition({ left: 0, right: 40, top: 100, bottom: 560 }, { ...toolbar, height: 160 }, viewport), {
    left: 8,
    top: 8,
    maxHeight: 88,
  });
});

test("hides the toolbar when its anchor is outside the viewport or leaves no room", () => {
  assert.equal(floatingToolbarPosition({ left: 40, right: 120, top: 605, bottom: 691 }, toolbar, viewport), null);
  assert.equal(floatingToolbarPosition({ left: 40, right: 120, top: 0, bottom: 600 }, toolbar, viewport), null);
});

test("image actions stay unmounted until requested on an editable cell", () => {
  const source = readFileSync(new URL("../../components/quotations/quotation-image-cell-base.tsx", import.meta.url), "utf8");
  assert.match(source, /const \[toolsOpen, setToolsOpen\] = useState\(false\)/);
  assert.match(source, /const showTools = canEdit && toolsOpen && !isEditingInCell/);
  assert.match(source, /\{showTools \? \(\s*<QuotationImageFloatingToolbar[\s\S]*?data-quotation-image-controls/);
  assert.match(source, /onDoubleClick=\{openTools\}/);
  assert.match(source, /event\.key === "Enter" \|\| event\.key === "F2"/);
});
