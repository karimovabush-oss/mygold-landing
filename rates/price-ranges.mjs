export const PRICE_ORDER = Object.freeze([375, 585, 750, 816, 999]);

function numeric(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(String(value).replace(/[\s\u00a0]/g, "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Normalize the additive public API range contract without inventing values.
 * Legacy buyPricePerGram is deliberately not used as a substitute for a range.
 */
export function normalizePricePayload(payload) {
  const currency = typeof payload?.currency === "string"
    ? payload.currency.trim().toUpperCase()
    : "";
  const validCurrency = /^[A-Z]{3}$/.test(currency) ? currency : null;
  const sourceRows = Array.isArray(payload?.prices) ? payload.prices : [];
  const byPurity = new Map();

  for (const item of sourceRows) {
    const purity = Number(item?.purity);
    if (PRICE_ORDER.includes(purity) && !byPurity.has(purity)) {
      byPurity.set(purity, item);
    }
  }

  const rows = PRICE_ORDER.map((purity) => {
    const item = byPurity.get(purity);
    const min = numeric(item?.buyPriceMinPerGram);
    const max = numeric(item?.buyPriceMaxPerGram);
    const hasRange = Boolean(
      validCurrency &&
      min !== null &&
      max !== null &&
      min >= 0 &&
      max >= min
    );

    return {
      purity,
      displayLabel: String(item?.displayLabel || (purity === 585 ? "583/585" : purity)),
      min,
      max,
      hasRange,
      sellPricePerGram: numeric(item?.sellPricePerGram)
    };
  });

  return {
    currency: validCurrency,
    updatedAt: typeof payload?.updatedAt === "string" ? payload.updatedAt : null,
    rows
  };
}

export function formatBuyRange(row, currency, locale = "ru-RU") {
  if (!row?.hasRange || !currency) return "Диапазон недоступен";
  const formatter = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2
  });
  return `${formatter.format(row.min)}–${formatter.format(row.max)} ${currency}`;
}

export function formatSellPrice(value, currency, locale = "ru-RU") {
  const amount = numeric(value);
  if (amount === null || !currency) return null;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(amount)} ${currency}`;
}
