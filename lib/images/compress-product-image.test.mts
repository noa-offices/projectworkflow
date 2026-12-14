import assert from "node:assert/strict";
import test from "node:test";
import { getProductImageCompressionStep } from "./compress-product-image.js";

const kib = 1024;
const hardLimit = 3 * 1024 * kib;

test("tries WebP compression for a small file without upscaling", () => {
  const originalSize = 320 * kib;
  assert.deepEqual(getProductImageCompressionStep(800, 1200, originalSize, []), {
    kind: "encode",
    width: 800,
    height: 1200,
    quality: 0.82,
  });
  assert.deepEqual(getProductImageCompressionStep(800, 1200, originalSize, [85 * kib]), {
    kind: "compressed",
    candidateIndex: 0,
  });
});

test("keeps the original when the candidate has the same size or is larger", () => {
  const originalSize = 320 * kib;
  for (const candidateSize of [originalSize, originalSize + 1]) {
    assert.deepEqual(getProductImageCompressionStep(800, 1200, originalSize, [candidateSize]), {
      kind: "original",
    });
  }
});

test("stops at the first candidate within the target size", () => {
  const originalSize = 1200 * kib;
  assert.deepEqual(getProductImageCompressionStep(2400, 1800, originalSize, [710 * kib]), {
    kind: "encode",
    width: 1600,
    height: 1200,
    quality: 0.76,
  });
  assert.deepEqual(getProductImageCompressionStep(2400, 1800, originalSize, [710 * kib, 600 * kib]), {
    kind: "compressed",
    candidateIndex: 1,
  });
});

test("uses the smallest candidate when the ladder misses the target but meets the hard limit", () => {
  const sizes = [900, 700, 740, 720].map((size) => size * kib);
  assert.deepEqual(getProductImageCompressionStep(2400, 1800, 1200 * kib, sizes), {
    kind: "compressed",
    candidateIndex: 1,
  });
});

test("tries smaller edges before rejecting an image that still exceeds 3 MB", () => {
  const originalSize = 5 * 1024 * kib;
  const sizes: number[] = [];

  for (const width of [1600, 1400, 1200]) {
    for (const quality of [0.82, 0.76, 0.70, 0.64]) {
      assert.deepEqual(getProductImageCompressionStep(2400, 1800, originalSize, sizes), {
        kind: "encode",
        width,
        height: width * 0.75,
        quality,
      });
      sizes.push(hardLimit + 1);
    }
  }
  assert.throws(
    () => getProductImageCompressionStep(2400, 1800, originalSize, sizes),
    { message: "Image is still larger than 3 MB after compression. Please choose a smaller image." },
  );
});
