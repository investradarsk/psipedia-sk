"use client";

import { useState } from "react";
import {
  SHOP_LAUNCH_INTERESTS,
  SHOP_LAUNCH_NOTICE_NOTE,
  evaluateLaunchNoticeDraft,
  type ShopLaunchInterest,
} from "@/lib/shop-launch-notice";
import styles from "./public-shop-launch-notice.module.css";

// Návrh formulára „Dajte mi vedieť o spustení“: nič sa neodosiela ani
// neukladá, žiadne e-maily sa nezbierajú.
export function PublicShopLaunchNotice() {
  const [email, setEmail] = useState("");
  const [interest, setInterest] = useState<ShopLaunchInterest>("všetko");
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState("");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = evaluateLaunchNoticeDraft({ email, interest, consent });
    if (!result.ok) {
      setErrors(result.errors);
      setMessage("");
      return;
    }
    setErrors([]);
    setMessage(result.message);
  }

  return (
    <section className={styles.notice}>
      <p className={styles.note}>{SHOP_LAUNCH_NOTICE_NOTE}</p>
      <form onSubmit={submit} noValidate>
        <label className={styles.field}>
          E-mail
          <input
            type="email"
            name="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-describedby={errors.length > 0 ? "launch-notice-errors" : undefined}
            placeholder="meno@priklad.sk"
          />
        </label>
        <label className={styles.field}>
          O čo máte záujem?
          <select
            name="interest"
            value={interest}
            onChange={(event) => setInterest(event.target.value as ShopLaunchInterest)}
          >
            {SHOP_LAUNCH_INTERESTS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.consent}>
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
          />
          Súhlasím so zaslaním oznámenia o spustení obchodu na uvedený e-mail.
        </label>
        {errors.length > 0 ? (
          <ul id="launch-notice-errors" className={styles.errors} role="alert">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        ) : null}
        <button type="submit" className={styles.button}>
          Dajte mi vedieť o spustení
        </button>
      </form>
      {message ? (
        <p className={styles.message} role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
}
