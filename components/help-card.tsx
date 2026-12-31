import { applyHelpLifecycle } from "@/lib/help-lifecycle";
import { HelpFinancialProgress } from "@/components/help-financial-progress";
import Link from "next/link";
import { PublicMediaFallback } from "@/components/public-visual-system";
import { PublicHelpProfileCard } from "@/components/public-visual-system/public-help-profile-card";
import { ImageDisplay } from "@/components/image-display";
import { responsiveMediaSrcSet } from "@/lib/responsive-media";
import { publicLocationValue } from "@/lib/public-location";
import { getHelpCategory, helpCaseHref, helpDisplayTitle, helpPhotoAlt, type PublicHelpCard } from "@/lib/help";
import styles from "./help-public.module.css";

/** The category listing intentionally uses the exact same compact card as
 * the Pomoc psom landing; detailed facts live on the profile page. */
export function HelpCard({ item: rawItem }: { item: PublicHelpCard }) {
  const item = applyHelpLifecycle(rawItem);
  const category = getHelpCategory(item.category);
  const title = helpDisplayTitle(item.category, item.title);
  const href = helpCaseHref(item);
  const meta = publicLocationValue(item.city, "city");

  return (
    <PublicHelpProfileCard
      data-help-card
      data-public-card="help"
      data-public-card-emphasis={item.urgent && !item.resolved ? "urgent" : undefined}
      className={[
        item.urgent && !item.resolved ? styles.cardUrgent : "",
        item.resolved ? styles.cardResolved : "",
      ].filter(Boolean).join(" ")}
      href={href}
      title={title}
      category={category?.singular ?? "Pomoc psom"}
      meta={meta}
      extras={item.category === "zbierky"
        ? <HelpFinancialProgress item={item} compact />
        : null}
      badge={
        item.resolved ? (
          <span className={[styles.badge, styles.badgeResolved].join(" ")}>Vyriešené</span>
        ) : item.urgent ? (
          <span className={[styles.badge, styles.badgeUrgent].join(" ")}>Urgentné</span>
        ) : null
      }
      media={
        <Link href={href} aria-label={"Otvoriť " + title}>
          {item.imageUrl ? (
            <ImageDisplay
              roleHint="generic"
              fallbackOnError
              context="thumbnail"
              config={item.thumbnailImageDisplay}
              src={item.imageUrl}
              srcSet={responsiveMediaSrcSet(item.imageUrl, [160, 320, 480, 640])}
              sizes="(max-width: 360px) 96px, (max-width: 650px) 112px, 180px"
              alt={helpPhotoAlt(item)}
              loading="lazy"
              decoding="async"
            />
          ) : (
            <PublicMediaFallback appearance="context" label={item.dogName?.trim() ? `Fotografia zatiaľ nie je pridaná: ${item.dogName.trim()}` : "Fotografia zatiaľ nie je pridaná"} />
          )}
        </Link>
      }
    />
  );
}
