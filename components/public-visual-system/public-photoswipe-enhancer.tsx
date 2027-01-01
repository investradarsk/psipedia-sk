import type PhotoSwipeLightbox from "photoswipe/lightbox";
import "photoswipe/style.css";

/**
 * Keep gallery links in server HTML and out of the first-load JS bundle.
 * Load galleries near the viewport; hero photos wait for hover, focus or click
 * so their controller does not compete with the initial page load.
 * A quick click before intersection completes still opens the lightbox after
 * its chunk loads; a failed import falls back to the original image URL.
 */
export function enhancePhotoSwipe(gallery: HTMLDivElement): () => void {
  let active = true;
  let lightbox: PhotoSwipeLightbox | null = null;
  let pending: Promise<PhotoSwipeLightbox | null> | null = null;
  const links = () => gallery.querySelectorAll<HTMLAnchorElement>("a[data-pswp-gallery-item]");
  const intentOnly = Boolean(gallery.querySelector("[data-profile-photo-lightbox]"));
  const imageLoadCleanups: Array<() => void> = [];

  function updateImageDimensions() {
    links().forEach((anchor) => {
      const image = anchor.querySelector("img");
      if (!image) return;
      const update = () => {
        if (!image.naturalWidth || !image.naturalHeight) return;
        anchor.dataset.pswpWidth = String(image.naturalWidth);
        anchor.dataset.pswpHeight = String(image.naturalHeight);
      };
      if (image.complete) update();
      else {
        image.addEventListener("load", update, { once: true });
        imageLoadCleanups.push(() => image.removeEventListener("load", update));
      }
    });
  }

  function prepareLightbox(): Promise<PhotoSwipeLightbox | null> {
    if (lightbox) return Promise.resolve(lightbox);
    if (!pending) {
      pending = import("photoswipe/lightbox")
        .then(({ default: PhotoSwipeLightbox }) => {
          if (!active) return null;
          updateImageDimensions();
          const instance = new PhotoSwipeLightbox({
            gallery,
            children: "a[data-pswp-gallery-item]",
            pswpModule: () => import("photoswipe"),
            padding: { top: 56, bottom: 90, left: 16, right: 16 },
            closeTitle: "Zavrieť",
            zoomTitle: "Zväčšiť",
            arrowPrevTitle: "Predchádzajúca fotografia",
            arrowNextTitle: "Nasledujúca fotografia",
          });
          instance.on?.("uiRegister", () => {
            // PhotoSwipe owns keyboard trapping, Escape and restoring the
            // trigger. Name that same modal for screen readers; do not make a
            // second dialog or change the native fallback links.
            const dialog = instance.pswp?.element;
            dialog?.setAttribute("aria-label", links().length === 1 ? "Zväčšená fotografia" : "Galéria fotografií");
            dialog?.setAttribute("aria-modal", "true");
            instance.pswp?.ui?.registerElement({
              name: "psipedia-caption",
              order: 9,
              appendTo: "root",
              onInit: (element, pswp) => {
                const update = () => {
                  const link = pswp.currSlide?.data.element;
                  const caption = link?.getAttribute("data-pswp-caption") || link?.querySelector("img")?.alt || "";
                  element.textContent = caption;
                  element.hidden = !caption;
                };
                pswp.on("change", update);
                update();
              },
            });
          });
          instance.on?.("openingAnimationEnd", () => {
            const dialog = instance.pswp?.element;
            // PhotoSwipe can leave focus outside after a pointer open/reopen.
            // A modal must start with focus inside regardless of input method.
            if (dialog && !dialog.contains(document.activeElement)) {
              dialog.focus({ preventScroll: true });
            }
          });
          instance.init();
          lightbox = instance;
          return instance;
        })
        .catch(() => null)
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  }

  function onFirstClick(event: MouseEvent) {
    if (
      lightbox ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    if (!(event.target instanceof Element)) return;
    const anchor = event.target.closest<HTMLAnchorElement>("a[data-pswp-gallery-item]");
    if (
      !anchor ||
      !gallery.contains(anchor) ||
      anchor.hasAttribute("download") ||
      (anchor.target && anchor.target !== "_self" && anchor.target !== "_blank")
    )
      return;
    const index = Array.from(links()).indexOf(anchor);
    if (index < 0) return;
    event.preventDefault();
    void prepareLightbox().then((instance) => {
      if (!active) return;
      if (instance) instance.loadAndOpen(index);
      else window.location.assign(anchor.href);
    });
  }

  // Intercept only the first click before PhotoSwipe registers its own
  // delegated listener. After initialization its standard click handling wins.
  gallery.addEventListener("click", onFirstClick, true);
  const onIntent = () => {
    void prepareLightbox();
  };
  if (intentOnly) {
    gallery.addEventListener("pointerover", onIntent, { once: true });
    gallery.addEventListener("focusin", onIntent, { once: true });
  }
  const observer =
    !intentOnly && typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(
          (entries) => {
            if (!entries.some((entry) => entry.isIntersecting)) return;
            observer.disconnect();
            void prepareLightbox();
          },
          { rootMargin: "600px 0px" },
        )
      : null;
  // display:contents has no own layout box; observe the first real image link.
  if (observer) observer.observe(links().item(0) ?? gallery);
  else if (!intentOnly) void prepareLightbox();

  return () => {
    active = false;
    observer?.disconnect();
    gallery.removeEventListener("click", onFirstClick, true);
    gallery.removeEventListener("pointerover", onIntent);
    gallery.removeEventListener("focusin", onIntent);
    imageLoadCleanups.forEach((cleanup) => cleanup());
    if (lightbox) lightbox.destroy();
  };
}
