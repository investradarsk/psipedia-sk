"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { canShowPublicPageExtraAffiliate } from "@/lib/affiliate-banner-rotation";
import styles from "./zverolinka-banner.module.css";

export function ZverolinkaPublicFrame({ children, rail }: { children: ReactNode; rail: ReactNode }) {
  const pathname = usePathname();
  // Reuse public-content route eligibility. Do not change internal or account layouts.
  if (!canShowPublicPageExtraAffiliate(pathname)) return <>{children}</>;

  return (
    <div className={styles.frame} data-zverolinka-public-frame>
      <div className={styles.rail}>{rail}</div>
      <div className={styles.content}>{children}</div>
    </div>
  );
}
