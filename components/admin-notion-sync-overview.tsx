"use client";

import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import styles from "./admin-notion-data-quality-audit.module.css";
import Link from "next/link";
import { AdminNotionFieldSettings } from "./admin-notion-field-settings";
import type { NotionQueueDiagnostics } from "@/lib/notion-queue-diagnostics";

type OverviewRow = {
  area: string;
  label: string;
  status: "RECORDED" | "EMPTY" | "SCHEMA_UNAVAILABLE" | "UNKNOWN";
  evidence: "MAPPINGS" | "VERIFIED_ATTEMPTS" | "LINKED_POSTS";
  count: number | null;
  lastMappingAt: string | null;
  pendingCount: number | null;
  pendingBasis: "EDITORIAL_OUTBOX" | "NOT_RECORDED";
};

type NotionPreflightRow = {
  area: "directory" | "breeds" | "articles" | "eshops" | "events-help" | "service-catalog" | "facebook-images";
  label: string;
  status: "DISABLED" | "BLOCKED" | "CONFIGURED" | "UNKNOWN";
  details: "FLAG_DISABLED" | "TOKEN_MISSING" | "DATA_SOURCE_MISSING"
    | "SCHEMA_MISSING" | "SCHEMA_UNKNOWN" | "FEATURE_GATES_MISSING"
    | "BASIC_REQUIREMENTS_MET";
};

type OverviewResponse = {
  readOnly: true;
  basis: "EXISTING_D1_MAPPING_HISTORY";
  liveNotionStatus: "UNKNOWN";
  preflight: NotionPreflightRow[];
  checkedAt: string;
  rows: OverviewRow[];
  queues?: NotionQueueDiagnostics;
};

const stateLabels: Record<OverviewRow["status"], string> = {
  RECORDED: "Evidované mapovanie",
  EMPTY: "Bez záznamov",
  SCHEMA_UNAVAILABLE: "Chýba schéma",
  UNKNOWN: "Neoverené",
};

const configurationLabels: Record<NotionPreflightRow["status"], string> = {
  DISABLED: "Vypnuté",
  BLOCKED: "Chýba požiadavka",
  CONFIGURED: "Základná konfigurácia prítomná",
  UNKNOWN: "Neoverené",
};

const configurationDetailLabels: Record<NotionPreflightRow["details"], string> = {
  FLAG_DISABLED: "Funkcia je vypnutá",
  TOKEN_MISSING: "Nie je nakonfigurovaný Notion token",
  DATA_SOURCE_MISSING: "Chýba platné ID Notion zdroja",
  SCHEMA_MISSING: "Chýbajú existujúce D1 tabuľky",
  SCHEMA_UNKNOWN: "D1 tabuľky nie je možné overiť",
  FEATURE_GATES_MISSING: "Nie sú zapnuté všetky bezpečnostné podmienky",
  BASIC_REQUIREMENTS_MET: "Nevyhodnocuje dostupnosť Notion API ani práva k stránkam",
};

function pendingLabel(row: OverviewRow): string {
  return row.pendingCount === null || row.pendingBasis === "NOT_RECORDED" ? "Neoverené" : String(row.pendingCount) + " v redakčnom outboxe";
}

const countLabels: Record<OverviewRow["evidence"], string> = {
  MAPPINGS: "mapovaní",
  VERIFIED_ATTEMPTS: "overených pokusov",
  LINKED_POSTS: "prepojených obrázkov",
};

function formatDate(timestamp: string | null): string {
  if (!timestamp || !Number.isFinite(Date.parse(timestamp))) return "Nie je evidované";
  return new Intl.DateTimeFormat("sk-SK", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Bratislava",
  }).format(new Date(timestamp));
}

