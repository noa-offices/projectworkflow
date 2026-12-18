import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isResolvedUrlFresh } from "./quotation-image-path.js";

test("signed image URLs can be reused only before their original expiry", () => {
  const signedAt = 1_000_000;
  const entry = { url: "https://example.test/signed-image", expiresAt: signedAt + 3000 * 1000 };

  assert.equal(isResolvedUrlFresh(entry, signedAt), true);
  assert.equal(isResolvedUrlFresh(entry, entry.expiresAt - 1), true);
  assert.equal(isResolvedUrlFresh(entry, entry.expiresAt), false);
  assert.equal(isResolvedUrlFresh(entry, entry.expiresAt + 1), false);
  assert.equal(isResolvedUrlFresh({ ...entry, expiresAt: Infinity }, signedAt), false);
});

test("editable quotation pictures use a div and read-only pictures expose a link role with no stale href", () => {
  const source = readFileSync(new URL("../components/quotations/quotation-image-cell-base.tsx", import.meta.url), "utf8");

  assert.match(source, /previewUrl \? \(\s*canEdit \? \(\s*<div\s+onDoubleClick=/);
  assert.match(source, /\) : \(\s*<button\s+type="button"\s+role="link"/);
  assert.doesNotMatch(source, /<a\b|href=\{previewUrl\}/);
});
