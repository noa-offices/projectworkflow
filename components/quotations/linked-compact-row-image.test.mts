import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Template pictures are saved as storage paths ("product-templates/<id>/...webp"), not URLs.
// The linked product compact row must sign them like every other product thumbnail.
test("linked compact row shows the template picture through ProductThumbnail, never a raw path in <img src>", () => {
  const source = readFileSync(new URL("./product-library-selector.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(source.includes('<ProductThumbnail path={imagePath} label={line.childTemplate.template_name} sizeClassName="h-12 w-12" />'));
  assert.ok(!/<img src=\{image\}/.test(source));
});
