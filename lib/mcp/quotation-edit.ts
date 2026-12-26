import { lockedQuotationStatuses, quotationLockReason } from "../quotations/quotation-lock";

/** Why Claude may not edit this quotation, or null. Every status before client confirmation stays editable. */
export function quotationEditBlockedReason(quotation: { status?: string | null; layout_settings?: unknown }) {
  const locked = quotationLockReason(quotation);
  if (locked) return locked;
  if (quotation.status && lockedQuotationStatuses.has(quotation.status)) {
    return `This quotation is ${quotation.status.replace(/_/g, " ")}. Make a revision to change it.`;
  }
  return null;
}
