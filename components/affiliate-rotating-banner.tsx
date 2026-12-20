"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { usePathname } from "next/navigation";
import {
  canShowPublicPageExtraAffiliate,
  getAvailableAffiliateOriginalBanners,
  getAffiliateBannerCandidates,
  nextAffiliateRotation,
  initialAffiliateBannerIndex,
  type AffiliateBannerFormat,
  type AffiliateBannerPlacement,
} from "@/lib/affiliate-banner-rotation";
import styles from "./affiliate-rotating-banner.module.css";

// Rotation lives in memory only: no cookies or browser storage.
const nextBannerIndexBySlot = new Map<string, number>();

/**
 * Renders only original merchant artwork supplied by Dognet.
 * Horizontal slots rotate original artwork on desktop and use square artwork on phones.
 * Sidebar slots use compact rectangular, square or portrait artwork. Original image aspect ratios are preserved.
 */
export function AffiliateRotatingBanner({
  placement = "horizontal",
  sitewide = false,
  compact = false,
  rotationSlot = 0,
  reserveFallback = false,
}: {
  placement?: AffiliateBannerPlacement;
  sitewide?: boolean;
  compact?: boolean;
  rotationSlot?: number;
  reserveFallback?: boolean;
}) {
  const pathname = usePathname();
  const [isMobile, setIsMobile] = useState<boolean | null>(null);
  const [selection, setSelection] = useState<{ key: string; index: number } | null>(null);
  const [failedImages, setFailedImages] = useState<{ key: string; sources: string[] } | null>(null);
  const [loadedImage, setLoadedImage] = useState<{ key: string; src: string } | null>(null);
  const lastSelectionKey = useRef<string | null>(null);

  useEffect(() => {
    if (placement !== "horizontal") return;
    const media = window.matchMedia("(max-width: 767px)");
    const sync = () => setIsMobile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [placement]);

  const format: AffiliateBannerFormat | null =
    rotationSlot && !canShowPublicPageExtraAffiliate(pathname)
      ? null
      : placement === "sidebar"
      ? "sidebar"
      : isMobile === null
        ? null
        : isMobile
          ? "mobile"
          : "horizontal";
  const banners = format ? getAvailableAffiliateOriginalBanners(format) : [];
  const slotKey = `${sitewide ? "sitewide" : placement}:${format ?? placement}:${rotationSlot}`;
  const selectionKey = `${pathname ?? ""}:${slotKey}`;
  const candidates =
    format && selection?.key === selectionKey
      ? getAffiliateBannerCandidates(format, selection.index)
      : [];
  const failedSources = failedImages?.key === selectionKey ? failedImages.sources : [];
  const selected = candidates.find(({ creative }) => !failedSources.includes(creative.src));
  const original = selected?.creative;
  const imageLoaded = Boolean(
    original && loadedImage?.key === selectionKey && loadedImage.src === original.src,
  );

  useEffect(() => {
    if (!pathname || !format || !banners.length || lastSelectionKey.current === selectionKey)
      return;
    lastSelectionKey.current = selectionKey;
    const initialIndex = nextBannerIndexBySlot.get(slotKey) ??
      (initialAffiliateBannerIndex(pathname, banners.length, Math.floor(Date.now() / 86_400_000)) + rotationSlot) % banners.length;
    const rotation = nextAffiliateRotation(initialIndex, banners.length);
    nextBannerIndexBySlot.set(slotKey, rotation.next);
    setSelection({ key: selectionKey, index: rotation.selected });
    setFailedImages(null);
  }, [pathname, format, selectionKey, slotKey, banners.length, rotationSlot]);

  // Retry the remaining original creatives on image/CSP/network errors.
  // Once all candidates fail, do not display a broken ad or a bare label.
  const exhausted = candidates.length > 0 && !selected;
  if (reserveFallback && exhausted) return <span hidden data-affiliate-fallback-exhausted />;
  if (!selected || !original) return null;

  return (
    // Repeated commercial placements are not navigation landmarks.
    <div
      className={`${styles.banner} ${placement === "sidebar" ? styles.sidebar : styles.horizontal} ${imageLoaded ? "" : styles.pending}`}
      data-affiliate-rotating-banner={placement}
      data-affiliate-compact={compact || sitewide || undefined}
      data-affiliate-shop={imageLoaded ? selected.id : undefined}
    >
      <span className={styles.label}>Reklama · affiliate</span>
      <a
        className={styles.creative}
        style={
          {
            "--affiliate-creative-ratio": original.width / original.height,
            "--affiliate-creative-width": `${original.width}px`,
          } as CSSProperties
        }
        href={selected.href}
        rel="nofollow sponsored noopener noreferrer"
        target="_blank"
        aria-label={`Reklama ${selected.name}: otvoriť obchod v novej karte`}
      >
        <img
          key={`${selectionKey}:${original.src}`}
          className={styles.image}
          src={original.src}
          alt={`Reklamný banner ${selected.name}`}
          width={original.width}
          height={original.height}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onLoad={() => setLoadedImage({ key: selectionKey, src: original.src })}
          onError={() =>
            setFailedImages((previous) => ({
              key: selectionKey,
              sources: [...(previous?.key === selectionKey ? previous.sources : []), original.src],
            }))
          }
        />
      </a>
    </div>
  );
}
