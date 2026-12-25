"use server";

import { revalidatePath } from "next/cache";
import { requireActiveUser } from "@/lib/auth";
import { canApproveBrandPrices } from "@/lib/products/brand-price-permissions";
import { normalizePriceListJsonRecord, PRICE_LIST_JSON_CHUNK, PRICE_LIST_JSON_MAX_RECORDS } from "@/lib/products/price-list-json";
import { createClient } from "@/lib/supabase/server";

// PDF Extractor price list JSON: only brand price reviewers upload or delete. The browser sends the items; every item is read
// again here before it is stored. PDFs are never sent or stored.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function reviewer() {
  const { profile } = await requireActiveUser();
  if (!canApproveBrandPrices(profile?.role, profile?.account_status)) throw Error("Brand price approver permission required.");
  return createClient();
}

export async function startPriceListJsonUploadAction(input: { brandId: string; title: string; listDate: string; filename: string }): Promise<{ fileId: string }> {
  const client = await reviewer();
  if (!UUID.test(input.brandId)) throw Error("Choose a brand.");
  const title = String(input.title ?? "").trim().slice(0, 200);
  if (!title) throw Error("Give the price list a title.");
  const listDate = /^\d{4}-\d{2}-\d{2}$/.test(input.listDate) ? input.listDate : null;
  const { data, error } = await client.from("price_list_json_files")
    .insert({ brand_id: input.brandId, title, list_date: listDate, source_filename: String(input.filename ?? "").slice(0, 255) || null })
    .select("id").single<{ id: string }>();
  if (error || !data) throw Error("The upload could not be started.");
  return { fileId: data.id };
}

export async function addPriceListJsonRecordsAction(fileId: string, startPosition: number, items: unknown[]): Promise<{ stored: number }> {
  const client = await reviewer();
  if (!UUID.test(fileId)) throw Error("Upload not found.");
  if (!Array.isArray(items) || items.length > PRICE_LIST_JSON_CHUNK || !Number.isInteger(startPosition) || startPosition < 0 || startPosition >= PRICE_LIST_JSON_MAX_RECORDS) throw Error("Send the items in smaller parts.");
  const rows = items.flatMap((item, index) => {
    const record = normalizePriceListJsonRecord(item);
    return record ? [{ file_id: fileId, position: startPosition + index, ...record }] : [];
  });
  if (!rows.length) return { stored: 0 };
  const { error } = await client.from("price_list_json_records").insert(rows);
  if (error) throw Error("Part of the price list could not be stored. Delete this upload and try again.");
  return { stored: rows.length };
}

export async function finishPriceListJsonUploadAction(fileId: string): Promise<{ recordCount: number }> {
  const client = await reviewer();
  if (!UUID.test(fileId)) throw Error("Upload not found.");
  const { count, error: countError } = await client.from("price_list_json_records").select("id", { count: "exact", head: true }).eq("file_id", fileId);
  if (countError) throw Error("The upload could not be checked.");
  const { error } = await client.from("price_list_json_files").update({ status: "ready", record_count: count ?? 0 }).eq("id", fileId);
  if (error) throw Error("The upload could not be finished.");
  revalidatePath("/products/price-updates");
  return { recordCount: count ?? 0 };
}

export async function deletePriceListJsonFileAction(fileId: string): Promise<void> {
  const client = await reviewer();
  if (!UUID.test(fileId)) throw Error("Upload not found.");
  const { error } = await client.from("price_list_json_files").delete().eq("id", fileId);
  if (error) throw Error("The price list JSON could not be deleted.");
  revalidatePath("/products/price-updates");
}
