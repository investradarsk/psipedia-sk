import Link from "next/link";
import { PUBLIC_SHOP_NOTICES, type PublicShopNoticeKind } from "@/lib/shop-public-errors";
import styles from "./public-shop-notice.module.css";

/** Friendly error/empty state for the public shop, without technical detail. */
export function PublicShopNotice({ kind }: { kind: PublicShopNoticeKind }) {
  const notice = PUBLIC_SHOP_NOTICES[kind];
  return (
    <section className={styles.notice} role="status">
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
