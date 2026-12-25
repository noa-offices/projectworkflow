import assert from "node:assert/strict";
import test from "node:test";
import { latestEditorByQuotation, quotationPeopleSummary } from "./quotation-people";

test("latest editor per quotation uses own and child events and skips rows without a user", () => {
  const rows = [
    { entity_type: "quotation", entity_id: "q1", parent_entity_type: null, parent_entity_id: null, created_by: "a", created_at: "2026-12-01T10:00:00Z" },
    { entity_type: "quotation_section", entity_id: "s1", parent_entity_type: "quotation", parent_entity_id: "q1", created_by: "b", created_at: "2026-12-02T10:00:00Z" },
    { entity_type: "quotation", entity_id: "q1", parent_entity_type: null, parent_entity_id: null, created_by: null, created_at: "2026-12-03T10:00:00Z" },
    { entity_type: "quotation", entity_id: "q2", parent_entity_type: null, parent_entity_id: null, created_by: "c", created_at: "2026-11-01T10:00:00Z" },
    { entity_type: "project", entity_id: "p1", parent_entity_type: null, parent_entity_id: null, created_by: "d", created_at: "2026-12-05T10:00:00Z" },
  ];
  const result = latestEditorByQuotation(rows);
  assert.deepEqual(result.get("q1"), { userId: "b", at: "2026-12-02T10:00:00Z" });
  assert.deepEqual(result.get("q2"), { userId: "c", at: "2026-11-01T10:00:00Z" });
  assert.equal(result.has("p1"), false);
});

test("summary shows only the names it has", () => {
  assert.equal(quotationPeopleSummary({ createdByName: "Junais", lastEditedByName: "Yahya", lastEditedAt: null }), "Made by Junais · Last edited by Yahya");
  assert.equal(quotationPeopleSummary({ createdByName: "Junais", lastEditedByName: null, lastEditedAt: null }), "Made by Junais");
  assert.equal(quotationPeopleSummary({ createdByName: null, lastEditedByName: null, lastEditedAt: null }), null);
  assert.equal(quotationPeopleSummary(null), null);
});
