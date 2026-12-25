import assert from "node:assert/strict";
import test from "node:test";
import { detectMcpDraftImageType, latestMcpDraftImages, mcpDraftImageObjectName, parseMcpDraftImageObjectName } from "./mcp-draft-images";

test("draft image names keep any row id and pick the newest file per row", () => {
  const first = mcpDraftImageObjectName("mo100", "image/webp", 1000);
  const second = mcpDraftImageObjectName("mo100", "image/png", 2000);
  const odd = mcpDraftImageObjectName("Ø 80/120 — arm", "image/jpeg", 1500);
  assert.match(first, /^r_[A-Za-z0-9_-]+\.1000\.webp$/);
  assert.deepEqual(parseMcpDraftImageObjectName(odd), { rowId: "Ø 80/120 — arm", stamp: 1500, type: "image/jpeg" });
  assert.equal(parseMcpDraftImageObjectName("../evil.webp"), null);
  const latest = latestMcpDraftImages([first, second, odd, "notes.txt"]);
  assert.equal(latest.length, 2);
  assert.equal(latest.find((image) => image.rowId === "mo100")?.name, second);
});

test("draft image type comes from the file's own bytes", () => {
  assert.equal(detectMcpDraftImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), "image/webp");
  assert.equal(detectMcpDraftImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  assert.equal(detectMcpDraftImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(detectMcpDraftImageType(new TextEncoder().encode("<svg></svg>")), null);
});
