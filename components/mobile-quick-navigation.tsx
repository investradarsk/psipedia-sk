"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import styles from "./mobile-quick-navigation.module.css";

const items: { href: string; label: string; lines: string[]; icon: ReactNode; aliases?: string[] }[] = [
  { href: "/plemena", label: "Plemená", lines: ["Plemená"], icon: <><path d="M12 12c-3.5 0-6.5 3.8-6.5 6.2 0 2.5 2.4 3.4 4.4 2.4a2.5 2.5 0 0 1 2.2 0c2 .9 4.4.1 4.4-2.4 0-2.4-3-6.2-4.5-6.2Z"/><ellipse cx="5.3" cy="10.1" rx="2" ry="2.8" transform="rotate(-25 5.3 10.1)"/><ellipse cx="10" cy="5.9" rx="2" ry="2.9"/><ellipse cx="15" cy="6" rx="2" ry="2.9"/><ellipse cx="19" cy="10.2" rx="2" ry="2.8" transform="rotate(25 19 10.2)"/></> },
  { href: "/adresar", label: "Služby pre psov", lines: ["Služby", "pre psov"], icon: <><path d="M20 10c0 5.2-8 11-8 11S4 15.2 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.6"/></> },
  { href: "/podujatia", label: "Podujatia", lines: ["Podujatia"], icon: <><rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M7 3v4M17 3v4M3 10h18M7 14h2m3 0h2m3 0h1M7 17.5h2m3 0h2"/></> },
  { href: "/pomoc-psom", label: "Pomoc psom", lines: ["Pomoc", "psom"], aliases: ["/organizacie", "/adopcie", "/stratene-a-najdene"], icon: <><path d="M20.8 8.7a4.8 4.8 0 0 0-8.8-2.4 4.8 4.8 0 0 0-8.8 2.4c0 4.1 4.3 7.4 8.8 11.3 4.5-3.9 8.8-7.2 8.8-11.3Z"/><path d="m7.5 12.3 3-1.2 2.2 1.6 3.8-2.3"/></> },
];

function isWithin(path: string, root: string) {
  return path === root || path.startsWith(root + "/");
}

export function MobileQuickNavigation({ pathname, obscured }: { pathname: string; obscured: boolean }) {
  const path = pathname.replace(/\/+$/, "") || "/";
  // The dedicated map already has its own interactive bottom sheet.
  if (path === "/" || ["/admin", "/partner", "/recenzia", "/api", "/mapa"].some(root => isWithin(path, root))) return null;

  // A new route should not inherit the previous article's hidden state.
  return <MobileQuickNavigationBar key={path} path={path} obscured={obscured} />;
}

function MobileQuickNavigationBar({ path, obscured }: { path: string; obscured: boolean }) {
  const [readingHidden, setReadingHidden] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 620px)");
    let previousY = Math.max(0, window.scrollY);
    let anchorY = previousY;
    let direction = 0;
    const onScroll = () => {
      const y = Math.max(0, window.scrollY);
      const delta = y - previousY;
      if (!delta) return;
      const nextDirection = Math.sign(delta);
      if (nextDirection !== direction) {
        direction = nextDirection;
        anchorY = previousY;
      }
      previousY = y;
      const article = document.querySelector<HTMLElement>("[data-article-reading-end]");
      const rect = article?.getBoundingClientRect();
      if (!media.matches || !rect || rect.top > window.innerHeight * 0.5 || rect.bottom < window.innerHeight || y < 80) {
        setReadingHidden(false);
        anchorY = y;
        return;
      }
      if (direction > 0 && y - anchorY >= 32) setReadingHidden(true);
      if (direction < 0 && anchorY - y >= 16) setReadingHidden(false);
    };
    const reset = () => {
      previousY = Math.max(0, window.scrollY);
      anchorY = previousY;
      direction = 0;
      setReadingHidden(false);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    media.addEventListener("change", reset);
    return () => {
      window.removeEventListener("scroll", onScroll);
      media.removeEventListener("change", reset);
    };
  }, []);

  return (
    <nav className={styles.bar} data-mobile-quick-navigation data-reading-hidden={readingHidden ? "true" : undefined} data-obscured={obscured ? "true" : undefined} aria-label="Rýchla mobilná navigácia">
      {items.map(item => {
        const active = [item.href, ...(item.aliases ?? [])].some(root => isWithin(path, root));
        return (
          <Link key={item.href} href={item.href} prefetch={false} className={styles.item}
            aria-label={item.label} aria-current={active ? (path === item.href ? "page" : "location") : undefined}>
            <span className={styles.marker} aria-hidden="true" />
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{item.icon}</svg>
            <span className={styles.label}>{item.lines.map(line => <span key={line}>{line}</span>)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
