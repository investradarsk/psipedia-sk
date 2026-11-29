"use client";

import Link from "next/link";
import { useAdminProfilePageSelection } from "@/components/admin-profile-page-selection";
import { AdminRecordBulkDelete } from "@/components/admin-record-bulk-delete";
import { removeAdminRecordFromList, adminListRemovalMessage } from "@/lib/admin-record-list-delete";
import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { AdminInlineDraftGuard } from "@/components/admin-inline-draft-guard";
import { AdminInlineRowActions, AdminInlineCellInput } from "@/components/admin-inline-edit-controls";
import { inlineSaveMessage } from "@/lib/admin-inline-save-status";
import { AdminRecordTable } from "@/components/admin-record-table";
import { AdminReviewCheckbox } from "@/components/admin-review-checkbox";
import {
  AdminActionButton,
  AdminBulkActionToolbar,
  AdminDestructiveConfirmDialog,
  AdminModalDialog,
} from "@/components/admin-interaction-system";
import { getHelpCategory, helpCaseHref } from "@/lib/help";
import { HELP_ADMIN_CATEGORIES, isHelpAdminCreateCategory, type HelpAdminFilters } from "@/lib/help-admin-query";
import { adminFilteredListHref } from "@/lib/admin-list-query";
import { adminDetailHref } from "@/lib/admin-return-navigation";
import type { ManagedHelpCaseSummary } from "@/lib/help-store";
import styles from "./admin-help-bulk.module.css";

type DashboardData = {
  items: ManagedHelpCaseSummary[];
  totals: { total: number; published: number; draft: number; urgent: number; current: number; resolved: number };
  categoryCounts: Record<string, number>;
  resultCount: number;
  page: number;
  pages: number;
};

type BulkStatus = "draft" | "published";
type BulkPreflight = { selectedCount: number; changeCount: number; items: { id: number; status: BulkStatus; updatedAt: string }[]; targetStatus: BulkStatus; error?: string };

function url(filters: HelpAdminFilters) {
  return adminFilteredListHref("/admin/pomoc", [
    ["category", filters.category !== "all" ? filters.category : ""],
    ["status", filters.status !== "all" ? filters.status : ""],
    ["urgent", filters.urgent !== "all" ? filters.urgent : ""],
    ["state", filters.state !== "all" ? filters.state : ""],
    ["organization", filters.organization],
    ["location", filters.location],
    ["q", filters.q],
    ["sort", filters.sort && filters.sort !== "updated" ? filters.sort : ""],
    ["direction", filters.direction && filters.direction !== "desc" ? filters.direction : ""],
  ], filters.page);
}

const subscribeToHydration = () => () => {};

