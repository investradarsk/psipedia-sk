"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import shell from "./admin-shell.module.css";
import styles from "./admin-notification-preview.module.css";

type View = "unread" | "history";
type Entry = { key: string; title: string; source: string; date: string; href: string };
type Preview = { availability: "OK" | "EMPTY" | "PARTIAL" | "UNAVAILABLE"; items: Entry[] };
type State = { status: "loading" } | { status: "error" } | { status: "ready"; preview: Preview };

const subscribeToHydration = () => () => {};
const clientReady = () => true;
const serverPending = () => false;


function unmodifiedClick(event: MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
}

export function AdminNotificationPreview({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  const labelId = useId();
  const panelId = useId();
  const headingId = useId();
  const trigger = useRef<HTMLAnchorElement>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const hydrated = useSyncExternalStore(subscribeToHydration, clientReady, serverPending);
  const [panelTop, setPanelTop] = useState(66);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("unread");
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<State>({ status: "loading" });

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

  function openPanel(event: MouseEvent<HTMLAnchorElement>) {
    if (!hydrated || !unmodifiedClick(event) || typeof HTMLDialogElement === "undefined"
      || typeof HTMLDialogElement.prototype.showModal !== "function") return;
    event.preventDefault();
    if (open) return;
    const top = Math.min(event.currentTarget.getBoundingClientRect().bottom + 8, Math.max(8, window.innerHeight - 160));
    setPanelTop(Math.round(top));
    setView("unread");
    setState({ status: "loading" });
    setOpen(true);
  }

  function closePanel() {
    panel.current?.close();
  }

  function chooseView(next: View) {
    if (next === view) return;
    setState({ status: "loading" });
    setView(next);
  }

  function outsideClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.currentTarget !== event.target) return;
    const box = event.currentTarget.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closePanel();
  }

  const unavailable = state.status === "ready" && state.preview.availability === "UNAVAILABLE";
  return (
    <>
      <Link ref={trigger} href="/admin/operations" prefetch={false}
        className={shell.notificationLink} aria-labelledby={labelId} title="Otvoriť upozornenia"
        data-testid="admin-notification-bell" data-admin-notification-ready={hydrated ? "true" : undefined}
        aria-controls={open ? panelId : undefined} aria-haspopup={hydrated ? "dialog" : undefined}
        aria-expanded={hydrated ? open : undefined} onClick={openPanel}>
        {icon}
        <span id={labelId}>{children}</span>
      </Link>
      {open && <dialog ref={panel} id={panelId} aria-labelledby={headingId} className={styles.panel}
        onClose={() => { setOpen(false); trigger.current?.focus(); }} onClick={outsideClick}>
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
      </dialog>}
    </>
  );
}
