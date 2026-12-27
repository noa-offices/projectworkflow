"use server";

import { requireRecordsManager } from "@/lib/auth";
import { addProductFormFields, customRowFields, finishFormFields, pickConfigurationRecipeField, groupOfRow, parseQuotePicksPayload, pickSectionPlacement, redirectMessage, type FinishFormRow, type QuotePickCustom, type QuotePickHistory, type QuotePickItem, type QuotePickLayoutChanges, type QuotePickSection } from "@/lib/products/quote-picks-draft";
import { latestMcpDraftImages, mcpDraftImageFolder, MCP_DRAFT_IMAGE_BUCKET } from "@/lib/products/mcp-draft-images";
import { buildQuoteRowImagePath, quoteRowImageRef, QUOTE_IMAGE_BUCKET } from "@/lib/products/saved-setups/custom-item-image";
import { materialDisplayCategory } from "@/lib/products/material-classification";
import { createClient } from "@/lib/supabase/server";
import { quotationEditBlockedReason } from "@/lib/mcp/quotation-edit";
import { addHistoryItemToQuotation, addProductTemplateToQuotation, autosaveQuotationItemInline, createBlankQuotationItemOptimistic, createQuotation, createQuotationClient, createQuotationSection, recalculateQuotationTotals, updateQuotationItemInline } from "@/app/quotations/actions";

// Adds Claude's quote picks to one of the person's quotations, one section per call, through the app's own actions (same checks,
// same pricing, same locks). The browser sends only ids; every product comes from the stored draft.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function load(draftId: string, quotationId: string) {
  if (!UUID.test(draftId) || !UUID.test(quotationId)) throw Error("Draft or quotation not found.");
  const { user } = await requireRecordsManager();
  const client = await createClient();
  const { data: draft } = await client.from("mcp_drafts").select("id,kind,status,payload,created_by").eq("id", draftId).maybeSingle<{ id: string; kind: string; status: string; payload: unknown; created_by: string }>();
  if (!draft || draft.kind !== "quote_picks") throw Error("Draft not found.");
  if (draft.status !== "pending") throw Error("These picks were already added or discarded.");
  const payload = parseQuotePicksPayload(draft.payload);
  if (!payload) throw Error("These picks can't be read.");
  if (payload.replace || payload.changes) throw Error("This is Claude's change of lines already in a quotation. Open the link Claude gave in the chat.");
  const { data: quotation } = await client.from("quotations").select("id,status,is_active,currency").eq("id", quotationId).maybeSingle<{ id: string; status: string; is_active: boolean; currency: string | null }>();
  if (!quotation || !quotation.is_active) throw Error("Quotation not found.");
  if (quotation.status !== "draft") throw Error("Choose a quotation that is still a draft.");
  return { user, client, payload, draftOwner: draft.created_by, currency: quotation.currency };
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

/** The Product Library form sends the AED rate for each foreign currency (the app's default rates unless the user edits them); without it the add action refuses the product. */
async function currencyRateFields(client: SupabaseServerClient): Promise<Array<[string, string]>> {
  const { data: rateRows } = await client.from("currency_default_rates").select("currency,rate_to_aed");
  return ((rateRows ?? []) as Array<{ currency: string; rate_to_aed: number | string }>)
    .filter((row) => Number(row.rate_to_aed) > 0).map((row): [string, string] => ["currency_exchange_rate", `${row.currency}:${Number(row.rate_to_aed)}`]);
}

