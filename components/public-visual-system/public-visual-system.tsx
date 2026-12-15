import Link from "next/link";
import { PublicArticleCard } from "./public-article-card";
import type {
  ButtonHTMLAttributes,
  ComponentProps,
  HTMLAttributes,
  ReactElement,
  ReactNode,
} from "react";
import { ArrowIcon } from "@/components/icons";
import { responsiveMediaSrcSet } from "@/lib/responsive-media";
import { ImageDisplay } from "@/components/image-display";
import { PublicMediaFallback } from "./public-media-fallback";
import type { ImageDisplayConfig } from "@/lib/image-display";
import type { SmartImageMode } from "@/lib/smart-image";
import styles from "./public-visual-system.module.css";

function cx(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

export type PublicHeaderVariant = "editorial" | "compact" | "image" | "data";
export type PublicActionVariant = "primary" | "secondary" | "tertiary";
export type PublicIconSize = "sm" | "md" | "lg";
export type PublicLandingTone = "events" | "services" | "reviews";

export type PublicCategoryTileItem = {
  href: string;
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  icon?: ReactElement;
  current?: boolean;
  rel?: string;
  prefetch?: boolean;
};

const headerVariantClass: Record<PublicHeaderVariant, string> = {
  editorial: styles.headerEditorial,
  compact: styles.headerCompact,
  image: styles.headerImage,
  data: styles.headerData,
};

const actionVariantClass: Record<PublicActionVariant, string> = {
  primary: styles.actionPrimary,
  secondary: styles.actionSecondary,
  tertiary: styles.actionTertiary,
};

const iconSizeClass: Record<PublicIconSize, string> = {
  sm: styles.iconSm,
  md: styles.iconMd,
  lg: styles.iconLg,
};

/**
 * Opt-in public typography/token scope. It deliberately does not style global
 * elements, admin, or editor surfaces.
 */
export function PublicFoundation({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={cx(styles.foundation, className)} />;
}

/**
 * Consistent decorative icon frame for the public UI. Requiring a ReactElement
 * keeps icon slots component-driven instead of using emoji/text as UI chrome.
 */
export function PublicIcon({
  icon,
  size = "md",
  className,
}: {
  icon: ReactElement;
  size?: PublicIconSize;
  className?: string;
}) {
  return (
    <span className={cx(styles.icon, iconSizeClass[size], className)} aria-hidden="true">
      {icon}
    </span>
  );
}

export function PublicSectionHeader({
  variant = "compact",
  eyebrow,
  title,
  intro,
  actions,
  meta,
  visual,
  image,
  className,
}: {
  variant?: PublicHeaderVariant;
  eyebrow?: ReactNode;
  title: ReactNode;
  intro?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
  visual?: ReactNode;
  image?: { src: string; alt: string };
  className?: string;
}) {
  const sideVisual = image ? (
    <div className={cx(styles.headerVisual, styles.photoVisual)}>
      <img
        src={image.src}
        srcSet={responsiveMediaSrcSet(image.src, [320, 640, 960, 1280])}
        sizes="(max-width: 620px) 100vw, 45vw"
        alt={image.alt}
        decoding="async"
      />
    </div>
  ) : visual ? (
    <div className={styles.headerVisual}>{visual}</div>
  ) : null;

  return (
    <header
      className={cx(
        styles.sectionHeader,
        headerVariantClass[variant],
        sideVisual && styles.hasVisual,
        className,
      )}
    >
      <div className={styles.headerCopy}>
        {eyebrow ? <div className={styles.eyebrow}>{eyebrow}</div> : null}
        <h1>{title}</h1>
        {intro ? <div className={styles.headerIntro}>{intro}</div> : null}
        {meta ? <div className={styles.headerMeta}>{meta}</div> : null}
        {actions ? <div className={styles.headerActions}>{actions}</div> : null}
      </div>
      {sideVisual}
    </header>
  );
}

export function PublicLandingHero({
  tone,
  eyebrow,
  title,
  intro,
  meta,
  actions,
  ornament,
  children,
  className,
}: {
  tone: PublicLandingTone;
  eyebrow?: ReactNode;
  title: ReactNode;
  intro?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  ornament?: ReactElement;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cx(styles.landingHero, styles[`landingHero_${tone}`], className)}
      data-public-landing-hero={tone}
    >
      <div className={styles.landingHeroBody}>
        {eyebrow ? <div className={styles.landingHeroEyebrow}>{eyebrow}</div> : null}
        <h1>{title}</h1>
        {intro ? <div className={styles.landingHeroIntro}>{intro}</div> : null}
        {meta ? <div className={styles.landingHeroMeta}>{meta}</div> : null}
        {actions ? <div className={styles.landingHeroActions}>{actions}</div> : null}
        {children ? <div className={styles.landingHeroContent}>{children}</div> : null}
      </div>
      <div className={styles.landingHeroVisual} aria-hidden="true">
        <span className={styles.landingHeroOrb} />
        {ornament ? <span className={styles.landingHeroOrnament}>{ornament}</span> : null}
      </div>
    </section>
  );
}

export function PublicCategoryTiles({
  items,
  label,
  className,
}: {
  items: PublicCategoryTileItem[];
  label: string;
  className?: string;
}) {
  return (
    <nav
      className={cx(styles.categoryTiles, className)}
      aria-label={label}
      data-public-category-tiles
    >
      {items.map((item, index) => (
        <Link
          className={cx(styles.categoryTile, item.current && styles.categoryTileCurrent)}
          href={item.href}
          key={`${item.href}-${index}`}
          aria-current={item.current ? "page" : undefined}
          rel={item.rel}
          prefetch={item.prefetch}
        >
          {item.icon ? (
            <PublicIcon icon={item.icon} size="lg" className={styles.categoryTileIcon} />
          ) : null}
          <span className={styles.categoryTileCopy}>
            <strong>{item.title}</strong>
            {item.description ? <span>{item.description}</span> : null}
            {item.meta ? <small>{item.meta}</small> : null}
          </span>
          <span className={styles.categoryTileArrow} aria-hidden="true">
            <ArrowIcon size={18} />
          </span>
        </Link>
      ))}
    </nav>
  );
}

export function PublicActionLink({
  href,
  variant = "primary",
  appearance = "default",
  children,
  icon,
  className,
  target,
  rel,
  ...linkProps
}: Omit<
  ComponentProps<typeof Link>,
  "href" | "children" | "icon" | "variant" | "target" | "rel"
> & {
  href: string;
  variant?: PublicActionVariant;
  /** Existing local styling; useful while migrating context CTA links. */
  appearance?: "default" | "context";
  children: ReactNode;
  icon?: ReactElement;
  target?: "_blank" | "_self";
  rel?: string;
  "data-testid"?: string;
  "data-analytics-action"?: "event-registration";
}) {
  return (
    <Link
      {...linkProps}
      className={
        appearance === "context"
          ? className
          : cx(styles.action, actionVariantClass[variant], className)
      }
      data-public-action={variant}
      href={href}
      target={target}
      rel={rel}
    >
      {appearance === "context" ? children : <span>{children}</span>}
      {icon ? <PublicIcon icon={icon} size="sm" /> : null}
    </Link>
  );
}

export function PublicActionButton({
  variant = "primary",
  icon,
  className,
  children,
  type = "button",
  loading = false,
  loadingLabel = "Spracúvam…",
  disabled,
  "aria-busy": ariaBusy,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: PublicActionVariant;
  icon?: ReactElement;
  loading?: boolean;
  loadingLabel?: string;
}) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading ? true : ariaBusy}
      aria-label={loading ? loadingLabel : props["aria-label"]}
      data-public-action={variant}
      className={cx(
        styles.action,
        actionVariantClass[variant],
        loading && styles.actionLoading,
        className,
      )}
    >
      <span role={loading ? "status" : undefined} aria-live={loading ? "polite" : undefined}>
        {loading ? loadingLabel : children}
      </span>
      {loading ? (
        <span className={styles.loadingIndicator} aria-hidden="true" />
      ) : icon ? (
        <PublicIcon icon={icon} size="sm" />
      ) : null}
    </button>
  );
}

