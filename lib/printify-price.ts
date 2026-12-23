export function printifyPriceLabel(cents: number | null, currency: string | null): string {
  if (cents === null) return "Nezadané";
  if (!currency) return new Intl.NumberFormat("sk-SK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100) + " (mena neoverená)";
  return new Intl.NumberFormat("sk-SK", { style: "currency", currency }).format(cents / 100);
}

export type UsdEurReferenceRate = { date: string; usdPerEur: number };

/** Retain the source amount; estimates exist only for confirmed USD data. */
export function printifyPriceWithEstimate(cents: number | null, currency: string | null, reference: UsdEurReferenceRate | null): string {
  const original = printifyPriceLabel(cents, currency);
  if (cents === null || currency !== "USD" || !reference || !Number.isSafeInteger(cents) || cents < 0 || !Number.isFinite(reference.usdPerEur) || reference.usdPerEur <= 0.1 || reference.usdPerEur >= 10) return original;
  const estimate = new Intl.NumberFormat("sk-SK", { style: "currency", currency: "EUR" }).format(cents / 100 / reference.usdPerEur);
  return original + " (≈ " + estimate + ")";
}
