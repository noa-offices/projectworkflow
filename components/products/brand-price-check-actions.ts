"use server";

import { revalidatePath } from "next/cache";
import { requireActiveUser } from "@/lib/auth";
import { canApproveBrandPrices } from "@/lib/products/brand-price-permissions";
import { brandCheckApplyPlan, parseBrandPriceCheckPayload } from "@/lib/products/brand-price-check-draft";
import { manualLineFromTarget, MAX_PRICES_PER_SAVE } from "@/lib/products/manual-price-lines";
import { supplierBrandTargets } from "@/lib/products/supplier-price-repository";
import { createClient } from "@/lib/supabase/server";
import { saveManualPriceLinesAction } from "@/components/products/manual-price-lines-actions";
import { markManualPriceCheckedAction } from "@/components/products/manual-price-check-actions";

// The one button on a brand price check Claude prepared. The browser sends only the draft and product ids; every price comes from
// the stored draft and is checked again against the live product before the normal price writer and "Mark prices as checked" run.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function pendingDraft(draftId: string) {
  if (!UUID.test(draftId)) throw Error("Price check not found.");
  const { profile } = await requireActiveUser();
  if (!canApproveBrandPrices(profile?.role, profile?.account_status)) throw Error("Brand price approver permission required.");
  const client = await createClient();
  const { data, error } = await client.from("mcp_drafts").select("id,kind,status,payload").eq("id", draftId).maybeSingle<{ id: string; kind: string; status: string; payload: unknown }>();
  if (error || !data || data.kind !== "brand_price_check") throw Error("Price check not found.");
  if (data.status !== "pending") throw Error("This price check was already finished or discarded.");
  const payload = parseBrandPriceCheckPayload(data.payload);
  if (!payload) throw Error("This price check can't be read.");
  return { client, payload };
}

export type BrandCheckProductOutcome = { ok: boolean; message: string; savedCount: number };

export async function applyBrandPriceCheckProductAction(draftId: string, templateId: string): Promise<BrandCheckProductOutcome> {
  const { client, payload } = await pendingDraft(String(draftId));
  const product = payload.products.find((item) => item.templateId === templateId);
  if (!product) return { ok: false, message: "Not part of this price check.", savedCount: 0 };
  try {
    const { targets, templates } = await supplierBrandTargets(client, payload.brandId, [templateId], { includeCodeless: true });
    const template = templates.find((item) => item.id === templateId);
    if (!template) return { ok: false, message: "This product is unavailable.", savedCount: 0 };
    const lines = targets.filter((target) => target.template_id === templateId).map(manualLineFromTarget);
    const plan = brandCheckApplyPlan(product, lines);
    if (plan.action === "stop") return { ok: false, message: plan.reason, savedCount: 0 };
    let version = String(template.pricing_version);
    let savedCount = 0;
    if (plan.action === "save_and_mark") {
      for (let start = 0; start < plan.changes.length; start += MAX_PRICES_PER_SAVE) {
        const saved = await saveManualPriceLinesAction(templateId, version, plan.changes.slice(start, start + MAX_PRICES_PER_SAVE));
        version = saved.pricingVersion; savedCount += saved.savedCount;
      }
    }
    await markManualPriceCheckedAction(templateId, version, payload.releaseId);
    return { ok: true, message: savedCount ? `${savedCount} new price${savedCount === 1 ? "" : "s"} saved and checked.` : "Checked.", savedCount };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Could not finish this product.", savedCount: 0 };
  }
}

/** Marks the price check finished once every product it could finish is done. */
export async function finishBrandPriceCheckAction(draftId: string): Promise<void> {
  const { client } = await pendingDraft(String(draftId));
  const { error } = await client.from("mcp_drafts").update({ status: "applied" }).eq("id", draftId).eq("status", "pending");
  if (error) throw Error("The prices are done, but the price check could not be closed. Reload the page.");
  revalidatePath("/products/price-updates/supplier-sources");
}
