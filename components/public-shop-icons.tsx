import type { ReactNode } from "react";
import styles from "./public-shop-icons.module.css";

export type PublicShopIconName =
  | "cart"
  | "heart"
  | "truck"
  | "returns"
  | "paw"
  | "search"
  | "package"
  | "question";

const PATHS: Record<PublicShopIconName, ReactNode> = {
  cart: (
    <>
      <circle cx="9" cy="20" r="1.6" />
      <circle cx="18" cy="20" r="1.6" />
      <path d="M2.5 3h2l2.6 12.2a2 2 0 0 0 2 1.6h8.9a2 2 0 0 0 2-1.6L21.5 7H6" />
    </>
  ),
  heart: (
    <path d="M12 20.5 4.7 13.6a4.9 4.9 0 0 1 0-7 4.8 4.8 0 0 1 6.8 0l.5.6.5-.6a4.8 4.8 0 0 1 6.8 0 4.9 4.9 0 0 1 0 7Z" />
  ),
  truck: (
    <>
      <path d="M3 6.5h11v10H3zM14 10h4l3 3.2v3.3h-7" />
      <circle cx="7" cy="18.5" r="1.8" />
      <circle cx="17.5" cy="18.5" r="1.8" />
      <path d="M8.8 18.5h6.9" />
    </>
  ),
  returns: (
    <>
      <path d="M8.5 7H20v10.5a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V9.8A2.8 2.8 0 0 1 7.3 7h1.2Z" />
      <path d="M8.5 7 5 3.8M8.5 7 12 3.8M8.5 7v12.5" />
    </>
  ),
  paw: (
    <>
      <circle cx="6" cy="9" r="2" />
      <circle cx="10" cy="5.8" r="2.1" />
      <circle cx="15" cy="5.8" r="2.1" />
      <circle cx="18.5" cy="9.5" r="1.9" />
      <path d="M12 11c3.4 0 6 2.5 6 5.2 0 1.9-1.5 3.3-3.5 3.3-1 0-1.6-.4-2.5-.4s-1.5.4-2.5.4c-2 0-3.5-1.4-3.5-3.3C6 13.5 8.6 11 12 11Z" />
    </>
  ),
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.3" />
      <path d="m15.5 15.5 5 5" />
    </>
  ),
  package: (
    <>
      <path d="m12 3 8 4.2v9.6L12 21l-8-4.2V7.2Z" />
      <path d="m4.3 7.4 7.7 4 7.7-4M12 11.4V21" />
    </>
  ),
  question: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.8 9.2A2.4 2.4 0 1 1 12 12v1.2" />
      <path d="M12 17h.01" />
    </>
  ),
};

/**
 * Shared decorative icons for the gated public shop. They always sit next
 * to visible Slovak text, so they are hidden from assistive technology.
 */
export function PublicShopIcon({
  name,
  filled = false,
  className,
}: {
  name: PublicShopIconName;
  filled?: boolean;
  className?: string;
}) {
  return (
    <svg
      className={className ? `${styles.icon} ${className}` : styles.icon}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name]}
    </svg>
  );
}
