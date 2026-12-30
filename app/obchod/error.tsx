"use client";

import Link from "next/link";
import { PUBLIC_SHOP_NOTICES } from "@/lib/shop-public-errors";
import styles from "@/components/public-shop-notice.module.css";
import pageStyles from "./obchod.module.css";

/**
 * Friendly error boundary for the public shop. An unexpected render failure
 * inside /obchod shows plain Slovak copy with a retry instead of the global
 * route error; technical details (message, digest) are never shown. The cart
 * lives in the browser, so retrying cannot lose it.
 */
export default function ObchodError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const notice = PUBLIC_SHOP_NOTICES["shop-error"];
  return (
    <main className={pageStyles.page}>
      <section className={styles.notice} role="alert">
        <h1>{notice.title}</h1>
        <p>{notice.text}</p>
        <p>
          <button type="button" className={styles.action} onClick={() => reset()}>
            Skúsiť znova
          </button>{" "}
          <Link className={styles.action} href={notice.actionHref}>
            {notice.actionLabel}
          </Link>
        </p>
      </section>
    </main>
  );
}
