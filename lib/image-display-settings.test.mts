import assert from "node:assert/strict";
import test from "node:test";
import { defaultImageDisplaySettings, normalizeImageDisplaySettings } from "./image-display-settings.js";

test("preserves numeric and string zero and the upper position boundary", () => {
  for (const [input, expected] of [[0, 0], ["0", 0], [100, 100]] as const) {
    const { positionX, positionY } = normalizeImageDisplaySettings({ positionX: input, positionY: input });
    assert.deepEqual([positionX, positionY], [expected, expected]);
  }
});

test("falls back to center for missing, invalid and non-numeric positions", () => {
  for (const input of [undefined, null, "", "  ", NaN, "abc", Infinity, false, []]) {
    const { positionX, positionY } = normalizeImageDisplaySettings({ positionX: input, positionY: input });
    assert.deepEqual([positionX, positionY], [50, 50]);
  }
});

test("clamps positions outside the frame", () => {
  const { positionX, positionY } = normalizeImageDisplaySettings({ positionX: -5, positionY: "105" });
  assert.deepEqual([positionX, positionY], [0, 100]);
});

test("falls back to zoom 1 for invalid and nonpositive zoom", () => {
  for (const zoom of [undefined, 0, "0", -1, NaN, Infinity]) {
    assert.equal(normalizeImageDisplaySettings({ zoom }, 0.5).zoom, 1);
  }
});

test("clamps valid zoom using the requested minimum and the maximum of 3", () => {
  assert.equal(normalizeImageDisplaySettings({ zoom: 5 }).zoom, 3);
  assert.equal(normalizeImageDisplaySettings({ zoom: 0.5 }).zoom, 1);
  assert.equal(normalizeImageDisplaySettings({ zoom: 0.25 }, 0.5).zoom, 0.5);
  assert.equal(normalizeImageDisplaySettings({ zoom: "0.75" }, 0.5).zoom, 0.75);
});

test("only cover selects cover, and defaults round-trip unchanged", () => {
  assert.equal(normalizeImageDisplaySettings({ fit: "cover" }).fit, "cover");
  assert.equal(normalizeImageDisplaySettings({ fit: "fill" }).fit, "contain");
  assert.deepEqual(normalizeImageDisplaySettings(defaultImageDisplaySettings), defaultImageDisplaySettings);
});
