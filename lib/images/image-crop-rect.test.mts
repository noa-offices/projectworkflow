import assert from "node:assert/strict";
import test from "node:test";
import {
  clampRect,
  defaultCropMinSize,
  fitCropAspect,
  fullRect,
  isFullRect,
  moveRect,
  rectToPixels,
  resizeRect,
  type CropHandle,
  type CropRect,
} from "./image-crop-rect.js";

const start = { x: 0.2, y: 0.25, w: 0.4, h: 0.3 };
const handles: CropHandle[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
const tolerance = 1e-9;

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < tolerance, `expected ${actual} to be close to ${expected}`);
}

function inBounds(rect: CropRect, minSize = defaultCropMinSize) {
  assert.ok(Object.values(rect).every(Number.isFinite));
  assert.ok(rect.x >= 0 && rect.y >= 0);
  assert.ok(rect.w >= minSize - tolerance && rect.h >= minSize - tolerance);
  assert.ok(rect.x + rect.w <= 1 + tolerance && rect.y + rect.h <= 1 + tolerance);
}

function keepsAnchor(result: CropRect, handle: CropHandle, locked: boolean) {
  if (handle.includes("w")) near(result.x + result.w, start.x + start.w);
  else if (handle.includes("e")) near(result.x, start.x);
  else if (locked) near(result.x + result.w / 2, start.x + start.w / 2);
  else near(result.w, start.w);

  if (handle.includes("n")) near(result.y + result.h, start.y + start.h);
  else if (handle.includes("s")) near(result.y, start.y);
  else if (locked) near(result.y + result.h / 2, start.y + start.h / 2);
  else near(result.h, start.h);
}

test("moving clamps independently at all four image edges", () => {
  assert.deepEqual(moveRect(start, { x: -10, y: -10 }), { ...start, x: 0, y: 0 });
  assert.deepEqual(moveRect(start, { x: 10, y: 10 }), { ...start, x: 0.6, y: 0.7 });
  assert.deepEqual(moveRect(start, { x: NaN, y: Infinity }), start);
});

for (const handle of handles) {
  const outward = { x: handle.includes("w") ? -1 : handle.includes("e") ? 1 : 0, y: handle.includes("n") ? -1 : handle.includes("s") ? 1 : 0 };
  const inward = { x: -outward.x, y: -outward.y };

  test(`free ${handle} handle grows to the image edge and shrinks to the minimum`, () => {
    for (const delta of [outward, inward]) {
      const next = resizeRect(start, handle, delta);
      inBounds(next);
      keepsAnchor(next, handle, false);
      if (delta === outward) {
        if (outward.x < 0) near(next.x, 0);
        if (outward.x > 0) near(next.x + next.w, 1);
        if (outward.y < 0) near(next.y, 0);
        if (outward.y > 0) near(next.y + next.h, 1);
      } else {
        if (outward.x) near(next.w, defaultCropMinSize);
        if (outward.y) near(next.h, defaultCropMinSize);
      }
    }
  });

  test(`locked ${handle} handle keeps the aspect ratio and opposite anchor`, () => {
    const aspect = start.w / start.h;
    for (const delta of [outward, inward, { x: 0, y: 0 }, { x: NaN, y: Infinity }]) {
      const next = resizeRect(start, handle, delta, { aspect });
      inBounds(next);
      keepsAnchor(next, handle, true);
      near(next.w / next.h, aspect);
      if (delta === outward) assert.ok(next.w > start.w && next.h > start.h);
      if (delta === inward) near(next.h, defaultCropMinSize);
      if (delta !== outward && delta !== inward) near(next.w, start.w);
    }
  });
}

test("invalid geometry, deltas, and aspect values produce a bounded finite rectangle", () => {
  assert.deepEqual(clampRect({ x: NaN, y: Infinity, w: -1, h: NaN }), { x: 0, y: 0, w: defaultCropMinSize, h: 1 });
  assert.deepEqual(resizeRect(start, "se", { x: NaN, y: 0 }, { aspect: -1 }), start);
  inBounds(resizeRect(fullRect, "ne", { x: 0, y: Infinity }, { aspect: NaN }));
});

test("an aspect change fits the largest centered rectangle inside the selection", () => {
  const next = fitCropAspect(start, 0.5);
  near(next.w / next.h, 0.5);
  near(next.x + next.w / 2, start.x + start.w / 2);
  near(next.y, start.y);
  near(next.h, start.h);
});

test("infeasible aspects respect the supplied minimum", () => {
  inBounds(fitCropAspect(start, 1000));
  inBounds(resizeRect(start, "ne", { x: 1, y: -1 }, { aspect: 0.001 }));
  near(fitCropAspect(fullRect, 0.001, 0.00008).w, 0.001);
});

test("pixel conversion rounds endpoints and bounds even tiny crops to one pixel", () => {
  assert.deepEqual(rectToPixels({ x: 0.25, y: 0.3, w: 0.5, h: 0.5 }, 13, 17), { x: 3, y: 5, w: 7, h: 9 });
  assert.deepEqual(rectToPixels({ x: 0.999, y: 0.999, w: 0.001, h: 0.001 }, 11, 15), { x: 10, y: 14, w: 1, h: 1 });
  assert.deepEqual(rectToPixels(fullRect, NaN, 0), { x: 0, y: 0, w: 1, h: 1 });
  assert.deepEqual(rectToPixels(fullRect, 40, 30), { x: 0, y: 0, w: 40, h: 30 });
});

test("only an absent crop or full source rectangle is treated as no crop", () => {
  assert.equal(isFullRect(null), true);
  assert.equal(isFullRect({ ...fullRect }), true);
  assert.equal(isFullRect({ ...fullRect, w: 0.99 }), false);
});
