import Link from "next/link";
import { AdminAttentionActions } from "./admin-attention-actions";
import { AdminHelpSourceQuickActions } from "./admin-help-source-quick-actions";
import {
  adminAttentionPriorities,
  adminAttentionPriorityLabels,
  adminAttentionQueueSourceTypes,
  adminAttentionSourceLabels,
  adminAttentionStateLabels,
  isAdminAttentionActive,
  type AdminAttentionFilters,
  type AdminAttentionPriority,
  type AdminAttentionState,
} from "@/lib/admin-attention-queue";
import type { AdminAttentionPage } from "@/lib/admin-attention-queue-store";
import styles from "./admin-attention-queue.module.css";

function formatTimestamp(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Neznámy čas";
  return new Intl.DateTimeFormat("sk-SK", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Bratislava",
  }).format(date);
}

function formatAge(days: number) {
  if (days <= 0) return "dnes";
  if (days === 1) return "1 deň";
  if (days >= 2 && days <= 4) return `${days} dni`;
  return `${days} dní`;
}

function priorityClass(priority: AdminAttentionPriority) {
  if (priority === "HIGH") return styles.high;
  if (priority === "LOW") return styles.low;
  return styles.medium;
}

function stateClass(state: AdminAttentionState) {
  if (state === "NEW") return styles.stateNew;
  if (state === "IN_PROGRESS") return styles.stateProgress;
  if (state === "RESOLVED") return styles.stateResolved;
  return styles.stateDismissed;
}

const emptyViewLabels = {
  unread: "Žiadne neprečítané upozornenia",
  pending: "Žiadne upozornenia na vybavenie",
  snoozed: "Žiadne odložené upozornenia",
  history: "História je prázdna",
  all: "Žiadne upozornenia",
};

const helpSourceStateLabels: Record<string, string> = {
  POSSIBLE_CHANGE: "Možná zmena stavu",
  UNCERTAIN: "Nedá sa potvrdiť",
  UNAVAILABLE: "Nedostupný zdroj",
  NO_SOURCE: "Bez zdrojového odkazu",
};

