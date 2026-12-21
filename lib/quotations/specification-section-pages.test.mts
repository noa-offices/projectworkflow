import assert from "node:assert/strict";
import test from "node:test";
import {
  applySpecificationSectionPages, specificationSectionPageKey,
  specificationSectionPageField, mergeHiddenSpecificationSectionPages, visibleSummaryFields,
} from "./specification-section-pages";
import { documentVisibilityFieldMarker } from "./document-visibility-form";

const first = { id: "first", section_title: "Workstations", sort_order: 10 };
const second = { id: "second", section_title: "", sort_order: 20 };
const key = specificationSectionPageKey(first);
const secondKey = specificationSectionPageKey(second);

test("summary omits empty, whitespace, placeholder and disabled values", () => {
  assert.deepEqual(visibleSummaryFields([
    ["Location", ""], ["Telephone", "  "], ["PO Box", "-"],
    ["Address", undefined], ["Client", " Acme "],
  ]), [["Client", "Acme"]]);
});

test("section page keys survive publication and distinguish unnamed sections by sort order", () => {
  const republished = { ...first, id: "new-uuid" };
  assert.equal(specificationSectionPageKey(republished), key);
  assert.notEqual(specificationSectionPageKey({ ...second, sort_order: 30 }), secondKey);
});

test("section dividers default to visible; hiding one keeps its items and closes the page-number gap", () => {
  const pages = [
    { type: "divider", section: first, pageNumber: 2 },
    { type: "product", section: first, pageNumber: 3 },
    { type: "divider", section: second, pageNumber: 4 },
    { type: "product", section: second, pageNumber: 5 },
  ];
  assert.deepEqual(applySpecificationSectionPages(pages, [], true), { pages, totalPages: 5 });
  assert.deepEqual(applySpecificationSectionPages(pages, [key], true), {
    pages: pages.slice(1).map((page, index) => ({ ...page, pageNumber: index + 2 })), totalPages: 4,
  });
  assert.equal(applySpecificationSectionPages(pages, [key], false).pages[0]?.pageNumber, 1);
});

test("indistinguishable dividers fail open", () => {
  const pages = [first, { ...first, id: "duplicate" }].map((section, index) =>
    ({ type: "divider", section, pageNumber: index + 1 }));
  assert.deepEqual(applySpecificationSectionPages(pages, [key], false), { pages, totalPages: 2 });
});

test("only declared section switches change and unrelated Specification saves preserve them", () => {
  const form = new FormData();
  form.set(specificationSectionPageField(key), "on");
  assert.deepEqual(mergeHiddenSpecificationSectionPages(form, [key]), [key]);
  form.append(documentVisibilityFieldMarker, specificationSectionPageField(key));
  form.append(documentVisibilityFieldMarker, specificationSectionPageField(secondKey));
  form.append(documentVisibilityFieldMarker, "show_brand");
  assert.deepEqual(mergeHiddenSpecificationSectionPages(form, [key]), [secondKey]);
});
