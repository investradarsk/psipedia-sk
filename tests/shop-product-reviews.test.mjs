import test from "node:test";
import assert from "node:assert/strict";
import {
  SHOP_PRODUCT_REVIEWS,
  canModerateTo,
  formatReviewAverage,
  moderationQueue,
  publicReviewsForProduct,
  reviewStars,
  reviewSummary,
  validateReviewDraft,
} from "../lib/shop-product-reviews.ts";

const review = (overrides = {}) => ({
  id: "r1",
  productSlug: "tricko-jazvecik",
  rating: 5,
  authorName: "Jana",
  text: "Tričko sedí výborne a potlač drží.",
  verifiedPurchase: true,
  status: "schválená",
  createdDay: "2026-12-24",
  ...overrides,
});

test("no invented reviews exist before sales launch", () => {
  assert.deepEqual(SHOP_PRODUCT_REVIEWS, []);
  assert.deepEqual(publicReviewsForProduct(SHOP_PRODUCT_REVIEWS, "tricko-jazvecik"), []);
  assert.equal(formatReviewAverage(reviewSummary([])), "Zatiaľ bez hodnotenia");
});

test("public list shows only approved verified reviews of the product, newest first", () => {
  const reviews = [
    review({ id: "old", createdDay: "2026-12-20" }),
    review({ id: "new", createdDay: "2026-12-24" }),
    review({ id: "pending", status: "čaká na schválenie" }),
    review({ id: "rejected", status: "zamietnutá" }),
    review({ id: "unverified", verifiedPurchase: false }),
    review({ id: "other", productSlug: "hrncek" }),
    review({ id: "bad-rating", rating: 9 }),
  ];
  assert.deepEqual(
    publicReviewsForProduct(reviews, "tricko-jazvecik").map((item) => item.id),
    ["new", "old"],
  );
});

test("summary averages only valid ratings and formats Slovak count", () => {
  const summary = reviewSummary([
    review({ rating: 5 }),
    review({ rating: 4 }),
    review({ rating: 0 }),
  ]);
  assert.deepEqual(summary, { count: 2, average: 4.5 });
  assert.equal(formatReviewAverage(summary), "4,5 z 5 (2 hodnotenia)");
  assert.equal(formatReviewAverage({ count: 1, average: 5 }), "5,0 z 5 (1 hodnotenie)");
  assert.equal(reviewStars(4), "★★★★☆");
  assert.equal(reviewStars(0), "");
});

test("draft validation catches missing rating, name and short text", () => {
  assert.deepEqual(
    validateReviewDraft({ rating: 5, authorName: "Jana", text: "Veľmi pekný produkt." }),
    [],
  );
  const errors = validateReviewDraft({ rating: 0, authorName: " ", text: "ok" });
  assert.equal(errors.length, 3);
  assert.ok(
    validateReviewDraft({ rating: 6, authorName: "Jana", text: "x".repeat(20) }).length > 0,
  );
});

test("moderation queue counts and approval requires verified purchase", () => {
  const reviews = [
    review({ status: "čaká na schválenie" }),
    review({ status: "schválená" }),
    review({ status: "zamietnutá" }),
  ];
  assert.deepEqual(moderationQueue(reviews), {
    "čaká na schválenie": 1,
    schválená: 1,
    zamietnutá: 1,
  });
  assert.equal(canModerateTo(review({ status: "čaká na schválenie" }), "schválená"), true);
  assert.equal(
    canModerateTo(review({ status: "čaká na schválenie", verifiedPurchase: false }), "schválená"),
    false,
  );
  assert.equal(canModerateTo(review({ status: "schválená" }), "zamietnutá"), false);
});
