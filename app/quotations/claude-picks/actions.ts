"use server";

import { requireRecordsManager } from "@/lib/auth";
import { addProductFormFields, groupOfRow, parseQuotePicksPayload, redirectMessage } from "@/lib/products/quote-picks-draft";
import { createClient } from "@/lib/supabase/server";
import { addProductTemplateToQuotation, createQuotationSection, recalculateQuotationTotals, updateQuotationItemInline } from "@/app/quotations/actions";

// Adds Claude's quote picks to one of the person's quotations, one section per call, through the app's own actions (same checks,
// same pricing, same locks). The browser sends only ids; every product comes from the stored draft.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function load(draftId: string, quotationId: string) {
  if (!UUID.test(draftId) || !UUID.test(quotationId)) throw Error("Draft or quotation not found.");
  const { user } = await requireRecordsManager();
  const client = await createClient();
  const { data: draft } = await client.from("mcp_drafts").select("id,kind,status,payload").eq("id", draftId).maybeSingle<{ id: string; kind: string; status: string; payload: unknown }>();
  if (!draft || draft.kind !== "quote_picks") throw Error("Draft not found.");
  if (draft.status !== "pending") throw Error("These picks were already added or discarded.");
  const payload = parseQuotePicksPayload(draft.payload);
  if (!payload) throw Error("These picks can't be read.");
  const { data: quotation } = await client.from("quotations").select("id,status,is_active").eq("id", quotationId).maybeSingle<{ id: string; status: string; is_active: boolean }>();
  if (!quotation || !quotation.is_active) throw Error("Quotation not found.");
  if (quotation.status !== "draft") throw Error("Choose a quotation that is still a draft.");
  return { user, client, payload };
}

/** Runs one of the app's form actions and reads the message from its redirect. */
async function run(action: (formData: FormData) => Promise<unknown>, fields: Array<[string, string]>): Promise<string> {
  const formData = new FormData();
  for (const [key, value] of fields) formData.append(key, value);
  try {
    await action(formData);
    return "";
  } catch (error) {
    const result = redirectMessage(error);
    if (!result) throw error;
    return result.message;
  }
}

export type PickSectionResult = { sectionId: string | null; added: number; failed: Array<{ name: string; reason: string }> };

export async function addPickSectionAction(draftId: string, quotationId: string, sectionIndex: number, parentSectionId: string | null): Promise<PickSectionResult> {
  const { user, client, payload } = await load(draftId, quotationId);
  const section = payload.sections[sectionIndex];
  if (!section) throw Error("Section not found.");
  const returnTo = `/quotations/${quotationId}`;
  const parent = section.kind === "sub" && parentSectionId && UUID.test(parentSectionId) ? parentSectionId : null;
  const created = await run(createQuotationSection, [["quotation_id", quotationId], ["section_title", section.title], ["section_kind", section.kind === "main" ? "main" : "sub"], ...(parent ? [["parent_section_id", parent]] as Array<[string, string]> : []), ["is_active", "on"], ["return_to", returnTo]]);
  if (created !== "Section created.") return { sectionId: null, added: 0, failed: [{ name: section.title, reason: created || "Section could not be created." }] };
  const { data: newSection } = await client.from("quotation_sections").select("id").eq("quotation_id", quotationId).eq("section_title", section.title).eq("created_by", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle<{ id: string }>();
  if (!newSection) return { sectionId: null, added: 0, failed: [{ name: section.title, reason: "The new section could not be found." }] };
  // The Product Library form sends the AED rate for each foreign currency (the app's default rates unless the user edits them); without it the add action refuses the product.
  const { data: rateRows } = await client.from("currency_default_rates").select("currency,rate_to_aed");
  const rateFields = ((rateRows ?? []) as Array<{ currency: string; rate_to_aed: number | string }>)
    .filter((row) => Number(row.rate_to_aed) > 0).map((row): [string, string] => ["currency_exchange_rate", `${row.currency}:${Number(row.rate_to_aed)}`]);
  const failed: PickSectionResult["failed"] = [];
  let added = 0;
  for (const pick of section.items) {
    const [{ data: template }, { data: components }] = await Promise.all([
      client.from("product_templates").select("variant_pricing,category_pricing").eq("id", pick.template_id).maybeSingle<{ variant_pricing: unknown; category_pricing: unknown }>(),
      client.from("product_components").select("id").eq("template_id", pick.template_id).eq("is_active", true).eq("is_default_selected", true),
    ]);
    if (!template) { failed.push({ name: pick.name, reason: "This product is no longer available." }); continue; }
    const fields = addProductFormFields(pick, {
      quotationId, sectionId: newSection.id,
      variantGroupId: groupOfRow(template.variant_pricing, pick.variant_row_id),
      categoryGroupId: groupOfRow(template.category_pricing, pick.category_row_id),
      modularGroupOf: (rowId) => groupOfRow(template.category_pricing, rowId),
      defaultComponentIds: ((components ?? []) as Array<{ id: string }>).map((row) => row.id),
    });
    const message = await run(addProductTemplateToQuotation, [...fields, ...rateFields, ["return_to", returnTo]]);
    if (message !== "Product added to quotation.") { failed.push({ name: pick.name, reason: message || "Could not be added." }); continue; }
    added += 1;
    if (pick.qty > 1) {
      const { data: item } = await client.from("quotation_items").select("id").eq("section_id", newSection.id).eq("source_template_id", pick.template_id).eq("created_by", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle<{ id: string }>();
      const qtyMessage = item ? await run(updateQuotationItemInline, [["id", item.id], ["quotation_id", quotationId], ["qty", String(pick.qty)], ["return_to", returnTo]]) : "not found";
      if (!item || /could not|required|not found/i.test(qtyMessage)) failed.push({ name: pick.name, reason: `Added with quantity 1; set the quantity to ${pick.qty} by hand.` });
    }
  }
  return { sectionId: newSection.id, added, failed };
}

/** Recalculates the totals and marks the picks as used. */
export async function finishQuotePicksAction(draftId: string, quotationId: string): Promise<void> {
  const { client } = await load(draftId, quotationId);
  await recalculateQuotationTotals(quotationId);
  await client.from("mcp_drafts").update({ status: "applied", applied_record_id: quotationId }).eq("id", draftId).eq("status", "pending");
  // No revalidatePath here: refreshing the picks page would replace the result list before the person reads it. The builder loads fresh data when opened.
}
