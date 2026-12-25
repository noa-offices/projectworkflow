"use server";

import { revalidatePath } from "next/cache";
import { requireSettingsManager } from "@/lib/auth";
import { checkQuotationGuideText } from "@/lib/quotations/quotation-guide";
import { createClient } from "@/lib/supabase/server";

/** Stores a new version of the quotation guide. Old versions stay as history; nothing is replaced or deleted. */
export async function uploadQuotationGuideAction(input: { text: string; filename: string; note: string }): Promise<{ version: number }> {
  await requireSettingsManager();
  const checked = checkQuotationGuideText(input?.text);
  if (!checked.ok) throw Error(checked.message);
  const client = await createClient();
  const { data: latest, error: readError } = await client.from("quotation_guides").select("version").order("version", { ascending: false }).limit(1).maybeSingle<{ version: number }>();
  if (readError) throw Error("The guide could not be read. Try again.");
  const version = (latest?.version ?? 0) + 1;
  const { error } = await client.from("quotation_guides").insert({
    version,
    body: checked.body,
    source_filename: String(input.filename ?? "").slice(0, 255) || null,
    note: String(input.note ?? "").trim().slice(0, 300) || null,
  });
  if (error) throw Error(error.code === "23505" ? "Someone uploaded a version at the same time. Reload and try again." : "The guide could not be saved.");
  revalidatePath("/settings/quotation-guide");
  return { version };
}
