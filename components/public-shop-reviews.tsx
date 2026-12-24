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
  const [notice, setNotice] = useState("");
  const summary = reviewSummary(reviews);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const found = validateReviewDraft({ rating, authorName, text });
    setErrors(found);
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
        <fieldset className={styles.ratings}>
          <legend>Vaše hodnotenie</legend>
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className={styles.ratingOption}>
              <input
                type="radio"
                name="shop-review-rating"
                value={value}
                checked={rating === value}
                onChange={() => setRating(value)}
              />
              {value} ★
            </label>
          ))}
        </fieldset>
        <label className={styles.field}>
          Meno alebo prezývka
          <input
            value={authorName}
            onChange={(event) => setAuthorName(event.target.value)}
            maxLength={SHOP_REVIEW_LIMITS.authorNameMax}
            autoComplete="name"
          />
        </label>
        <label className={styles.field}>
          Vaša recenzia
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={SHOP_REVIEW_LIMITS.textMax}
            rows={4}
          />
        </label>
        {errors.length > 0 && (
          <ul className={styles.errors} role="alert">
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
