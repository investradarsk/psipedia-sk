"use client";

import { useState } from "react";
import {
  SHOP_REVIEW_LIMITS,
  formatReviewAverage,
  reviewStars,
  reviewSummary,
  validateReviewDraft,
  type ShopProductReview,
} from "@/lib/shop-product-reviews";
import styles from "./public-shop-reviews.module.css";

// Recenzie produktu za gate verejného obchodu. Ukazujú sa len skutočné
// schválené hodnotenia; kým žiadne nie sú, je tu prázdny stav bez
// vymyslených recenzií. Formulár je návrh — nič sa neodosiela ani neukladá.
export function PublicShopReviews({
  title,
  reviews,
}: {
  title: string;
  reviews: ShopProductReview[];
}) {
  const [rating, setRating] = useState(0);
  const [authorName, setAuthorName] = useState("");
  const [text, setText] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<{
    rating?: boolean;
    authorName?: boolean;
    text?: boolean;
  }>({});
  const [notice, setNotice] = useState("");
  const summary = reviewSummary(reviews);

  // Úprava ktoréhokoľvek poľa ruší zoznam chýb aj hlášku z predchádzajúceho
  // odoslania, aby nepatrili k už zmenenému hodnoteniu.
  function clearStaleFeedback(field: "rating" | "authorName" | "text") {
    setErrors([]);
    setNotice("");
    setFieldErrors((current) => ({ ...current, [field]: false }));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const found = validateReviewDraft({ rating, authorName, text });
    const nextFieldErrors = {
      rating: rating < 1 || rating > 5,
      authorName:
        authorName.trim().length === 0 ||
        authorName.trim().length > SHOP_REVIEW_LIMITS.authorNameMax,
      text:
        text.trim().length < SHOP_REVIEW_LIMITS.textMin ||
        text.trim().length > SHOP_REVIEW_LIMITS.textMax,
    };
    setErrors(found);
    setFieldErrors(found.length > 0 ? nextFieldErrors : {});
    if (found.length > 0) {
      const firstError = nextFieldErrors.rating
        ? "shop-review-rating-1"
        : nextFieldErrors.authorName
          ? "shop-review-author"
          : "shop-review-text";
      requestAnimationFrame(() => document.getElementById(firstError)?.focus());
    }
    setNotice(
      found.length === 0
        ? "Ďakujeme za návrh. Hodnotenie zatiaľ nie je aktívne — recenzie sa budú dať posielať po spustení predaja a len po overenom nákupe. Nič sa neodoslalo ani neuložilo."
        : "",
    );
  }

  return (
    <section className={styles.reviews} aria-label={`Hodnotenia produktu ${title}`}>
      <h2>Hodnotenia zákazníkov</h2>
      <p className={styles.summary}>{formatReviewAverage(summary)}</p>
      {reviews.length === 0 ? (
        <p role="status" className={styles.empty}>
          Tento produkt zatiaľ nemá žiadne hodnotenie. Prvé recenzie pribudnú až po spustení
          predaja, od zákazníkov s overeným nákupom.
        </p>
      ) : (
        <ul className={styles.list}>
          {reviews.map((review) => (
            <li key={review.id} className={styles.review}>
              <p className={styles.stars} aria-label={`Hodnotenie ${review.rating} z 5`}>
                {reviewStars(review.rating)}
              </p>
              <p>{review.text}</p>
              <p className={styles.meta}>
                {review.authorName} · overený nákup · {review.createdDay}
              </p>
            </li>
          ))}
        </ul>
      )}
      <form className={styles.form} onSubmit={submit} noValidate>
        <h3>Napísať hodnotenie (návrh)</h3>
        <fieldset
          className={styles.ratings}
          aria-describedby={fieldErrors.rating ? "shop-review-errors" : undefined}
        >
          <legend>Vaše hodnotenie</legend>
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className={styles.ratingOption}>
              <input
                id={`shop-review-rating-${value}`}
                type="radio"
                name="shop-review-rating"
                value={value}
                checked={rating === value}
                onChange={() => {
                  setRating(value);
                  clearStaleFeedback("rating");
                }}
                aria-invalid={fieldErrors.rating || undefined}
              />
              {value} ★
            </label>
          ))}
        </fieldset>
        <label className={styles.field}>
          Meno alebo prezývka
          <input
            id="shop-review-author"
            value={authorName}
            onChange={(event) => {
              setAuthorName(event.target.value);
              clearStaleFeedback("authorName");
            }}
            aria-invalid={fieldErrors.authorName || undefined}
            aria-describedby={fieldErrors.authorName ? "shop-review-errors" : undefined}
            maxLength={SHOP_REVIEW_LIMITS.authorNameMax}
            autoComplete="name"
            enterKeyHint="next"
          />
        </label>
        <label className={styles.field}>
          Vaša recenzia
          <textarea
            id="shop-review-text"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              clearStaleFeedback("text");
            }}
            aria-invalid={fieldErrors.text || undefined}
            aria-describedby={fieldErrors.text ? "shop-review-errors" : undefined}
            maxLength={SHOP_REVIEW_LIMITS.textMax}
            rows={4}
          />
        </label>
        {errors.length > 0 && (
          <ul id="shop-review-errors" className={styles.errors} role="alert">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        )}
        {notice && (
          <p role="status" className={styles.notice}>
            {notice}
          </p>
        )}
        <button type="submit" className={styles.submit}>
          Odoslať hodnotenie
        </button>
        <p className={styles.note}>
          Formulár je zatiaľ len návrh: nič sa neodosiela ani neukladá a hodnotenie sa nezverejní.
        </p>
      </form>
    </section>
  );
}
