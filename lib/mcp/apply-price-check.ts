import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppRole } from "../supabase/types";
import { brandCheckApplyPlan, parseBrandPriceCheckPayload, type BrandPriceCheckPayload, type BrandPriceCheckProduct } from "../products/brand-price-check-draft";
import { latestPassedManualRelease, loadManualPriceState, resolveManualFamilyStatus } from "../products/manual-price-check";
import { manualLineFromTarget } from "../products/manual-price-lines";
import type { PriceTarget } from "../products/supplier-price-contracts";
import { supplierBrandTargets, supplierBusinessDate, supplierTargetWrite } from "../products/supplier-price-repository";
import { MAX_ROWS } from "./format";

/**
 * Write access, phase 1: Claude applies a brand price check draft itself, after the person said yes in the chat.
 * Only the system owner and admin managers get these tools. Every product goes through one database function that saves the
 * prices with the normal price writer, marks the product checked and logs the old prices; undo puts them back exactly or refuses.
 */
export function canApplyWithClaude(role: AppRole | null): boolean {
  return role === "system_owner" || role === "admin_manager";
}

const PER_CALL = 8;
type DraftRow = { id: string; kind: string; status: string; title: string; payload: unknown };
type Plan = ReturnType<typeof brandCheckApplyPlan>;

async function pendingDraft(client: SupabaseClient, draftId: string) {
  const { data, error } = await client.from("mcp_drafts").select("id,kind,status,title,payload").eq("id", draftId).maybeSingle<DraftRow>();
  if (error || !data || data.kind !== "brand_price_check") throw new Error("Price check not found. Use list_my_drafts to find the draft_id.");
  if (data.status !== "pending") throw new Error("This price check was already finished or discarded.");
  const payload = parseBrandPriceCheckPayload(data.payload);
  if (!payload) throw new Error("This price check can't be read.");
  return { draft: data, payload };
}

/** Live lines, status and plan for every product of the draft. One read of the whole brand. */
async function livePlans(client: SupabaseClient, payload: BrandPriceCheckPayload) {
  const today = supplierBusinessDate();
  const state = (await loadManualPriceState(client, [payload.brandId])).get(payload.brandId);
  const release = state ? latestPassedManualRelease(state.releases, today) : null;
  if (!release || release.id !== payload.releaseId) throw new Error("A newer price list was released for this brand after this check was made. Make a new price check.");
  const { targets, templates } = await supplierBrandTargets(client, payload.brandId, payload.products.map((product) => product.templateId), { includeCodeless: true });
  const rows = payload.products.map((product) => {
    const template = templates.find((item) => item.id === product.templateId);
    const own = targets.filter((target) => target.template_id === product.templateId);
    if (!template) return { product, plan: { action: "stop", reason: "This product is unavailable." } as Plan, checked: false, version: "", own };
    const version = String(template.pricing_version);
    const checked = resolveManualFamilyStatus({ state, templateId: product.templateId, pricingVersion: version, businessDate: today }).status === "price_checked";
    return { product, plan: brandCheckApplyPlan(product, own.map(manualLineFromTarget)), checked, version, own };
  });
  return { rows, templates, release };
}

const changeLine = (product: BrandPriceCheckProduct, change: BrandPriceCheckProduct["changes"][number], own: Parameters<typeof manualLineFromTarget>[0][] = []) => {
  const target = own.find((item) => item.key === change.key);
  const parts = target ? manualLineFromTarget(target).parts : undefined;
  return { product: product.name, row: change.row, column: change.column, ...(parts ? { parts, note: "This row is priced from several supplier codes: the new price must be the sum of part price x quantity." } : {}), old_price: change.oldPrice, new_price: change.newPrice, currency: change.currency };
};

export async function previewBrandPriceCheckApply(client: SupabaseClient, args: { draft_id: string; offset?: number }) {
  const { draft, payload } = await pendingDraft(client, args.draft_id);
  const { rows } = await livePlans(client, payload);
  const todo = rows.filter((row) => !row.checked && row.plan.action !== "stop");
  const stopped = rows.filter((row) => !row.checked && row.plan.action === "stop");
  const changes = todo.filter((row) => row.plan.action === "save_and_mark").flatMap((row) => row.product.changes.map((change) => changeLine(row.product, change, row.own)));
  const offset = args.offset ?? 0;
  return {
    draft_id: draft.id,
    title: draft.title,
    price_list: payload.releaseEffectiveFrom,
    will_save_new_prices_and_mark_checked: todo.filter((row) => row.plan.action === "save_and_mark").length,
    will_only_mark_checked: todo.filter((row) => row.plan.action === "mark_only").length,
    already_checked: rows.filter((row) => row.checked).length,
    will_skip: stopped.map((row) => ({ product: row.product.name, reason: row.plan.action === "stop" ? row.plan.reason : "" })).slice(0, MAX_ROWS),
    price_changes_total: changes.length,
    price_changes: changes.slice(offset, offset + MAX_ROWS),
    offset,
    next_step: "Tell the person exactly this in plain words: how many products get new prices, how many are only marked checked, which are skipped, and the price changes (old and new). Ask them to say yes in the chat. Only after a clear yes, call apply_brand_price_check with confirmed true. Every change is logged and can be undone with undo_claude_change.",
  };
}

