import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_ROWS } from "./format";

/** Read-only access to the PDF Extractor price list JSON people uploaded in Price Updates. Small pages keep data use low. */
const RECORD_PAGE = 50;

function readFailed(what: string, error: { code?: string } | null): never {
  console.error("[mcp] read failed", { what, code: error?.code });
  throw new Error(`Could not read ${what}.`);
}

export async function listPriceListFiles(client: SupabaseClient, args: { brand_id?: string; offset?: number }) {
  const offset = args.offset ?? 0;
  let query = client.from("price_list_json_files").select("id,brand_id,title,list_date,source_filename,record_count,created_at,brands(name)", { count: "exact" }).eq("status", "ready");
  if (args.brand_id) query = query.eq("brand_id", args.brand_id);
  const { data, error, count } = await query.order("created_at", { ascending: false }).range(offset, offset + MAX_ROWS - 1);
  if (error) readFailed("price list files", error);
  return {
    total: count,
    offset,
    files: (data ?? []).map((row) => ({
      file_id: row.id,
      brand_id: row.brand_id,
      brand: (row.brands as { name?: string } | null)?.name ?? null,
      title: row.title,
      list_date: row.list_date,
      file_name: row.source_filename,
      items: row.record_count,
      uploaded_at: row.created_at,
    })),
    note: "These come from PDF Extractor. Read the items you need with search_price_list; compare with the PDF the person gives you in the chat before using a price.",
  };
}

export async function searchPriceList(client: SupabaseClient, args: { file_id: string; text?: string; code?: string; section?: string; page?: number; offset?: number }) {
  const offset = args.offset ?? 0;
  let query = client.from("price_list_json_records").select("position,code,name,section,price,currency,page,data", { count: "exact" }).eq("file_id", args.file_id);
  const like = (value: string) => `%${value.trim().toLowerCase().replace(/[\\%_]/g, "\\$&")}%`;
  if (args.code?.trim()) query = query.ilike("code", like(args.code));
  if (args.section?.trim()) query = query.ilike("section", like(args.section));
  if (args.page !== undefined) query = query.eq("page", args.page);
  for (const word of (args.text ?? "").split(/\s+/).filter(Boolean).slice(0, 6)) query = query.like("search", like(word));
  const { data, error, count } = await query.order("position", { ascending: true }).range(offset, offset + RECORD_PAGE - 1);
  if (error) readFailed("the price list", error);
  return {
    total: count,
    offset,
    next_offset: count !== null && offset + RECORD_PAGE < count ? offset + RECORD_PAGE : null,
    items: (data ?? []).map((row) => ({ code: row.code, name: row.name, section: row.section, price: row.price, currency: row.currency, page: row.page, fields: row.data })),
  };
}
