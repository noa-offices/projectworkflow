import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { defaultImageDisplaySettings } from "../image-display-settings.js";
import { clampZoom, dragToPosition, nudgePosition, wheelToZoom } from "./image-pan-zoom.js";

const frame = { width: 240, height: 120 };
const sameAspectImage = { width: 800, height: 400 };
const squareImage = { width: 400, height: 400 };
const center = { positionX: 50, positionY: 50 };

function visibleOffset(frameSize: number, fittedSize: number, zoom: number, position: number) {
  const origin = position * frameSize / 100;
  const objectOffset = position * (frameSize - fittedSize) / 100;
  return origin + zoom * (objectOffset - origin);
}

for (const zoom of [1.5, 2, 3]) {
  test(`drag follows the pointer on both axes in both directions at zoom ${zoom}`, () => {
    const settings = { ...defaultImageDisplaySettings, zoom };
    for (const delta of [{ x: 12, y: -9 }, { x: -12, y: 9 }]) {
      // A same-aspect image fits the whole frame before scaling.
      const { positionX, positionY } = dragToPosition(settings, frame, sameAspectImage, delta);
      const dx = visibleOffset(frame.width, frame.width, zoom, positionX) - visibleOffset(frame.width, frame.width, zoom, 50);
      const dy = visibleOffset(frame.height, frame.height, zoom, positionY) - visibleOffset(frame.height, frame.height, zoom, 50);
      assert.ok(Math.abs(dx - delta.x) < 0.001);
      assert.ok(Math.abs(dy - delta.y) < 0.001);
    }
  });
}

test("contain at zoom 1 only pans along the letterboxed axis", () => {
  assert.deepEqual(dragToPosition(defaultImageDisplaySettings, frame, squareImage, { x: 12, y: 9 }), {
    positionX: 60,
    positionY: 50,
  });
});

test("contain can have positive travel on one axis and negative travel on the other", () => {
  const position = dragToPosition({ ...defaultImageDisplaySettings, zoom: 1.5 }, frame, squareImage, { x: 6, y: 6 });
  assert.ok(Math.abs(position.positionX - 60) < 0.001);
  assert.ok(Math.abs(position.positionY - 40) < 0.001);
});

test("fill pans the overflowing axis and clamps at both limits", () => {
  const settings = { ...defaultImageDisplaySettings, fit: "cover" as const };
  assert.deepEqual(dragToPosition(settings, frame, squareImage, { x: 40, y: 900 }), { positionX: 50, positionY: 0 });
  assert.deepEqual(dragToPosition(settings, frame, squareImage, { x: -40, y: -900 }), { positionX: 50, positionY: 100 });
});

test("invalid and zero geometry leave positions finite, and invalid deltas are ignored", () => {
  const settings = { ...defaultImageDisplaySettings, zoom: 2, positionX: NaN, positionY: 0 };
  assert.deepEqual(dragToPosition(settings, { ...frame, height: 0 }, squareImage, { x: 10, y: 10 }), { positionX: 50, positionY: 0 });
  assert.deepEqual(dragToPosition(settings, frame, { width: Infinity, height: 0 }, { x: 10, y: 10 }), { positionX: 50, positionY: 0 });
  assert.deepEqual(dragToPosition(settings, frame, squareImage, { x: NaN, y: Infinity }), { positionX: 50, positionY: 0 });
});

test("wheel zoom uses five-percent steps and preserves trackpad fractions", () => {
  assert.equal(wheelToZoom(-100, 2), 2.05);
  assert.equal(wheelToZoom(100, 2), 1.95);
  assert.equal(wheelToZoom(-0.5, 2), 2.00025);
  assert.equal(wheelToZoom(-100, 2.99), 3);
  assert.equal(wheelToZoom(100, 1.01), 1);
  assert.equal(wheelToZoom(NaN, 2), 2);
  assert.equal(clampZoom("2.5"), 2.5);
  assert.equal(clampZoom(Infinity), 1);
});

test("arrows nudge by one percent, Shift nudges by five, and both clamp", () => {
  assert.deepEqual(nudgePosition(center, -1, 1), { positionX: 49, positionY: 51 });
  assert.deepEqual(nudgePosition(center, -1, 1, true), { positionX: 45, positionY: 55 });
  assert.deepEqual(nudgePosition({ positionX: 0, positionY: 100 }, -1, 1), { positionX: 0, positionY: 100 });
  assert.deepEqual(nudgePosition({ positionX: NaN, positionY: 0 }, Infinity, 0), { positionX: 50, positionY: 0 });
});

test("the Move control is gated by image edit permission", () => {
  const source = readFileSync(new URL("../../components/quotations/quotation-image-cell-base.tsx", import.meta.url), "utf8");
  assert.match(source, /const canMoveImage = canEdit && Boolean\(previewUrl && imageValue && onAdjustSave\)/);
  assert.match(source, /\{canMoveImage \? \(\s*<button\b[^>]*>\s*Move\s*<\/button>/);
});