/** Builds the writer operations that move the given lines to the given prices, exactly as the app's Save button does. */
function operationsFor(own: PriceTarget[], templates: Awaited<ReturnType<typeof supplierBrandTargets>>["templates"], moves: Array<{ key: string; to: number; expectFrom: number }>, effectiveFrom: string | null, note: string) {
  const working = new Map(templates.map((template) => [template.id, structuredClone(template)]));
  const history = { brand_price_list_update_id: null, effective_from: effectiveFrom, note };
  return moves.map((move) => {
    const current = own.find((target) => target.key === move.key);
    if (!current) throw new Error("A price line changed since. Open Update prices for this product.");
    if (current.price !== move.expectFrom) throw new Error("A price changed since. Open Update prices for this product.");
    const write = supplierTargetWrite(current, working, move.to, current.currency, history);
    if (write.mode === "detail" && current.architecture !== "product_components") working.get(current.template_id)![current.architecture] = write.payload[current.architecture];
    return { template_id: current.template_id, expected_version: current.pricing_version, mode: write.mode, payload: write.payload, history: write.history };
  });
}

export async function applyBrandPriceCheck(client: SupabaseClient, args: { draft_id: string; confirmed: boolean; template_ids?: string[] }) {
  if (args.confirmed !== true) throw new Error("Show the person the preview first (preview_brand_price_check_apply) and call again with confirmed true only after their clear yes in the chat.");
  const { payload } = await pendingDraft(client, args.draft_id);
  const { rows, templates, release } = await livePlans(client, payload);
  const wanted = args.template_ids?.length ? new Set(args.template_ids) : null;
  const queue = rows.filter((row) => !row.checked && row.plan.action !== "stop" && (!wanted || wanted.has(row.product.templateId)));
  const done: Array<{ product: string; new_prices: number; change_id: string }> = [];
  const failed: Array<{ product: string; reason: string }> = [];
  for (const row of queue.slice(0, PER_CALL)) {
    try {
      const changes = row.plan.action === "save_and_mark" ? row.product.changes : [];
      const operations = operationsFor(row.own, templates, changes.map((change) => ({ key: change.key, to: change.newPrice, expectFrom: change.oldPrice })), release.effectiveFrom, "Price check by Claude, approved in chat");
      const { data, error } = await client.rpc("mcp_apply_brand_price_check_product", {
        p_draft_id: args.draft_id, p_template_id: row.product.templateId, p_expected_version: row.version, p_release_id: payload.releaseId,
        p_operations: operations, p_changes: changes,
      });
      if (error || !data) throw new Error(error?.message ?? "Could not save this product.");
      done.push({ product: row.product.name, new_prices: changes.length, change_id: (data as { change_id: string }).change_id });
    } catch (error) {
      failed.push({ product: row.product.name, reason: error instanceof Error ? error.message.slice(0, 200) : "Could not save this product." });
    }
  }
  const remaining = Math.max(0, queue.length - PER_CALL);
  let finished = false;
  if (!wanted && remaining === 0 && !failed.length) {
    const { error } = await client.rpc("mcp_finish_brand_price_check", { p_draft_id: args.draft_id });
    finished = !error;
  }
  return {
    done,
    failed,
    remaining,
    skipped_not_ready: rows.filter((row) => !row.checked && row.plan.action === "stop").map((row) => row.product.name).slice(0, MAX_ROWS),
    draft_finished: finished,
    next_step: remaining ? `Call apply_brand_price_check again with the same draft_id and confirmed true to do the next ${Math.min(PER_CALL, remaining)}. The person's yes covers the whole preview they saw.` : "Tell the person what was saved, what failed or was skipped, and that each product can be undone with undo_claude_change.",
  };
}

type LogRow = { id: string; created_at: string; action?: string; template_id: string; version_after: number | string | null; changes: Array<{ key: string; oldPrice: number; newPrice: number; row?: string; column?: string; currency?: string }>; undone_at: string | null };
type LinkChange = { link_id: string; group_id: string; selection_mode: string; items: number };

