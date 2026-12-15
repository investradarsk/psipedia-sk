import Link from "next/link";
import type { ReactNode } from "react";
import { articleProfileImage } from "@/lib/article-profile-card";
import { responsiveMediaSrcSet } from "@/lib/responsive-media";
import styles from "./article-profile-card.module.css";

export function ArticleProfileCard({ name, href, image, text, eyebrow, buttonText, newTab, breed }: {
  name: string;
  href: string;
  image?: string | null;
  text?: ReactNode;
  eyebrow?: string;
  buttonText: string;
  newTab?: boolean;
  breed?: boolean;
}) {
  const photo = articleProfileImage(image);
  return (
    <aside className="article-related-photo-card" data-article-profile-card data-article-breed-banner={breed || undefined}
      aria-label={`Profil: ${name}`}>
      <div className={styles.layout}>
        {photo && <img className="article-related-photo-card-image" src={photo} alt="" loading="lazy"
          decoding="async" srcSet={responsiveMediaSrcSet(photo, [320, 480, 640])}
          sizes="(max-width: 680px) 108px, 144px" />}
        <div className="article-related-photo-card-copy">
          {eyebrow && <span className="eyebrow">{eyebrow}</span>}
          <strong>{name}</strong>
          {text && <div>{text}</div>}
          <Link className={`article-related-photo-card-action ${styles.action}`} href={href}
            target={newTab ? "_blank" : undefined} rel={newTab ? "noreferrer" : undefined}>
            <span style={{ color: "var(--ps-article-profile-action-ink, #fff)" }}>{buttonText} <span aria-hidden="true">→</span></span>
            {newTab && <span className="sr-only"> (otvorí sa v novom okne)</span>}
          </Link>
        </div>
      </div>
    </aside>
  );
}
