"use client";
import { useState } from "react";
import Link from "next/link";
import { PawMark } from "./icons";
import type { PrintifyCatalogue, PrintifyProduct } from "@/lib/printify-catalog";
import { demoRetailCurrency } from "@/lib/shop-supplier-preview";
import {
  printifyPriceLabel,
  printifyPriceWithEstimate,
  type UsdEurReferenceRate,
} from "@/lib/printify-price";
import styles from "./admin-shop-storefront-preview.module.css";
import live from "./admin-printify-catalog.module.css";

const statusText = {
  unconfigured:
    "Printify ešte nie je prepojený. Vytvor prístup len na čítanie a ulož ho ako neverejný Worker secret PRINTIFY_API_TOKEN.",
  unauthorized:
    "Printify odmietol prístup. Skontroluj platnosť kľúča a oprávnenia shops.read a products.read.",
  unavailable:
    "Printify momentálne neodpovedá. Skús obnovenie stránky; ukážky nižšie nie sú živý katalóg.",
  choose_shop: "Treba vybrať správny obchod. Nastav PRINTIFY_SHOP_ID v zabezpečenom prostredí.",
  incomplete: "Printify vrátil neúplné alebo neočakávané údaje. Nepoužívame ich ako živé produkty.",
};

function ProductCard({
  product,
  currency,
  reference,
}: {
  product: PrintifyProduct;
  currency: string | null;
  reference: UsdEurReferenceRate | null;
}) {
  const enabled = product.variants.filter((v) => v.enabled);
  const [selected, setSelected] = useState(
    enabled.find((v) => v.isDefault)?.id ?? enabled[0]?.id ?? 0,
  );
  const variant = enabled.find((v) => v.id === selected);
  const image =
    product.images.find((i) => i.variantIds.includes(selected) && i.isDefault) ??
    product.images.find((i) => i.variantIds.includes(selected) && i.position === "front") ??
    product.images.find((i) => i.variantIds.includes(selected)) ??
    product.images.find((i) => i.isDefault) ??
    product.images[0];
  return (
    <article className={live.card}>
      <div className={live.media}>
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element -- Printify supplier mockups, fixed first-party host
          <img src={image.src} alt={product.title} loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <div className={live.missing}>Náhľad zatiaľ nie je dostupný</div>
        )}
      </div>
      <div className={live.body}>
        <p className={live.badge}>
          Printify ·{" "}
          {product.visible === false
            ? "Skrytý v predajnom kanáli"
            : product.visible === true
              ? "Viditeľný podľa API"
              : "Viditeľnosť neznáma"}
        </p>
        <h3>{product.title}</h3>
        <label>
          Variant
          <select
            value={selected}
            onChange={(e) => setSelected(Number(e.target.value))}
            disabled={!enabled.length}
          >
            {!enabled.length && <option value={0}>Žiadny povolený variant</option>}
            {enabled.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
                {v.available === false ? " · nedostupný" : ""}
              </option>
            ))}
          </select>
        </label>
        <p className={live.stock}>
          {!variant || variant.available === null
            ? "Dostupnosť neoverená"
            : variant.available
              ? "Dostupný podľa Printify"
              : "Nedostupný podľa Printify"}
        </p>
        <dl className={live.prices}>
          <div>
            <dt>Predajná cena variantu v deme</dt>
            <dd>{printifyPriceLabel(variant?.priceCents ?? null, demoRetailCurrency(currency))}</dd>
          </div>
          <div>
            <dt>Výrobná cena bez dopravy</dt>
            <dd>{printifyPriceWithEstimate(variant?.costCents ?? null, currency, reference)}</dd>
          </div>
        </dl>
        {product.locked && <p>Produkt je dočasne uzamknutý v Printify.</p>}
        <a
          className={live.detailLink}
          href={`https://printify.com/app/product-details/${product.id}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Upraviť produkt v Printify ↗
        </a>
      </div>
    </article>
  );
}
export function AdminPrintifyCatalog({
  catalogue,
  reference = null,
}: {
  catalogue: PrintifyCatalogue;
  reference?: UsdEurReferenceRate | null;
}) {
  return (
    <div className={styles.store}>
      <div className={styles.privateBar}>
        <span>
          <b>🔒 Neverejný e-shop</b> · pripojenie iba na čítanie
        </span>
        <Link href="/admin">Späť do Adminu →</Link>
      </div>
      <header className={styles.header}>
        <div className={styles.wrap + " " + styles.headerInner}>
          <Link href="/admin/eshop" className={styles.brand}>
            <span className={styles.brandMark}>
              <PawMark size={29} />
            </span>
            <span className={styles.wordmark}>
              psi<span>pedia</span>
              <small>.sk</small>
            </span>
            <span className={styles.shopLabel}>OBCHOD</span>
          </Link>
          <button type="button" className={live.refresh} onClick={() => window.location.reload()}>
            Obnoviť katalóg
          </button>
        </div>
      </header>
      <section className={styles.wrap + " " + live.section} aria-label="Katalóg Printify">
        <span className={styles.kicker}>DODÁVATEĽSKÝ KATALÓG</span>
        <h1>Printify</h1>
        {catalogue.status === "connected" ? (
          <>
            <p className={live.connected} role="status">
              Pripojené · {catalogue.shop.title} · {catalogue.products.length} produktov
            </p>
            <p>
              Aktuálne produkty a fotografie od dodávateľa. Publikovanie, personalizované objednávky
              a Stripe nie sú zapnuté.
            </p>
            {!catalogue.currency && (
              <p className={live.notice}>
                Printify API vracia ceny v centoch bez kódu meny. Pred predajom over menu obchodu;
                dovtedy nezobrazujeme symbol meny.
              </p>
            )}
            {catalogue.currency === "USD" && (
              <p className={live.notice}>
                {reference ? (
                  <>
                    Predajné ceny sú v eurách bez prepočtu. Výrobné náklady v USD prepočítavame
                    orientačne podľa kurzu{" "}
                    <a
                      href="https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      ECB
                    </a>{" "}
                    z {reference.date} (1 EUR ={" "}
                    {reference.usdPerEur.toLocaleString("sk-SK", { maximumFractionDigits: 8 })}{" "}
                    USD). Nie je to fakturovaná suma ani konečná cena objednávky.
                  </>
                ) : (
                  <>Predajné ceny sú v eurách bez prepočtu. Výrobné náklady zobrazujeme v USD.</>
                )}
              </p>
            )}
            {catalogue.products.length ? (
              <div className={live.grid}>
                {catalogue.products.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    currency={catalogue.currency}
                    reference={reference}
                  />
                ))}
              </div>
            ) : (
              <p className={live.notice}>
                V tomto obchode zatiaľ nie sú produkty. Vytvor koncept v Printify a obnov katalóg.
              </p>
            )}
          </>
        ) : (
          <>
            <p className={live.notice} role="status">
              {statusText[catalogue.status]}
            </p>
            {catalogue.diagnostic && (
              <p>Diagnostika (bez citlivých údajov): {catalogue.diagnostic}</p>
            )}
            {catalogue.status === "choose_shop" && catalogue.shops?.length ? (
              <ul>
                {catalogue.shops.map((s) => (
                  <li key={s.id}>
                    {s.title} · ID {s.id}
                  </li>
                ))}
              </ul>
            ) : null}
            <p>
              Nikdy neposielaj prístupový kľúč cez chat. Stačia oprávnenia shops.read a
              products.read.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
