import assert from "node:assert/strict";
import test from "node:test";
import { signMaterialImages } from "./material-image-signing.js";

test("legacy Materials rows sign each distinct object once and preserve row shape and fallbacks", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const calls: [string, string, number][] = [];
  const storage = {
    from(bucket: string) {
      return {
        async createSignedUrl(path: string, expiry: number) {
          calls.push([bucket, path, expiry]);
          return path === "missing.webp"
            ? { data: null, error: { message: "Object not found" } }
            : { data: { signedUrl: `https://signed.example/${path}` }, error: null };
        },
      };
    },
  };
  const rows = [
    { id: "a", image_url: "fabric.webp" },
    { id: "b", image_url: "product-images:/fabric.webp" },
    { id: "c", image_url: "product-images:missing.webp" },
    { id: "d", image_url: "missing.webp" },
    { id: "e", image_url: "https://supplier.example/swatch.webp" },
    { id: "f", image_url: null },
  ];

  const signed = await signMaterialImages(storage, rows);
  assert.deepEqual(calls, [
    ["product-images", "fabric.webp", 3600],
    ["product-images", "missing.webp", 3600],
  ]);
  assert.deepEqual(signed, rows.map((row, index) => ({
    ...row,
    signed_image_url: index < 2 ? "https://signed.example/fabric.webp" : index === 4 ? row.image_url : null,
  })));
  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args), [["BRAND MATERIAL IMAGE SIGN ERROR", "Object not found"]]);
});
