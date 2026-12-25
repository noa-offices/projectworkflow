// Who made and who last worked on a quotation.
// The Sales Manager (salesperson_id) is the commercial owner and stays as it is.
// "Created by" comes from quotations.created_by; "Last edited by" is the newest
// audit_activity_log row for the quotation (own or child events) with a user.

export type QuotationAuditActorRow = {
  entity_type: string | null;
  entity_id: string | null;
  parent_entity_type: string | null;
  parent_entity_id: string | null;
  created_by: string | null;
  created_at: string;
};

export type QuotationLastEditor = { userId: string; at: string };

function quotationIdForRow(row: QuotationAuditActorRow) {
  if (row.entity_type === "quotation" && row.entity_id) return row.entity_id;
  if (row.parent_entity_type === "quotation" && row.parent_entity_id) return row.parent_entity_id;
  return null;
}

export function latestEditorByQuotation(rows: QuotationAuditActorRow[]) {
  const result = new Map<string, QuotationLastEditor>();

  for (const row of rows) {
    if (!row.created_by) continue;
    const quotationId = quotationIdForRow(row);
    if (!quotationId) continue;
    const existing = result.get(quotationId);
    if (!existing || new Date(row.created_at).getTime() > new Date(existing.at).getTime()) {
      result.set(quotationId, { userId: row.created_by, at: row.created_at });
    }
  }

  return result;
}

export type QuotationPeople = {
  createdByName: string | null;
  lastEditedByName: string | null;
  lastEditedAt: string | null;
};

export function quotationPeopleSummary(people: QuotationPeople | null | undefined) {
  if (!people) return null;
  const parts: string[] = [];
  if (people.createdByName) parts.push(`Made by ${people.createdByName}`);
  if (people.lastEditedByName) parts.push(`Last edited by ${people.lastEditedByName}`);
  return parts.length ? parts.join(" · ") : null;
}