function safeSourceHref(value?: string) {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function queueHref(filters: AdminAttentionFilters, cursor?: string | null) {
  const params = new URLSearchParams();
  if (filters.view && filters.view !== "unread") params.set("view", filters.view);
  if (filters.sourceType && filters.sourceType !== "all") params.set("source", filters.sourceType);
  if (filters.priority && filters.priority !== "all") params.set("priority", filters.priority);
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  return `/admin/operations${query ? `?${query}` : ""}#centrum-pozornosti`;
}

export function AdminAttentionQueue({
  page,
  filters,
}: {
  page: AdminAttentionPage;
  filters: AdminAttentionFilters;
}) {
  const unavailable = page.sourceAvailability.filter((source) => source.state === "UNAVAILABLE");
  const hasFilters = (filters.sourceType && filters.sourceType !== "all")
    || (filters.priority && filters.priority !== "all");
  const selectedSource = filters.sourceType && filters.sourceType !== "all"
    ? page.sourceAvailability.find((source) => source.sourceType === filters.sourceType)
    : undefined;
  const selectedUnavailable = selectedSource?.state === "UNAVAILABLE";
  const selectedEmpty = selectedSource?.state === "EMPTY"
    && (filters.view ?? "unread") === "unread"
    && (!filters.priority || filters.priority === "all");
  const currentView = filters.view === "active" ? "pending" : filters.view ?? "unread";
  // These are all active items per source, not counts for unread, history,
  // snoozed, or an active list filtered by priority. The dropdown supports every view.
  const showActiveSourceCounts = currentView === "pending" && (!filters.priority || filters.priority === "all");
  const visibleSources = showActiveSourceCounts ? adminAttentionQueueSourceTypes.filter((sourceType) => {
    const count = page.summary.bySource[sourceType];
    return count === null || (count ?? 0) > 0 || filters.sourceType === sourceType;
  }) : [];
  const inboxViews = [
    { value: "unread", label: "Neprečítané", count: page.summary.unread },
    { value: "pending", label: "Na vybavenie", count: page.summary.active },
    { value: "snoozed", label: "Odložené", count: page.summary.snoozed },
    { value: "history", label: "História", count: page.summary.history },
  ] as const;

  return (
    <div className={styles.workspace} data-testid="admin-attention-queue">
      <nav aria-label="Zobrazenie upozornení" className={styles.sourceCounts}>
        {inboxViews.map((view) => (
          <Link key={view.value} href={queueHref({ ...filters, view: view.value })}
            aria-current={currentView === view.value ? "page" : undefined}>
            {view.label} · {page.availability === "UNAVAILABLE" ? "—" : page.availability === "PARTIAL" ? `${view.count}+` : view.count}
          </Link>
        ))}
        <Link href={queueHref({ ...filters, view: "all" })} aria-current={currentView === "all" ? "page" : undefined}>Všetko</Link>
      </nav>
      <p>Prečítanie alebo odloženie upozornenia nikdy neschváli ani neuzavrie moderované podanie.</p>
      {page.pagination.invalidCursor && (
        <p className="admin-flash" role="alert">
          Odkaz na stránku už nie je platný. Zobrazuje sa prvá strana s rovnakými filtrami.
        </p>
      )}
      {page.availability === "PARTIAL" && (
        <div className="admin-flash" role="alert">
          <strong>Výsledky nie sú úplné.</strong>{" "}
          Nedostupné zdroje: {unavailable.map((source) => adminAttentionSourceLabels[source.sourceType]).join(", ")}.{" "}
          <Link href={queueHref(filters)}>Skúsiť znova</Link>
        </div>
      )}
      {page.availability === "UNAVAILABLE" && (
        <div className="admin-flash" role="alert">
          <strong>Upozornenia sa momentálne nepodarilo načítať.</strong>{" "}
          <Link href={queueHref(filters)}>Skúsiť znova</Link>
        </div>
      )}

      {visibleSources.length > 0 && (
        <ul className={styles.sourceCounts} aria-label="Aktívne upozornenia podľa zdroja">
          {visibleSources.map((sourceType) => {
            const selected = filters.sourceType === sourceType;
            return (
              <li key={sourceType}>
                <Link
                  href={queueHref({ ...filters, sourceType })}
                  aria-current={selected ? "page" : undefined}
                >
                  <span>{adminAttentionSourceLabels[sourceType]}</span>
                  <strong>{page.summary.bySource[sourceType] ?? "—"}</strong>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <form className={styles.filters} method="get" action="/admin/operations" role="search" aria-label="Filtrovať upozornenia" data-admin-list-filters>
        <input type="hidden" name="view" value={currentView} />
        <label>
          <span>Zdroj</span>
          <select name="source" defaultValue={filters.sourceType ?? "all"}>
            <option value="all">Všetky zdroje</option>
            {adminAttentionQueueSourceTypes.map((sourceType) => (
              <option key={sourceType} value={sourceType}>{adminAttentionSourceLabels[sourceType]}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Priorita</span>
          <select name="priority" defaultValue={filters.priority ?? "all"}>
            <option value="all">Všetky priority</option>
            {adminAttentionPriorities.map((priority) => <option key={priority} value={priority}>{adminAttentionPriorityLabels[priority]}</option>)}
          </select>
        </label>
        <button type="submit">Filtrovať</button>
        {hasFilters && <Link href={queueHref({ view: currentView })}>Vyčistiť filtre</Link>}
      </form>

      {page.availability !== "UNAVAILABLE" && <p role="status" data-admin-list-results>
        {page.availability === "PARTIAL" ? "Nájdené v dostupných zdrojoch" : "Nájdené"}: <strong>{page.resultCount}</strong>
        {" · "}Zobrazené: <strong>{page.items.length}</strong>
      </p>}

      {page.items.length ? (
        <section className={styles.list} aria-label="Položky upozornení">
          {page.items.map((item) => (
            <article
              className={`${styles.card} ${isAdminAttentionActive(item) ? "" : styles.historyCard}`}
              key={item.key}
              data-source={item.sourceType}
              data-priority={item.priority}
              data-attention-state={item.attentionState}
              data-inbox-state={item.snoozedUntil ? "snoozed" : item.readAt ? "read" : "unread"}
            >
              <header>
                <div className={styles.kicker}>
                  <span className={`${styles.state} ${stateClass(item.attentionState)}`}>{adminAttentionStateLabels[item.attentionState]}</span>
                  {isAdminAttentionActive(item) && <span>{item.snoozedUntil ? "Odložené" : item.readAt ? "Prečítané" : "Neprečítané"}</span>}
                  <span className={`${styles.priority} ${priorityClass(item.priority)}`}>{adminAttentionPriorityLabels[item.priority]}</span>
                  <span>{adminAttentionSourceLabels[item.sourceType]}{item.contextLabel ? ` · ${item.contextLabel}` : ""}</span>
                </div>
                <h2>{item.title}</h2>
                {item.sourceType !== "AUTOMATION_ACTION" && (
                  <div className={styles.meta}><span>Zdrojový stav: {item.sourceType === "HELP_SOURCE_REVIEW" ? (helpSourceStateLabels[item.status] ?? item.status) : item.status}</span>{item.sourceType !== "HELP_SOURCE_REVIEW" && <span>ID: {item.sourceId}</span>}</div>
                )}
              </header>
              <div className={styles.reason}>
                <strong>Kontext</strong>
                <p>{item.reason}</p>
              </div>
              <div className={styles.details}>
                <strong>{formatAge(item.ageDays)}</strong>
                <div className={styles.meta}><span title={formatTimestamp(item.relevantAt)}>Od {formatTimestamp(item.relevantAt)}</span></div>
                {item.metadata?.map((entry) => <div className={styles.meta} key={`${entry.label}:${entry.value}`}><span>{entry.label}: {entry.value}</span></div>)}
              </div>
              <Link className={styles.open} href={item.targetHref}>{item.actionLabel ?? "Otvoriť"}</Link>
              {item.sourceType === "HELP_SOURCE_REVIEW" && /^(ADOPTION|LOST_FOUND):[1-9]\d*$/.test(item.sourceId) && (
                <div className={styles.sourceDecision}>
                  {safeSourceHref(item.sourceUrl) && (
                    <a className={styles.open} href={safeSourceHref(item.sourceUrl)!} target="_blank"
                      rel="noopener noreferrer nofollow">Otvoriť pôvodný zdroj</a>
                  )}
                  <AdminHelpSourceQuickActions
                    entityType={item.sourceId.startsWith("ADOPTION:") ? "ADOPTION" : "LOST_FOUND"}
                    entityId={Number(item.sourceId.split(":")[1])}
                    checkedAt={item.sourceCheckedAt ?? null}
                  />
                </div>
              )}
              {isAdminAttentionActive(item) && <AdminAttentionActions item={item} />}
            </article>
          ))}
        </section>
      ) : page.availability !== "UNAVAILABLE" && (
        <div className={styles.empty}>
          <h2>{selectedUnavailable
            ? "Zvolený zdroj je momentálne nedostupný"
            : selectedEmpty ? "Zvolený zdroj nemá otvorené položky"
              : hasFilters ? "Pre zvolený filter sa nič nenašlo" : emptyViewLabels[currentView]}</h2>
          <p>{selectedUnavailable
            ? "Skúste načítať upozornenia znova."
            : hasFilters ? <Link href={queueHref({ view: currentView })}>Zobraziť všetky zdroje a priority</Link>
              : currentView === "unread" && page.summary.active > 0 ? <Link href={queueHref({ view: "pending" })}>Otvoriť upozornenia na vybavenie</Link> : null}</p>
        </div>
      )}

      {(page.pagination.nextCursor || page.pagination.invalidCursor) && (
        <nav className="admin-pagination" aria-label="Stránkovanie upozornení" data-admin-list-pagination>
          {page.pagination.invalidCursor
            ? <Link href={queueHref(filters)}>Prvá strana</Link>
            : <span aria-disabled="true">Aktuálna strana</span>}
          {page.pagination.nextCursor
            ? <Link href={queueHref(filters, page.pagination.nextCursor)}>Ďalšia strana →</Link>
            : <span aria-disabled="true">Ďalšia strana →</span>}
        </nav>
      )}
    </div>
  );
}
