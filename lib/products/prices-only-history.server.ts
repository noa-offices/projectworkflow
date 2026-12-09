import type { SupabaseClient } from "@supabase/supabase-js";
import { getManualPriceCheckReleaseAction, markManualPriceCheckedAction } from "@/components/products/manual-price-check-actions";
import { logServerActionError } from "@/lib/action-errors";
import { changedTemplatePriceCells, type PricesOnlySavedPrices } from "./prices-only-history";

const detailHistoryTable = "product_template_detail_price_history";
const writesPerBatch = 10;

type PricesOnlySave = {
  client: SupabaseClient;
  before: PricesOnlySavedPrices;
  after: PricesOnlySavedPrices & { id: string; brand_id: string; pricing_version: number | string };
  actorId: string;
  checkReleaseId: string;
};

export async function recordPricesOnlySave({ client, before, after, actorId, checkReleaseId }: PricesOnlySave) {
  const messages: string[] = [];
  let changes: ReturnType<typeof changedTemplatePriceCells>["changes"] = [];
  try {
    const comparison = changedTemplatePriceCells(before, after);
    changes = comparison.changes;
    if (comparison.missingIds) {
      logServerActionError("PRICES ONLY HISTORY IDENTITY ERROR", "A saved pricing row or group is missing an ID.", {
        recordId: after.id, table: detailHistoryTable, missingIds: comparison.missingIds,
      });
      messages.push("Prices saved, but some rows without saved IDs could not be compared for history.");
    }
  } catch (error) {
    logServerActionError("PRICES ONLY HISTORY DIFF ERROR", error, { recordId: after.id, table: detailHistoryTable });
    messages.push("Prices saved, but the changes could not be compared for history.");
  }

  let failed = 0;
  for (let start = 0; start < changes.length; start += writesPerBatch) {
    const batch = changes.slice(start, start + writesPerBatch);
    const results = await Promise.allSettled(batch.map(async (cell) => {
      const { error } = await client.from(detailHistoryTable).insert({
        ...cell,
        product_template_id: after.id,
        brand_id: after.brand_id,
        note: "Prices Only",
        changed_by: actorId,
      });
      if (error) throw error;
    }));
    for (const [index, result] of results.entries()) {
      if (result.status === "fulfilled") continue;
      failed++;
      const { source_table, source_record_id, price_field } = batch[index];
      logServerActionError("PRICES ONLY HISTORY WRITE ERROR", result.reason, {
        recordId: after.id, table: detailHistoryTable, source_table, source_record_id, price_field,
      });
    }
  }
  const recorded = changes.length - failed;
  messages.push(`${recorded} price ${recorded === 1 ? "change" : "changes"} recorded in history.`);
  if (failed) messages.push(`Prices saved, but ${failed} history ${failed === 1 ? "row" : "rows"} could not be written.`);

  if (checkReleaseId) {
    try {
      const release = await getManualPriceCheckReleaseAction(after.brand_id);
      if (!release || release.id !== checkReleaseId) {
        messages.push("Prices saved, but the requested manual release is no longer available for sign-off.");
      } else {
        await markManualPriceCheckedAction(after.id, String(after.pricing_version), release.id);
        messages.push(`Product marked checked for ${release.effectiveFrom}.`);
      }
    } catch (error) {
      logServerActionError("PRICES ONLY MANUAL CHECK ERROR", error, { recordId: after.id, table: "brand_price_release_checks" });
      messages.push("Prices saved, but the product could not be marked price-checked.");
    }
  }
  return ` ${messages.join(" ")}`;
}
