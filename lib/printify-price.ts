export function printifyPriceLabel(cents: number | null, currency: string | null): string {
  if (cents === null) return "Nezadané";
  if (!currency) return new Intl.NumberFormat("sk-SK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100) + " (mena neoverená)";
  return new Intl.NumberFormat("sk-SK", { style: "currency", currency }).format(cents / 100);
}