/** Adds one pick with the app's own add action into a section. Returns the new line's id, or null (with the reason in failed). */
async function addPickItem(client: SupabaseServerClient, userId: string, pick: QuotePickItem, quotationId: string, sectionId: string, rateFields: Array<[string, string]>, failed: PickSectionResult["failed"]): Promise<string | null> {
  const returnTo = `/quotations/${quotationId}`;
  const [{ data: template }, { data: components }, { data: links }] = await Promise.all([
    client.from("product_templates").select("brand_id,variant_pricing,category_pricing").eq("id", pick.template_id).maybeSingle<{ brand_id: string | null; variant_pricing: unknown; category_pricing: unknown }>(),
    client.from("product_components").select("id").eq("template_id", pick.template_id).eq("is_active", true).eq("is_default_selected", true),
    pick.linked?.length ? client.from("product_template_linked_families").select("id,allow_multiple").eq("parent_template_id", pick.template_id).eq("is_active", true) : Promise.resolve({ data: [] }),
  ]);
  if (!template) { failed.push({ name: pick.name, reason: "This product is no longer available." }); return null; }
  const multipleLinkIds = new Set(((links ?? []) as Array<{ id: string; allow_multiple: boolean }>).filter((link) => link.allow_multiple).map((link) => link.id));
  const variantGroupId = groupOfRow(template.variant_pricing, pick.variant_row_id);
  const categoryGroupId = groupOfRow(template.category_pricing, pick.category_row_id);
  const fields = addProductFormFields(pick, {
    quotationId, sectionId, variantGroupId, categoryGroupId,
    modularGroupOf: (rowId) => groupOfRow(template.category_pricing, rowId),
    defaultComponentIds: ((components ?? []) as Array<{ id: string }>).map((row) => row.id),
    multipleLinkIds,
  });
  const finishes = await pickFinishRows(client, template.brand_id, pick);
  // Same configuration_recipe the Product Library sends, so the builder offers Reconfigure on this line.
  const recipe = pickConfigurationRecipeField(pick, { variantGroupId, categoryGroupId, multipleLinkIds, finishes: finishes.rows });
  const message = await run(addProductTemplateToQuotation, [...fields, ...finishFormFields(finishes.rows), ...recipe, ...rateFields, ["return_to", returnTo]]);
  if (message !== "Product added to quotation.") { failed.push({ name: pick.name, reason: message || "Could not be added." }); return null; }
  if (finishes.dropped) failed.push({ name: pick.name, reason: `${finishes.dropped} finish${finishes.dropped === 1 ? " is" : "es are"} no longer offered for this product; pick ${finishes.dropped === 1 ? "it" : "them"} in the builder.` });
  const { data: item } = await client.from("quotation_items").select("id").eq("section_id", sectionId).eq("source_template_id", pick.template_id).eq("created_by", userId).order("created_at", { ascending: false }).limit(1).maybeSingle<{ id: string }>();
  if (pick.qty > 1) {
    const qtyMessage = item ? await run(updateQuotationItemInline, [["id", item.id], ["quotation_id", quotationId], ["qty", String(pick.qty)], ["return_to", returnTo]]) : "not found";
    if (!item || /could not|required|not found/i.test(qtyMessage)) failed.push({ name: pick.name, reason: `Added with quantity 1; set the quantity to ${pick.qty} by hand.` });
  }
  if (pick.discount && pick.discount.value > 0) {
    // The discount this client got before (or one the person asked for), set with the app's own row save.
    const saved = item ? await autosaveQuotationItemInline(form([["id", item.id], ["quotation_id", quotationId], ["discount_type", pick.discount.type], ["discount_value", String(pick.discount.value)]])) : null;
    if (!saved?.ok) failed.push({ name: pick.name, reason: `Added without its ${pick.discount.type === "percent" ? `${pick.discount.value}%` : pick.discount.value} discount; set it by hand.` });
  }
  return item?.id ?? "";
}

function form(fields: Array<[string, string]>): FormData {
  const formData = new FormData();
  for (const [key, value] of fields) formData.append(key, value);
  return formData;
}

/**
 * Copies Claude's picture for a manual item (uploaded into the draft's private folder) into the quotation, under the new row's
 * own quote-images path, and sets the row's picture. Only the person who owns the draft can read that folder.
 */
