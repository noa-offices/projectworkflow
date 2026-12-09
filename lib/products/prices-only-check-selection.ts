export function pricesOnlyCheckDefaultReason(unmatched: number, missing: number, unselectedRed: number) {
  const reasons = [
    unmatched > 0 ? "unmatched items or columns" : null,
    missing > 0 ? "saved items missing from the imported source" : null,
    unselectedRed > 0 ? "flagged price changes still unselected" : null,
  ].filter(Boolean);
  return reasons.length ? `Off by default because there are ${reasons.join(", ")}.` : null;
}
