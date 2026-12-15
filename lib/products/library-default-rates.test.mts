import assert from "node:assert/strict";
import test from "node:test";
import { resolveLibraryExchangeRates } from "./library-default-rates.js";

const usdTotal = new Map([["USD", 20]]);

test("a currency without a default has no effective rate", () => {
  const result = resolveLibraryExchangeRates(usdTotal, { EUR: "4.10" }, {});
  assert.deepEqual(result.rates, {});
  assert.equal(result.defaultedCurrencies.size, 0);
});

test("a valid default fills an undefined rate with case-insensitive matching", () => {
  const result = resolveLibraryExchangeRates(
    new Map([["usd", 20], ["EUR", 0], ["AED", 10]]),
    { " UsD ": "3.672525", EUR: "4.10", AED: "1" },
    { USD: undefined },
  );
  assert.deepEqual(result.rates, { USD: "3.672525" });
  assert.deepEqual([...result.defaultedCurrencies], ["USD"]);
});

test("a typed value wins even when it matches the default", () => {
  const result = resolveLibraryExchangeRates(usdTotal, { USD: "3.67" }, { USD: "3.67" });
  assert.deepEqual(result.rates, { USD: "3.67" });
  assert.equal(result.defaultedCurrencies.size, 0);
});

test("a restored rate wins while a newly used currency can receive a default", () => {
  const result = resolveLibraryExchangeRates(
    new Map([["USD", 20], ["EUR", 10]]),
    { USD: "3.67", EUR: "4.10" },
    { usd: "3.80" },
  );
  assert.deepEqual(result.rates, { USD: "3.80", EUR: "4.10" });
  assert.deepEqual([...result.defaultedCurrencies], ["EUR"]);
});

test("clearing the input keeps the explicit empty string", () => {
  const result = resolveLibraryExchangeRates(usdTotal, { USD: "3.67" }, { USD: "" });
  assert.deepEqual(result.rates, { USD: "" });
  assert.equal(result.defaultedCurrencies.size, 0);
});

test("invalid, non-finite, zero and negative defaults are ignored", () => {
  for (const rate of ["", "invalid", "NaN", "Infinity", "0", "-3.67"]) {
    const result = resolveLibraryExchangeRates(usdTotal, { USD: rate }, {});
    assert.deepEqual(result.rates, {}, rate);
    assert.equal(result.defaultedCurrencies.size, 0, rate);
  }
});
