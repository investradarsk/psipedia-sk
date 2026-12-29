"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePublicFavorites } from "@/components/public-shop-favorites";
import {
  emptyPublicAddressDraft,
  favoritePublicProducts,
  parseStoredPublicAddressDraft,
  prunePublicFavorites,
  publicAccountNotice,
  publicAccountSections,
  validatePublicAddressDraft,
  type PublicAddressDraft,
} from "@/lib/shop-public-account";
import type { PublicShopProduct } from "@/lib/shop-public-catalog";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import styles from "./public-shop-account.module.css";

const ADDRESS_STORAGE_KEY = "psipedia-public-address-draft-v1";

/**
 * Customer account preparation behind the public shop gate. Login and
 * registration are proposals only: submitting shows the not-active notice
 * and sends nothing. Favorites come from the catalogue hearts and the
 * address draft stays in this browser.
 */
export function PublicShopAccount({ products }: { products: PublicShopProduct[] }) {
  const { favorites, ready, toggle, replace } = usePublicFavorites();
  const favoriteProducts = favoritePublicProducts(favorites, products);
  // Stored favorites can outlive the catalogue; prune stale slugs so the
  // favorites count elsewhere matches what actually renders here.
  useEffect(() => {
    if (products.length === 0) return;
    const pruned = prunePublicFavorites(favorites, products);
    if (pruned.length !== favorites.length) replace(pruned);
  }, [favorites, products, replace]);
  const [notice, setNotice] = useState<string | null>(null);
  const [favoritesNotice, setFavoritesNotice] = useState("");
  const favoritesHeading = useRef<HTMLHeadingElement>(null);
  const storedAddress = useSyncExternalStore(
    () => () => {},
    () => {
      try {
        return window.localStorage.getItem(ADDRESS_STORAGE_KEY);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const [editedAddress, setEditedAddress] = useState<PublicAddressDraft | null>(null);
  const address = editedAddress ?? parseStoredPublicAddressDraft(storedAddress);
  const setAddress = (update: (current: PublicAddressDraft) => PublicAddressDraft) =>
    setEditedAddress(update(address));
  const [addressErrors, setAddressErrors] = useState<
    Partial<Record<keyof PublicAddressDraft, string>>
  >({});
  const [addressSaved, setAddressSaved] = useState(false);

  const showNotActive = (event: React.FormEvent) => {
    event.preventDefault();
    setNotice(publicAccountNotice);
  };

  const saveAddressDraft = (event: React.FormEvent) => {
    event.preventDefault();
    const errors = validatePublicAddressDraft(address);
    setAddressErrors(errors);
    setAddressSaved(false);
    const firstError = (Object.keys(errors) as (keyof PublicAddressDraft)[])[0];
    if (firstError) {
      requestAnimationFrame(() => document.getElementById(`konto-adresa-${firstError}`)?.focus());
      return;
    }
    try {
      window.localStorage.setItem(ADDRESS_STORAGE_KEY, JSON.stringify(address));
    } catch {
      // Storage may be unavailable; the draft then lives only in this tab.
    }
    setAddressSaved(true);
  };

  const deleteAddressDraft = () => {
    try {
      window.localStorage.removeItem(ADDRESS_STORAGE_KEY);
    } catch {
      // Storage may be unavailable; clearing the form still applies.
    }
    setEditedAddress({ ...emptyPublicAddressDraft });
    setAddressErrors({});
    setAddressSaved(false);
  };

  const addressField = (key: keyof PublicAddressDraft, label: string, autoComplete: string) => (
    <label className={styles.field}>
      {label}
      <input
        id={`konto-adresa-${key}`}
        value={address[key]}
        autoComplete={autoComplete}
        aria-invalid={Boolean(addressErrors[key])}
        aria-describedby={addressErrors[key] ? `konto-adresa-${key}-chyba` : undefined}
        onChange={(event) => setAddress((current) => ({ ...current, [key]: event.target.value }))}
      />
      {addressErrors[key] && (
        <span className={styles.error} id={`konto-adresa-${key}-chyba`} role="alert">
          {addressErrors[key]}
        </span>
      )}
    </label>
  );

  return (
    <div className={styles.account}>
      <p className={styles.notice} role="note">
        {publicAccountNotice}
      </p>
      <nav aria-label="Sekcie konta">
        <ul className={styles.sections}>
          {publicAccountSections.map((section) => (
            <li key={section.id}>
              <a href={`#konto-${section.id}`}>{section.label}</a>
            </li>
          ))}
        </ul>
      </nav>

      <section id="konto-prihlasenie" aria-labelledby="konto-prihlasenie-nadpis">
        <h2 id="konto-prihlasenie-nadpis">Prihlásenie a registrácia</h2>
        <div className={styles.forms}>
          <form onSubmit={showNotActive}>
            <h3>Prihlásenie</h3>
            <label className={styles.field}>
              E-mail
              <input type="email" autoComplete="email" />
            </label>
            <label className={styles.field}>
              Heslo
              <input type="password" autoComplete="current-password" />
            </label>
            <button type="submit">Prihlásiť sa</button>
          </form>
          <form onSubmit={showNotActive}>
            <h3>Registrácia</h3>
            <label className={styles.field}>
              Meno a priezvisko
              <input autoComplete="name" />
            </label>
            <label className={styles.field}>
              E-mail
              <input type="email" autoComplete="email" />
            </label>
            <label className={styles.field}>
              Heslo
              <input type="password" autoComplete="new-password" />
            </label>
            <button type="submit">Vytvoriť konto</button>
          </form>
        </div>
        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}
      </section>

      <section id="konto-objednavky" aria-labelledby="konto-objednavky-nadpis">
        <h2 id="konto-objednavky-nadpis">Moje objednávky</h2>
        <p className={styles.empty} role="status">
          Zatiaľ tu nie sú žiadne objednávky. História objednávok sa zobrazí po spustení predaja a
          vytvorení konta.
        </p>
      </section>

      <section id="konto-oblubene" aria-labelledby="konto-oblubene-nadpis">
        <h2 id="konto-oblubene-nadpis" ref={favoritesHeading} tabIndex={-1}>
          Obľúbené produkty
        </h2>
        {favoritesNotice && (
          <p className={styles.notice} role="status">
            {favoritesNotice}
          </p>
        )}
        {!ready ? (
          <p className={styles.empty} role="status" aria-busy="true">
            Načítavam obľúbené produkty…
          </p>
        ) : favoriteProducts.length === 0 ? (
          <p className={styles.empty} role="status">
            Zatiaľ nemáte uložené žiadne obľúbené produkty. V <Link href="/obchod">obchode</Link>{" "}
            ťuknite na srdiečko pri produkte a objaví sa tu.
          </p>
        ) : (
          <ul className={styles.favorites}>
            {favoriteProducts.map((product) => (
              <li key={product.slug}>
                {/* eslint-disable-next-line @next/next/no-img-element -- Verified supplier photo. */}
                <img
                  src={product.image}
                  alt=""
                  width={64}
                  height={64}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                />
                <Link href={`/obchod/${product.slug}`}>{product.title}</Link>
                <span>{formatPreviewPrice(product.priceCents)}</span>
                <button
                  type="button"
                  aria-label={`Odstrániť ${product.title} z obľúbených`}
                  onClick={(event) => {
                    toggle(product.slug);
                    setFavoritesNotice(`„${product.title}“ je odstránené z obľúbených.`);
                    // Tlačidlo po odstránení zmizne; pri klávesnici focus
                    // patrí na nadpis sekcie, pri dotyku stránka neposkakuje.
                    if (event.detail === 0)
                      requestAnimationFrame(() => favoritesHeading.current?.focus());
                  }}
                >
                  Odstrániť z obľúbených
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="konto-adresy" aria-labelledby="konto-adresy-nadpis">
        <h2 id="konto-adresy-nadpis">Uložené adresy</h2>
        <p>
          Návrh uloženej adresy: údaje zostávajú len v tomto prehliadači a nikam sa neodosielajú. Po
          spustení konta sa adresa uloží k vášmu účtu.
        </p>
        <form onSubmit={saveAddressDraft} noValidate>
          {addressField("name", "Meno a priezvisko", "name")}
          {addressField("street", "Ulica a číslo domu", "street-address")}
          {addressField("city", "Mesto", "address-level2")}
          {addressField("postalCode", "PSČ", "postal-code")}
          <label className={styles.field}>
            Krajina
            <select
              value={address.country}
              autoComplete="country"
              onChange={(event) =>
                setAddress((current) => ({
                  ...current,
                  country: event.target.value === "CZ" ? "CZ" : "SK",
                }))
              }
            >
              <option value="SK">Slovensko</option>
              <option value="CZ">Česko</option>
            </select>
          </label>
          <button type="submit">Uložiť návrh adresy</button>{" "}
          <button type="button" onClick={deleteAddressDraft}>
            Vymazať uložený návrh adresy
          </button>
          {addressSaved && (
            <p role="status">Návrh adresy je uložený v tomto prehliadači, nikam sa neodoslal.</p>
          )}
        </form>
      </section>
    </div>
  );
}