async function copyDraftPictureToRow(client: SupabaseServerClient, input: { draftOwner: string; draftId: string; key: string; quotationId: string; rowId: string }): Promise<"none" | "attached" | "failed"> {
  const folder = mcpDraftImageFolder(input.draftOwner, input.draftId);
  const { data: files } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).list(folder, { limit: 1000 });
  const latest = latestMcpDraftImages((files ?? []).map((file) => file.name)).find((image) => image.rowId === input.key);
  if (!latest) return "none";
  try {
    const { data, error } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).download(`${folder}/${latest.name}`);
    if (error || !data) return "failed";
    const type = latest.name.endsWith(".png") ? "image/png" : latest.name.endsWith(".webp") ? "image/webp" : "image/jpeg";
    const target = buildQuoteRowImagePath(input.quotationId, input.rowId, `${input.key}.${type.split("/")[1]}`, Date.now(), type);
    const { data: uploaded, error: uploadError } = await client.storage.from(QUOTE_IMAGE_BUCKET).upload(target, new Uint8Array(await data.arrayBuffer()), { cacheControl: "3600", contentType: type, upsert: false });
    if (uploadError || !uploaded?.path) return "failed";
    const { error: rowError } = await client.from("quotation_items").update({ proposed_image_url_snapshot: quoteRowImageRef(uploaded.path) }).eq("id", input.rowId).eq("quotation_id", input.quotationId);
    return rowError ? "failed" : "attached";
  } catch {
    return "failed";
  }
}

/** Adds one manual item: the app's own blank row, filled by the app's own row save (same pricing rule), plus brand and picture. */
async function addCustomPick(client: SupabaseServerClient, item: QuotePickCustom, ctx: { quotationId: string; sectionId: string; currency: string | null; draftId: string; draftOwner: string }, failed: PickSectionResult["failed"]): Promise<boolean> {
  const created = await createBlankQuotationItemOptimistic(form([["quotation_id", ctx.quotationId], ["section_id", ctx.sectionId]]));
  if (!created.ok || !("itemId" in created) || !created.itemId) { failed.push({ name: item.name, reason: ("message" in created && created.message) || "Could not be added." }); return false; }
  const { fields, currencyMismatch } = customRowFields(item, ctx.currency);
  const saved = await autosaveQuotationItemInline(form([["id", created.itemId], ["quotation_id", ctx.quotationId], ...fields]));
  if (!saved.ok) failed.push({ name: item.name, reason: "The row was added but its details could not be saved; fill it in by hand." });
  if (currencyMismatch) failed.push({ name: item.name, reason: `Its price is in ${item.currency}, so it went in at 0. Enter the price in the quotation's currency.` });
  if (item.brand) await client.from("quotation_items").update({ brand_name_snapshot: item.brand }).eq("id", created.itemId).eq("quotation_id", ctx.quotationId);
  const picture = await copyDraftPictureToRow(client, { draftOwner: ctx.draftOwner, draftId: ctx.draftId, key: item.key, quotationId: ctx.quotationId, rowId: created.itemId });
  if (picture === "failed") failed.push({ name: item.name, reason: "Its picture could not be copied; add it by hand." });
  return true;
}

/** Adds one manual item from the client's history with the app's own action (old price, discount and picture), then the qty Claude set. */
async function addHistoryPick(item: QuotePickHistory, ctx: { quotationId: string; sectionId: string }, failed: PickSectionResult["failed"]): Promise<boolean> {
  const result = await addHistoryItemToQuotation(form([["quotation_id", ctx.quotationId], ["section_id", ctx.sectionId], ["history_id", item.history_id]]));
  if (!result.ok || !("itemId" in result)) { failed.push({ name: item.name, reason: result.message || "Could not be added." }); return false; }
  if ("note" in result && result.note) failed.push({ name: item.name, reason: result.note });
  if (item.qty) {
    const saved = await autosaveQuotationItemInline(form([["id", result.itemId], ["quotation_id", ctx.quotationId], ["qty", String(item.qty)]]));
    if (!saved.ok) failed.push({ name: item.name, reason: `Added with its old quantity; set it to ${item.qty} by hand.` });
  }
  return true;
}