async function fetchOverview(): Promise<OverviewResponse> {
  const response = await fetch("/api/admin/notion-sync-overview", {
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("HTTP_ERROR");
  const result = await response.json() as Partial<OverviewResponse>;
  if (result.readOnly !== true || result.basis !== "EXISTING_D1_MAPPING_HISTORY"
    || result.liveNotionStatus !== "UNKNOWN"
    || !Array.isArray(result.rows) || !Array.isArray(result.preflight)
    || result.rows.some(row => !("pendingBasis" in row) || !("pendingCount" in row))) {
    throw new Error("INVALID_RESPONSE");
  }
  return result as OverviewResponse;
}

export function AdminNotionSyncOverview({ view = "status" }: { view?: "status" | "issues" }) {
  const [snapshot, setSnapshot] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setSnapshot(await fetchOverview());
    } catch {
      setSnapshot(null);
      setError("Prehľad sa nepodarilo načítať. Over pripojenie D1 a oprávnenie administrátora.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    // Initial loading starts with the fetch, not a synchronous state update in
    // an effect. Reuses the exact same API validation as a manual refresh.
    void fetchOverview().then(
      (result) => {
        if (!active) return;
        setSnapshot(result);
        setLoading(false);
      },
      () => {
        if (!active) return;
        setError("Prehľad sa nepodarilo načítať. Over pripojenie D1 a oprávnenie administrátora.");
        setLoading(false);
      },
    );
    return () => { active = false; };
  }, []);

  return (
    <section className={styles.panel} aria-labelledby="notion-sync-overview-heading">
      <div className={styles.heading}>
        <div>
          <h2 id="notion-sync-overview-heading">{view === "status" ? "Stav synchronizácie Psipedia ↔ Notion" : "Chyby a čakajúce prenosy"}</h2>
          <p>{view === "status" ? "Evidované mapovania a čakajúce článkové zápisy."
            : "Nedokončené prenosy, konflikty a upozornenia zo všetkých dostupných SQL evidencií."}</p>
        </div>
        <strong className={styles.readOnly}>Len na čítanie</strong>
      </div>
      <div className={styles.controls}>
        <button
          type="button"
          className={styles.secondary}
          disabled={loading}
          onClick={() => void refresh()}
        >
          {loading ? "Obnovujem…" : "Obnoviť prehľad"}
        </button>
      </div>
      {error ? <p role="alert" className="admin-message admin-message--error">{error}</p> : null}
      {loading && !snapshot ? <p role="status">Načítavam evidenciu prepojení…</p> : null}
      {snapshot?.queues ? <QueueDiagnosticsView queues={snapshot.queues} view={view} /> : null}
      {snapshot && view === "status" ? (
        <>
          <p className={styles.progress}>Uložené v D1 ≠ doručené do Notionu. Čaká na Notion = otvorený outbox; Synchronizované = len potvrdený konkrétny prenos. Konflikt a trvalé zlyhanie vyžadujú osobitnú kontrolu. Samotné mapovanie ani úspešný beh automatizácie nezaručujú aktuálnu zhodu.</p>
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Oblasť</th>
                  <th scope="col">Evidencia</th>
                  <th scope="col">Počet</th>
                  <th scope="col">Posledný zapísaný sync</th>
                  <th scope="col">Redakčný outbox</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.rows.map((row) => (
                  <tr key={row.area}>
                    <td>{row.label}</td>
                    <td>{stateLabels[row.status]}</td>
                    <td>{row.count === null ? "Neznámy" : String(row.count) + " " + countLabels[row.evidence]}</td>
                    <td>{row.evidence === "LINKED_POSTS" ? "Neeviduje sa" : formatDate(row.lastMappingAt)}</td>
                    <td>{pendingLabel(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details className={styles.details}>
            <summary>Konfigurácia synchronizácie – read-only prednasadzovacia kontrola</summary>
            <p>Toto je kontrola aktuálnych nastavení Workera a existujúcich D1 tabuliek.
              Neprezrádza tokeny ani nemeria dostupnosť Notion API.</p>
            <ul>
              {snapshot.preflight.map((check) => (
                <li key={check.area}>
                  <strong>{check.label}:</strong> {configurationLabels[check.status]}
                  {" · "}{configurationDetailLabels[check.details]}
                </li>
              ))}
            </ul>
          </details>
          <p className={styles.progress}>
            D1 evidencia načítaná: {formatDate(snapshot.checkedAt)}. Mapovania a redakčný outbox nedokazujú aktuálnu dostupnosť Notionu ani zhodu obsahu.
          </p>
        </>
      ) : null}
    </section>
  );
}

const unifiedLabels: Record<string,string> = {
  directory:"Adresár",breeds:"Plemená",articles:"Články",events:"Podujatia",organizations:"Organizácie",
  adoptions:"Adopcie","lost-found":"Stratené a nájdené","help-cases":"Ostatná pomoc psom",eshops:"E-shopy",
};
const unifiedReasonLabels: Record<string,string> = {
  BASELINE_UNAVAILABLE:"Chýba potvrdená východisková hodnota – nie je to dôkaz rozdielneho obsahu",
  ADMIN_UNACKNOWLEDGED_EDITORIAL_REVISION:"Novšia redakčná revízia bez potvrdeného prenosu – chránená pred prepisom",
  MISSING_FIELD:"Pole sa nepodarilo úplne načítať – hodnotu v D1 nemeníme",
  INVALID_NOTION_FIELD:"Neplatná alebo neúplná hodnota v Notione – hodnotu v D1 nemeníme",
  LOCKED:"Ochranný zámok alebo neoverené vlastníctvo – bez automatického prepisu",
  PROTECTED_FIELD:"Chránené alebo nemapované pole – bez automatického prepisu",
  NOTION_SYNC_DISABLED:"Synchronizácia agendy je vypnutá",
  NOTION_SYNC_NOT_CONFIGURED:"Chýba konfigurácia synchronizácie",
  UNVERIFIED_NOTION_CLEAR:"Prázdne pole v Notione – ochrana SQL",
  UNVERIFIED_ADMIN_CLEAR:"Chýba potvrdenie vymazania v Admine",
  RECOVERY_DIVERGED:"Nepotvrdený prenos – hodnoty sa líšia",
  SCOPE_INVALIDATED:"Zmena mapovania alebo zámku – nové overenie",
  CONFIRMED_BLANK_PUSH:"Doplnenie potvrdeného prázdneho poľa v Notione",
  CONFIRMED_BLANK_CHANGED:"Hodnoty alebo rozsah sa pred doplnením zmenili",
  INITIAL_FILL_PUSH:"Prvotné doplnenie prázdneho Notion poľa",
  INITIAL_FILL_PULL:"Prvotné doplnenie prázdneho poľa Adminu",
  INITIAL_FILL_CHANGED:"Hodnoty sa počas inicializácie zmenili – na kontrolu",
  RECOVERY_DIRECTION_REQUIRED:"Čaká na bezpečný prenos",
  OPPOSITE_DIRECTION_REQUIRED:"Zmena vyžaduje opačný smer prenosu",
  AWAITING_CONFIRMATION:"Čaká na potvrdenie",
  NOTION_AUTHORITY_PULL_REQUIRED:"Čaká na bezpečné prevzatie hodnoty z Notionu",
  NOTION_REMOTE_DELETED:"Stránka vymazaná v Notione – záznam v D1 zostáva",
  LEASE_EXPIRED:"Prerušený prenos – čaká na obnovenie",
  RETRY_EXHAUSTED:"Vyčerpané pokusy – vyžaduje kontrolu",
  DISPATCH_FAILED:"Prenos zlyhal",
  RECONCILIATION_DEFERRED:"Prenos odložený – čaká na ďalší pokus",
  PROCESSING:"Prenos prebieha",
  NEEDS_REVIEW:"Vyžaduje kontrolu",
  UNCLASSIFIED:"Dôvod nebol potvrdený",
};
function QueueDiagnosticsView({queues,view}:{queues:NotionQueueDiagnostics;view:"status"|"issues"}){
  const inbox=queues.inbox, articles=queues.articles;
  return <div className={styles.details}>
    <h3>Čakajúce prenosy a upozornenia</h3>
    <p>{inbox?`Notion → Admin: ${inbox.pending} čaká · ${inbox.processing} spracováva sa (z toho ${inbox.expired} po vypršaní zámku) · ${inbox.review} na kontrolu (z toho ${inbox.exhausted ?? "?"} po vyčerpaní pokusov).`:"Front webhookov: neoverený."}</p>
    <p>{articles?`Články Admin → Notion: ${articles.pending} čaká · ${articles.processing} spracováva sa · ${articles.expired} prerušených.`:"Redakčný outbox: neoverený."}</p>
    {inbox&&inbox.deleted>0?<p role="alert" className="admin-message admin-message--error">Vymazané stránky v Notione: {inbox.deleted} evidovaných upozornení. Údaje v D1 zostávajú; over mapovanie pred ďalším prenosom.</p>:null}
    {!queues.mappingAvailable?<p role="status">Mapovanie nie je úplne overené. Odkazy na editory webhookov môžu chýbať.</p>:null}
    {view==="issues"&&queues.issues.length>0?<div className={styles.tableScroll}>
      <table className={styles.table}>
        <thead><tr><th>Agenda / záznam</th><th>Smer</th><th>Stav</th><th>Dôvod</th><th>Posledná evidencia</th><th>Ďalší pokus</th></tr></thead>
        <tbody>{queues.issues.map((item,index)=><tr key={item.source+":"+index}>
          <td>{item.agenda?unifiedLabels[item.agenda]??item.agenda:item.mappingState==="AMBIGUOUS"?"Nejednoznačné mapovanie":item.mappingState==="MISSING"?"Bez mapovania":"Mapovanie neoverené"}{" "}{item.editorHref?<Link href={item.editorHref} prefetch={false}>#{item.entityId}</Link>:item.entityId?"#"+item.entityId:null}{item.agenda&&item.mappingState==="UNKNOWN"?" · neúplne overené mapovanie":null}</td>
          <td>{item.source==="webhook"?"Notion → Admin":"Admin → Notion"}</td>
          <td>{item.state==="REVIEW"?"Na kontrolu":item.state==="PROCESSING"?"Spracováva sa":"Čaká"}{item.attempts===null?"":" · pokusov "+item.attempts}</td>
          <td>{unifiedReasonLabels[item.reason]??item.reason}</td>
          <td>{formatDate(item.updatedAt)}</td><td>{formatDate(item.nextAttemptAt)}</td>
        </tr>)}</tbody>
      </table>
    </div>:null}
    {view==="issues"&&queues.truncated?<p>Najviac 50 položiek z každého frontu; ďalšie zostávajú v evidencii.</p>:null}
    <p className={styles.progress}>Počty predstavujú udalosti a čakajúce zápisy, nie počet unikátnych profilov. Prehľad nič neprepisuje ani neodstraňuje.</p>
  </div>;
}

export type NotionWorkspaceTab = "status" | "issues" | "fields";
const workspaceTabs: {value:NotionWorkspaceTab;label:string}[] = [
  {value:"status",label:"Stav synchronizácie"},
  {value:"issues",label:"Chyby a konflikty"},
  {value:"fields",label:"Nastavenia polí"},
];

export function AdminNotionWorkspace({ initialTab = "status" }: { initialTab?: NotionWorkspaceTab }) {
  const [tab, setTab] = useState<NotionWorkspaceTab>(initialTab);
  const [focusedTab, setFocusedTab] = useState(initialTab);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Enable interactive controls only after client hydration has committed.
    const frame = window.requestAnimationFrame(() => setReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  function moveTabFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = workspaceTabs.length;
    let next: number;
    switch (event.key) {
      case "ArrowRight": next = (index + 1) % count; break;
      case "ArrowLeft": next = (index + count - 1) % count; break;
      case "Home": next = 0; break;
      case "End": next = count - 1; break;
      default: return;
    }
    event.preventDefault();
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <div data-admin-content-module="notion-workspace">
      <div
        role="tablist"
        aria-label="Pracovisko Notion"
        className={`${styles.controls} ${styles.workspaceTabs}`}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocusedTab(tab);
        }}
      >
        {workspaceTabs.map((item, index) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            id={"notion-tab-" + item.value}
            aria-controls={"notion-panel-" + item.value}
            aria-selected={tab === item.value}
            tabIndex={focusedTab === item.value ? 0 : -1}
            disabled={!ready}
            className={tab === item.value ? "admin-primary-action" : styles.secondary}
            onFocus={() => setFocusedTab(item.value)}
            onKeyDown={(event) => moveTabFocus(event, index)}
            onClick={() => {
              setFocusedTab(item.value);
              setTab(item.value);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {workspaceTabs.map(({ value }) => (
        <div
          key={value}
          id={"notion-panel-" + value}
          role="tabpanel"
          aria-labelledby={"notion-tab-" + value}
          hidden={tab !== value}
          tabIndex={0}
        >
          {tab === value && (
            <>
              {value === "status" ? <AdminNotionSyncOverview /> : null}
              {value === "issues" ? <AdminNotionSyncOverview view="issues" /> : null}
              {value === "fields" ? <AdminNotionFieldSettings /> : null}
            </>
          )}
        </div>
      ))}
    </div>
  );
}
