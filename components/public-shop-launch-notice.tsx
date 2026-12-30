"use client";

import { useState } from "react";
import {
  SHOP_LAUNCH_INTERESTS,
  SHOP_LAUNCH_NOTICE_NOTE,
  evaluateLaunchNoticeDraft,
  isValidLaunchNoticeEmail,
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
  const [fieldErrors, setFieldErrors] = useState<{ email?: boolean; consent?: boolean }>({});
  const [message, setMessage] = useState("");

  // Úprava ktoréhokoľvek poľa ruší zoznam chýb aj hlášku z predchádzajúceho
  // odoslania, aby nepatrili k už zmenenému návrhu.
  function clearStaleFeedback(field?: "email" | "consent") {
    setErrors([]);
    setMessage("");
    if (field) {
      setFieldErrors((current) => ({ ...current, [field]: false }));
    }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = evaluateLaunchNoticeDraft({ email, interest, consent });
    if (!result.ok) {
      const nextFieldErrors = {
        email: !isValidLaunchNoticeEmail(email),
        consent: !consent,
      };
      setErrors(result.errors);
      setFieldErrors(nextFieldErrors);
      setMessage("");
      const firstError = nextFieldErrors.email ? "launch-notice-email" : "launch-notice-consent";
      requestAnimationFrame(() => document.getElementById(firstError)?.focus());
      return;
    }
    setErrors([]);
    setFieldErrors({});
    setMessage(result.message);
  }

  return (
    <section className={styles.notice}>
      <p className={styles.note}>{SHOP_LAUNCH_NOTICE_NOTE}</p>
      <form onSubmit={submit} noValidate>
        <label className={styles.field}>
          E-mail
          <input
            id="launch-notice-email"
            type="email"
            inputMode="email"
            name="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              clearStaleFeedback("email");
            }}
            aria-invalid={fieldErrors.email || undefined}
            aria-describedby={fieldErrors.email ? "launch-notice-errors" : undefined}
            placeholder="meno@priklad.sk"
          />
        </label>
        <label className={styles.field}>
          O čo máte záujem?
          <select
            name="interest"
            value={interest}
            onChange={(event) => {
              setInterest(event.target.value as ShopLaunchInterest);
              clearStaleFeedback();
            }}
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
            id="launch-notice-consent"
            type="checkbox"
            checked={consent}
            onChange={(event) => {
              setConsent(event.target.checked);
              clearStaleFeedback("consent");
            }}
            aria-invalid={fieldErrors.consent || undefined}
            aria-describedby={fieldErrors.consent ? "launch-notice-errors" : undefined}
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
