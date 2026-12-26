"use server";

import { requireRecordsManager } from "@/lib/auth";
import { addProductFormFields, finishFormFields, groupOfRow, parseQuotePicksPayload, pickSectionPlacement, redirectMessage, type FinishFormRow, type QuotePickItem } from "@/lib/products/quote-picks-draft";
import { materialDisplayCategory } from "@/lib/products/material-classification";
import { createClient } from "@/lib/supabase/server";
import { addProductTemplateToQuotation, createQuotation, createQuotationClient, createQuotationSection, recalculateQuotationTotals, updateQuotationItemInline } from "@/app/quotations/actions";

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

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * The picked finishes as the add action reads them, read again from the library: only a material of the product's own brand,
 * in a group linked to this product. Anything else is dropped and reported.
 */
async function pickFinishRows(client: SupabaseServerClient, templateBrandId: string | null, pick: QuotePickItem): Promise<{ rows: FinishFormRow[]; dropped: number }> {
  const wanted = pick.finishes ?? [];
  if (!wanted.length || !templateBrandId) return { rows: [], dropped: wanted.length };
  const [{ data: links }, { data: materials }] = await Promise.all([
    client.from("product_template_material_groups").select("id,material_group_id,label_override,show_in_specification,show_in_quotation,sort_order,selection_mode,is_active").eq("product_template_id", pick.template_id).in("id", wanted.map((finish) => finish.link_id)),
    client.from("brand_materials").select("id,brand_id,material_group_id,material_code,material_name,material_category,material_collection,description,image_url,is_active").in("id", wanted.map((finish) => finish.material_id)),
  ]);
  const linkRows = (links ?? []) as Array<{ id: string; material_group_id: string; label_override: string | null; show_in_specification: boolean; show_in_quotation: boolean; sort_order: number | null; selection_mode: string | null; is_active: boolean }>;
  const materialRows = (materials ?? []) as Array<{ id: string; brand_id: string; material_group_id: string; material_code: string | null; material_name: string; material_category: string | null; material_collection: string | null; description: string | null; image_url: string | null; is_active: boolean }>;
  const groupIds = [...new Set(linkRows.map((link) => link.material_group_id))];
  const [{ data: groups }, { data: brand }, { data: items }] = await Promise.all([
    groupIds.length ? client.from("brand_material_groups").select("id,brand_id,group_name,is_active").in("id", groupIds) : Promise.resolve({ data: [] }),
    client.from("brands").select("name").eq("id", templateBrandId).maybeSingle<{ name: string | null }>(),
    client.from("product_template_material_group_items").select("product_template_material_group_id,brand_material_id").in("product_template_material_group_id", linkRows.map((link) => link.id)).eq("is_active", true),
  ]);
  const groupRows = (groups ?? []) as Array<{ id: string; brand_id: string; group_name: string; is_active: boolean }>;
  const itemRows = (items ?? []) as Array<{ product_template_material_group_id: string; brand_material_id: string }>;
  const rows: FinishFormRow[] = [];
  for (const finish of wanted) {
    const link = linkRows.find((row) => row.id === finish.link_id && row.is_active);
    const material = materialRows.find((row) => row.id === finish.material_id && row.is_active);
    const group = link ? groupRows.find((row) => row.id === link.material_group_id && row.is_active) : null;
    const allowed = link && material && group &&
      group.brand_id === templateBrandId && material.brand_id === templateBrandId && material.material_group_id === group.id &&
      (!link.selection_mode || link.selection_mode === "full_group" || itemRows.some((item) => item.product_template_material_group_id === link.id && item.brand_material_id === material.id));
    if (!allowed || !link || !material || !group) continue;
    rows.push({
      link_id: link.id, material_id: material.id, material_group_id: group.id, brand_name: brand?.name ?? "",
      group_label: link.label_override?.trim() || group.group_name, group_sort_order: link.sort_order,
      material_category: materialDisplayCategory(material), code: material.material_code ?? "", name: material.material_name,
      description: material.description ?? "", image_url: material.image_url ?? "",
      show_in_specification: link.show_in_specification, show_in_quotation: link.show_in_quotation,
    });
  }
  return { rows, dropped: wanted.length - rows.length };
}

export type PickSectionResult = { sectionId: string | null; added: number; failed: Array<{ name: string; reason: string }> };

