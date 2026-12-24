import Link from "next/link";
import {
  homeShopSuggestion,
  relatedContentForProduct,
  shopSuggestionForArticle,
  shouldShowShopBlock,
  type ShopBlockSuggestion,
} from "@/lib/shop-content-links";
import { isPublicShopGateOpen } from "@/lib/shop-public-server";
import styles from "./public-shop-content-block.module.css";

/**
 * Blok vlastného obchodu v redakčnom obsahu. Kým je gate
 * PSIPEDIA_PUBLIC_SHOP zatvorený, nevykreslí sa nič.
 */
function ShopBlock({ suggestion }: { suggestion: ShopBlockSuggestion }) {
  return (
    <aside className={styles.block} aria-label={suggestion.heading}>
      <p className={styles.eyebrow}>Vlastný obchod</p>
      <h2>{suggestion.heading}</h2>
      <p className={styles.text}>{suggestion.text}</p>
      <Link className={styles.action} href={suggestion.href}>
        {suggestion.actionLabel}
      </Link>
    </aside>
  );
}

export function HomeShopBlock() {
  const suggestion = homeShopSuggestion();
  if (!shouldShowShopBlock(isPublicShopGateOpen(), suggestion)) return null;
  return (
    <section className="section shell">
      <ShopBlock suggestion={suggestion} />
    </section>
  );
}

export function ArticleShopBlock({ section }: { section: string }) {
  const suggestion = shopSuggestionForArticle({ section });
  if (!shouldShowShopBlock(isPublicShopGateOpen(), suggestion) || !suggestion) return null;
  return <ShopBlock suggestion={suggestion} />;
}

/** Odkazy z detailu produktu na súvisiaci redakčný obsah Psipedie. */
export function ProductRelatedContent({ title, category }: { title: string; category: string }) {
  const links = relatedContentForProduct({ title, category });
  if (!links.length) return null;
  return (
    <section aria-label="Súvisiaci obsah Psipedie" className={styles.related}>
      <h2>Čítajte na Psipedii</h2>
      <ul>
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href}>{link.label}</Link>
            <span>{link.description}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
