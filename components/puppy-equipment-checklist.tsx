"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { PublicActionButton } from "@/components/public-visual-system";
import { PublicChoiceInput } from "@/components/public-visual-system/public-form-controls";
import { PUPPY_EQUIPMENT_GROUPS, PUPPY_EQUIPMENT_STORAGE_KEY, parsePuppyEquipmentProgress, puppyEquipmentProgress } from "@/lib/puppy-equipment";
import styles from "./puppy-equipment.module.css";

const CHANGE_EVENT = "psipedia-puppy-equipment-changed";
const subscribe = (notify: () => void) => {
  const storage = (event: StorageEvent) => { if (event.key === PUPPY_EQUIPMENT_STORAGE_KEY || event.key === null) notify(); };
  window.addEventListener("storage", storage);
  window.addEventListener(CHANGE_EVENT, notify);
  return () => { window.removeEventListener("storage", storage); window.removeEventListener(CHANGE_EVENT, notify); };
};
function snapshot(): string | null {
  try { return window.localStorage.getItem(PUPPY_EQUIPMENT_STORAGE_KEY) ?? "[]"; } catch { return null; }
}
const serverSnapshot = () => undefined;
const hydrateSubscribe = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

export function PuppyEquipmentChecklist() {
  const ready = useSyncExternalStore(hydrateSubscribe, clientReady, serverReady);
  const raw = useSyncExternalStore<string | null | undefined>(subscribe, snapshot, serverSnapshot);
  const [session, setSession] = useState<string[] | null>(null);
  const [remainingOnly, setRemainingOnly] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const checklistRef = useRef<HTMLElement>(null);

  // The confirmation is inline, not modal. Give keyboard users a predictable
  // safe starting point; they can cancel or move to the destructive action.
  useLayoutEffect(() => {
    if (confirmReset) checklistRef.current?.querySelector<HTMLButtonElement>("[data-equipment-cancel]")?.focus();
  }, [confirmReset]);
  const ids = session ?? parsePuppyEquipmentProgress(raw);
  const checked = new Set(ids);
  const progress = puppyEquipmentProgress(ids);
  function save(next: string[]) {
    try {
      window.localStorage.setItem(PUPPY_EQUIPMENT_STORAGE_KEY, JSON.stringify(next));
      setSession(null);
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch { setSession(next); }
  }
  function focusFilter() {
    checklistRef.current?.querySelector<HTMLInputElement>("[data-equipment-filter]")?.focus();
  }
  function toggle(id: string, input: HTMLInputElement) {
    const latest = new Set(session ?? parsePuppyEquipmentProgress(snapshot()));
    if (latest.has(id)) {
      latest.delete(id);
    } else {
      latest.add(id);
      // The focused checkbox is about to disappear in the filtered view.
      // Move to the following item (or the preceding item at the end) while
      // it is still mounted. Never steal focus if a pointer did not focus it.
      if (remainingOnly && document.activeElement === input) {
        const choices = Array.from(checklistRef.current?.querySelectorAll<HTMLInputElement>("[data-equipment-item]") ?? []);
        const index = choices.indexOf(input);
        const destination = choices[index + 1] ?? choices[index - 1];
        if (destination && destination !== input) destination.focus();
        else focusFilter();
      }
    }
    save([...latest]);
  }
  function cancelReset() {
    const trigger = checklistRef.current?.querySelector<HTMLButtonElement>("[data-equipment-reset]");
    if (trigger && !trigger.disabled) trigger.focus();
    else focusFilter();
    setConfirmReset(false);
  }
  function reset() {
    // The trigger becomes disabled and the confirmation buttons unmount.
    // Keep focus on the still-available filter instead of losing it to body.
    focusFilter();
    save([]);
    setConfirmReset(false);
  }
  return <section ref={checklistRef} className={styles.checklist} aria-label="Zoznam výbavy" data-puppy-equipment>
    <div className={styles.summary}>
      <div className={styles.summaryTop}>
        <div><h2>Tvoja pripravenosť</h2><p role="status" aria-live="polite">{progress.done} z {progress.total} základných položiek pripravených · {progress.allDone} z {progress.allTotal} celkovo</p></div>
        <strong>{progress.percent} %</strong>
      </div>
      <progress className={styles.progress} max={progress.total} value={progress.done} aria-label="Pripravenosť základnej výbavy" />
      <p className={styles.note}>{ready && (session !== null || raw === null) ? "Ukladanie v prehliadači nie je dostupné. Zmeny zostanú iba počas tejto návštevy." : "Zoznam sa ukladá v tomto prehliadači. Bez registrácie; neprenáša sa medzi zariadeniami."}</p>
      <div className={styles.controls}>
        <label className={styles.filter}><PublicChoiceInput data-equipment-filter checked={remainingOnly} disabled={!ready} onChange={event => setRemainingOnly(event.target.checked)} /> Len nepripravené</label>
        <PublicActionButton data-equipment-reset variant="secondary" disabled={!ready || !ids.length} aria-expanded={confirmReset} aria-controls={confirmReset ? "equipment-reset-confirmation" : undefined} onClick={() => setConfirmReset(true)}>Vynulovať zoznam</PublicActionButton>
      </div>
      {confirmReset && <div id="equipment-reset-confirmation" className={styles.confirm} role="group" aria-label="Potvrdenie vynulovania" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); cancelReset(); } }}><p>Odstrániť všetky zaškrtnutia?</p><PublicActionButton variant="secondary" onClick={reset}>Áno, vynulovať</PublicActionButton><PublicActionButton data-equipment-cancel variant="secondary" onClick={cancelReset}>Zrušiť</PublicActionButton></div>}
    </div>
    <noscript><p>Na odškrtávanie a ukladanie zoznamu je potrebný JavaScript. Položky si môžeš prečítať aj bez neho.</p></noscript>
    <div className={styles.groups}>
      {PUPPY_EQUIPMENT_GROUPS.map(group => {
        const visible = group.items.filter(item => !remainingOnly || !checked.has(item.id));
        return <section className={styles.group} key={group.id} aria-labelledby={"equipment-" + group.id}>
          <div className={styles.groupHeading}><h3 id={"equipment-" + group.id}>{group.title}</h3><span>{group.items.filter(item => checked.has(item.id)).length}/{group.items.length}</span></div>
          {visible.length ? <ul>{visible.map(item => <li key={item.id}>
            <label className={styles.item} data-checked={checked.has(item.id)}>
              <PublicChoiceInput data-equipment-item checked={checked.has(item.id)} disabled={!ready} onChange={event => toggle(item.id, event.currentTarget)} />
              <span><strong>{item.title}</strong>{item.optional && <span className={styles.optional}>Voliteľné</span>}<small>{item.hint}</small></span>
            </label>
          </li>)}</ul> : <p className={styles.note}>Všetko pripravené.</p>}
        </section>;
      })}
    </div>
    {progress.done === progress.total && <p className={styles.complete} role="status">Základnú výbavu máš pripravenú. Prispôsob ju potrebám svojho šteniatka.</p>}
  </section>;
}
