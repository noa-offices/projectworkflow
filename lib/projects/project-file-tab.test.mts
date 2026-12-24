import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { availableProjectTab, followProjectTabUrl, parseProjectTab, PROJECT_TABS, projectFileHref, projectTabQuery } from "./project-file-tab";

test("the tab list is closed and in the order the page shows it", () => {
  assert.deepEqual([...PROJECT_TABS], ["overview", "vendors", "payments", "schedule", "activity", "documents", "items"]);
  for (const tab of PROJECT_TABS) assert.equal(parseProjectTab(tab), tab);
});

test("a missing, unknown, repeated or differently cased value is Overview", () => {
  for (const value of [undefined, null, "", "invoices", "Payments", "PAYMENTS", " payments", ["payments"], ["payments", "items"]]) {
    assert.equal(parseProjectTab(value), "overview", JSON.stringify(value));
  }
});

test("the query for a tab keeps the other parameters", () => {
  assert.equal(projectTabQuery("", "payments"), "?tab=payments");
  assert.equal(projectTabQuery("?message=Saved+ok&tab=items", "vendors"), "?message=Saved+ok&tab=vendors");
  assert.equal(projectTabQuery("?tab=items&tab=vendors", "overview"), "?tab=overview");
});

test("a tab without content falls back to Overview", () => {
  assert.equal(availableProjectTab("payments", "content"), "payments");
  for (const empty of [undefined, null, false, ""]) assert.equal(availableProjectTab("payments", empty), "overview");
});

test("a new tab in the URL is followed, and a redirect without one keeps the current tab", () => {
  const state = { url: "payments", tab: "payments" } as const;
  assert.deepEqual(followProjectTabUrl(state, null), { url: null, tab: "payments" });
  assert.deepEqual(followProjectTabUrl(state, "items"), { url: "items", tab: "items" });
  // A click changes the tab before the URL catches up; the old URL must not undo it.
  const clicked = { url: "payments", tab: "vendors" } as const;
  assert.equal(followProjectTabUrl(clicked, "payments"), clicked);
});

test("back links name their tab", () => {
  assert.equal(projectFileHref("CO-0008-002", "payments"), "/projects/orders/CO-0008-002?tab=payments");
  assert.equal(projectFileHref("A/B 1", "vendors"), "/projects/orders/A%2FB%201?tab=vendors");
  const invoicePage = readFileSync(new URL("../../app/projects/invoices/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(invoicePage, /projectFileHref\(invoice\.order_no, "payments"\)/);
});
