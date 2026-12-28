import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const form = readFileSync("components/products/product-template-form.tsx", "utf8");
const smart = readFileSync("components/products/smart-product-json-import.tsx", "utf8");

test("a new template with applied Smart Setup data gets an Edit in Smart Setup review that only applies back to the form", () => {
  const start = form.indexOf('data-testid="new-template-smart-setup-review"');
  assert.ok(start > 0, "the review section exists for new templates");
  const section = form.slice(form.lastIndexOf("{!template && (approvedSmartDraft || Object.values(currentPricingData).some(Boolean))", start), form.indexOf("</section>", start));
  assert.match(section, /mode="edit_existing"/);
  assert.match(section, /buttonLabel="Edit in Smart Setup"/);
  assert.match(section, /loadInitialWorkspace=\{currentSmartWorkspace\}/);
  assert.match(section, /onRequestApply=\{requestIncrementalSmartDraftApply\}/);
  assert.doesNotMatch(section, /saveFeedback=|requestSaveSmartChanges/, "it never saves the template by itself");
});

test("a Claude draft opens checked and stays open until the person presses Apply", () => {
  assert.doesNotMatch(smart, /draftAuto\.current\.applied/);
  assert.match(smart, /Review it here, then press Apply to Product Template\./);
  assert.match(form, /press Apply to Product Template, then Add template\./);
});
