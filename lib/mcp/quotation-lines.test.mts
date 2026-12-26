import assert from "node:assert/strict";
import test from "node:test";
import { quotationEditBlockedReason } from "./quotation-edit";

test("statuses before client confirmation stay editable", () => {
  for (const status of ["draft", "review", "revision", "ready", "sent"]) assert.equal(quotationEditBlockedReason({ status, layout_settings: {} }), null, status);
});

test("confirmed or closed quotations are blocked and point to a revision", () => {
  for (const status of ["client_confirmed", "on_hold", "cancelled", "archived", "completed"]) {
    assert.match(quotationEditBlockedReason({ status, layout_settings: {} }) ?? "", /revision/i, status);
  }
});
