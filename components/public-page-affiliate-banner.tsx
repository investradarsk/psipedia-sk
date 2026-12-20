"use client";

import { usePathname } from "next/navigation";
import { canShowPublicPageExtraAffiliate } from "@/lib/affiliate-banner-rotation";
import { AffiliateRotatingBanner } from "./affiliate-rotating-banner";
import styles from "./public-page-affiliate-banner.module.css";

/** Keep contextual slots after a real section; the root fallback covers other public pages. */
export function PublicPageAffiliateBanner({
  fallback = false,
  rotationSlot = 1,
}: {
  fallback?: boolean;
  rotationSlot?: number;
}) {
  const pathname = usePathname();
  if (!canShowPublicPageExtraAffiliate(pathname)) return null;
  // The atlas already has an inline ad immediately after its header.
  if (fallback && (pathname === "/plemena" || pathname === "/plemena/")) return null;
  const Wrapper = fallback ? "aside" : "div";
  return (
    <Wrapper
      aria-label={fallback ? "Reklama pred hlavným obsahom" : undefined}
      className={fallback ? styles.fallback : styles.contextual}
      data-public-content-affiliate={fallback ? "fallback" : "contextual"}
    >
      <AffiliateRotatingBanner placement="horizontal" compact rotationSlot={rotationSlot} reserveFallback={fallback} />
    </Wrapper>
  );
}
