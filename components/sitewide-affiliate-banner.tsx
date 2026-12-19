"use client";

import { usePathname } from "next/navigation";
import { AffiliateRotatingBanner } from "./affiliate-rotating-banner";
import { canShowGlobalAffiliateBanner, canShowPublicPageExtraAffiliate } from "@/lib/affiliate-banner-rotation";
import styles from "./sitewide-affiliate-banner.module.css";

/** Shared fallback for public and partner pages, using the existing original-ad component. */
export function SitewideAffiliateBanner() {
  const pathname = usePathname();
  if (!canShowGlobalAffiliateBanner(pathname)) return null;
  const extraAllowed = canShowPublicPageExtraAffiliate(pathname);
  return (
    <aside aria-label="Reklama v pätičke" className={styles.wrapper} data-sitewide-affiliate-banner data-affiliate-content-footer={extraAllowed || undefined}>
      <AffiliateRotatingBanner placement="horizontal" sitewide rotationSlot={extraAllowed ? 2 : 0} />
    </aside>
  );
}
