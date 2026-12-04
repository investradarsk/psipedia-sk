"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import styles from "./admin-notification-preview.module.css";

type View = "unread" | "history";
type Entry = { key: string; title: string; source: string; date: string; href: string };
type Preview = { availability: "OK" | "EMPTY" | "PARTIAL" | "UNAVAILABLE"; items: Entry[] };
type State = { status: "loading" } | { status: "error" } | { status: "ready"; preview: Preview };

const bellSelector = 'a[data-testid="admin-notification-bell"]';

function unmodifiedClick(event: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
}

export function AdminNotificationPreview() {
  const panelId = useId();
  const headingId = useId();
  const trigger = useRef<HTMLAnchorElement | null>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const [panelTop, setPanelTop] = useState(66);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("unread");
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    if (typeof HTMLDialogElement === "undefined" || typeof HTMLDialogElement.prototype.showModal !== "function") return;
    const topbar = document.querySelector<HTMLElement>("[data-admin-shell] [data-admin-topbar]");
    if (!topbar) return;
    function annotateBell() {
      const bell = topbar?.querySelector<HTMLAnchorElement>(bellSelector);
      if (!bell) return;
      bell.dataset.adminNotificationReady = "true";
      bell.setAttribute("aria-haspopup", "dialog");
      bell.setAttribute("aria-expanded", String(open));
      if (open) bell.setAttribute("aria-controls", panelId);
      else bell.removeAttribute("aria-controls");
    }
    const observer = new MutationObserver(annotateBell);
    observer.observe(topbar, { childList: true, subtree: true });
    annotateBell();

    function openFromBell(event: MouseEvent) {
      if (event.defaultPrevented || !unmodifiedClick(event) || !(event.target instanceof Element)) return;
      const bell = event.target.closest<HTMLAnchorElement>(bellSelector);
      if (!bell || !topbar?.contains(bell)) return;
      event.preventDefault();
      if (open) return;
      trigger.current = bell;
      const top = Math.min(bell.getBoundingClientRect().bottom + 8, Math.max(8, window.innerHeight - 160));
      setPanelTop(Math.round(top));
      setView("unread");
      setState({ status: "loading" });
      setOpen(true);
    }
    topbar.addEventListener("click", openFromBell, true);
    return () => {
      observer.disconnect();
      topbar.removeEventListener("click", openFromBell, true);
      const bell = topbar.querySelector<HTMLAnchorElement>(bellSelector);
      bell?.removeAttribute("data-admin-notification-ready");
      bell?.removeAttribute("aria-haspopup");
      bell?.removeAttribute("aria-expanded");
      bell?.removeAttribute("aria-controls");
    };
  }, [open, panelId]);

  useEffect(() => {
    const dialog = panel.current;
    if (!open || !dialog || dialog.open) return;
    dialog.style.setProperty("--notification-top", panelTop + "px");
    dialog.showModal();
  }, [open, panelTop]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/admin/attention/preview?view=" + view, {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error("Nepodarilo sa načítať upozornenia.");
        const preview: Preview = await response.json();
        if (!controller.signal.aborted) setState({ status: "ready", preview });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [open, view, retry]);

  function closePanel() {
    panel.current?.close();
  }

  function chooseView(next: View) {
    if (next === view) return;
    setState({ status: "loading" });
    setView(next);
  }

  function outsideClick(event: ReactMouseEvent<HTMLDialogElement>) {
    if (event.currentTarget !== event.target) return;
    const box = event.currentTarget.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closePanel();
  }

  const unavailable = state.status === "ready" && state.preview.availability === "UNAVAILABLE";
  return (
    open ? <dialog ref={panel} id={panelId} aria-labelledby={headingId} className={styles.panel}
      onClose={() => {
        setOpen(false);
        const bell = trigger.current?.isConnected ? trigger.current : document.querySelector<HTMLAnchorElement>(bellSelector);
        bell?.focus();
      }} onClick={outsideClick}>
        <div className={styles.content}>
          <div className={styles.heading}>
            <h2 id={headingId}>Upozornenia</h2>
            <button type="button" onClick={closePanel}>Zavrieť</button>
          </div>
          <div className={styles.tabs} role="group" aria-label="Zobrazenie upozornení">
            <button type="button" aria-pressed={view === "unread"} onClick={() => chooseView("unread")}>Neprečítané</button>
            <button type="button" aria-pressed={view === "history"} onClick={() => chooseView("history")}>História</button>
          </div>
          <div aria-busy={state.status === "loading"} aria-live="polite">
            {state.status === "loading" && <p>Načítavajú sa upozornenia…</p>}
            {(state.status === "error" || unavailable) && (
              <>
                <p>Upozornenia sa momentálne nedajú načítať.</p>
                <button type="button" onClick={() => { setState({ status: "loading" }); setRetry(value => value + 1); }}>Skúsiť znova</button>
              </>
            )}
            {state.status === "ready" && !unavailable && (
              <>
                {state.preview.availability === "PARTIAL" && <p>Niektoré zdroje nie sú dostupné.</p>}
                {state.preview.items.length ? (
                  <ul aria-label={view === "history" ? "Položky histórie" : "Neprečítané upozornenia"}>
                    {state.preview.items.map(item => (
                      <li key={item.key}>
                        <Link className={styles.row} prefetch={false} href={item.href}
                          onClick={event => { if (unmodifiedClick(event)) closePanel(); }}>
                          <strong>{item.title}</strong>
                          <span className={styles.meta}>{item.source}
                            {Number.isFinite(Date.parse(item.date)) && <> · <time dateTime={item.date}>{new Date(item.date).toLocaleString("sk-SK", { timeZone: "Europe/Bratislava", dateStyle: "medium", timeStyle: "short" })}</time></>}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : <p>{view === "history" ? "História je zatiaľ prázdna." : "Žiadne neprečítané upozornenia."}</p>}
              </>
            )}
          </div>
          <Link className={styles.footerLink} prefetch={false}
            href={view === "history" ? "/admin/operations?view=history#centrum-pozornosti" : "/admin/operations"}
            onClick={event => { if (unmodifiedClick(event)) closePanel(); }}>
            {view === "history" ? "Otvoriť celú históriu" : "Otvoriť všetky upozornenia"}
          </Link>
        </div>
    </dialog> : null
  );
}