export async function listClaudeChanges(client: SupabaseClient, args: { offset?: number }) {
  const offset = args.offset ?? 0;
  const { data, error } = await client.from("mcp_change_log").select("id,created_at,action,template_id,changes,undone_at,product_templates(template_name)")
    .order("created_at", { ascending: false }).range(offset, offset + MAX_ROWS - 1);
  if (error) throw new Error("Could not read the change log.");
  return {
    offset,
    changes: (data ?? []).map((row) => {
      const item = row as unknown as LogRow & { product_templates: { template_name: string } | null };
      if (item.action === "quotation_edit") {
        const edit = item.changes as unknown as { summary?: string };
        return { change_id: item.id, when: item.created_at, kind: "quotation_edit", summary: edit?.summary ?? null, undone: Boolean(item.undone_at) };
      }
      if (item.action === "price_line_mappings") {
        return { change_id: item.id, when: item.created_at, kind: "price_line_mappings", product: item.product_templates?.template_name ?? item.template_id, links: Array.isArray(item.changes) ? item.changes.length : 0, undone: Boolean(item.undone_at) };
      }
      if (item.action === "template_price_check") {
        return { change_id: item.id, when: item.created_at, kind: "price_checked_mark", product: item.product_templates?.template_name ?? item.template_id, undone: Boolean(item.undone_at) };
      }
      if (item.action === "template_draft_apply") {
        const saved = item.changes as unknown as { columns?: string[] } | null;
        return { change_id: item.id, when: item.created_at, kind: "product_saved_from_draft", product: item.product_templates?.template_name ?? item.template_id, fields_saved: saved?.columns?.length ?? 0, undone: Boolean(item.undone_at) };
      }
      if (item.action === "template_lifecycle") {
        const rows = Array.isArray(item.changes) ? item.changes as unknown as Array<{ status?: string }> : [];
        return { change_id: item.id, when: item.created_at, kind: "product_status", product: item.product_templates?.template_name ?? (item.template_id ? item.template_id : "several products"), products: rows.length, to: [...new Set(rows.map((row) => row.status))], undone: Boolean(item.undone_at) };
      }
      if (item.action === "material_swatch_replace") {
        return { change_id: item.id, when: item.created_at, kind: "material_swatches", swatches: Array.isArray(item.changes) ? item.changes.length : 0, undone: Boolean(item.undone_at) };
      }
      if (item.action === "supplier_coverage_add") {
        const added = item.changes as unknown as { added?: string[] } | null;
        return { change_id: item.id, when: item.created_at, kind: "supplier_coverage_add", product: item.product_templates?.template_name ?? (item.template_id ? item.template_id : "several products"), products_added: added?.added?.length ?? 0, undone: Boolean(item.undone_at) };
      }
      if (item.action === "template_links") {
        const links = Array.isArray(item.changes) ? item.changes as unknown as Array<{ op?: string }> : [];
        return { change_id: item.id, when: item.created_at, kind: "product_links", product: item.product_templates?.template_name ?? (item.template_id ? item.template_id : "several products"), links_added: links.filter((link) => link.op === "add").length, links_changed: links.filter((link) => link.op === "change").length, links_switched_off: links.filter((link) => link.op === "remove").length, undone: Boolean(item.undone_at) };
      }
      if (item.action === "material_link_change") {
        const change = (item.changes as unknown as Array<{ link_id?: string; finishes_changed?: boolean }>)[0];
        return { change_id: item.id, when: item.created_at, kind: "material_link_change", product: item.product_templates?.template_name ?? item.template_id, link_id: change?.link_id ?? null, finishes_changed: Boolean(change?.finishes_changed), undone: Boolean(item.undone_at) };
      }
      if (item.action === "material_group_link") {
        const link = (item.changes as unknown as LinkChange[])[0];
        return { change_id: item.id, when: item.created_at, kind: "material_group_link", product: item.product_templates?.template_name ?? item.template_id, material_group_id: link?.group_id ?? null, finishes_linked: link?.selection_mode === "full_group" ? "whole group" : link?.items ?? 0, undone: Boolean(item.undone_at) };
      }
      return { kind: "price_change", change_id: item.id, when: item.created_at, product: item.product_templates?.template_name ?? item.template_id, new_prices: item.changes.length, undone: Boolean(item.undone_at),
        prices: item.changes.slice(0, 20).map((change) => ({ row: change.row, column: change.column, old_price: change.oldPrice, new_price: change.newPrice })) };
    }),
  };
}

