"use server";

import { requireActiveUser } from "@/lib/auth";
import { canApproveBrandPrices } from "@/lib/products/brand-price-permissions";
import { loadTemplatePriceLines, type PriceLinesResult } from "@/lib/products/supplier-template-price-lines";
import { createClient } from "@/lib/supabase/server";

export type { PriceLinesFamilies, PriceLinesResult } from "@/lib/products/supplier-template-price-lines";

/** Read-only: no batch, decision, binding or price is written (saving or removing a mapping uses the existing Price Updates actions). The role is checked again here. */
export async function supplierTemplatePriceLines(templateId: string): Promise<PriceLinesResult> {
  const { profile } = await requireActiveUser();
  if (!canApproveBrandPrices(profile?.role, profile?.account_status)) throw Error("Brand price approver permission required.");
  return loadTemplatePriceLines(await createClient(), templateId);
}
