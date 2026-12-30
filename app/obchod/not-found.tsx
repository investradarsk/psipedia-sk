import Link from "next/link";
import { publicShopNotFoundNotice } from "@/lib/shop-public-errors";
import { isPublicShopGateOpen } from "@/lib/shop-public-server";
import styles from "@/components/public-shop-notice.module.css";
import pageStyles from "./obchod.module.css";

/**
 * Friendly 404 for unknown shop addresses. While the gate is closed every
 * /obchod route answers notFound(), so the copy must stay generic and must
 * not reveal the shop; with the gate open it points back into the shop.
 */
export default function ObchodNotFound() {
  const notice = publicShopNotFoundNotice(isPublicShopGateOpen());
  return (
    <main className={pageStyles.page}>
      <section className={styles.notice} role="status">
        <h1>{notice.title}</h1>
        <p>{notice.text}</p>
        <p>
          <Link className={styles.action} href={notice.actionHref}>
            {notice.actionLabel}
          </Link>
        </p>
      </section>
    </main>
  );
}
