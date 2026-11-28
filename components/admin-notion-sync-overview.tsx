"use client";

import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import styles from "./admin-notion-data-quality-audit.module.css";
import Link from "next/link";
import { AdminNotionDataQualityAudit } from "./admin-notion-data-quality-audit";
import { AdminNotionFieldSettings } from "./admin-notion-field-settings";
import type { UnifiedDiagnostics } from "@/lib/notion-unified-diagnostics";
import type { NotionQueueDiagnostics } from "@/lib/notion-queue-diagnostics";
import { AdminNotionManualTransfer } from "./admin-notion-manual-transfer";

type DeliveryCase = {
  agenda: "organizations" | "adoptions" | "help-cases" | "lost-found";
  entityId: number;
  status: "PENDING" | "PROCESSING" | "REVIEW";
  attempts: number;
  errorCode: string | null;
  updatedAt: number | null;
};
type DeliverySummary = {
  pending: number; processing: number; review: number; permanentFailure: number;
  cases: DeliveryCase[]; truncated: boolean;
};
const helpEditors: Record<DeliveryCase["agenda"], string> = {
  organizations: "/admin/organizacie/", adoptions: "/admin/adopcie/",
  "help-cases": "/admin/pomoc/", "lost-found": "/admin/stratene-najdene/",
};
function caseStatus(item: DeliveryCase): string {
  if (item.status === "PENDING") return "Čaká na Notion";
  if (item.status === "PROCESSING") return "Spracováva sa";
  if (item.attempts >= 12 && ["NOTION_RETRY_FAILED","NOTION_RETRY_PENDING"].includes(item.errorCode ?? "")) return "Trvalé zlyhanie – vyžaduje zásah";
  if (/CHANGED|CONFLICT|MISMATCH/.test(item.errorCode ?? "")) return "Konflikt – vyžaduje kontrolu";
  return "Ručná kontrola";
}
function caseAction(item: DeliveryCase): string {
  if (item.status === "PENDING" || item.status === "PROCESSING")
    return "Prenos čaká alebo prebieha; pri review lock môže byť pozastavený. Pred zásahom overiť aktuálny záznam.";
  if (["NOTION_RETRY_FAILED","NOTION_RETRY_PENDING"].includes(item.errorCode ?? "")) return "Overiť prístup a dostupnosť Notionu; po oprave preveriť záznam.";
  if (/MAPPING|IDENTITY|CANONICAL_MISSING/.test(item.errorCode ?? ""))
    return "Overiť Psipedia ID, Notion väzbu a kanonický záznam.";
  if (/FIELD_CHANGED/.test(item.errorCode ?? ""))
    return "Porovnať zmenené polia v D1 a Notione; vybrať platnú hodnotu.";
  return "Skontrolovať dôvod zlyhania a údaje v editore; bez hromadného prepisu.";
}


type OverviewRow = {
  area: string;
  label: string;
  status: "RECORDED" | "EMPTY" | "SCHEMA_UNAVAILABLE" | "UNKNOWN";
  evidence: "MAPPINGS" | "VERIFIED_ATTEMPTS" | "LINKED_POSTS";
  count: number | null;
  lastMappingAt: string | null;
  pendingCount: number | null;
  pendingBasis: "REVISION_GAP" | "EDITORIAL_OUTBOX" | "NOT_RECORDED";
  gapWithFieldIssues?: number | null;
  delivery?: DeliverySummary | null;
};

type RunReceipt = {
  area: "directory" | "events-help";
  status: "UNKNOWN" | "STARTED" | "STALE" | "SUCCESS" | "NO_CHANGE" | "PARTIAL_SUCCESS" | "FAILED" | "SKIPPED" | "CANCELLED";
  recordedAt: string | null;
  runId: string | null;
  conflicts: number | null;
  errors: number | null;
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
  runBasis: "EXISTING_ADMIN_AUTOMATION_EVENTS";
  runs: Record<RunReceipt["area"], RunReceipt>;
  preflight: NotionPreflightRow[];
  checkedAt: string;
  rows: OverviewRow[];
  unified?: UnifiedDiagnostics;
  queues?: NotionQueueDiagnostics;
};

const stateLabels: Record<OverviewRow["status"], string> = {
  RECORDED: "Evidované mapovanie",
  EMPTY: "Bez záznamov",
  SCHEMA_UNAVAILABLE: "Chýba schéma",
  UNKNOWN: "Neoverené",
};

const runLabels: Record<RunReceipt["status"], string> = {
  UNKNOWN: "Neoverené",
  STARTED: "Prebieha",
  STALE: "Bez aktuálneho potvrdeného behu",
  SUCCESS: "Dokončené",
  NO_CHANGE: "Bez zmien",
  PARTIAL_SUCCESS: "Čiastočný úspech",
  FAILED: "Zlyhalo",
  SKIPPED: "Preskočené",
  CANCELLED: "Zrušené",
};

