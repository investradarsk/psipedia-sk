"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** The links and photos render even if the optional zoom code cannot load. */
export function PublicPhotoSwipeEnhancer({ children }: { children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const gallery = host.current;
    if (!gallery) return;
    let active = true;
    let dispose: (() => void) | undefined;

    // Do not expose the optional module as a server-component client reference.
    // A failed download must leave the normal full-size image links usable.
    void import("./public-photoswipe-enhancer")
      .then(({ enhancePhotoSwipe }) => {
        if (active) {
          dispose = enhancePhotoSwipe(gallery);
          // The original native link remains a fallback before this point.
          gallery.setAttribute("data-photo-enhancer-ready", "true");
        }
      })
      .catch(() => {
        // The markup works without zoom. Do not retry on every render.
      });

    return () => {
      active = false;
      if (dispose) {
        dispose();
        gallery.removeAttribute("data-photo-enhancer-ready");
      }
    };
  }, []);

  return <div ref={host} style={{ display: "contents" }}>{children}</div>;
}
