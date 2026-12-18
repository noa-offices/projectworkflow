import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { previewScale } from "./image-preview-scale.js";
import { applyRecolor, hasRecolorEffect, type RecolorOptions } from "./image-recolor.js";

const original: RecolorOptions = { mode: "none", strength: 100, brightness: 0, contrast: 0 };

function recolor(pixels: number[], options: Partial<RecolorOptions>) {
  const data = new Uint8ClampedArray(pixels);
  const result = applyRecolor({ data }, { ...original, ...options });
  assert.deepEqual([...data], pixels);
  return [...result];
}

test("Original and zero strength leave RGBA unchanged and require no replacement", () => {
  const pixels = [20, 100, 240, 128, 255, 255, 0, 0];
  assert.deepEqual(recolor(pixels, {}), pixels);
  assert.deepEqual(recolor(pixels, { mode: "tint", tint: "#bb5522", strength: 0 }), pixels);
  assert.equal(hasRecolorEffect(original), false);
  assert.equal(hasRecolorEffect({ ...original, mode: "grayscale", strength: 0 }), false);
  assert.equal(hasRecolorEffect({ ...original, mode: "grayscale", strength: 0, contrast: 5 }), true);
});

test("grayscale uses weighted luminance and preserves alpha", () => {
  assert.deepEqual(recolor([255, 0, 0, 123, 0, 255, 0, 0], { mode: "grayscale" }), [
    54, 54, 54, 123, 182, 182, 182, 0,
  ]);
});

test("tint maps shadows through the chosen hue to white and preserves all alpha values", () => {
  assert.deepEqual(recolor([
    0, 0, 0, 0, 64, 64, 64, 48, 128, 128, 128, 128, 255, 255, 255, 255,
  ], { mode: "tint", tint: "#336699" }), [
    0, 0, 0, 0, 26, 51, 77, 48, 52, 103, 153, 128, 255, 255, 255, 255,
  ]);
});

test("strength blends the original and processed channels", () => {
  assert.deepEqual(recolor([255, 0, 0, 255], { mode: "grayscale", strength: 50 }), [155, 27, 27, 255]);
});

test("brightness and contrast clamp RGB without changing alpha", () => {
  const pixels = [25, 200, 250, 9];
  assert.deepEqual(recolor(pixels, { brightness: 50, contrast: 50 }), [0, 255, 255, 9]);
  assert.deepEqual(recolor([10, 240, 255, 9], { brightness: -50 }), [0, 112, 128, 9]);
});

test("invalid or missing hex falls back to grayscale", () => {
  const pixels = [20, 100, 240, 128];
  const expected = recolor(pixels, { mode: "grayscale" });
  assert.deepEqual(recolor(pixels, { mode: "tint", tint: "#ff" }), expected);
  assert.deepEqual(recolor(pixels, { mode: "tint" }), expected);
});

test("the preview fills available width without changing aspect ratio or shrinking the frame", () => {
  const scale = previewScale(223, 86, 520);
  assert.equal(223 * scale, 520);
  assert.ok(Math.abs((223 * scale) / (86 * scale) - 223 / 86) < 1e-10);
  assert.equal(previewScale(223, 86, 180), 1);
  assert.equal(previewScale(180, 220, 560, 440), 2);
});

test("the Colour section is gated by the optional image-save callback", () => {
  const dialog = readFileSync(new URL("../../components/images/image-adjustment-dialog.tsx", import.meta.url), "utf8");
  assert.match(dialog, /\{onSaveWithImage \? \(\s*<details[^>]*>\s*<summary[^>]*>Colour<\/summary>/);
});
