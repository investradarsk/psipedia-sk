"use client";
import { useState } from "react";
import {
  emptyLaunchDraft,
  makeShopLegalDrafts,
  exportShopLegalDrafts,
  SHOP_LAUNCH_FIELDS,
  SHOP_LAUNCH_CHECKS,
  SHOP_LEGAL_SOURCES,
  type LaunchDraft,
} from "@/lib/shop-private-launch";
import styles from "./admin-shop-launch-checklist.module.css";

export function AdminShopLaunchChecklist() {
  const [fields, setFields] = useState<LaunchDraft>(emptyLaunchDraft);
  const [checked, setChecked] = useState<string[]>([]);
  const [selected, setSelected] = useState("obchodne-podmienky");
  const docs = makeShopLegalDrafts(fields);
  const current = docs.find((doc) => doc.id === selected) ?? docs[0];
  const missing = SHOP_LAUNCH_FIELDS.filter(([key]) => !fields[key].trim());
  function download() {
    const blob = new Blob([exportShopLegalDrafts(fields)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "psipedia-eshop-pracovne-navrhy.txt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <details className={styles.panel}>
      <summary>Príprava spustenia · obchodné a právne dokumenty</summary>
      <p className={styles.notice}>
        <strong>Obchod nie je spustený.</strong> Ide o pracovné návrhy, nie schválené podmienky
        predaja. Údaje a zaškrtnutia sú len v pamäti tejto stránky, po obnovení zmiznú. Predajcu ani
        overenie práva nevymýšľame.
      </p>
      <div className={styles.overview}>
        <div>
          <span>Vyplnené pracovné údaje</span>
          <strong>
            {SHOP_LAUNCH_FIELDS.length - missing.length} / {SHOP_LAUNCH_FIELDS.length}
          </strong>
        </div>
        <div>
          <span>Manuálne skontrolované body</span>
          <strong>
            {checked.length} / {SHOP_LAUNCH_CHECKS.length}
          </strong>
        </div>
        <div>
          <span>Stav obchodu</span>
          <strong>Neverejný</strong>
        </div>
      </div>
      <section className={styles.section}>
        <h3>Údaje pre dokumenty</h3>
        <p>
          Vyplň až potvrdené údaje. Neuvádzaj prihlasovacie údaje, API kľúče ani platobné karty.
        </p>
        <div className={styles.fields}>
          {SHOP_LAUNCH_FIELDS.map(([key, label]) => (
            <label key={key}>
              {label}
              <textarea
                rows={
                  key === "retention" ||
                  key === "processors" ||
                  key === "cookies" ||
                  key === "delivery"
                    ? 3
                    : 1
                }
                maxLength={1500}
                value={fields[key]}
                placeholder="Zatiaľ nepotvrdené"
                onChange={(event) => setFields((old) => ({ ...old, [key]: event.target.value }))}
              />
            </label>
          ))}
        </div>
      </section>
      <section className={styles.section}>
        <h3>Pracovné návrhy pre e-shop</h3>
        <div className={styles.docTabs} aria-label="Dokumenty e-shopu">
          {docs.map((doc) => (
            <button
              type="button"
              key={doc.id}
              aria-pressed={doc.id === current.id}
              onClick={() => setSelected(doc.id)}
            >
              {doc.title}
            </button>
          ))}
        </div>
        <label>
          {current.title} – náhľad návrhu
          <textarea className={styles.document} aria-label={`${current.title} – náhľad návrhu`} readOnly rows={15} value={current.body} />
        </label>
        <button type="button" className={styles.primary} onClick={download}>
          Stiahnuť všetky pracovné návrhy (.txt)
        </button>
        <p>
          Pred zverejnením ich prispôsobíme predajcovi, skutočnej pokladni a dodávateľom a dáme na
          právnu kontrolu. Pri predaji mimo Slovenska overíme aj príslušné cezhraničné povinnosti.
        </p>
      </section>
      <section className={styles.section}>
        <h3>Kontrolný zoznam pred spustením</h3>
        <p>
          Označenie je iba pracovná kontrola, nič neaktivuje ani nepotvrdzuje súlad s predpismi.
        </p>
        <div className={styles.checks}>
          {SHOP_LAUNCH_CHECKS.map(([key, title, description]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={checked.includes(key)}
                onChange={(event) =>
                  setChecked((old) =>
                    event.target.checked
                      ? [...new Set([...old, key])]
                      : old.filter((item) => item !== key),
                  )
                }
              />
              <span>
                <strong>{title}</strong>
                <small>{description}</small>
              </span>
            </label>
          ))}
        </div>
      </section>
      <section className={styles.section}>
        <h3>Oficiálne podklady na overenie</h3>
        <p>Stav rešerše: 23. 12. 2026. Pred spustením overiť účinnosť znení ku dňu predaja.</p>
        <ul className={styles.sources}>
          {SHOP_LEGAL_SOURCES.map((source) => (
            <li key={source.url}>
              <a href={source.url} target="_blank" rel="noreferrer">
                {source.title} ↗
              </a>
            </li>
          ))}
        </ul>
      </section>
    </details>
  );
}
