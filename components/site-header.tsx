"use client";

import { PublicTextInput } from "@/components/public-visual-system/public-form-controls";
import { LazyPublicSearchSuggestions } from "./lazy-public-search-suggestions";
import Link from "next/link";
import { FormEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { PublicHeaderNavigationItem } from "@/lib/public-header-navigation";
import { BookmarkIcon, ChevronDownIcon, CloseIcon, MenuIcon, PawMark, SearchIcon } from "./icons";
import { readFavorites, subscribeFavorites } from "@/lib/public-favorites";
import { NavigationProgress } from "./navigation-progress";
import styles from "./site-header.module.css";
import { MobileQuickNavigation } from "./mobile-quick-navigation";

function isPathActive(pathname: string, href: string) {
  if (href === "/pomoc-psom" && (pathname === "/organizacie" || pathname.startsWith("/organizacie/"))) return true;
  return pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
}

export function SiteHeader({
  navigationItems,
  partnerAuthenticated,
}: {
  navigationItems: PublicHeaderNavigationItem[];
  partnerAuthenticated: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchError, setSearchError] = useState("");
  const [favoriteCount, setFavoriteCount] = useState(0);
  const [openDesktopMenu, setOpenDesktopMenu] = useState<string | null>(null);
  const [openMobileMenu, setOpenMobileMenu] = useState<string | null>(null);
  const [dogNameDays, setDogNameDays] = useState<string[]>([]);
  const [currentDateLabel, setCurrentDateLabel] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const searchDialogRef = useRef<HTMLDivElement>(null);
  const searchReturnFocusRef = useRef<HTMLButtonElement | null>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const menuReturnFocusRef = useRef<HTMLButtonElement | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const suppressMenuFocus = useRef(false);
  const pathname = usePathname();
  // The public header persists in the shared root layout on Admin routes.
  // Keep Admin keyboard shortcuts and overlays exclusively in Admin.
  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");
  const partnerHref = partnerAuthenticated ? "/partner" : "/partner/prihlasenie";
  const partnerLabel = "Partner účet";
  const nav = navigationItems;


  useEffect(() => {
    if (isAdminRoute) return;
    function openWithKeyboard(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchReturnFocusRef.current = searchTriggerRef.current;
        setMenuOpen(false);
        setOpenMobileMenu(null);
        setSearchError("");
        setSearchOpen((current) => !current);
      }
    }
    window.addEventListener("keydown", openWithKeyboard);
    return () => window.removeEventListener("keydown", openWithKeyboard);
  }, [isAdminRoute]);

  useEffect(() => {
    const trigger = searchTriggerRef.current;
    if (!trigger) return;
    trigger.setAttribute("data-search-ready", "true");
    return () => { trigger.removeAttribute("data-search-ready"); };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setOpenDesktopMenu(null);
      setOpenMobileMenu(null);
      setMenuOpen(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  // Mobile page navigation uses the browser's native history gestures.
  // Do not register document-level swipe listeners: on iOS Chrome they can
  // compete with back/forward and unexpectedly open Chrome's New Tab page.

  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;

    const root = document.documentElement;
    const property = "--psipedia-sticky-header-height";
    const masthead = header.querySelector<HTMLElement>("[data-header-masthead]");
    const desktopBand = header.querySelector<HTMLElement>("[data-header-nav-band]");
    const update = () => {
      // Exclude the expanded mobile menu: measuring the whole header would
      // feed its own height back into the menu's viewport constraint.
      const mastheadHeight = masthead?.getBoundingClientRect().height ?? 0;
      const bandHeight = desktopBand?.getBoundingClientRect().height ?? 0;
      const borderHeight = Number.parseFloat(getComputedStyle(header).borderBottomWidth) || 0;
      root.style.setProperty(property, `${Math.ceil(mastheadHeight + bandHeight + borderHeight)}px`);
    };
    update();

    const observer = new ResizeObserver(update);
    if (masthead) observer.observe(masthead);
    if (desktopBand) observer.observe(desktopBand);
    return () => {
      observer.disconnect();
      root.style.removeProperty(property);
    };
  }, []);

  useLayoutEffect(() => {
    const hash = window.location.hash;
    if (!hash) return;

    let id = hash.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      // Keep the raw fragment if it is not valid URI encoding.
    }

    const target = document.getElementById(id);
    if (!target) return;

    // Browsers can perform initial fragment scrolling before the hydrated
    // header and calendar settle. Preserve the native anchor, then correct only
    // the events results target after the initial calendar layout stabilizes.
    target.scrollIntoView({ block: "start" });
    const frame = window.requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
    const eventsTimer = id === "events-list" ? window.setTimeout(() => {
      if (window.location.hash !== "#events-list" || !target.isConnected) return;
      const margin = Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
      const header = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue("--psipedia-sticky-header-height"),
      ) || 76;
      const preferredTop = Math.max(104, margin, header + 16);
      const currentTop = target.getBoundingClientRect().top;
      // Only intervene when the results are hidden by the sticky header or
      // the anchor did not scroll at all; leave intentional user scroll alone.
      if (currentTop < preferredTop - 8 || currentTop > window.innerHeight) {
        window.scrollTo({
          top: Math.max(0, window.scrollY + currentTop - preferredTop),
          behavior: "instant",
        });
      }
    }, 250) : null;
    return () => {
      window.cancelAnimationFrame(frame);
      if (eventsTimer !== null) window.clearTimeout(eventsTimer);
    };
  }, [pathname]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!headerRef.current?.contains(event.target as Node)) {
        setOpenDesktopMenu(null);
        setOpenMobileMenu(null);
        setMenuOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpenDesktopMenu((current) => {
        if (current) {
          suppressMenuFocus.current = true;
          headerRef.current?.querySelector<HTMLButtonElement>(`[data-menu-toggle="${current}"]`)?.focus();
          queueMicrotask(() => { suppressMenuFocus.current = false; });
        }
        return null;
      });
      setOpenMobileMenu(null);
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    function updateCount() {
      setFavoriteCount(readFavorites().length);
    }
    updateCount();
    return subscribeFavorites(updateCount);
  }, []);

  useEffect(() => {
    const formatter = new Intl.DateTimeFormat("sk-SK", {
      timeZone: "Europe/Bratislava",
      day: "numeric",
      month: "long",
      year: "numeric",
    });

    function updateCurrentDate() {
      setCurrentDateLabel(formatter.format(new Date()));
    }

    updateCurrentDate();
    const timer = window.setInterval(updateCurrentDate, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    let lastSuccessfulFetch = 0;
    let lastDateKey = "";
    const dateFormatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Bratislava",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });

    async function updateDogNameDay() {
      // The content changes at most daily in the usual case. Keep a five-minute
      // editorial freshness window and always refresh after Bratislava midnight.
      // Hidden tabs should never poll D1-backed endpoints.
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      const dateKey = dateFormatter.format(new Date(now));
      if (lastDateKey === dateKey && now - lastSuccessfulFetch < 5 * 60_000) return;
      try {
        const response = await fetch("/api/name-days/today", { cache: "no-store" });
        if (!response.ok) throw new Error("name-day lookup failed");
        const payload = await response.json() as { names?: unknown };
        const next = Array.isArray(payload.names)
          ? payload.names.flatMap((value) => {
              const name = typeof value === "string" ? value.trim() : "";
              return name ? [name] : [];
            })
          : [];
        if (active) {
          lastSuccessfulFetch = Date.now();
          lastDateKey = dateKey;
          setDogNameDays((current) => current.join("\u0000") === next.join("\u0000") ? current : next);
        }
      } catch {
        if (active) setDogNameDays([]);
      }
    }

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void updateDogNameDay();
    };
    void updateDogNameDay();
    const timer = window.setInterval(() => { void updateDogNameDay(); }, 60_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    // At the top of the page the name-day strip can push the sticky header
    // below the viewport edge. After scrolling it sticks to 0 instead.
    // Measure the actual menu entry point without locking document scrolling.
    const root = document.documentElement;
    const masthead = headerRef.current?.querySelector<HTMLElement>("[data-header-masthead]");
    const update = () => {
      // Browser scrollIntoView may scroll the document while selecting a link
      // in the drawer. Do not treat that incidental repositioning as dismissal.
      const bottom = masthead?.getBoundingClientRect().bottom ?? 68;
      root.style.setProperty("--psipedia-mobile-menu-top", `${Math.ceil(Math.max(0, bottom))}px`);
    };
    function closeOnOutsideWheel(event: WheelEvent) {
      if (mobileMenuRef.current?.contains(event.target as Node)) return;
      setOpenMobileMenu(null);
      setMenuOpen(false);
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    document.addEventListener("wheel", closeOnOutsideWheel, { passive: true });
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("wheel", closeOnOutsideWheel);
      root.style.removeProperty("--psipedia-mobile-menu-top");
    };
  }, [menuOpen]);

  // Scroll the navigation naturally; only the separate bottom grabber owns
  // upward/downward dismissal. No swipe listeners on links or the scrollable list.
  useEffect(() => {
    if (!menuOpen) return;
    const menu = mobileMenuRef.current;
    const nav = menu?.querySelector<HTMLElement>("nav");
    const grip = menu?.querySelector<HTMLButtonElement>(":scope > [data-menu-dismiss-grip]");
    if (!menu || !nav || !grip) return;
    const drawer = menu;
    nav.scrollTop = 0;
    let startY: number | null = null;
    let distance = 0;

    const reset = () => {
      startY = null;
      distance = 0;
      drawer.style.transition = "transform 180ms ease";
      drawer.style.transform = "";
    };
    function onStart(event: globalThis.TouchEvent) {
      if (event.touches.length !== 1) return;
      startY = event.touches[0].clientY;
      distance = 0;
      drawer.style.transition = "none";
    }
    function onMove(event: globalThis.TouchEvent) {
      if (startY === null || event.touches.length !== 1) return;
      distance = Math.max(-180, Math.min(180, event.touches[0].clientY - startY));
      if (event.cancelable) event.preventDefault();
      drawer.style.transform = "translate3d(0," + distance + "px,0)";
    }
    function onEnd() {
      const close = startY !== null && Math.abs(distance) >= 60;
      reset();
      if (close) {
        setOpenMobileMenu(null);
        setMenuOpen(false);
        menuReturnFocusRef.current?.focus();
      }
    }
    grip.addEventListener("touchstart", onStart, { passive: true });
    grip.addEventListener("touchmove", onMove, { passive: false });
    grip.addEventListener("touchend", onEnd, { passive: true });
    grip.addEventListener("touchcancel", reset, { passive: true });
    return () => {
      grip.removeEventListener("touchstart", onStart);
      grip.removeEventListener("touchmove", onMove);
      grip.removeEventListener("touchend", onEnd);
      grip.removeEventListener("touchcancel", reset);
      drawer.style.transition = "";
      drawer.style.transform = "";
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const menu = mobileMenuRef.current;
    const trigger = menuReturnFocusRef.current;
    if (!menu || !trigger) return;

    const menuElement = menu;
    const menuTrigger = trigger;
    function focusableMenuItems() {
      return Array.from(menuElement.querySelectorAll<HTMLElement>('a[href], button:not([disabled]):not([tabindex="-1"])'))
        .filter((element) => element.offsetParent !== null && !element.closest("[inert]"));
    }

    function onMenuKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (openMobileMenu) {
          const submenuToggle = menuElement.querySelector<HTMLButtonElement>(`[aria-controls="mobile-submenu-${openMobileMenu}"]`);
          setOpenMobileMenu(null);
          submenuToggle?.focus();
          return;
        }
        setMenuOpen(false);
        menuTrigger.focus();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusableMenuItems();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (active === trigger) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (!items.includes(active as HTMLElement)) {
        event.preventDefault();
        menuTrigger.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        menuTrigger.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        menuTrigger.focus();
      }
    }

    document.addEventListener("keydown", onMenuKeyDown);
    return () => document.removeEventListener("keydown", onMenuKeyDown);
  }, [menuOpen, openMobileMenu]);

  useEffect(() => {
    if (!searchOpen || isAdminRoute) return;
    const previous = document.body.style.overflow;
    const trigger = searchReturnFocusRef.current;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setSearchOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = searchDialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('input, button:not([disabled]), a[href]'))
        .filter((element) => element.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKeyDown);
      // The drawer can be closed/inert or the layout can change while the
      // search is open. Never restore keyboard focus to a hidden opener.
      queueMicrotask(() => {
        const visible = (element: HTMLButtonElement | null) =>
          Boolean(element && document.body.contains(element) && element.offsetParent !== null && !element.closest("[inert]"));
        const destination = visible(trigger) ? trigger : searchTriggerRef.current;
        if (visible(destination)) destination?.focus();
      });
    };
  }, [searchOpen, isAdminRoute]);

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    const clean = query.trim();
    if (clean.length < 2) {
      setSearchError("Zadaj aspoň dva znaky.");
      inputRef.current?.focus();
      return;
    }
    setSearchError("");
    window.location.href = `/hladat?q=${encodeURIComponent(clean)}`;
  }

  function openSearch(trigger?: HTMLButtonElement) {
    // Opening from the mobile drawer immediately hides that drawer. Return
    // to the persistent header search button, not its now-inert inner opener.
    searchReturnFocusRef.current = trigger && !mobileMenuRef.current?.contains(trigger)
      ? trigger : searchTriggerRef.current;
    setSearchError("");
    setOpenMobileMenu(null);
    setMenuOpen(false);
    setSearchOpen(true);
  }

  function menuButton(className: string) {
    return (
      <button
        className={`icon-button menu-trigger ${className}`}
        type="button"
        onClick={(event) => {
          menuReturnFocusRef.current = event.currentTarget;
          setMenuOpen((value) => {
            if (value) setOpenMobileMenu(null);
            return !value;
          });
        }}
        aria-expanded={menuOpen}
        aria-controls="mobile-menu"
        aria-label={menuOpen ? "Zavrieť menu" : "Otvoriť menu"}
      >
        {menuOpen ? <CloseIcon /> : <MenuIcon />}
      </button>
    );
  }

  if (pathname === "/autorizacia/eshop") return null;
  return (
    <>
      <nav aria-label="Rýchla navigácia">
        <a className="skip-link" href="#obsah">Preskočiť na obsah</a>
      </nav>
      {dogNameDays.length > 0 ? (
        <Link href="/psie-meniny" className={styles.mobileNameDay} data-mobile-name-day aria-label="Otvoriť kalendár psích menín">
          <span>Psie meniny</span>
          <strong>{dogNameDays.join(", ")}</strong>
          {currentDateLabel ? <i className={styles.nameDayDivider} aria-hidden="true" /> : null}
          {currentDateLabel ? <time className={styles.currentDate}>{currentDateLabel}</time> : null}
        </Link>
      ) : null}

      <header className="site-header" ref={headerRef}>
        <div className={`header-inner shell public-shell ${styles.masthead}`} data-header-masthead>
          <div className={styles.mobileNavControls}>
            {menuButton(styles.mobileLeftTrigger)}
          </div>
          <div className={styles.brandCluster}>
            <Link href="/" className="brand" aria-label="Psipedia.sk – domov" data-header-brand>
              <span className="brand-mark"><PawMark size={29} /></span>
              <span>psi<span>pedia</span><small>.sk</small></span>
            </Link>
          </div>

          {dogNameDays.length > 0 ? (
            <Link href="/psie-meniny" className={styles.desktopNameDay} data-header-secondary aria-label="Otvoriť kalendár psích menín">
              <span>Psie meniny</span>
              <strong>{dogNameDays.join(", ")}</strong>
              {currentDateLabel ? <i className={styles.nameDayDivider} aria-hidden="true" /> : null}
              {currentDateLabel ? <time className={styles.currentDate}>{currentDateLabel}</time> : null}
            </Link>
          ) : null}

          <div className="header-actions">
            <Link href="/kontakt" className="header-contact-link">Kontakt</Link>
            <Link href={partnerHref} prefetch={false} className="header-contact-link" data-partner-login-entry>{partnerLabel}</Link>
            <button ref={searchTriggerRef} className="icon-button search-trigger" type="button" onClick={(event) => openSearch(event.currentTarget)} aria-label="Otvoriť vyhľadávanie" aria-haspopup="dialog" aria-expanded={searchOpen && !isAdminRoute} data-search-ready="false">
              <SearchIcon />
              <span>Hľadať</span>
            </button>
            <Link href="/oblubene" className="icon-button favorites-link" aria-label={`Obľúbené články${favoriteCount ? `: ${favoriteCount}` : ""}`}>
              <BookmarkIcon />
              {favoriteCount > 0 && <b>{favoriteCount}</b>}
            </Link>
            {menuButton(styles.menuRightTrigger)}
          </div>
        </div>

        <div className={styles.desktopNavBand} data-header-nav-band>
          <nav className={`desktop-nav ${styles.desktopNav}`} aria-label="Hlavná navigácia">
            {nav.map((item) => item.children.length ? (
              <div
                className={`nav-group ${openDesktopMenu === item.id ? "is-open" : ""}`}
                key={item.id}
                onMouseEnter={() => setOpenDesktopMenu(item.id)}
                onMouseLeave={(event) => {
                  if (!event.currentTarget.contains(document.activeElement)) setOpenDesktopMenu(null);
                }}
                onFocusCapture={() => {
                  if (!suppressMenuFocus.current) setOpenDesktopMenu(item.id);
                }}
                onBlurCapture={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpenDesktopMenu(null);
                }}
              >
                <Link
                  href={item.href}
                  className={item.className}
                  title={item.title}
                  data-active={isPathActive(pathname, item.href) ? "true" : undefined}
                  aria-current={pathname === item.href ? "page" : undefined}
                  onClick={() => setOpenDesktopMenu(null)}
                >{item.label}</Link>
                <button
                  type="button"
                  className="nav-submenu-toggle"
                  data-menu-toggle={item.id}
                  aria-label={`${openDesktopMenu === item.id ? "Zavrieť" : "Otvoriť"} podmenu ${item.label}`}
                  aria-expanded={openDesktopMenu === item.id}
                  aria-controls={`desktop-submenu-${item.id}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setOpenDesktopMenu((current) => current === item.id ? null : item.id)}
                ><ChevronDownIcon className={styles.navChevron} /></button>
                <div id={`desktop-submenu-${item.id}`} className="nav-submenu" inert={openDesktopMenu !== item.id}>
                  {item.children.map((child) => <Link href={child.href} key={child.id} data-active={isPathActive(pathname, child.href) ? "true" : undefined} aria-current={pathname === child.href ? "page" : undefined} onClick={() => setOpenDesktopMenu(null)}>{child.label}</Link>)}
                </div>
              </div>
            ) : <Link href={item.href} className={item.className} title={item.title} key={item.id} data-active={isPathActive(pathname, item.href) ? "true" : undefined} aria-current={pathname === item.href ? "page" : undefined}>{item.label}</Link>)}
          </nav>
        </div>

        <div ref={mobileMenuRef} id="mobile-menu" className={`mobile-menu ${menuOpen ? "is-open" : ""} ${styles.mobileMenuShell}`} aria-hidden={!menuOpen} inert={!menuOpen}>
          <nav className="shell public-shell" aria-label="Mobilná navigácia">
            {nav.map((item) => (
              <div className={`mobile-nav-group ${openMobileMenu === item.id ? "is-open" : ""}`} key={item.id}>
                <div className="mobile-nav-parent">
                  <Link href={item.href} className={item.className} title={item.title} data-active={isPathActive(pathname, item.href) ? "true" : undefined} aria-current={pathname === item.href ? "page" : undefined} onClick={() => setMenuOpen(false)}>{item.label}</Link>
                  {item.children.length > 0 && (
                    <button
                      type="button"
                      className="mobile-submenu-toggle"
                      aria-label={`${openMobileMenu === item.id ? "Zavrieť" : "Otvoriť"} podmenu ${item.label}`}
                      aria-expanded={openMobileMenu === item.id}
                      aria-controls={`mobile-submenu-${item.id}`}
                      onClick={() => setOpenMobileMenu((current) => current === item.id ? null : item.id)}
                    ><ChevronDownIcon className={styles.navChevron} /></button>
                  )}
                </div>
                {item.children.length > 0 && (
                  <div
                    id={`mobile-submenu-${item.id}`}
                    className="mobile-nav-children"
                    aria-hidden={openMobileMenu !== item.id}
                    inert={openMobileMenu !== item.id}
                  >
                    <div>{item.children.map((child) => <Link href={child.href} key={child.id} data-active={isPathActive(pathname, child.href) ? "true" : undefined} aria-current={pathname === child.href ? "page" : undefined} onClick={() => setMenuOpen(false)}>{child.label}</Link>)}</div>
                  </div>
                )}
              </div>
            ))}
            <div className={styles.mobileUtilityLinks}><Link href="/kontakt" className="mobile-contact-link" onClick={() => setMenuOpen(false)}>Kontakt</Link><Link href={partnerHref} prefetch={false} className="mobile-contact-link" data-partner-login-entry onClick={() => setMenuOpen(false)}>{partnerLabel}</Link></div>
            <button type="button" onClick={(event) => openSearch(event.currentTarget)}><SearchIcon /> Hľadať na Psipedii</button>
          </nav>
          <button
            type="button"
            className={styles.menuDismissGrip}
            data-menu-dismiss-grip
            onClick={() => {
              setOpenMobileMenu(null);
              setMenuOpen(false);
              menuReturnFocusRef.current?.focus();
            }}
            aria-label="Zavrieť navigačné menu"
            title="Potiahni nahor alebo nadol, prípadne klepni pre zatvorenie"
          >
            <span aria-hidden="true" />
          </button>
        </div>
        <NavigationProgress />
      </header>

      <MobileQuickNavigation pathname={pathname} obscured={menuOpen || searchOpen} />

      {menuOpen && (
        <button
          type="button"
          className={styles.mobileMenuBackdrop}
          onClick={() => { setOpenMobileMenu(null); setMenuOpen(false); }}
          aria-label="Zavrieť navigáciu klepnutím mimo menu"
        />
      )}

      {searchOpen && !isAdminRoute && (
        <div ref={searchDialogRef} className="search-modal" role="dialog" aria-modal="true" aria-label="Vyhľadávanie">
          <button className="search-backdrop" type="button" onClick={() => setSearchOpen(false)} aria-label="Zavrieť vyhľadávanie" />
          <div className="search-panel">
            <div className="search-panel-head">
              <span>Čo potrebuješ nájsť?</span>
              <button className="icon-button" type="button" onClick={() => setSearchOpen(false)} aria-label="Zavrieť"><CloseIcon /></button>
            </div>
            <form className="search-form" data-public-search-ui="main" role="search" onSubmit={submitSearch}>
              <span className="public-search-entry">
                <span className="public-search-icon" aria-hidden="true"><SearchIcon size={21} /></span>
                <PublicTextInput appearance="context"
                ref={inputRef}
                value={query}
                onChange={(event) => { setQuery(event.target.value); setSearchError(""); }}
                autoComplete="off"
                aria-invalid={Boolean(searchError)}
                aria-describedby={searchError ? "header-search-validation" : undefined}
                maxLength={120}
                placeholder="Skús „veterinár v Trnave“, „labrador“…"
                aria-label="Hľadaný výraz"
                />
              </span>
              <button type="submit">Hľadať</button>
            </form>
            {searchError && <p id="header-search-validation" className={styles.searchValidation} role="alert">{searchError}</p>}
            <LazyPublicSearchSuggestions
              query={query}
              enabled={searchOpen}
              mode="modal"
              inputRef={inputRef}
              onNavigate={() => setSearchOpen(false)}
            />
          </div>
        </div>
      )}
    </>
  );
}
