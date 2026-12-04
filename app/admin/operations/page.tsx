import Link from "next/link";
import { Suspense } from "react";
import { AdminAttentionQueue } from "@/components/admin-attention-queue";
import { AdminAttentionHistorySync } from "@/components/admin-attention-history-sync";
import { AdminShell } from "@/components/admin-shell";
import {
  isAdminAttentionPriority,
  isAdminAttentionQueueSourceType,
  isAdminAttentionView,
  type AdminAttentionFilters,
} from "@/lib/admin-attention-queue";
import { loadAdminAttentionPage } from "@/lib/admin-attention-queue-store";
import { loadRequestAdminAttentionSummary } from "@/lib/admin-attention-request";
import { requireAdminPageUser } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] ?? "" : value ?? "";

async function AdminOperationsContent({
  attentionPromise,
  filters,
  cursor,
}: {
  attentionPromise: ReturnType<typeof loadAdminAttentionPage>;
  filters: AdminAttentionFilters;
  cursor?: string;
}) {
  const attention = await attentionPromise;

  return (
    <>
      <AdminAttentionHistorySync cursor={cursor ?? ""} />
      <div id="centrum-pozornosti">
        <AdminAttentionQueue
          key={JSON.stringify({ ...filters, cursor: cursor ?? "" })}
          page={attention}
          filters={filters}
        />
      </div>
    </>
  );
}

export default async function AdminOperationsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requireAdminPageUser("/admin/operations");
  const raw = await searchParams;
  const source = first(raw.source);
  const priority = first(raw.priority);
  const view = first(raw.view);
  const filters: AdminAttentionFilters = {
    sourceType: isAdminAttentionQueueSourceType(source) ? source : "all",
    priority: isAdminAttentionPriority(priority) ? priority : "all",
    view: isAdminAttentionView(view) ? view : "unread",
  };

  const cursor = first(raw.cursor) || undefined;

  // One canonical read for both the bell and page; stream the shell before D1 finishes.
  const attentionPromise = loadAdminAttentionPage({ filters, cursor });
  const attentionSummaryPromise = loadRequestAdminAttentionSummary();

  return (
    <AdminShell
      user={user}
      eyebrow="Admin"
      title="Upozornenia"
      description="Žiadosti, podania a ďalšie úlohy na kontrolu."
      actions={
        <Link className="admin-secondary-action" href="/admin/operations/overovanie-zdrojov">
          Overovanie zdrojov psov
        </Link>
      }
      attentionSummaryPromise={attentionSummaryPromise}
    >
      <Suspense fallback={
        <div id="centrum-pozornosti" className="admin-panel" role="status" aria-busy="true">
          Načítavajú sa upozornenia…
        </div>
      }>
        <AdminOperationsContent attentionPromise={attentionPromise} filters={filters} cursor={cursor} />
      </Suspense>
    </AdminShell>
  );
}