function runForArea(area: string, runs: OverviewResponse["runs"]): RunReceipt | null {
  if (area === "directory") return runs.directory;
  // No per-domain durable Automation Run receipt exists for these agendas.
  // A shared runner outcome must never be presented as independent success.
  if (["breeds", "articles", "eshops"].includes(area)) return null;
  if (["events", "organizations", "adoptions", "help-cases", "lost-found"].includes(area)) {
    return runs["events-help"];
  }
  return null;
}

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
  if (row.pendingCount === null || row.pendingBasis === "NOT_RECORDED") return "Neoverené";
  if (row.pendingBasis === "EDITORIAL_OUTBOX") return String(row.pendingCount) + " v redakčnom outboxe";
  return String(row.pendingCount) + " bez zhody revízie (z toho " +
    (row.gapWithFieldIssues == null ? "neoverené" : row.gapWithFieldIssues) + " s evidovaným otvoreným poľom)";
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
    || result.runBasis !== "EXISTING_ADMIN_AUTOMATION_EVENTS"
    || !result.runs || !result.runs.directory || !result.runs["events-help"]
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
  const cases = snapshot?.rows.flatMap(row => row.delivery?.cases ?? []) ?? [];
  const helpRows = snapshot?.rows.filter(row => ["organizations","adoptions","help-cases","lost-found"].includes(row.area)) ?? [];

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
          <p>{view === "status" ? "Evidované mapovania, čakajúce zmeny a výsledky behov podľa agendy."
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
      {snapshot?.unified ? <UnifiedJournalView journal={snapshot.unified} view={view} /> : null}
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
                  <th scope="col">Rozdiel revízií / redakčný outbox</th>
                  <th scope="col">Admin → Notion (outbox)</th>
                  <th scope="col">Posledný beh automatizácie</th>
                  <th scope="col">Konflikty / chyby v behu</th>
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
                    <td>{row.delivery
                      ? `${row.delivery.pending} čaká · ${row.delivery.processing} spracováva sa · ${row.delivery.review} na kontrolu (z toho ${row.delivery.permanentFailure} po vyčerpaní pokusov)`
                      : "Neoverené – bez dostupnej evidencie doručenia"}</td>
                    <td>{(() => {
                      const run = runForArea(row.area, snapshot.runs);
                      return run
                        ? runLabels[run.status] + (run.recordedAt ? " · " + formatDate(run.recordedAt) : "")
                        : "Záznam behu nie je dostupný";
                    })()}</td>
                    <td>{(() => {
                      const run = runForArea(row.area, snapshot.runs);
                      return !run || (run.conflicts === null && run.errors === null)
                        ? "Neoverené"
                        : `${run.conflicts ?? "?"} / ${run.errors ?? "?"}`;
                    })()}</td>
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
            D1 evidencia načítaná: {formatDate(snapshot.checkedAt)}.
            Posledný beh je doložený uloženou udalosťou automatizácie; Podujatia a päť oblastí Pomoci psom
            zdieľajú jednu hodinovú úlohu, takže zobrazujú spoločný výsledok, nie samostatné overenie každej oblasti.
            Ak chýba záznam, údaj zostáva neoverený. Toto nie je živý stav synchronizátora.
            Počty „bez zhody revízie“ sú iba indikátory zmeny v D1, nie počet chybných profilov. Otvorené polia sú podmnožina s evidovaným PENDING alebo REVIEW na aktuálnom mapovaní; ostatné môžu byť historické alebo ešte neoverené. Redakčný outbox eviduje iba časť článkových úprav.
            Nula neznamená úplnú zhodu ani prázdny Notion front.
            Čas posledného mapovania ani úspešný beh nedokazuje aktuálnu dostupnosť Notionu či zhodu obsahu.
            Konflikty skontroluj v audite nižšie.
          </p>
        </>
      ) : null}
      {snapshot && view === "issues" ? (
        <>
          <p className={styles.progress}>Zápis do D1 a doručenie do Notionu sú dva samostatné kroky. Stav REVIEW môže byť konflikt, ochranné zablokovanie alebo chyba prenosu; trvalé zlyhanie označujeme pri vyčerpaných opakovaniach, nie pri dočasnej chybe.</p>
          {helpRows.some(row => row.delivery == null)
            ? <p role="status">Pre niektoré agendy nie je dostupná tabuľka outboxu alebo jej čítanie zlyhalo. Neznámy stav neznamená nula chýb.</p> : null}
          {cases.length ? <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead><tr><th>Agenda</th><th>Záznam</th><th>Stav</th><th>Dôvod a ďalší krok</th><th>Otvoriť</th></tr></thead>
              <tbody>{cases.map(item => <tr key={item.agenda + ":" + item.entityId}>
                <td>{snapshot.rows.find(row => row.area === item.agenda)?.label ?? item.agenda}</td>
                <td>#{item.entityId}</td>
                <td>{caseStatus(item)} · pokusov {item.attempts}</td>
                <td>{item.errorCode ? `Kód: ${item.errorCode}. ` : ""}{caseAction(item)}</td>
                <td><Link href={helpEditors[item.agenda] + item.entityId}>Otvoriť editor</Link></td>
              </tr>)}</tbody>
            </table>
          </div> : <p>V dostupnej evidencii nie sú otvorené prípady na zobrazenie; v ostatných agendách použi audit nižšie.</p>}
          {helpRows.some(row => row.delivery?.truncated)
            ? <p role="status">Zobrazuje sa najviac 50 najnovších alebo prioritných prípadov. Ďalšie prípady môžu zostať vo fronte.</p> : null}
          <p className={styles.progress}>Táto obrazovka nerobí žiadne zmeny. Pred ručným prenosom skontroluj review lock, najnovšie hodnoty jednotlivých polí a potvrdené Google Place. Oprava chyby nevyžaduje meniť globálne priority.</p>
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

function UnifiedJournalView({journal,view}:{journal:UnifiedDiagnostics;view:"status"|"issues"}){
  return <div className={styles.details}>
    <h3>Synchronizácia V2 – jednotlivé polia</h3>
    <p>{journal.enabled?"Režim V2 zapnutý":"Režim V2 vypnutý"} · {journal.schemaReady?"SQL evidencia dostupná":"SQL evidencia nedostupná alebo neúplná"}</p>
    {!journal.schemaReady?<p>Počty nie sú overené. Neznamená to, že neexistujú konflikty.</p>:<>
      <p className={styles.progress}>Evidencia z D1, nie živé porovnanie s Notionom. Potvrdené polia neznamenajú kompletné overenie celého profilu.</p>
      {!!journal.historicalNonMirrored&&<p>Historická evidencia nesynchronizovaných polí plemien: {journal.historicalNonMirrored}. Údaje zostávajú uložené v D1; nejde o aktívne prenosy.</p>}
      {!!journal.manualFences&&<p role="status">Aktívne alebo prerušené manuálne prenosy: {journal.manualFences}. Automatická synchronizácia týchto profilov je blokovaná.</p>}
      {view==="status"?<div className={styles.tableScroll}><table className={styles.table}>
        <thead><tr><th>Agenda</th><th>Profily v evidencii</th><th>Potvrdené polia</th><th>Čakajú</th><th>Na kontrolu</th><th>Posledná evidencia</th></tr></thead>
        <tbody>{journal.rows.map(row=><tr key={row.agenda}><td>{unifiedLabels[row.agenda]}</td><td>{row.profiles}</td><td>{row.synced}</td><td>{row.pending}</td><td>{row.review}</td><td>{formatDate(row.lastRecordedAt)}</td></tr>)}</tbody>
      </table></div>:journal.issues.length?<div className={styles.tableScroll}><table className={styles.table}>
        <thead><tr><th>Agenda</th><th>Profil</th><th>Pole</th><th>Stav</th><th>Dôvod</th><th>Posledná evidencia</th><th>Ďalšia kontrola</th></tr></thead>
        <tbody>{journal.issues.map((issue, index) => (
          <tr key={issue.agenda + ":" + issue.entityId + ":" + issue.field + ":" + index}>
            <td>{unifiedLabels[issue.agenda]}</td>
            <td>
              {issue.editorHref ? (
                <Link
                  href={issue.editorHref}
                  prefetch={false}
                  className={styles.editorLink}
                  aria-label={`Otvoriť editor: ${unifiedLabels[issue.agenda]} #${issue.entityId}`}
                >
                  #{issue.entityId}
                </Link>
              ) : issue.entityId ? `#${issue.entityId}` : "Neznáme ID"}
            </td>
            <td>{issue.field}</td>
            <td>{issue.status === "PENDING" ? "Čaká" : "Na kontrolu"}</td>
            <td>{unifiedReasonLabels[issue.reason] ?? issue.reason}</td>
            <td>{formatDate(issue.updatedAt)}</td>
            <td>{formatDate(issue.retryAfter)}</td>
          </tr>
        ))}</tbody>
      </table></div>:<p>V dostupnej evidencii nie sú otvorené polia.</p>}
      {view==="issues"&&journal.truncated?<p>Zobrazených najviac 50 polí. Ďalšie zostávajú v evidencii.</p>:null}
    </>}
  </div>;
}

export type NotionWorkspaceTab = "status" | "issues" | "fields" | "transfer";
const workspaceTabs: {value:NotionWorkspaceTab;label:string}[] = [
  {value:"status",label:"Stav synchronizácie"},
  {value:"issues",label:"Chyby a konflikty"},
  {value:"fields",label:"Nastavenia polí"},
  {value:"transfer",label:"Manuálny prenos"},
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
              {value === "issues" ? <><AdminNotionSyncOverview view="issues" /><AdminNotionDataQualityAudit /></> : null}
              {value === "fields" ? <AdminNotionFieldSettings /> : null}
              {value === "transfer" ? <AdminNotionManualTransfer /> : null}
            </>
          )}
        </div>
      ))}
    </div>
  );
}
