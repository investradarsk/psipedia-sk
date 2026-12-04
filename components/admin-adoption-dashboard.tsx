"use client";

import Link from "next/link";
import { useAdminProfilePageSelection } from "@/components/admin-profile-page-selection";
import { AdminBulkActionToolbar } from "@/components/admin-interaction-system";
import { AdminBulkStatusActions } from "@/components/admin-bulk-status-actions";
import { AdminRecordBulkDelete } from "@/components/admin-record-bulk-delete";
import { AdminRecordId } from "./admin-record-id";
import { AdminRecordTable } from "./admin-record-table";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { AdminInlineDraftGuard } from "@/components/admin-inline-draft-guard";
import { inlineSaveMessage } from "@/lib/admin-inline-save-status";
import { AdminInlineRowActions, AdminInlineCellInput } from "@/components/admin-inline-edit-controls";
import { AdminReviewCheckbox } from "@/components/admin-review-checkbox";
import { AdminNumberedPagination } from "@/components/admin-pagination";
import { AdminDataTableRegion } from "@/components/admin-data-table-region";
import { adminFilteredListHref } from "@/lib/admin-list-query";
import { adminDetailHref } from "@/lib/admin-return-navigation";
import { adoptionRegions, adoptionStatusLabels, adoptionStatuses } from "@/lib/adoption";
import {
  type AdoptionAdminListFilters,
  type AdoptionAdminListResult,
  type AdoptionAdminSort,
  type AdoptionAdminSummary,
} from "@/lib/adoption-admin-store";
import { adoptionAdminSorts } from "@/lib/adoption-admin-sorts";
import styles from "./admin-lost-found.module.css";

function formatDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat("sk-SK", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Bratislava",
  }).format(date);
}

function adminHref(filters: AdoptionAdminListFilters, overrides: Partial<AdoptionAdminListFilters> = {}) {
  const next = { ...filters, ...overrides };
  return adminFilteredListHref("/admin/adopcie", [
    ["q", next.q],
    ["status", next.status],
    ["freshness", next.freshness && next.freshness !== "all" ? next.freshness : ""],
    ["breed", next.breed],
    ["region", next.region],
    ["locality", next.locality],
    ["sort", next.sort && next.sort !== "updated-desc" ? next.sort : ""],
  ], next.page ?? 1);
}

const sortLabels: Record<AdoptionAdminSort, string> = {
  "updated-desc": "Najnovšie aktualizované",
  "updated-asc": "Najstaršie aktualizované",
  "verified-desc": "Naposledy overené",
  "verified-asc": "Najstaršie overené",
  "name-asc": "Meno A–Z",
  "name-desc": "Meno Z–A",
};

