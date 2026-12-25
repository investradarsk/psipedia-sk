"use client";

import { useCallback, useState } from "react";
import { publicShopShareData } from "@/lib/shop-public-share";
import styles from "./public-shop-share.module.css";

/**
 * Share button for a gated public shop product. Uses the browser share
 * sheet when available, otherwise copies the product link. Nothing is
 * sent to a server and no tracking parameters are added to the link.
 */
export function PublicShopShare({
  slug,
  title,
  category,
}: {
  slug: string;
  title: string;
  category?: string;
}) {
  const [status, setStatus] = useState("");

  const share = useCallback(async () => {
    const data = publicShopShareData({ slug, title, category }, window.location.origin);
    try {
      if (typeof navigator.share === "function") {
        await navigator.share(data);
        setStatus("Odkaz na produkt je pripravený na zdieľanie.");
        return;
      }
      await navigator.clipboard.writeText(data.url);
      setStatus("Odkaz na produkt sme skopírovali.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setStatus("");
        return;
      }
      setStatus(`Odkaz na produkt: ${data.url}`);
    }
  }, [slug, title, category]);

  return (
    <span className={styles.share}>
      <button
        type="button"
        className={styles.button}
        onClick={share}
        aria-label={`Zdieľať produkt ${title}`}
      >
        Zdieľať produkt
      </button>
      <span className={styles.status} role="status" aria-live="polite">
        {status}
      </span>
    </span>
  );
}
