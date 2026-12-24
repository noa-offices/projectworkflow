// Wafeq sandbox webhooks. No login: the signature is the proof. Secrets and payloads are never logged.
import { createAdminClient } from "@/lib/supabase/admin";
import { clearedByAcceptance, creditNoteStatus, keepStatus, readWafeqEvent, verifyWafeqWebhook } from "@/lib/wafeq-status";

type Invoice = {
  id: string;
  wafeq_document_id: string | null;
  wafeq_status: string | null;
  wafeq_last_error: string | null;
  wafeq_credit_note_id: string | null;
  wafeq_credit_note_status: string | null;
};

const reply = (status: number, message: string) => Response.json({ message }, { status });

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!verifyWafeqWebhook(rawBody, request.headers, process.env.WAFEQ_WEBHOOK_SECRET ?? "")) return reply(401, "Invalid signature.");

  let event: { type?: unknown; environment?: unknown; test?: unknown; data?: Record<string, unknown> };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return reply(400, "Invalid body.");
  }
  if (event.environment !== "sandbox" || event.test === true || typeof event.type !== "string") return reply(200, "Ignored.");

  const admin = createAdminClient();
  if (!admin.client) return reply(503, "Not configured.");
  const db = admin.client;
  const webhookId = request.headers.get("webhook-id")!;

  // One row per webhook id. A repeat of a handled event stops here; an unhandled one is processed again.
  const { error: insertError } = await db.from("wafeq_webhook_events")
    .insert({ webhook_id: webhookId, type: event.type, payload: event } as never);
  if (insertError) {
    if (insertError.code !== "23505") return reply(503, "Could not record the event.");
    const { data, error } = await db.from("wafeq_webhook_events").select("processed_at").eq("webhook_id", webhookId)
      .maybeSingle<{ processed_at: string | null }>();
    if (error) return reply(503, "Could not read the event.");
    if (data?.processed_at) return reply(200, "Already handled.");
  }

  const change = readWafeqEvent(event.type, event.data ?? {});
  if (change && /^inv_[A-Za-z0-9]+$/.test(change.documentId)) {
    const { data: invoice, error } = await db.from("tax_invoices")
      .select("id, wafeq_document_id, wafeq_status, wafeq_credit_note_id, wafeq_credit_note_status, wafeq_last_error")
      .or(`wafeq_document_id.eq.${change.documentId},wafeq_credit_note_id.eq.${change.documentId}`)
      .maybeSingle<Invoice>();
    if (error) return reply(503, "Could not load the invoice.");
    if (!invoice) {
      // Ours but the document id is not saved yet: ask Wafeq to try again later.
      if (change.sourceId && /^(CN-)?[0-9a-f-]{36}$/.test(change.sourceId)) return reply(503, "Invoice not ready.");
    } else {
      const isCredit = invoice.wafeq_credit_note_id === change.documentId;
      // Read again with the invoice's delivery status, which changes what an FTA rejection means.
      const text = readWafeqEvent(event.type, event.data ?? {}, isCredit ? null : invoice.wafeq_status)?.problem;
      const problem = text
        ? { wafeq_last_error: isCredit ? `Credit note: ${text}` : text }
        : change.taxStatus === "reported" && clearedByAcceptance(invoice.wafeq_last_error, isCredit) ? { wafeq_last_error: null } : {};
      const values = isCredit
        ? { wafeq_credit_note_status: creditNoteStatus(invoice.wafeq_credit_note_status, change), ...problem }
        : {
            wafeq_status: keepStatus(invoice.wafeq_status, change.status),
            ...(change.taxStatus ? { wafeq_tax_status: change.taxStatus } : {}),
            ...problem,
          };
      const { error: updateError } = await db.from("tax_invoices")
        .update({ ...values, updated_at: new Date().toISOString() } as never).eq("id", invoice.id);
      if (updateError) return reply(503, "Could not update the invoice.");
    }
  }

  const { error: doneError } = await db.from("wafeq_webhook_events")
    .update({ processed_at: new Date().toISOString() } as never).eq("webhook_id", webhookId);
  return doneError ? reply(503, "Could not finish.") : reply(200, "OK");
}
