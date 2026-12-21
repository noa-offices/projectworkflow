function positiveInteger(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : 1;
}

export function quotationOptionCode(optionNo: number | null | undefined) {
  let value = positiveInteger(optionNo) - 1;

  if (value < 1) {
    return null;
  }

  let result = "";

  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }

  return result;
}

export function quotationRevisionBaseNo(quotationNo: string | null | undefined) {
  return quotationNo?.trim().replace(/-R\d+$/i, "") || null;
}

export function quotationRootBaseNo(quotationNo: string | null | undefined) {
  const revisionBase = quotationRevisionBaseNo(quotationNo?.trim().replace(/-V\d+$/i, ""));

  if (!revisionBase) return null;

  return revisionBase.replace(/-(?:OPT-[A-Z]+|OPT\d+)$/i, "").trim() || null;
}

function optionTokenSequence(match: RegExpMatchArray) {
  if (match[1]) {
    const sequence = Number(match[1]);
    return Number.isSafeInteger(sequence) && sequence > 0 ? sequence : null;
  }

  const code = match[2].toUpperCase();
  let value = 0;

  for (const character of code) {
    value = value * 26 + (character.charCodeAt(0) - 64);
  }

  return value + 1;
}

function quotationOptionTokens(quotationNo: string) {
  return Array.from(quotationNo.matchAll(/-OPT(?:(\d+)|-([A-Z]+))(?=-|$)/gi));
}

export function quotationOptionNoFromQuotationNo(quotationNo: string | null | undefined) {
  const number = quotationNo?.trim();
  if (!number) return null;
  const token = quotationOptionTokens(number).at(-1);
  return token ? optionTokenSequence(token) : 1;
}

export function quotationOptionFolderRoot(quotationNo: string | null | undefined) {
  return quotationNo?.trim().replace(/(?:-(?:R\d+|OPT\d+|V\d+|OPT-[A-Z]+))+$/i, "") || null;
}

export function nextQuotationOptionSequence(
  quotations: readonly { quotation_no: string | null }[],
  parentQuotationNo: string,
) {
  const root = quotationOptionFolderRoot(parentQuotationNo)?.toUpperCase();
  let highest = 1;
  for (const quotation of quotations) {
    const number = quotation.quotation_no;
    if (!number || quotationOptionFolderRoot(number)?.toUpperCase() !== root) continue;
    for (const token of quotationOptionTokens(number)) {
      highest = Math.max(highest, optionTokenSequence(token) ?? 1);
    }
  }
  return highest + 1;
}

export function quotationOptionLabel(optionNo: number | null | undefined) {
  const code = quotationOptionCode(optionNo);
  return code ? `Option ${code}` : "Base";
}

export function formatQuotationDisplayNo({
  quotationNo,
}: {
  optionNo?: number | null | undefined;
  quotationNo: string | null | undefined;
  showOptionNumber?: boolean;
}) {
  return quotationNo?.trim() || null;
}

export function buildQuotationDocumentNumber({
  projectNumber,
  optionNo,
  revisionNo,
}: {
  projectNumber: string | null | undefined;
  optionNo?: number | null | undefined;
  revisionNo?: number | null | undefined;
}) {
  const base = projectNumber?.trim();

  if (!base) {
    return null;
  }

  const normalizedOptionNo = positiveInteger(optionNo ?? 1);
  const normalizedRevisionNo =
    typeof revisionNo === "number" && Number.isFinite(revisionNo) && revisionNo > 0
      ? Math.trunc(revisionNo)
      : 0;
  const optionSuffix = normalizedOptionNo > 1 ? `-OPT${normalizedOptionNo}` : "";
  const revisionSuffix = normalizedRevisionNo > 0
    ? `-R${normalizedRevisionNo}`
    : "";

  return `${base}${optionSuffix}${revisionSuffix}`;
}
