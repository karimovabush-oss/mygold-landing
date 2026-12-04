import test from "node:test";
import assert from "node:assert/strict";
import {
  PRICE_ORDER,
  normalizePricePayload,
  formatBuyRange,
  formatSellPrice
} from "../rates/price-ranges.mjs";

const fixture = {
  currency: "USD",
  updatedAt: "2026-12-04T06:00:00.000Z",
  prices: [
    { purity: 999, displayLabel: "999", buyPriceMinPerGram: 115, buyPriceMaxPerGram: 119, buyPricePerGram: 115, sellPricePerGram: 142 },
    { purity: 585, displayLabel: "583/585", buyPriceMinPerGram: 67, buyPriceMaxPerGram: 70, buyPricePerGram: 67, sellPricePerGram: 83 },
    { purity: 375, displayLabel: "375", buyPriceMinPerGram: 43, buyPriceMaxPerGram: 45, buyPricePerGram: 43, sellPricePerGram: 54 },
    { purity: 816, displayLabel: "816", buyPriceMinPerGram: 94, buyPriceMaxPerGram: 97, buyPricePerGram: 94, sellPricePerGram: 116 },
    { purity: 750, displayLabel: "750", buyPriceMinPerGram: 86, buyPriceMaxPerGram: 89, buyPricePerGram: 86, sellPricePerGram: 107 }
  ]
};

test("normalizes and orders all five supported purities", () => {
  const result = normalizePricePayload(fixture);
  assert.deepEqual(result.rows.map(row => row.purity), PRICE_ORDER);
  assert.deepEqual(result.rows.map(row => row.displayLabel), ["375", "583/585", "750", "816", "999"]);
  assert.ok(result.rows.every(row => row.hasRange));
});

test("formats the minimum–maximum range using the API currency", () => {
  const result = normalizePricePayload(fixture);
  assert.equal(formatBuyRange(result.rows[1], result.currency), "67–70 USD");
});

test("keeps a non-USD API currency and does not convert it", () => {
  const payload = {
    currency: "UZS",
    prices: [{ purity: 585, displayLabel: "583/585", buyPriceMinPerGram: 800000, buyPriceMaxPerGram: 850000 }]
  };
  const result = normalizePricePayload(payload);
  assert.equal(result.currency, "UZS");
  assert.equal(formatBuyRange(result.rows[1], result.currency), "800 000–850 000 UZS");
});

test("does not fabricate a range from legacy buyPricePerGram", () => {
  const payload = {
    currency: "USD",
    prices: [{ purity: 585, displayLabel: "583/585", buyPricePerGram: 67 }]
  };
  const result = normalizePricePayload(payload);
  assert.equal(result.rows[1].hasRange, false);
  assert.equal(formatBuyRange(result.rows[1], result.currency), "Диапазон недоступен");
});

test("gracefully handles an unavailable or empty API response", () => {
  const result = normalizePricePayload(null);
  assert.equal(result.currency, null);
  assert.equal(result.rows.length, 5);
  assert.ok(result.rows.every(row => !row.hasRange));
  assert.equal(formatBuyRange(result.rows[0], result.currency), "Диапазон недоступен");
});

test("marks missing purities and invalid or reversed ranges as unavailable", () => {
  const payload = {
    currency: "USD",
    prices: [
      { purity: 375, buyPriceMinPerGram: 45, buyPriceMaxPerGram: 43 },
      { purity: 585, buyPriceMinPerGram: 67, buyPriceMaxPerGram: 70 }
    ]
  };
  const result = normalizePricePayload(payload);
  assert.equal(result.rows[0].hasRange, false);
  assert.equal(result.rows[1].hasRange, true);
  assert.equal(result.rows[2].hasRange, false);
});

test("retains existing sell-price data without changing it", () => {
  const result = normalizePricePayload(fixture);
  assert.equal(result.rows[1].sellPricePerGram, 83);
  assert.equal(formatSellPrice(result.rows[1].sellPricePerGram, result.currency), "83 USD");
});
