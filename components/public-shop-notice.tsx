import Link from "next/link";
import { PublicShopIcon, type PublicShopIconName } from "@/components/public-shop-icons";
import { PUBLIC_SHOP_NOTICES, type PublicShopNoticeKind } from "@/lib/shop-public-errors";
import styles from "./public-shop-notice.module.css";

const NOTICE_ICONS: Record<PublicShopNoticeKind, PublicShopIconName> = {
  "catalog-unavailable": "paw",
  "catalog-empty": "paw",
  "product-not-found": "search",
  "cart-empty": "cart",
};

/** Friendly error/empty state for the public shop, without technical detail. */
export function PublicShopNotice({ kind }: { kind: PublicShopNoticeKind }) {
  const notice = PUBLIC_SHOP_NOTICES[kind];
  return (
    <section className={styles.notice} role="status">
      <span className={styles.iconBadge}>
        <PublicShopIcon name={NOTICE_ICONS[kind]} className={styles.icon} />
      </span>
      <h2>{notice.title}</h2>
      <p>{notice.text}</p>
      <p>
        <Link className={styles.action} href={notice.actionHref}>
          {notice.actionLabel}
        </Link>
      </p>
    </section>
  );
}