export type PickSectionResult = { sectionId: string | null; added: number; failed: Array<{ name: string; reason: string }> };

export async function addPickSectionAction(draftId: string, quotationId: string, sectionIndex: number, parentSectionId: string | null): Promise<PickSectionResult> {
  const { user, client, payload, draftOwner, currency } = await load(draftId, quotationId);
  const section = payload.sections[sectionIndex];
  if (!section) throw Error("Section not found.");
  const returnTo = `/quotations/${quotationId}`;
  const placement = pickSectionPlacement(section);
  const parent = placement === "sub" && parentSectionId && UUID.test(parentSectionId) ? parentSectionId : null;
  const created = await run(createQuotationSection, [["quotation_id", quotationId], ["section_title", section.title], ["section_kind", placement === "main" ? "main" : "sub"], ...(parent ? [["parent_section_id", parent]] as Array<[string, string]> : []), ["is_active", "on"], ["return_to", returnTo]]);
  if (created !== "Section created.") return { sectionId: null, added: 0, failed: [{ name: section.title, reason: created || "Section could not be created." }] };
  const { data: newSection } = await client.from("quotation_sections").select("id").eq("quotation_id", quotationId).eq("section_title", section.title).eq("created_by", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle<{ id: string }>();
  if (!newSection) return { sectionId: null, added: 0, failed: [{ name: section.title, reason: "The new section could not be found." }] };
  const rateFields = await currencyRateFields(client);
  const failed: PickSectionResult["failed"] = [];
  let added = 0;
  for (const pick of section.items) {
    if ((await addPickItem(client, user.id, pick, quotationId, newSection.id, rateFields, failed)) !== null) added += 1;
  }
  for (const item of section.history ?? []) {
    if (await addHistoryPick(item, { quotationId, sectionId: newSection.id }, failed)) added += 1;
  }
  for (const item of section.custom ?? []) {
    if (await addCustomPick(client, item, { quotationId, sectionId: newSection.id, currency, draftId, draftOwner }, failed)) added += 1;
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

export type ReplaceLineResult = { ok: true; name: string; notes: string[]; many?: boolean } | { ok: false; reason: string };

/**
 * Claude's line replacement (another variant, size or finish): adds the new pick with the app's own add action in the old line's
 * section and place, carries the old qty and discount, then switches the old line and its option rows off (never deletes).
 * Refused if anyone saved the quotation after Claude prepared it.
 */
export async function replaceQuoteLineAction(draftId: string, quotationId: string): Promise<ReplaceLineResult> {
  if (!UUID.test(draftId) || !UUID.test(quotationId)) return { ok: false, reason: "Draft or quotation not found." };
  const { user } = await requireRecordsManager();
  const client = await createClient();
  const { data: draft } = await client.from("mcp_drafts").select("id,kind,status,payload").eq("id", draftId).maybeSingle<{ id: string; kind: string; status: string; payload: unknown }>();
  const payload = draft?.kind === "quote_picks" ? parseQuotePicksPayload(draft.payload) : null;
  if (payload?.changes) {
    if (!draft || payload.changes.quotation_id !== quotationId) return { ok: false, reason: "Draft not found." };
    return applyLayoutChanges(client, user.id, draft, payload.changes, payload.sections, quotationId);
  }
  const replace = payload?.replace;
  const pick = payload?.sections[0]?.items[0];
  if (!draft || !payload || !replace || !pick || replace.quotation_id !== quotationId) return { ok: false, reason: "Draft not found." };
  if (draft.status !== "pending") return { ok: false, reason: "This change was already made or discarded." };
  const { data: quotation } = await client.from("quotations").select("id,status,layout_settings,workspace_version,is_active").eq("id", quotationId).maybeSingle<{ id: string; status: string; layout_settings: unknown; workspace_version: string; is_active: boolean }>();
  if (!quotation || !quotation.is_active) return { ok: false, reason: "Quotation not found." };
  const blocked = quotationEditBlockedReason(quotation);
  if (blocked) return { ok: false, reason: blocked };
  if (quotation.workspace_version !== replace.version) return { ok: false, reason: "This quotation was saved after Claude prepared the change, so nothing was changed. Ask Claude to prepare it again." };
  const { data: old } = await client.from("quotation_items").select("id,section_id,sort_order,discount_type,discount_value,is_active").eq("id", replace.line_id).eq("quotation_id", quotationId).maybeSingle<{ id: string; section_id: string | null; sort_order: number; discount_type: string | null; discount_value: number | null; is_active: boolean }>();
  if (!old || !old.is_active || !old.section_id) return { ok: false, reason: "The line to change is no longer in this quotation." };
  const failed: PickSectionResult["failed"] = [];
  const newId = await addPickItem(client, user.id, pick, quotationId, old.section_id, await currencyRateFields(client), failed);
  if (newId === null) return { ok: false, reason: failed.map((item) => item.reason).join(" ") || "The new choice could not be added." };
  const notes = failed.map((item) => item.reason);
  if (newId) {
    const { data: added } = await client.from("quotation_items").select("discount_type").eq("id", newId).maybeSingle<{ discount_type: string | null }>();
    if (Number(old.discount_value ?? 0) > 0) {
      if ((added?.discount_type ?? "none") === (old.discount_type ?? "none")) {
        await run(updateQuotationItemInline, [["id", newId], ["quotation_id", quotationId], ["discount_value", String(old.discount_value)], ["return_to", `/quotations/${quotationId}`]]);
      } else notes.push("The old line had a discount; set it again on the new line.");
    }
    await client.from("quotation_items").update({ sort_order: old.sort_order }).eq("id", newId);
  } else notes.push("The new line was added at the end of the section.");
  await client.from("quotation_items").update({ is_active: false }).eq("quotation_id", quotationId).or(`id.eq.${old.id},parent_item_id.eq.${old.id}`);
  await recalculateQuotationTotals(quotationId);
  await client.from("mcp_drafts").update({ status: "applied", applied_record_id: quotationId }).eq("id", draftId).eq("status", "pending");
  return { ok: true, name: pick.name, notes };
}

type OldLine = { id: string; section_id: string | null; sort_order: number; discount_type: string | null; discount_value: number | null; is_active: boolean };

/** Puts a new line where the old one was and carries the old line's discount. Returns notes for the person. */
async function takeOldPlace(client: SupabaseServerClient, quotationId: string, newId: string, old: OldLine, name: string): Promise<string[]> {
  if (!newId) return [`${name}: added at the end of the section.`];
  const notes: string[] = [];
  if (Number(old.discount_value ?? 0) > 0) {
    const { data: added } = await client.from("quotation_items").select("discount_type").eq("id", newId).maybeSingle<{ discount_type: string | null }>();
    if ((added?.discount_type ?? "none") === (old.discount_type ?? "none")) {
      await run(updateQuotationItemInline, [["id", newId], ["quotation_id", quotationId], ["discount_value", String(old.discount_value)], ["return_to", `/quotations/${quotationId}`]]);
    } else notes.push(`${name}: the old line had a discount; set it again on the new line.`);
  }
  await client.from("quotation_items").update({ sort_order: old.sort_order }).eq("id", newId);
  return notes;
}

/**
 * Claude's layout changes (several lines in one link): each new product goes where its old line was (or at the end of the chosen
 * section) with the app's own add action; replaced and removed lines and their option rows are switched off, never deleted.
 * Refused as a whole if anyone saved the quotation after Claude prepared it. A replacement whose new product cannot be added
 * leaves its old line in place.
 */
async function applyLayoutChanges(client: SupabaseServerClient, userId: string, draft: { id: string; status: string }, changes: QuotePickLayoutChanges, sections: QuotePickSection[], quotationId: string): Promise<ReplaceLineResult> {
  if (draft.status !== "pending") return { ok: false, reason: "These changes were already made or discarded." };
  const { data: quotation } = await client.from("quotations").select("id,status,layout_settings,workspace_version,is_active").eq("id", quotationId).maybeSingle<{ id: string; status: string; layout_settings: unknown; workspace_version: string; is_active: boolean }>();
  if (!quotation || !quotation.is_active) return { ok: false, reason: "Quotation not found." };
  const blocked = quotationEditBlockedReason(quotation);
  if (blocked) return { ok: false, reason: blocked };
  if (quotation.workspace_version !== changes.version) return { ok: false, reason: "This quotation was saved after Claude prepared the changes, so nothing was changed. Ask Claude to prepare them again." };
  const oldIds = changes.list.flatMap((change) => change.type === "add" ? [] : [change.line_id]);
  const { data: oldRows } = oldIds.length ? await client.from("quotation_items").select("id,section_id,sort_order,discount_type,discount_value,is_active").eq("quotation_id", quotationId).in("id", oldIds) : { data: [] };
  const olds = new Map(((oldRows ?? []) as OldLine[]).map((row) => [row.id, row]));
  const missing = oldIds.filter((id) => !olds.get(id)?.is_active);
  if (missing.length) return { ok: false, reason: "Some lines to change are no longer in this quotation, so nothing was changed. Ask Claude to prepare the changes again." };
  const { data: sectionRows } = await client.from("quotation_sections").select("id").eq("quotation_id", quotationId).eq("is_active", true);
  const sectionIds = new Set(((sectionRows ?? []) as Array<{ id: string }>).map((row) => row.id));
  if (changes.list.some((change) => change.type === "add" && !sectionIds.has(change.section_id))) return { ok: false, reason: "A section to add to is no longer in this quotation, so nothing was changed. Ask Claude to prepare the changes again." };

  const rateFields = await currencyRateFields(client);
  const done: string[] = [];
  const notes: string[] = [];
  const switchOff: string[] = [];
  for (const change of changes.list) {
    if (change.type === "remove") { switchOff.push(change.line_id); done.push(`${change.old_name ?? "a line"} removed`); continue; }
    const pick = sections[change.section]?.items[0];
    if (!pick) { notes.push("One change could not be read and was skipped."); continue; }
    const old = change.type === "replace" ? olds.get(change.line_id)! : null;
    const sectionId = old ? old.section_id : change.type === "add" ? change.section_id : null;
    if (!sectionId) { notes.push(`${pick.name}: no section, skipped.`); continue; }
    const failed: PickSectionResult["failed"] = [];
    const newId = await addPickItem(client, userId, pick, quotationId, sectionId, rateFields, failed);
    notes.push(...failed.map((item) => `${item.name}: ${item.reason}`));
    if (newId === null) {
      if (change.type === "replace") notes.push(`${change.old_name ?? "The old line"} was kept because ${pick.name} could not be added.`);
      continue;
    }
    if (old && change.type === "replace") {
      notes.push(...await takeOldPlace(client, quotationId, newId, old, pick.name));
      switchOff.push(old.id);
      done.push(`${change.old_name ?? "a line"} → ${pick.name} × ${pick.qty}`);
    } else done.push(`${pick.name} × ${pick.qty} added`);
  }
  if (switchOff.length) {
    await client.from("quotation_items").update({ is_active: false }).eq("quotation_id", quotationId).or(switchOff.flatMap((id) => [`id.eq.${id}`, `parent_item_id.eq.${id}`]).join(","));
  }
  await recalculateQuotationTotals(quotationId);
  await client.from("mcp_drafts").update({ status: "applied", applied_record_id: quotationId }).eq("id", draft.id).eq("status", "pending");
  if (!done.length) return { ok: false, reason: notes.join(" ") || "Nothing could be changed." };
  return { ok: true, name: done.join("; "), notes, many: true };
}
