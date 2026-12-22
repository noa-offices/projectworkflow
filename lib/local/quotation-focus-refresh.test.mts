import assert from "node:assert/strict";
import test from "node:test";
import { canCheckWorkspaceOnFocus, shouldRefreshWorkspaceForVersion } from "./quotation-focus-refresh.js";

test("an unchanged workspace version does not trigger refresh", () => {
  assert.equal(shouldRefreshWorkspaceForVersion("saved-version", "saved-version"), false);
});

test("a changed workspace version triggers refresh, including when the original baseline was unavailable", () => {
  assert.equal(shouldRefreshWorkspaceForVersion("saved-version", "new-version"), true);
  assert.equal(shouldRefreshWorkspaceForVersion(undefined, "verified-version"), true);
  assert.equal(shouldRefreshWorkspaceForVersion("saved-version", null), false);
});

test("focus checks are spaced at least 60 seconds apart", () => {
  assert.equal(canCheckWorkspaceOnFocus(0, null), true);
  assert.equal(canCheckWorkspaceOnFocus(1, 0), false);
  assert.equal(canCheckWorkspaceOnFocus(59_999, 0), false);
  assert.equal(canCheckWorkspaceOnFocus(60_000, 0), true);
});
