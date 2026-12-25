import assert from "node:assert/strict";
import test from "node:test";
import { checkQuotationGuideText, quotationGuideSections } from "./quotation-guide";

const sample = `# Guide\r\nIntro line   \r\n\r\n\r\n## 1. Structure\n${"a".repeat(200)}\n\n## 2. Grouping\nBy room`;

test("the uploaded text is cleaned and size-checked", () => {
  const checked = checkQuotationGuideText(`\uFEFF${sample}`);
  assert.equal(checked.ok, true);
  if (checked.ok) { assert.ok(!checked.body.includes("\r")); assert.ok(!checked.body.includes("\n\n\n")); assert.ok(checked.body.startsWith("# Guide\nIntro line\n")); }
  assert.equal(checkQuotationGuideText("short").ok, false);
  assert.equal(checkQuotationGuideText(123).ok, false);
});

test("sections are found by their numbered headings", () => {
  const checked = checkQuotationGuideText(sample);
  assert.ok(checked.ok);
  const sections = quotationGuideSections(checked.ok ? checked.body : "");
  assert.deepEqual(sections.map((section) => [section.number, section.title]), [[null, "Introduction"], [1, "1. Structure"], [2, "2. Grouping"]]);
  assert.match(sections[2].text, /By room$/);
});
