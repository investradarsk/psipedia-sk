// Recenzie produktov e-shopu Psipedia — len príprava za gate verejného obchodu.
// Zobrazujú sa výhradne skutočné, schválené hodnotenia od overených nákupov.
// Kým predaj nebeží, žiadne recenzie neexistujú a zoznam je zámerne prázdny —
// nevymýšľajú sa hodnotenia, mená ani texty. Formulár je návrh, nič sa
// neodosiela ani neukladá; moderovanie v admine je tiež len návrh postupu.

export type ShopReviewStatus = "čaká na schválenie" | "schválená" | "zamietnutá";

export type ShopProductReview = {
  id: string;
  productSlug: string;
  rating: number; // 1–5
  authorName: string;
  text: string;
  verifiedPurchase: boolean;
  status: ShopReviewStatus;
  createdDay: string; // YYYY-MM-DD
};

// Skutočné recenzie zatiaľ neexistujú (predaj nie je spustený).
export const SHOP_PRODUCT_REVIEWS: ShopProductReview[] = [];

export const SHOP_REVIEW_RULES = [
  "Hodnotiť môže len zákazník s overeným nákupom daného produktu.",
  "Recenzia sa zverejní až po schválení v admine (moderovanie).",
  "Zobrazuje sa len meno alebo prezývka, nikdy e-mail ani adresa.",
  "Žiadne vymyslené, platené ani prevzaté hodnotenia od dodávateľov.",
  "Priemer sa ukazuje len zo schválených recenzií a vždy s ich počtom.",
] as const;

export function isValidRating(rating: number): boolean {
  return Number.isInteger(rating) && rating >= 1 && rating <= 5;
}

// Verejne sa ukážu len schválené recenzie daného produktu, najnovšie prvé.
export function publicReviewsForProduct(
  reviews: ShopProductReview[],
  productSlug: string,
): ShopProductReview[] {
  return reviews
    .filter(
      (review) =>
        review.productSlug === productSlug &&
        review.status === "schválená" &&
        review.verifiedPurchase &&
        isValidRating(review.rating),
    )
    .sort((a, b) => b.createdDay.localeCompare(a.createdDay));
}

export type ShopReviewSummary = {
  count: number;
  average: number | null; // null = zatiaľ žiadne hodnotenie
};

export function reviewSummary(reviews: ShopProductReview[]): ShopReviewSummary {
  const valid = reviews.filter((review) => isValidRating(review.rating));
  if (valid.length === 0) return { count: 0, average: null };
  const total = valid.reduce((sum, review) => sum + review.rating, 0);
  return { count: valid.length, average: Math.round((total / valid.length) * 10) / 10 };
}

export function formatReviewAverage(summary: ShopReviewSummary): string {
  if (summary.average === null) return "Zatiaľ bez hodnotenia";
  const average = summary.average.toFixed(1).replace(".", ",");
  const word = summary.count === 1 ? "hodnotenie" : summary.count < 5 ? "hodnotenia" : "hodnotení";
  return `${average} z 5 (${summary.count} ${word})`;
}

export function reviewStars(rating: number): string {
  if (!isValidRating(rating)) return "";
  return "★".repeat(rating) + "☆".repeat(5 - rating);
}

export type ShopReviewDraft = {
  rating: number;
  authorName: string;
  text: string;
};

export const SHOP_REVIEW_LIMITS = { authorNameMax: 60, textMin: 10, textMax: 1000 } as const;

// Validácia návrhu formulára; vracia slovenské chyby, prázdne pole = v poriadku.
export function validateReviewDraft(draft: ShopReviewDraft): string[] {
  const errors: string[] = [];
  if (!isValidRating(draft.rating)) errors.push("Vyberte hodnotenie od 1 do 5 hviezdičiek.");
  const name = draft.authorName.trim();
  if (name.length === 0) errors.push("Vyplňte meno alebo prezývku.");
  if (name.length > SHOP_REVIEW_LIMITS.authorNameMax) {
    errors.push(`Meno môže mať najviac ${SHOP_REVIEW_LIMITS.authorNameMax} znakov.`);
  }
  const text = draft.text.trim();
  if (text.length < SHOP_REVIEW_LIMITS.textMin) {
    errors.push(`Recenzia musí mať aspoň ${SHOP_REVIEW_LIMITS.textMin} znakov.`);
  }
  if (text.length > SHOP_REVIEW_LIMITS.textMax) {
    errors.push(`Recenzia môže mať najviac ${SHOP_REVIEW_LIMITS.textMax} znakov.`);
  }
  return errors;
}

export type ShopModerationQueue = Record<ShopReviewStatus, number>;

export function moderationQueue(reviews: ShopProductReview[]): ShopModerationQueue {
  const queue: ShopModerationQueue = {
    "čaká na schválenie": 0,
    schválená: 0,
    zamietnutá: 0,
  };
  for (const review of reviews) queue[review.status] += 1;
  return queue;
}

// Povolené prechody moderovania; schváliť sa dá len recenzia čakajúca na
// schválenie a len z overeného nákupu.
export function canModerateTo(review: ShopProductReview, next: ShopReviewStatus): boolean {
  if (review.status === next) return false;
  if (next === "schválená") {
    return review.status === "čaká na schválenie" && review.verifiedPurchase;
  }
  if (next === "zamietnutá") return review.status === "čaká na schválenie";
  return false;
}
