import assert from "node:assert/strict";
import test from "node:test";
import { signDocumentImages, signImagePaths } from "./document-image-signing.js";

function storageMock() {
  const calls: [string, string, number][] = [];
  const storage = {
    from(bucket: string) {
      return {
        async createSignedUrl(path: string, expiresIn: number) {
          calls.push([bucket, path, expiresIn]);
          if (path === "missing.webp") return { data: null, error: { message: "Object not found" } };
          return { data: { signedUrl: `https://cdn.example/${bucket}/${path}?token=${calls.length}` }, error: null };
        },
      };
    },
  };
  return { calls, storage };
}

test("50 appearances of one image share one signing call and one URL within a render", async () => {
  const { calls, storage } = storageMock();
  const entries = Array.from({ length: 50 }, (_, i) => [String(i), "product-images:shared.webp"] as const);
  const resolve = await signDocumentImages(storage, entries, "SPECIFICATION IMAGE SIGN ERROR");
  const urls = [...resolve(entries.slice(0, 25)), ...resolve(entries.slice(25))].map(([, url]) => url);

  assert.deepEqual(calls, [["product-images", "shared.webp", 3600]]);
  assert.deepEqual([...new Set(urls)], ["https://cdn.example/product-images/shared.webp?token=1"]);

  await signDocumentImages(storage, entries, "SPECIFICATION IMAGE SIGN ERROR");
  assert.equal(calls.length, 2);
});

test("explicit Storage paths normalize leading slashes and full URLs while keeping buckets distinct", async () => {
  const { calls, storage } = storageMock();
  const urls = await signImagePaths(storage, [
    { bucket: "product-images", path: "/chair/blue cloth.webp" },
    { bucket: "product-images", path: "https://project.example/storage/v1/object/sign/product-images/chair/blue%20cloth.webp?token=old" },
    { bucket: "quote-images", path: "chair/blue cloth.webp" },
  ], "IMAGE SIGN ERROR");

  assert.deepEqual(calls, [
    ["product-images", "chair/blue cloth.webp", 3600],
    ["quote-images", "chair/blue cloth.webp", 3600],
  ]);
  assert.equal(urls.size, 2);
  assert.notEqual(urls.get("product-images/chair/blue cloth.webp"), urls.get("quote-images/chair/blue cloth.webp"));
});

test("failed paths resolve to null with the same log, and direct image URLs pass through", async (t) => {
  const { calls, storage } = storageMock();
  const log = t.mock.method(console, "error", () => {});
  const entries = [
    ["failed", "quote-images:missing.webp"],
    ["same failure", "missing.webp"],
    ["external", "https://supplier.example/images/blue.webp"],
    ["local", "/logo.png"],
    ["inline", "data:image/png;base64,AA=="],
    ["empty", null],
    ["existing URL", "https://project.example/storage/v1/object/sign/quote-images/missing.webp?token=old"],
  ] as const;
  const resolve = await signDocumentImages(storage, entries, "PRESENTATION IMAGE SIGN ERROR");

  assert.deepEqual(resolve(entries), [
    ["failed", null], ["same failure", null], ...entries.slice(2),
  ]);
  assert.deepEqual(calls, [["quote-images", "missing.webp", 3600]]);
  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args), [
    ["PRESENTATION IMAGE SIGN ERROR", "Object not found"],
  ]);
});

test("a render with many unique paths has at most eight signing calls in flight", async () => {
  let inFlight = 0;
  let peak = 0;
  const storage = {
    from() {
      return {
        async createSignedUrl(path: string) {
          peak = Math.max(peak, ++inFlight);
          await Promise.resolve();
          inFlight--;
          return { data: { signedUrl: `https://cdn.example/${path}` }, error: null };
        },
      };
    },
  };
  const paths = Array.from({ length: 20 }, (_, i) => ({ bucket: "quote-images", path: `${i}.webp` }));
  const urls = await signImagePaths(storage, paths, "IMAGE SIGN ERROR");
  assert.equal(urls.size, 20);
  assert.equal(peak, 8);
});