export function AdminAdoptionDashboard({ result, filters, reviewedIds = [], bulkStatusEnabled = false }: { result: AdoptionAdminListResult; filters: AdoptionAdminListFilters; reviewedIds?: number[] | null; bulkStatusEnabled?: boolean }) {
  const router = useRouter();
  const listReturnHref = adminHref({ ...filters, page: result.pagination.page });
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const advancedActiveCount = [
    filters.status,
    filters.freshness && filters.freshness !== "all",
    filters.breed,
    filters.region,
    filters.locality,
  ].filter(Boolean).length;
  const advancedToggleLabel = (advancedFiltersOpen ? "Skryť filtre" : "Ďalšie filtre")
    + (advancedActiveCount > 0 ? ` (${advancedActiveCount})` : "");
  function clearAdvancedHref(query = filters.q) {
    return adminHref(filters, { q: query, status: "", freshness: "all", breed: "", region: "", locality: "", page: 1 });
  }
  const reviewed = reviewedIds === null ? null : new Set(reviewedIds);
  const [inlineDraft, setInlineDraft] = useState<{ id: number; key: string; updatedAt: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const viewKey = JSON.stringify([filters, result.pagination.page, result.items.map(item => item.id)]);
  const [selected, setSelected] = useAdminProfilePageSelection(viewKey, result.items.map((item) => item.id));
  const activeInline = inlineDraft?.key === viewKey && result.items.some(item => item.id === inlineDraft.id && item.updatedAt === inlineDraft.updatedAt)
    ? inlineDraft : null;
  function beginInline(item: AdoptionAdminSummary) {
    if (inlineDraft || busy || item.status === "ARCHIVED") return;
    setMessage("");
    setInlineDraft({ id: item.id, updatedAt: item.updatedAt, key: viewKey, name: item.name });
  }
  async function saveInline() {
    const draft = activeInline;
    if (!draft || busy || !draft.name.trim()) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/adoptions/" + draft.id, {
        method: "PATCH", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "set-inline-name", name: draft.name, expectedUpdatedAt: draft.updatedAt }),
      });
      const data = await response.json() as { error?: string; notionFieldSync?: unknown };
      if (!response.ok) throw new Error(data.error || "Meno psa sa nepodarilo uložiť.");
      setInlineDraft(null);
      setMessage(inlineSaveMessage(data.notionFieldSync));
      router.refresh();
    } catch (error) {
      setMessage("Uloženie nepotvrdené: " + (error instanceof Error ? error.message : "Rýchla úprava zlyhala."));
    } finally {
      setBusy(false);
    }
  }
  const stats = [
    { key: "all", label: "Všetky", count: result.counts.total, href: adminHref(filters, { status: "", freshness: "all", page: 1 }), active: !filters.status && (filters.freshness ?? "all") === "all" },
    ...adoptionStatuses.map((status) => ({ key: status, label: adoptionStatusLabels[status], count: result.counts[status], href: adminHref(filters, { status, freshness: "all", page: 1 }), active: filters.status === status && (filters.freshness ?? "all") === "all" })),
    { key: "stale", label: "Treba overiť", count: result.counts.stale, href: adminHref(filters, { status: "", freshness: "stale", page: 1 }), active: !filters.status && filters.freshness === "stale" },
  ];

  return <>
    <AdminInlineDraftGuard active={Boolean(inlineDraft)} stale={Boolean(inlineDraft && !activeInline)} busy={busy} onCancel={() => setInlineDraft(null)} />
    <nav className={`${styles.tabs} ${styles.adoptionTabs}`} aria-label="Globálne počty adopcií">{stats.map((stat)=><Link key={stat.key} data-active={stat.active} href={stat.href}>{stat.label} <strong>{stat.count}</strong></Link>)}</nav>
    <form className={styles.filters} method="get" role="search" aria-label="Filtrovať adopcie" data-admin-list-filters data-admin-content-module="adoptions-list">
      <input ref={searchInput} data-admin-list-search name="q" defaultValue={filters.q} aria-label="Vyhľadávanie" placeholder="Meno, organizácia, mesto…" />
      <div className={styles.advancedFilterActions}>
        <button type="button" className={styles.advancedToggle} data-admin-list-toggle aria-controls="admin-adoption-advanced-filters"
          aria-label={advancedToggleLabel} aria-expanded={advancedFiltersOpen} onClick={() => setAdvancedFiltersOpen(open => !open)}>
          {advancedToggleLabel}
        </button>
        {advancedActiveCount > 0 && (
          <Link className={styles.clearAdvancedFilters} href={clearAdvancedHref()} prefetch={false}
            aria-label="Vyčistiť rozšírené filtre"
            onClick={event => {
              if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
              const query = searchInput.current?.value ?? filters.q;
              if (query === filters.q) return;
              event.preventDefault();
              router.push(clearAdvancedHref(query));
            }}>
            Vyčistiť
          </Link>
        )}
      </div>
      <div id="admin-adoption-advanced-filters" className={styles.advancedFilters} data-admin-list-advanced data-expanded={advancedFiltersOpen}>
      <select name="status" defaultValue={filters.status ?? ""} aria-label="Stav adopcie"><option value="">Všetky stavy</option>{adoptionStatuses.map((status)=><option key={status} value={status}>{adoptionStatusLabels[status]}</option>)}</select>
      <select name="freshness" defaultValue={filters.freshness ?? "all"} aria-label="Overenie"><option value="all">Všetky overenia</option><option value="stale">Treba overiť</option><option value="fresh">Čerstvo overené</option></select>
      <input name="breed" defaultValue={filters.breed} aria-label="Plemeno" placeholder="Plemeno" />
      <select name="region" defaultValue={filters.region ?? ""} aria-label="Kraj"><option value="">Všetky kraje</option>{adoptionRegions.map((region)=><option key={region} value={region}>{region}</option>)}</select>
      <input name="locality" defaultValue={filters.locality} aria-label="Mesto alebo okres" placeholder="Mesto / okres" />
      <select name="sort" defaultValue={filters.sort ?? "updated-desc"} aria-label="Radenie">{adoptionAdminSorts.map((sort)=><option key={sort} value={sort}>{sortLabels[sort]}</option>)}</select>
      </div>
      <button type="submit">Filtrovať</button>
    </form>
    {message && <p role="status">{message}</p>}
    {selected.size > 0 && <AdminBulkActionToolbar selectedCount={selected.size} selectionDescription="Výber platí pre aktuálnu stranu."
      onClear={()=>setSelected(new Set())}
      primaryAction={bulkStatusEnabled?<AdminBulkStatusActions agenda="adoptions" items={result.items.filter(item=>selected.has(item.id)).map(({id,status,updatedAt})=>({id,status,updatedAt}))} disabled={busy||Boolean(inlineDraft)} onFinished={ids=>{setSelected(current=>new Set([...current].filter(id=>!ids.includes(id))));router.refresh();}}/>:undefined}
      destructiveAction={<AdminRecordBulkDelete kind="adoptions" selectedIds={[...selected]} disabled={busy || Boolean(inlineDraft)} onFinished={ids=>{setSelected(current=>new Set([...current].filter(id=>!ids.includes(id))));router.refresh();}}/>}/>}

    <div className={styles.adoptionTableRegion}>
      <AdminDataTableRegion className={styles.tableWrap} label="Zoznam adopcií – tabuľka">
        {result.items.length ? <AdminRecordTable
          stickyActions
          rows={result.items}
          label="Adopcie"
          rowDataAttribute="data-admin-adoption-row"
          stretch serverSorted busy={busy}
          serverSorting={{
            id: (filters.sort ?? "updated-desc").split("-")[0],
            desc: (filters.sort ?? "updated-desc").endsWith("-desc"),
            allowedIds: ["name", "updated", "verified"],
            onChange: next => {
              if (inlineDraft) return;
              if (!["name", "updated", "verified"].includes(next.id)) return;
              router.push(adminHref(filters, {
                sort: (next.id + (next.desc ? "-desc" : "-asc")) as AdoptionAdminSort,
                page: 1,
              }));
            },
          }}
          selection={{
            disabled: Boolean(inlineDraft),
            selectedIds: [...selected],
            labelForRow: item => `Označiť adopciu ${item.name}`,
            onChange: ids => setSelected(new Set(ids)),
          }}
          columns={[
            { id: "name", label: "Pes", width: 275, sortValue: item => item.name, cell: item =>
              <div className={styles.rowTitle}>
                {activeInline?.id === item.id
                  ? <AdminInlineCellInput label={"Meno psa " + item.name} value={activeInline.name}
                      maxLength={180} required disabled={busy}
                      onChange={name => setInlineDraft(previous => previous ? { ...previous, name } : null)} />
                  : <strong><Link href={adminDetailHref(`/admin/adopcie/${item.id}`, listReturnHref)}>{item.name}</Link></strong>}
                <small>/{item.slug}</small><small>{item.breedName || "Plemeno neuvedené"}</small>
              </div> },
            { id: "status", label: "Stav", width: 145, cell: item => adoptionStatusLabels[item.status] },
            { id: "organization", label: "Organizácia", width: 180, cell: item => item.organizationName || "—" },
            { id: "city", label: "Lokalita", width: 175,
              cell: item => [item.city, item.district, item.region].filter(Boolean).join(" · ") || "—" },
            { id: "verified", label: "Overenie", width: 152,
              sortValue: item => item.lastVerifiedAt || "",
              cell: item => <div className={styles.rowTitle}><strong>{formatDate(item.lastVerifiedAt) || "Neoverené"}</strong>{item.stale && <small>Treba overiť</small>}</div> },
            { id: "updated", label: "Aktualizované", width: 160, sortValue: item => item.updatedAt,
              cell: item => formatDate(item.updatedAt) || "—" },
            { id: "publication", label: "Web / SEO", width: 150, cell: item =>
              <div className={styles.rowTitle}><strong>{item.status === "ACTIVE" || item.status === "RESERVED" ? "Verejný profil" : "Neverejný profil"}</strong><small>{item.indexable ? "index" : "noindex"}</small></div> },
            { id: "actions", label: "Akcie", width: 240,
              cell: item => <div className={styles.rowTitle}>
                {reviewed
              ? <AdminReviewCheckbox entityType="ADOPTION" entityId={item.id} initialReviewed={reviewed.has(item.id)} disabled={Boolean(inlineDraft)} compact />
              : <span aria-label="Stav redakčnej kontroly nedostupný">—</span>}
                {item.status !== "ARCHIVED" && <span className={styles.inlineDesktop}><AdminInlineRowActions
                  editing={activeInline?.id === item.id} busy={busy}
                  disabled={Boolean(activeInline && activeInline.id !== item.id) || (activeInline?.id === item.id && !activeInline.name.trim())}
                  onEdit={() => beginInline(item)} onSave={() => void saveInline()}
                  onCancel={() => { if (!busy) setInlineDraft(null); }}
                /></span>}
                <Link className={styles.edit} href={adminDetailHref(`/admin/adopcie/${item.id}`, listReturnHref)}>Upraviť →</Link>
              </div> },
          ]}
        /> : <p>Žiadne adopcie pre zvolené filtre.</p>}
      </AdminDataTableRegion>
    </div>
    <section className={styles.adoptionCards} aria-label="Zoznam adopcií – mobilné karty">
      {result.items.map((item) => {
        const locality = [item.city, item.district, item.region].filter(Boolean).join(" · ");
        const verified = formatDate(item.lastVerifiedAt);
        const isPublic = item.status === "ACTIVE" || item.status === "RESERVED";
        return <article key={item.id} className={styles.adoptionCard}>
          <label className={styles.mobileCardSelect}>
            <input type="checkbox" checked={selected.has(item.id)} disabled={busy || Boolean(inlineDraft)}
              aria-label={"Označiť adopciu " + item.name}
              onChange={event => setSelected(current => {
                const next = new Set(current);
                if (event.target.checked) next.add(item.id); else next.delete(item.id);
                return next;
              })} />
            Označiť
          </label>
          <div className={styles.adoptionCardTop}>
            <div className={styles.adoptionCardIdentity}>
              <h2><Link href={adminDetailHref(`/admin/adopcie/${item.id}`, listReturnHref)}>{item.name}</Link></h2>
              <AdminRecordId id={item.id} compact />
              <small>#{item.id} · {item.breedName || "Plemeno neuvedené"}</small>
            </div>
            <span className={styles.adoptionCardStatus}>{adoptionStatusLabels[item.status]}</span>
          </div>
          <dl className={styles.adoptionCardFacts}>
            <div><dt>Organizácia</dt><dd>{item.organizationName || "—"}</dd></div>
            <div><dt>Lokalita</dt><dd>{locality || "—"}</dd></div>
            <div><dt>Overenie</dt><dd>{verified || "Neoverené"}{item.stale && <span className={styles.adoptionCardWarning}> · Treba overiť</span>}</dd></div>
            <div><dt>Web</dt><dd>{isPublic ? "Verejný profil" : "Neverejný profil"} · {item.indexable ? "index" : "noindex"}</dd></div>
          </dl>
          <div className={styles.adoptionCardActions}>
            {reviewed
              ? <AdminReviewCheckbox entityType="ADOPTION" entityId={item.id} initialReviewed={reviewed.has(item.id)} disabled={Boolean(inlineDraft)} compact />
              : <span aria-label="Stav redakčnej kontroly nedostupný">—</span>}
            <Link className={styles.edit} href={adminDetailHref(`/admin/adopcie/${item.id}`, listReturnHref)}>Upraviť →</Link>
          </div>
        </article>;
      })}
      {!result.items.length && <p>Žiadne adopcie pre zvolené filtre.</p>}
    </section>
    <AdminNumberedPagination page={result.pagination.page} totalPages={result.pagination.totalPages}
      hrefForPage={(page)=>adminHref(filters,{page})} className={styles.pagination}
      ariaLabel="Stránkovanie adopcií" />
  </>;
}