export function AdminHelpDashboard({ data, filters, reviewedIds = [] }: { data: DashboardData; filters: HelpAdminFilters; reviewedIds?: number[] }) {
  const router = useRouter();
  // A streamed form can appear before React hydrates it. Do not allow
  // edits to uncontrolled inputs to be lost during that hydration window.
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const reviewed = useMemo(() => new Set(reviewedIds), [reviewedIds]);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ManagedHelpCaseSummary | null>(null);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<{ id: number; key: string; category: string; updatedAt: string; title: string; excerpt: string } | null>(null);
  const [inlineBusy, setInlineBusy] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkReviewState, setBulkReview] = useState<{ key: string; targetStatus: BulkStatus; preview: BulkPreflight } | null>(null);
  const { items, totals, categoryCounts, resultCount, page, pages } = data;
  const viewFingerprint = [
    filters.category, filters.status, filters.urgent, filters.state,
    filters.organization, filters.location, filters.q, filters.sort ?? "updated", filters.direction ?? "desc", String(page),
  ].join("|");
  const bulkReview = bulkReviewState?.key === viewFingerprint ? bulkReviewState : null;
  const [selected, setSelected] = useAdminProfilePageSelection(viewFingerprint, items.map((item) => item.id));
  const selectedCount = selected.size;
  const activeDraft = draft?.key === viewFingerprint && items.some((item) => item.id === draft.id && item.updatedAt === draft.updatedAt && item.category === draft.category) ? draft : null;

  function beginInline(item: ManagedHelpCaseSummary) {
    if (draft || bulkBusy || deletingId !== null || !isHelpAdminCreateCategory(item.category)) return;
    setMessage("");
    setBulkReview(null);
    setDraft({ id: item.id, key: viewFingerprint, category: item.category, updatedAt: item.updatedAt, title: item.title, excerpt: item.excerpt });
  }

  async function saveInline() {
    if (!activeDraft || inlineBusy || !activeDraft.title.trim()) return;
    setInlineBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/help/" + activeDraft.id, {
        method: "PATCH", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "set-inline-editorial", expectedCategory: activeDraft.category,
          expectedUpdatedAt: activeDraft.updatedAt, changes: { title: activeDraft.title, excerpt: activeDraft.excerpt } }),
      });
      const result = await response.json() as { error?: string; notionFieldSync?: unknown };
      if (!response.ok) throw new Error(result.error || "Rýchlu úpravu sa nepodarilo uložiť.");
      setDraft(null);
      setMessage(inlineSaveMessage(result.notionFieldSync));
      router.refresh();
    } catch (error) {
      setMessage("Uloženie nepotvrdené: " + (error instanceof Error ? error.message : "Rýchla úprava zlyhala."));
    } finally { setInlineBusy(false); }
  }

  function clearSelection() {
    setSelected(new Set());
  }

  async function prepareBulk(targetStatus: BulkStatus) {
    if (draft || !selectedCount || bulkBusy) return;
    setBulkBusy(true);
    setMessage("");
    try {
      const selection = { mode: "ids" as const, ids: [...selected] };
      const previewResponse = await fetch("/api/admin/help/bulk", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "preflight", targetStatus, selection }),
      });
      const preview = await previewResponse.json() as BulkPreflight;
      if (!previewResponse.ok) throw new Error(preview.error || "Hromadnú zmenu sa nepodarilo pripraviť.");
      if (!preview.changeCount) {
        setMessage("Označené záznamy už majú požadovaný publikačný stav.");
        return;
      }
      setBulkReview({ key: viewFingerprint, targetStatus, preview });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Hromadnú zmenu sa nepodarilo pripraviť.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function applyBulk() {
    if (draft || !bulkReview || bulkBusy) return;
    setBulkBusy(true);
    setMessage("");
    try {
      const { targetStatus, preview } = bulkReview;
      const applyResponse = await fetch("/api/admin/help/bulk", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "apply", targetStatus, confirmedCount: preview.items.length, items: preview.items }),
      });
      const applied = await applyResponse.json() as { requested?: number; changed?: number; error?: string };
      if (!applyResponse.ok) throw new Error(applied.error || "Hromadná zmena zlyhala.");
      clearSelection();
      setBulkReview(null);
      setMessage(`Zmenených záznamov: ${applied.changed ?? 0} z ${applied.requested ?? preview.items.length} potvrdených.`);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Hromadná zmena zlyhala.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function removeItem(item: ManagedHelpCaseSummary) {
    if (draft || deletingId !== null || bulkBusy) return;
    setDeletingId(item.id); setMessage("");
    try {
      const result = await removeAdminRecordFromList("help", item.id, item.title);
      setSelected((current) => { const next = new Set(current); next.delete(item.id); return next; });
      setPendingDelete(null);
      setMessage(adminListRemovalMessage(result, "Prípad"));
      router.refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Prípad sa nepodarilo odstrániť."); }
    finally { setDeletingId(null); }
  }

  return <div className={styles.dashboard} data-admin-content-module="help-list">
    <AdminInlineDraftGuard active={Boolean(draft)} stale={Boolean(draft && !activeDraft)} busy={inlineBusy} onCancel={() => setDraft(null)} />
    <section className={`admin-stats ${styles.stats}`} aria-label="Stav prípadov pomoci">
      <div><span>Všetky prípady pomoci</span><strong>{totals.total}</strong></div>
      <div><span>Publikované</span><strong>{totals.published}</strong></div>
      <div><span>Koncepty</span><strong>{totals.draft}</strong></div>
      <div><span>Aktívne</span><strong>{totals.current}</strong></div>
      <div><span>Urgentné aktívne</span><strong>{totals.urgent}</strong></div>
      <div><span>Vybavené</span><strong>{totals.resolved}</strong></div>
    </section>

    <section className="admin-panel" data-admin-help-list>
      <form className={styles.filters} action="/admin/pomoc" method="get" role="search" aria-label="Filtrovať prípady pomoci" data-admin-list-filters data-hydrated={hydrated} inert={!hydrated}>
        {filters.sort && <input type="hidden" name="sort" value={filters.sort} />}
        {filters.direction && <input type="hidden" name="direction" value={filters.direction} />}
        <label className={styles.searchField} data-admin-list-search><span>Hľadať</span><input name="q" defaultValue={filters.q} placeholder="Názov, Admin ID, pes, mesto alebo organizácia" maxLength={120} /></label>
        <label><span>Kategória</span><select name="category" defaultValue={filters.category}><option value="all">Všetky kategórie ({totals.total})</option>{HELP_ADMIN_CATEGORIES.map((slug) => <option value={slug} key={slug}>{slug === "utulky" ? "Útulky" : getHelpCategory(slug)?.label ?? slug} ({categoryCounts[slug] ?? 0})</option>)}</select></label>
        <label><span>Publikácia</span><select name="status" defaultValue={filters.status}><option value="all">Všetky stavy</option><option value="published">Publikované</option><option value="draft">Koncepty</option></select></label>
        <label><span>Urgentnosť</span><select name="urgent" defaultValue={filters.urgent}><option value="all">Všetky</option><option value="urgent">Iba urgentné aktívne</option></select></label>
        <label><span>Stav prípadu</span><select name="state" defaultValue={filters.state}><option value="all">Všetky</option><option value="current">Aktívne</option><option value="resolved">Vybavené</option></select></label>
        <label><span>Organizácia / osoba</span><input name="organization" defaultValue={filters.organization} placeholder="Napr. Žltý pes" maxLength={120} /></label>
        <label><span>Lokalita</span><input name="location" defaultValue={filters.location} placeholder="Mesto, kraj alebo poznámka" maxLength={120} /></label>
        <div className={styles.filterActions} data-admin-list-filter-actions><button type="submit">Použiť filtre</button><Link prefetch={false} href="/admin/pomoc">Vymazať filtre</Link></div>
      </form>

      <div className={styles.bulk} aria-busy={bulkBusy} data-admin-list-selection>
        <span role="status">Označené: {selectedCount}</span>
      </div>
      {selectedCount > 0 && <AdminBulkActionToolbar
        selectedCount={selectedCount}
        selectionDescription="Výber patrí iba aktuálnej filtrovanej strane."
        primaryAction={<AdminActionButton variant="primary" disabled={Boolean(draft) || bulkBusy} onClick={() => void prepareBulk("published")}>Publikovať</AdminActionButton>}
        destructiveAction={<AdminActionButton variant="destructive" disabled={Boolean(draft) || bulkBusy} onClick={() => void prepareBulk("draft")}>Prepnúť na koncept</AdminActionButton>}
        onClear={clearSelection}
      />}
      {selectedCount > 0 && <AdminRecordBulkDelete
        kind="help" selectedIds={[...selected]} disabled={Boolean(draft) || bulkBusy}
        onFinished={() => { setSelected(new Set()); router.refresh(); }}
      />}
      {message && <p className="admin-flash" role="status">{message}</p>}
      <p className="admin-help-results" role="status" data-admin-list-results>Nájdené: <strong>{resultCount}</strong>{pages > 1 && <> · Strana {page} z {pages}</>}</p>
      {items.length ? <AdminRecordTable
        stickyActions
        rows={items}
        label="Prípady Pomoci psom"
          stretch
        busy={bulkBusy || inlineBusy}
        serverSorted
        serverSorting={{
          id: filters.sort ?? "updated",
          desc: (filters.direction ?? "desc") === "desc",
          allowedIds: ["title", "city", "status", "updated"],
          onChange: next => {
            if (draft) return;
            if (!["title", "city", "status", "updated"].includes(next.id)) return;
            router.push(url({ ...filters, sort: next.id as NonNullable<HelpAdminFilters["sort"]>,
              direction: next.desc ? "desc" : "asc", page: 1 }));
          },
        }}
        selection={{
          disabled: Boolean(draft),
          selectedIds: [...selected],
          rowInputDataAttribute: "data-help-row-select",
          selectAllLabel: "Označiť všetky na tejto strane",
          labelForRow: item => "Označiť " + item.title,
          onChange: ids => setSelected(new Set(ids)),
        }}
        columns={[
          { id: "title", label: "Záznam", width: 270, sortValue: (item) => item.title, cell: (item) => activeDraft?.id === item.id ? <AdminInlineCellInput label={"Názov prípadu " + item.title} value={activeDraft.title} maxLength={180} required disabled={inlineBusy} onChange={title => setDraft(current => current ? { ...current, title } : null)} /> : <Link prefetch={false} href={adminDetailHref("/admin/pomoc/" + item.id, url({ ...filters, page }))}><strong>{item.title}</strong></Link> },
          { id: "excerpt", label: "Krátky popis", width: 230, cell: (item) => activeDraft?.id === item.id ? <AdminInlineCellInput label={"Krátky popis " + item.title} value={activeDraft.excerpt} maxLength={700} disabled={inlineBusy} onChange={excerpt => setDraft(current => current ? { ...current, excerpt } : null)} /> : <span title={item.excerpt}>{item.excerpt || "—"}</span> },
          { id: "category", label: "Kategória", width: 160, sortValue: (item) => item.category, cell: (item) => item.category === "utulky" ? "Útulok" : getHelpCategory(item.category)?.label ?? item.category },
          { id: "city", label: "Mesto", width: 140, sortValue: (item) => item.city || "", cell: (item) => item.city || "—" },
          { id: "organization", label: "Organizácia", width: 180, sortValue: (item) => item.organization || "", cell: (item) => item.organization || "—" },
          { id: "status", label: "Publikácia", width: 130, sortValue: (item) => item.status, cell: (item) => <span className={"admin-status admin-status--" + item.status}>{item.status === "published" ? "Publikované" : "Koncept"}</span> },
          { id: "resolved", label: "Stav prípadu", width: 130, sortValue: (item) => item.resolved ? 1 : 0, cell: (item) => item.resolved ? "Vybavené" : item.urgent ? "Urgentné" : "Aktívne" },
          { id: "updated", label: "Aktualizované", width: 148, sortValue: (item) => item.updatedAt, cell: (item) => new Date(item.updatedAt).toLocaleDateString("sk-SK") },
          { id: "reviewed", label: "AI kontrola", width: 145, cell: (item) => <AdminReviewCheckbox entityType="HELP_CASE" entityId={item.id} initialReviewed={reviewed.has(item.id)} disabled={Boolean(draft)} compact /> },
          { id: "actions", label: "Akcie", width: 240, cell: (item) => <div className={styles.tableActions}>
            {isHelpAdminCreateCategory(item.category) && <AdminInlineRowActions editing={activeDraft?.id === item.id} busy={inlineBusy} disabled={bulkBusy || deletingId !== null || (Boolean(draft) && activeDraft?.id !== item.id) || (activeDraft?.id === item.id && !activeDraft.title.trim())} onEdit={() => beginInline(item)} onSave={() => void saveInline()} onCancel={() => { if (!inlineBusy) setDraft(null); }} />}
            <Link prefetch={false} href={adminDetailHref("/admin/pomoc/" + item.id, url({ ...filters, page }))}>Detail</Link>
            {item.status === "published" && <Link prefetch={false} href={helpCaseHref(item)} target="_blank" rel="noreferrer">Web ↗</Link>}
            <AdminActionButton variant="destructive" disabled={Boolean(draft) || deletingId !== null || bulkBusy} onClick={() => setPendingDelete(item)}>{deletingId === item.id ? "Odstraňujem…" : "Odstrániť"}</AdminActionButton>
          </div> },
        ]}
      />  : <div className="admin-empty"><span>🔎</span><h2>Žiadne prípady pomoci pre tento výber</h2><p>Skús upraviť kategóriu, stav, organizáciu, lokalitu alebo hľadaný výraz.</p></div>}
      {pages > 1 && <nav className={`admin-help-pagination ${styles.pagination}`} aria-label="Stránkovanie prípadov pomoci" data-admin-list-pagination>{page > 1 ? <Link prefetch={false} href={url({ ...filters, page: page - 1 })}>← Predchádzajúca</Link>  : <span aria-disabled="true">← Predchádzajúca</span>}<strong aria-current="page" aria-live="polite" aria-atomic="true">Strana {page} z {pages}</strong>{page < pages ? <Link prefetch={false} href={url({ ...filters, page: page + 1 })}>Ďalšia →</Link>  : <span aria-disabled="true">Ďalšia →</span>}</nav>}
    </section>

    <AdminModalDialog
      open={bulkReview !== null}
      title={bulkReview?.targetStatus === "published" ? "Publikovať vybrané prípady pomoci" : "Presunúť vybrané prípady pomoci do konceptu"}
      description={bulkReview?.targetStatus === "published"
        ? "Prípady budú viditeľné na verejnom webe. Stav riešenia prípadu zostane rovnaký."
        : "Prípady sa skryjú z verejného webu. V Admine ich môžete ďalej upravovať."}
      onClose={() => { if (!bulkBusy) setBulkReview(null); }}
      footer={<>
        <AdminActionButton variant="neutral" disabled={bulkBusy} onClick={() => setBulkReview(null)}>Zrušiť</AdminActionButton>
        <AdminActionButton
          variant={bulkReview?.targetStatus === "draft" ? "destructive" : "primary"}
          disabled={bulkBusy || !bulkReview}
          onClick={() => void applyBulk()}
        >
          {bulkBusy ? "Spracúvam…" : bulkReview?.targetStatus === "published" ? "Publikovať" : "Presunúť do konceptu"}
        </AdminActionButton>
      </>}
    >
      {bulkReview && <p>
        Zmení sa <strong>{bulkReview.preview.changeCount}</strong> z {bulkReview.preview.selectedCount} označených záznamov.
        {bulkReview.preview.selectedCount - bulkReview.preview.changeCount > 0 && <> {bulkReview.preview.selectedCount - bulkReview.preview.changeCount} už má cieľový stav.</>}
      </p>}
    </AdminModalDialog>
    <AdminDestructiveConfirmDialog
      open={pendingDelete !== null}
      title="Natrvalo odstrániť prípad pomoci"
      description={pendingDelete ? `Naozaj chceš natrvalo odstrániť „${pendingDelete.title}“?` : undefined}
      affectedCount={pendingDelete ? 1 : 0}
      affectedLabel="Prípad pomoci"
      confirmLabel="Natrvalo odstrániť"
      pending={deletingId !== null}
      onCancel={() => { if (deletingId === null) setPendingDelete(null); }}
      onConfirm={() => { if (pendingDelete) void removeItem(pendingDelete); }}
    />
  </div>;
}
