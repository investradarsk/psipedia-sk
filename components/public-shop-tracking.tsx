"use client";

import { useState } from "react";
import Link from "next/link";
import {
  SHOP_ORDER_STATUSES,
  lookupOrderTracking,
  validateOrderNumber,
} from "@/lib/shop-order-tracking";
import styles from "./public-shop-tracking.module.css";

// Sledovanie zásielky za gate verejného obchodu — návrh. Formulár nič
// neodosiela ani neukladá; žiadne skutočné objednávky zatiaľ neexistujú.
export function PublicShopTracking() {
  const [orderNumber, setOrderNumber] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState("");

  function changeOrderNumber(value: string) {
    setOrderNumber(value);
    // Chyba aj hláška patria k predchádzajúcemu číslu; po úprave by
    // o novom vstupe tvrdili niečo, čo už neplatí.
    setErrors([]);
    setNotice("");
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const found = validateOrderNumber(orderNumber);
    setErrors(found);
    setNotice(found.length === 0 ? lookupOrderTracking(orderNumber).message : "");
  }

  return (
    <section className={styles.tracking}>
      <p role="status" className={styles.note}>
        Obchod Psipedia.sk pripravujeme a predaj zatiaľ nie je spustený. Sledovanie zásielok zapneme
        spolu s predajom; formulár nižšie je návrh a nič neodosiela.
      </p>
      <form onSubmit={submit} noValidate>
        <label htmlFor="tracking-order-number">Číslo objednávky</label>
        <div className={styles.row}>
          <input
            id="tracking-order-number"
            name="orderNumber"
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            placeholder="PSI-2027-000123"
            value={orderNumber}
            onChange={(event) => changeOrderNumber(event.target.value)}
            aria-describedby={errors.length > 0 ? "tracking-error" : undefined}
            aria-invalid={errors.length > 0 || undefined}
          />
          <button type="submit">Zistiť stav zásielky</button>
        </div>
        {errors.length > 0 ? (
          <p id="tracking-error" role="alert" className={styles.error}>
            {errors[0]}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className={styles.notice}>
            {notice}
          </p>
        ) : null}
      </form>

      <h2>Ako prebieha výroba a doručenie</h2>
      <p>
        Produkty sa vyrábajú až po objednávke u partnerov Printify a Printful, preto objednávka
        prechádza týmito stavmi:
      </p>
      <ol className={styles.statuses}>
        {SHOP_ORDER_STATUSES.map((item) => (
          <li key={item.status}>
            <strong>{item.label}</strong>
            <span>{item.explanation}</span>
          </li>
        ))}
      </ol>
      <p>
        Ak príde vadný alebo nesprávne vyrobený tovar, pomôže stránka{" "}
        <Link href="/obchod/vratenie-tovaru">Vrátenie tovaru a reklamácie</Link>. Presný reklamačný
        postup a kontakty zverejníme pri spustení predaja.
      </p>
    </section>
  );
}