export async function addPickSectionAction(draftId: string, quotationId: string, sectionIndex: number, parentSectionId: string | null): Promise<PickSectionResult> {
  const { user, client, payload } = await load(draftId, quotationId);
  const section = payload.sections[sectionIndex];
  if (!section) throw Error("Section not found.");
  const returnTo = `/quotations/${quotationId}`;
  const placement = pickSectionPlacement(section);
  const parent = placement === "sub" && parentSectionId && UUID.test(parentSectionId) ? parentSectionId : null;
  const created = await run(createQuotationSection, [["quotation_id", quotationId], ["section_title", section.title], ["section_kind", placement === "main" ? "main" : "sub"], ...(parent ? [["parent_section_id", parent]] as Array<[string, string]> : []), ["is_active", "on"], ["return_to", returnTo]]);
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
    const [{ data: template }, { data: components }, { data: links }] = await Promise.all([
      client.from("product_templates").select("brand_id,variant_pricing,category_pricing").eq("id", pick.template_id).maybeSingle<{ brand_id: string | null; variant_pricing: unknown; category_pricing: unknown }>(),
      client.from("product_components").select("id").eq("template_id", pick.template_id).eq("is_active", true).eq("is_default_selected", true),
      pick.linked?.length ? client.from("product_template_linked_families").select("id,allow_multiple").eq("parent_template_id", pick.template_id).eq("is_active", true) : Promise.resolve({ data: [] }),
    ]);
    if (!template) { failed.push({ name: pick.name, reason: "This product is no longer available." }); continue; }
    const fields = addProductFormFields(pick, {
      quotationId, sectionId: newSection.id,
      variantGroupId: groupOfRow(template.variant_pricing, pick.variant_row_id),
      categoryGroupId: groupOfRow(template.category_pricing, pick.category_row_id),
      modularGroupOf: (rowId) => groupOfRow(template.category_pricing, rowId),
      defaultComponentIds: ((components ?? []) as Array<{ id: string }>).map((row) => row.id),
      multipleLinkIds: new Set(((links ?? []) as Array<{ id: string; allow_multiple: boolean }>).filter((link) => link.allow_multiple).map((link) => link.id)),
    });
    const finishes = await pickFinishRows(client, template.brand_id, pick);
    const message = await run(addProductTemplateToQuotation, [...fields, ...finishFormFields(finishes.rows), ...rateFields, ["return_to", returnTo]]);
    if (message !== "Product added to quotation.") { failed.push({ name: pick.name, reason: message || "Could not be added." }); continue; }
    added += 1;
    if (finishes.dropped) failed.push({ name: pick.name, reason: `${finishes.dropped} finish${finishes.dropped === 1 ? " is" : "es are"} no longer offered for this product; pick ${finishes.dropped === 1 ? "it" : "them"} in the builder.` });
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

export type NewQuoteForPicks = { clientId?: string; clientName: string; reference: string; salespersonId: string; contactName?: string; contactPhone?: string; contactEmail?: string; location?: string; city?: string };

/**
 * Creates the client (only when no client has that name) and a Draft quotation for these picks through the app's own actions,
 * as the person pressing the button. Returns the new quotation's id; the picks are then added with addPickSectionAction.
 */
export async function createQuotationForPicksAction(draftId: string, input: NewQuoteForPicks): Promise<{ quotationId: string } | { error: string }> {
  if (!UUID.test(draftId)) return { error: "Draft not found." };
  await requireRecordsManager();
  const client = await createClient();
  const { data: draft } = await client.from("mcp_drafts").select("id,kind,status").eq("id", draftId).maybeSingle<{ id: string; kind: string; status: string }>();
  if (!draft || draft.kind !== "quote_picks") return { error: "Draft not found." };
  if (draft.status !== "pending") return { error: "These picks were already added or discarded." };
  const reference = input.reference.trim().slice(0, 200);
  if (!reference) return { error: "Enter the project or reference name." };
  if (!UUID.test(input.salespersonId)) return { error: "Choose the sales person." };

  let clientId = input.clientId && UUID.test(input.clientId) ? input.clientId : "";
  if (!clientId) {
    const name = input.clientName.trim().slice(0, 200);
    if (!name) return { error: "Enter the client name." };
    // createQuotationClient checks for a client with the same name and selects it instead of making a second one.
    const formData = new FormData();
    for (const [key, value] of [["company_name", name], ["contact_person", input.contactName ?? ""], ["email", input.contactEmail ?? ""], ["phone", input.contactPhone ?? ""], ["city", input.city ?? ""], ["return_to", "/quotations"]]) formData.append(key, value);
    try {
      await createQuotationClient(formData);
      return { error: "The client could not be created." };
    } catch (error) {
      const result = redirectMessage(error);
      if (!result) throw error;
      clientId = new URL(result.url, "https://x.invalid").searchParams.get("client") ?? "";
      if (!clientId) return { error: result.message || "The client could not be created." };
    }
  }

  const fields: Array<[string, string]> = [
    ["client_id", clientId], ["project_id", ""], ["salesperson_id", input.salespersonId], ["legacy_reference", reference],
    ["contact_name", input.contactName ?? ""], ["contact_phone", input.contactPhone ?? ""], ["contact_email", input.contactEmail ?? ""], ["location", input.location ?? ""],
    ["quotation_date", new Date().toISOString().slice(0, 10)], ["layout_mode", "standard_proposal"], ["vat_percent", "5"],
    ["status", "draft"], ["is_active", "on"], ["return_to", "/quotations"],
  ];
  const formData = new FormData();
  for (const [key, value] of fields) formData.append(key, value);
  try {
    await createQuotation(formData);
    return { error: "The quotation could not be created." };
  } catch (error) {
    const result = redirectMessage(error);
    if (!result) throw error;
    const match = /^\/quotations\/([0-9a-f-]{36})\/local-builder/i.exec(new URL(result.url, "https://x.invalid").pathname);
    if (!match) return { error: result.message || "The quotation could not be created." };
    return { quotationId: match[1] };
  }
}
