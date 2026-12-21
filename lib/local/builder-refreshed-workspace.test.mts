import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { adoptServerWorkspace, builderConflictCopy, shouldAdoptRefreshedServerWorkspace } from "./quotation-conflict";
import { beginPublication, publicationMetadata, withPublication } from "./quotation-publication";
import { baseVersion, oldWorkspace } from "./quotation-publication-fixture.mjs";

const newerVersion = "50000000-0000-4000-8000-0000000000aa";
const clean = () => withPublication({ ...oldWorkspace(), has_unsaved_changes: false }, { baseVersion });
const refreshed = () => withPublication({ ...clean(), title: "Updated on server" }, { baseVersion: newerVersion });

test("a clean draft with a changed verified version adopts the full snapshot before the next edit", () => {
  const active = clean();
  const server = refreshed();
  assert.equal(shouldAdoptRefreshedServerWorkspace(active, server), true);
  const adopted = adoptServerWorkspace(active, server);
  assert.equal(adopted.local_id, active.local_id);
  assert.equal(adopted.title, server.title);
  assert.equal(adopted.items, server.items);
  assert.equal(adopted.has_unsaved_changes, false);
  const firstEdit = { ...adopted, has_unsaved_changes: true, title: "First local edit" };
  assert.equal(beginPublication(firstEdit).baseVersion, newerVersion);
});

test("the same version, an unverified server snapshot, and a different quotation are never adopted", () => {
  assert.equal(shouldAdoptRefreshedServerWorkspace(clean(), clean()), false);
  assert.equal(shouldAdoptRefreshedServerWorkspace(clean(), withPublication(refreshed(), {})), false);
  assert.equal(shouldAdoptRefreshedServerWorkspace(clean(), withPublication(refreshed(), { baseVersion: "invalid" })), false);
  assert.equal(shouldAdoptRefreshedServerWorkspace(clean(), { ...refreshed(), server_quotation_id: crypto.randomUUID() }), false);
});

test("a clean draft without a local baseline may adopt a verified snapshot", () => {
  assert.equal(shouldAdoptRefreshedServerWorkspace(withPublication(clean(), {}), refreshed()), true);
  assert.equal(shouldAdoptRefreshedServerWorkspace(withPublication(clean(), {}), withPublication(refreshed(), {})), false);
});

test("a dirty draft is never replaced or silently given a new version", () => {
  const active = { ...clean(), title: "Unsaved edit", has_unsaved_changes: true };
  assert.equal(shouldAdoptRefreshedServerWorkspace(active, refreshed()), false);
  assert.equal(publicationMetadata(active).baseVersion, baseVersion);
  assert.equal(active.title, "Unsaved edit");
  assert.equal(shouldAdoptRefreshedServerWorkspace(withPublication(active, {}), refreshed()), false);
});

test("a pending attempt is never replaced even when the active draft looks clean", () => {
  const active = clean();
  const pending = beginPublication(active);
  const waiting = withPublication(active, { baseVersion, pending });
  assert.equal(shouldAdoptRefreshedServerWorkspace(waiting, refreshed()), false);
  assert.equal(beginPublication(waiting), pending);
});

const builder = readFileSync("components/quotations/local-quotation-builder.tsx", "utf8");
const dialog = readFileSync("components/quotations/document-setup-dialog.tsx", "utf8");
const detailPage = readFileSync("app/quotations/[id]/page.tsx", "utf8");

test("builder applies incoming clean snapshots before paint and refreshes on window focus", () => {
  assert.ok(builder.includes("shouldAdoptRefreshedServerWorkspace(workspace, server)"));
  assert.ok(/const refreshed = adoptServerWorkspace\(workspace, server\);[\s\S]*?setWorkspace\(refreshed\);/.test(builder));
  assert.ok(/useLayoutEffect\(\(\) => \{\s+const previousServerWorkspace = serverWorkspaceRef.current/.test(builder));
  assert.ok(builder.includes("publicationMetadata(previousServerWorkspace).baseVersion === publicationMetadata(initialWorkspace).baseVersion"));
  assert.ok(builder.includes('window.addEventListener("focus", refreshCleanWorkspace)'));
});

test("a clean refresh alone never overwrites the draft shared in local storage", () => {
  assert.ok(builder.includes("cleanRefreshSignatureRef.current = stableSerialize(refreshed)"));
  assert.ok(/workspaceSignature === cleanRefreshSignatureRef\.current\) return;[\s\S]*?persistWorkspace\(workspace\)/.test(builder));
});

test("Save to Software refreshes a clean draft before any write and leaves pending retries eligible", () => {
  assert.ok(/if \(!replace && !workspace\.has_unsaved_changes && !publicationMetadata\(workspace\).pending\) \{\s+router\.refresh\(\);\s+return;\s+\}\s+publicationBusyRef.current = true;/.test(builder));
});

test("the conflict panel explains the limits of review and both replacement choices", () => {
  assert.equal(builderConflictCopy.banner, "Something in this quotation was saved after you opened it. It may be an item change or only a settings change (Document Setup, Specification or Presentation). Your local changes are safe and nothing has been replaced.");
  assert.equal(builderConflictCopy.emptyReview, "This review found no differences in the fields it checks. Other quotation or document settings may have changed.");
  assert.match(builderConflictCopy.reviewLimitations, /quotation date, extra discount, project contact details, row order, pictures or layout/);
  assert.match(builderConflictCopy.keepConfirmation, /Recent changes saved in Document Setup \(title, date, VAT, extra discount, project contact\) may be overwritten by the values in this browser\./);
  assert.equal(builderConflictCopy.loadConfirmation, "Your unsaved local changes will be discarded and replaced by the latest saved version.");
  for (const key of Object.keys(builderConflictCopy)) assert.ok(builder.includes(`{builderConflictCopy.${key}}`));
  for (const old of [
    "This quotation was changed in the software after you opened it.",
    "No differences found in the quotation header, sections or items.",
    "The newer sections, items, prices and header details in the software will be overwritten by your version.",
    "Your unsaved local changes will be lost.",
  ]) assert.equal(builder.includes(old), false, old);
});

test("only the builder passes the optional Document Setup Save guard", () => {
  assert.ok(builder.includes("You have unsaved changes in this quotation. Please click Save to Software first, then save Document Setup."));
  assert.ok(/blockSaveReason: workspace.has_unsaved_changes \|\| publicationMetadata\(workspace\).pending/.test(builder));
  assert.ok(dialog.includes("blockSaveReason?: string"));
  assert.ok(dialog.includes("if (isSaving || blockSaveReason || !initialFormData.current) return;"));
  assert.ok(dialog.includes("disabled={isSaving || Boolean(blockSaveReason)}"));
  assert.ok(/\{blockSaveReason \? \([\s\S]*?\{blockSaveReason\}[\s\S]*?\) : null\}/.test(dialog));
  const detailDialog = /<DocumentSetupDialog\b[\s\S]*?\/>/.exec(detailPage)?.[0];
  assert.ok(detailDialog);
  assert.equal(detailDialog.includes("blockSaveReason"), false);
});
