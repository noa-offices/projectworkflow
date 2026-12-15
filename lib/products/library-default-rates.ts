import { normalizeCurrency } from "../currencies";

export function resolveLibraryExchangeRates(
  sourceTotals: ReadonlyMap<string, number>,
  defaults: Readonly<Record<string, string>>,
  explicitRates: Readonly<Record<string, string | undefined>>,
) {
  const rates = Object.fromEntries(
    Object.entries(explicitRates).flatMap(([currency, rate]) => {
      if (rate === undefined) return [];
      const code = normalizeCurrency(currency);
      const key = code === "AED" ? currency : code;
      return [[key, explicitRates[key] ?? rate] as const];
    }),
  );

  const normalizedDefaults = new Map(
    Object.entries(defaults).map(([currency, rate]) => [normalizeCurrency(currency), rate]),
  );
  const defaultedCurrencies = new Set<string>();
  for (const [currency, amount] of sourceTotals) {
    const code = normalizeCurrency(currency);
    if (code === "AED" || !(amount > 0) || rates[code] !== undefined) continue;
    const rate = normalizedDefaults.get(code);
    const numericRate = Number(rate);
    if (rate === undefined || !Number.isFinite(numericRate) || numericRate <= 0) continue;
    rates[code] = rate;
    defaultedCurrencies.add(code);
  }

  return { rates, defaultedCurrencies };
}
