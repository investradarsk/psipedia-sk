"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePublicCart } from "@/components/public-shop-cart";
import { publicCartTotals } from "@/lib/shop-public-cart";
import { shopCartCountLabel, shopMobileNavCurrent } from "@/lib/shop-public-mobile-nav";
import { shopInfoFooterLinks } from "@/lib/shop-public-info";
import styles from "./public-shop-footer.module.css";

/** Footer for the gated public shop: links to the information pages. */
export function PublicShopFooter() {
  const pathname = usePathname();
  const { items, ready } = usePublicCart();
  const cartCount = ready ? publicCartTotals(items).count : 0;
  const current = (href: string) => shopMobileNavCurrent(pathname, href);
  return (
    <footer className={styles.footer}>
      <div className={styles.brand}>
        <p className={styles.brandEyebrow}>Darčeky pre psíčkarov</p>
        <p className={styles.brandName}>Obchod Psipedia.sk</p>
      </div>
      <nav aria-label="Informácie o obchode">
        <ul className={styles.links}>
          {shopInfoFooterLinks().map((link) => (
            <li key={link.href}>
              <Link href={link.href}>{link.label}</Link>
            </li>
          ))}
          <li>
            <Link href="/obchod/konto" aria-current={current("/obchod/konto")}>
              Moje konto
            </Link>
          </li>
          <li>
            <Link href="/obchod/sledovanie-zasielky">Sledovanie zásielky</Link>
          </li>
          <li>
            <Link href="/obchod/oznamenie-o-spusteni">Oznámenie o spustení</Link>
          </li>
        </ul>
      </nav>
      <nav className={styles.mobileNav} aria-label="Mobilná navigácia obchodu">
        <Link href="/" aria-current={current("/")}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" />
          </svg>
          Domov
        </Link>
        <Link href="/obchod" aria-current={current("/obchod")}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M5 8h14l-1.2 11a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8L5 8Zm4 0a3 3 0 0 1 6 0"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            />
          </svg>
          Obchod
        </Link>
        <Link
          href="/obchod/kosik"
          aria-current={current("/obchod/kosik")}
          aria-label={cartCount > 0 ? `Košík, ${shopCartCountLabel(cartCount)}` : undefined}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M3 4h2l2.4 12.2A2 2 0 0 0 9.4 18h8.9a2 2 0 0 0 2-1.6L22 8H6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            />
            <circle cx="10" cy="21" r="1.4" />
            <circle cx="18" cy="21" r="1.4" />
          </svg>
          <span className={styles.mobileNavLabel}>
            Košík
            {cartCount > 0 && (
              <span className={styles.cartBadge} aria-hidden="true">
                {cartCount}
              </span>
            )}
          </span>
        </Link>
        <Link href="/obchod/konto" aria-current={current("/obchod/konto")}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path
              d="M4.5 20.5a7.5 7.5 0 0 1 15 0"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            />
          </svg>
          Konto
        </Link>
      </nav>
      <p className={styles.note}>
        Obchod Psipedia.sk pripravujeme, predaj zatiaľ nie je spustený. Produkty sa vyrábajú na
        objednávku cez Printify a Printful.
      </p>
    </footer>
  );
}