export async function undoClaudeChange(client: SupabaseClient, args: { change_id: string; confirmed: boolean }) {
  if (args.confirmed !== true) throw new Error("Tell the person which product and prices go back, and call again with confirmed true only after their yes in the chat.");
  const { data, error } = await client.from("mcp_change_log").select("id,action,template_id,version_after,changes,undone_at").eq("id", args.change_id).maybeSingle<LogRow>();
  if (error || !data) throw new Error("Change not found.");
  if (data.undone_at) throw new Error("This change was already undone.");
  if (data.action === "quotation_edit") {
    const result = await client.rpc("mcp_undo_quotation_edit", { p_change_id: data.id });
    if (result.error) throw new Error(result.error.message);
    return { undone: true, change_id: data.id, note: "The quotation lines, section titles and totals are back as they were before Claude's edit." };
  }
  if (data.action === "price_line_mappings") {
    const result = await client.rpc("mcp_undo_price_line_mappings", { p_change_id: data.id });
    if (result.error) throw new Error(result.error.message);
    return { undone: true, change_id: data.id, note: "The supplier price line links are back as they were before (new links switched off, nothing deleted). Product prices did not change." };
  }
  if (data.action === "template_price_check") {
    const result = await client.rpc("mcp_undo_template_price_check", { p_change_id: data.id });
    if (result.error) throw new Error(result.error.message);
    return { undone: true, change_id: data.id, note: "The price checked mark was taken off (nothing deleted). Product prices did not change." };
  }
  if (data.action === "template_draft_apply") {
    const result = await client.rpc("mcp_undo_template_draft", { p_change_id: data.id });
    if (result.error) throw new Error(result.error.message);
    const archived = Boolean((result.data as { archived?: boolean } | null)?.archived);
    return { undone: true, change_id: data.id, note: archived ? "The product Claude created is archived (not deleted). Quotations that already use it are not changed." : "The product's old pricing, details, sub categories and row pictures are back, and its changes draft is pending again. Quotation lines already saved are not changed." };
  }
  if (data.action === "template_lifecycle") {
    const result = await client.rpc("mcp_undo_template_lifecycle", { p_change_id: data.id });
    if (result.error) throw new Error(result.error.message);
    return { undone: true, change_id: data.id, note: "The products have their old status back (nothing was deleted)." };
  }
  if (data.action === "material_swatch_replace") {
    const result = await client.rpc("mcp_undo_material_swatches", { p_change_id: data.id });
    if (result.error) throw new Error(result.error.message);
    return { undone: true, change_id: data.id, note: "The materials have their old swatch pictures back (the new files are kept in storage)." };
  }
  if (data.action === "supplier_coverage_add") {
    const result = await client.rpc("mcp_undo_supplier_coverage", { p_change_id: data.id });
    if (result.error) throw new Error(result.error.message);
    return { undone: true, change_id: data.id, note: "The products Claude added are out of that Supplier source's coverage again; the others are as they were. Prices and links did not change." };
  }
  if (data.action === "template_links") {
    const result = await client.rpc("mcp_undo_template_links", { p_change_id: data.id });
    if (result.error) throw new Error(result.error.message);
    return { undone: true, change_id: data.id, note: "The product links of this batch are back as they were (links Claude added are switched off, nothing deleted). Quotation lines already saved are not changed." };
  }
  if (data.action === "material_link_change") {
    const result = await client.rpc("mcp_undo_material_link", { p_change_id: data.id });
    if (result.error) throw new Error(result.error.message);
    return { undone: true, change_id: data.id, note: "The material link is back as it was before Claude's change: label, finishes, variants and options (nothing was deleted). Quotation lines already saved keep their finishes." };
  }
  if (data.action === "material_group_link") {
    const result = await client.rpc("mcp_undo_material_link", { p_change_id: data.id });
    if (result.error) throw new Error(result.error.message);
    return { undone: true, change_id: data.id, note: "The material group link was switched off (nothing was deleted). Quotation lines that already use its finishes keep them." };
  }
  if (!data.changes.length) throw new Error("No prices changed here; only the checked mark was set, so there is nothing to put back.");
  const { data: template } = await client.from("product_templates").select("brand_id,pricing_version").eq("id", data.template_id).maybeSingle<{ brand_id: string; pricing_version: number | string }>();
  if (!template) throw new Error("This product is unavailable.");
  if (String(template.pricing_version) !== String(data.version_after)) throw new Error("This product changed after Claude's change, so it can't be undone automatically. Open Update prices for it.");
  const { targets, templates } = await supplierBrandTargets(client, template.brand_id, [data.template_id], { includeCodeless: true });
  const own = targets.filter((target) => target.template_id === data.template_id);
  const operations = operationsFor(own, templates, data.changes.map((change) => ({ key: change.key, to: change.oldPrice, expectFrom: change.newPrice })), null, "Undo of a price change made by Claude");
  const result = await client.rpc("mcp_undo_price_change", { p_change_id: data.id, p_operations: operations });
  if (result.error) throw new Error(result.error.message);
  return { undone: true, change_id: data.id, prices_put_back: data.changes.length, note: "The product's price check mark no longer counts, because its prices changed. Check it again when ready." };
}
