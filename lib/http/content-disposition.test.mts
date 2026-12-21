import assert from "node:assert/strict";
import test from "node:test";

import { attachmentContentDisposition } from "./content-disposition";

const cases = [
  { name: "plain ASCII", filename: "QN-0007 Office Furniture.pdf", fallback: "QN-0007 Office Furniture.pdf" },
  { name: "en dash", filename: "NBC Office – Office Furniture.pdf", fallback: "NBC Office - Office Furniture.pdf" },
  { name: "em dash", filename: "Office — Furniture.pdf", fallback: "Office - Furniture.pdf" },
  { name: "curly quotes", filename: "‘Office’ “Furniture”.pdf", fallback: `'Office' \\"Furniture\\".pdf` },
  { name: "double quotes and backslash", filename: 'Office "A"\\Furniture.pptx', fallback: 'Office \\"A\\"\\\\Furniture.pptx' },
  { name: "Arabic", filename: "أثاث.pdf", fallback: "download.pdf" },
  { name: "emoji", filename: "🪑.xlsx", fallback: "download.xlsx" },
  { name: "controls", filename: "Office\r\n\t\u0000\u007fFurniture.pdf", fallback: "OfficeFurniture.pdf" },
  { name: "empty name", filename: "", fallback: "download", decoded: "download" },
  { name: "extension only", filename: ".pptx", fallback: "download.pptx" },
  { name: "very long name", filename: `${"Office🚪".repeat(1000)}.pdf`, fallback: `${"Office".repeat(1000)}.pdf` },
  { name: "unpaired surrogate", filename: "Office\uD800.pdf", fallback: "Office.pdf", decoded: "Office\uFFFD.pdf" },
];

for (const { name, filename, fallback, decoded = filename } of cases) {
  test(`builds an ASCII attachment header for ${name}`, () => {
    const header = attachmentContentDisposition(filename);
    const prefix = `attachment; filename="${fallback}"; filename*=UTF-8''`;

    assert.equal(header.slice(0, prefix.length), prefix);
    assert.equal(decodeURIComponent(header.slice(prefix.length)), decoded);
    assert.match(header, /^[\x20-\x7e]+$/);
    assert.equal(new Headers({ "Content-Disposition": header }).get("Content-Disposition"), header);
  });
}

test("percent-encodes every RFC 5987 reserved character left by encodeURIComponent", () => {
  assert.equal(
    attachmentContentDisposition("Office '()*!.pdf"),
    `attachment; filename="Office '()*!.pdf"; filename*=UTF-8''Office%20%27%28%29%2A!.pdf`,
  );
});