export function PublicContentList({
  children,
  label,
  className,
}: {
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <div className={cx(styles.contentList, className)} role="list" aria-label={label}>
      {children}
    </div>
  );
}

export function PublicArticleListItem({
  href,
  title,
  topic,
  date,
  dateTime,
  image,
  className,
  listItem = true,
  anchorId,
}: {
  href: string;
  title: ReactNode;
  topic: ReactNode;
  date?: ReactNode;
  dateTime?: string;
  image?: {
    src: string;
    alt: string;
    mode?: SmartImageMode;
    focusX?: number | null;
    focusY?: number | null;
    config?: ImageDisplayConfig | null;
  };
  className?: string;
  listItem?: boolean;
  anchorId?: string;
}) {
  return (
    <PublicArticleCard
      variant="row"
      href={href}
      title={title}
      topic={topic}
      date={date}
      dateTime={dateTime}
      image={image}
      className={className}
      listItem={listItem}
      anchorId={anchorId}
    />
  );
}

export function PublicContentListItem({
  href,
  title,
  eyebrow,
  excerpt,
  meta,
  image,
  actionLabel = "Otvoriť",
  className,
}: {
  href: string;
  title: ReactNode;
  eyebrow?: ReactNode;
  excerpt?: ReactNode;
  meta?: ReactNode;
  image?: {
    src: string;
    alt: string;
    mode?: SmartImageMode;
    focusX?: number | null;
    focusY?: number | null;
    config?: ImageDisplayConfig | null;
  };
  actionLabel?: string;
  className?: string;
}) {
  return (
    <div role="listitem" style={{ minWidth: 0 }}>
      <Link
        className={cx(styles.contentItem, styles.contentItemWithImage, className)}
        href={href}
      >
      <span className={styles.contentMedia}>
        {image ? (
          <ImageDisplay
            fallbackOnError
            context="thumbnail"
            config={image.config}
            legacyMode={image.mode}
            legacyFocusX={image.focusX}
            legacyFocusY={image.focusY}
            src={image.src}
            srcSet={responsiveMediaSrcSet(image.src, [320, 480, 640, 768, 960])}
            sizes="(max-width: 620px) 100vw, 33vw"
            alt={image.alt}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <PublicMediaFallback label="Fotografia zatiaľ nie je pridaná" />
        )}
      </span>
      <span className={styles.contentCopy}>
        {eyebrow ? <span className={styles.itemEyebrow}>{eyebrow}</span> : null}
        <strong className={styles.contentTitle}>{title}</strong>
        {excerpt ? <span className={styles.contentExcerpt}>{excerpt}</span> : null}
        <span className={styles.contentFooter}>
          {meta ? <span className={styles.contentMeta}>{meta}</span> : <span />}
          <span className={styles.actionCue}>
            {actionLabel}
            <ArrowIcon size={16} />
          </span>
        </span>
      </span>
      </Link>
    </div>
  );
}

export function PublicDataCard({
  href,
  title,
  description,
  eyebrow,
  meta,
  icon,
  actionLabel = "Zobraziť profil",
  className,
}: {
  href: string;
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  meta?: ReactNode;
  icon?: ReactElement;
  actionLabel?: string;
  className?: string;
}) {
  return (
    <Link className={cx(styles.dataCard, className)} href={href}>
      {icon ? <PublicIcon icon={icon} size="lg" className={styles.dataCardIcon} /> : null}
      <span className={styles.dataCardBody}>
        {eyebrow ? <span className={styles.itemEyebrow}>{eyebrow}</span> : null}
        <strong className={styles.dataCardTitle}>{title}</strong>
        {description ? <span className={styles.dataCardDescription}>{description}</span> : null}
        {meta ? <span className={styles.dataCardMeta}>{meta}</span> : null}
      </span>
      <span className={styles.dataCardAction}>
        {actionLabel}
        <ArrowIcon size={17} />
      </span>
    </Link>
  );
}
