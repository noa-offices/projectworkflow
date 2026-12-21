import type { createClient } from "../supabase/server";
import { quotationOptionFolderRoot as quotationOptionDisplayRoot } from "../quotation-options";

export { quotationOptionDisplayRoot };

export function formatQuotationReferenceWithOption(quotationNo: string | null, optionLabel?: string | null) {
  return optionLabel ? [quotationNo, optionLabel].filter(Boolean).join(" · ") : quotationNo;
}

type OptionQuotation = {
  quotation_no?: string | null;
  option_no?: number | null;
  is_active?: boolean | null;
};

export function quotationBranchTokens(quotationNo: string | null | undefined) {
  return Array.from(quotationNo?.trim().matchAll(/-(R|OPT|V)(\d+)(?=-|$)/gi) ?? [])
    .map((match) => ({ type: match[1].toUpperCase() as "R" | "OPT" | "V", sequence: Number(match[2]) }))
    .filter((token) => Number.isSafeInteger(token.sequence));
}

function optionNumber(quotation: OptionQuotation, tokens = quotationBranchTokens(quotation.quotation_no)) {
  const option = tokens.findLast((token) => token.type === "OPT");
  if (option) return option.sequence;
  const stored = quotation.option_no ?? 1;
  return Number.isSafeInteger(stored) && stored > 1 ? stored : null;
}

export function quotationOptionDisplayLabel(quotation: OptionQuotation, siblings: readonly OptionQuotation[] = []) {
  const tokens = quotationBranchTokens(quotation.quotation_no);
  const lastOption = tokens.findLast((token) => token.type === "OPT");
  const number = optionNumber(quotation, tokens);
  const root = quotationOptionDisplayRoot(quotation.quotation_no)?.toUpperCase() ?? null;
  const folderHasOptions = number !== null || siblings.some((sibling) =>
    sibling.is_active !== false &&
    (quotationOptionDisplayRoot(sibling.quotation_no)?.toUpperCase() ?? null) === root &&
    optionNumber(sibling) !== null,
  );

  const labels: string[] = [];
  if (!lastOption && number !== null) {
    labels.push(`Option ${number}`);
  } else if (number === null && folderHasOptions && tokens.every((token) => token.type === "R")) {
    labels.push("Option 1");
  }
  for (const token of tokens) {
    if (token.type === "OPT") {
      if (token === lastOption) labels.push(`Option ${number}`);
    } else {
      labels.push(`${token.type === "V" ? "Variation" : "Revision"} ${token.sequence}`);
    }
  }
  return { label: labels.join(" / ") || "Original", folderHasOptions };
}

export async function loadQuotationOptionSiblings(
  supabase: Awaited<ReturnType<typeof createClient>>,
  quotation: OptionQuotation & { project_id?: string | null },
) {
  const root = quotationOptionDisplayRoot(quotation.quotation_no);
  if (!quotation.project_id && !root) return [];

  const query = supabase.from("quotations").select("quotation_no,option_no,is_active").eq("is_active", true);
  if (quotation.project_id) query.eq("project_id", quotation.project_id);
  if (root) query.ilike("quotation_no", `${root}%`);
  const { data, error } = await query;
  if (error) console.error("QUOTATION OPTION LABEL SIBLINGS READ ERROR", error.message);
  return data ?? [];
}
