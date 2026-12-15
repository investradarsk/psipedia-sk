import Link from "next/link";
import type { ReactNode } from "react";
import { PublicBannerFrame } from "./public-banner-frame";

/** Render editorial CTAs in the same category-banner frame, without changing their links or copy. */
export function PublicArticleCallout({
  text,
  href,
  buttonText,
  sponsored = false,
  newTab = false,
}: {
  text?: ReactNode;
  href: string;
  buttonText: string;
  sponsored?: boolean;
  newTab?: boolean;
}) {
  const rel = sponsored
    ? `sponsored nofollow${newTab ? " noreferrer" : ""}`
    : newTab
      ? "noreferrer"
      : undefined;
  const action = (
    <Link
      className="article-block-cta-button"
      href={href}
      target={newTab ? "_blank" : undefined}
      rel={rel}
    >
      {buttonText}
      <span aria-hidden="true">→</span>
      {newTab && <span className="sr-only"> (otvorí sa v novom okne)</span>}
    </Link>
  );
  return (
    <PublicBannerFrame
      visual="light"
      size={sponsored ? "small" : "medium"}
      className={`article-block-cta ${sponsored ? "is-sponsored" : ""}`}
      data-public-article-callout
    >
      {text || sponsored ? (
        <div data-public-banner-content>
          <div data-public-banner-copy>
            {sponsored && <span className="article-block-cta-disclosure">Partnerský odkaz</span>}
            {text && <p>{text}</p>}
          </div>
          {action}
        </div>
      ) : action}
    </PublicBannerFrame>
  );
}
