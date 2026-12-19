import Link from "next/link";
import { getArticleProfileCards } from "@/lib/article-profile-card-store";
import { env } from "cloudflare:workers";
import { findSimilarArticles } from "@/lib/article-similarity-review";
import type { ManagedArticle } from "@/lib/article-store";
import { adminReturnHref } from "@/lib/admin-return-navigation";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminArticleEditor } from "@/components/admin-article-editor";
import { AdminArticleAuthorization } from "@/components/admin-article-authorization";
import { AdminRecordViewStats } from "@/components/admin-record-view-stats";
import { AdminShell } from "@/components/admin-shell";
import { requireAdminPageUser } from "@/lib/admin-auth";
import { getManagedArticleById } from "@/lib/article-store";
import { listAdminArticleBreedOptions } from "@/lib/breed-store";
import { listArticleTopics } from "@/lib/article-topics";
import { articlePromoUtcDay } from "@/lib/article-promo";
import { listManagedPortalSections } from "@/lib/section-store";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ calendarDay?: string; calendarTime?: string; returnTo?: string | string[]; podobne?: string; facebookDraft?: string }> };

async function SimilarArticles({article}:{article:ManagedArticle}){
  const db=(env as unknown as {DB?:D1Database}).DB;
  const report=db?await findSimilarArticles(db,article).catch(()=>null):null;
  const labels={SAME_TITLE:"Rovnaký nadpis",SIMILAR_TITLE:"Podobný nadpis",SAME_BODY:"Rovnaký obsah",SIMILAR_BODY:"Podobný obsah"};
  return <section className="admin-panel" style={{padding:16}}>
    <h3>Podobné články</h3>
    <p>Porovnanie poslednej uloženej verzie. Nejde o automatické rozhodnutie o publikovaní ani zmazaní.</p>
    {!report?<p role="status">Kontrola sa nepodarila. Výsledok nie je overený.</p>:<>
      <p>Porovnaných {report.titleScanned} nadpisov a {report.scanned} obsahových záznamov. {(report.incomplete||report.bodyIncomplete)&&"Časť archívu alebo obsahu nebola skontrolovaná."}</p>
      {report.candidates.length?<div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Článok</th><th>Stav</th><th>Zhoda</th></tr></thead><tbody>
      {report.candidates.map(candidate=><tr key={candidate.id}><td><Link href={`/admin/clanky/${candidate.id}`} prefetch={false}>{candidate.title}</Link></td><td>{candidate.status==="published"?"Publikovaný":candidate.status==="scheduled"?"Naplánovaný":"Koncept"}</td><td>{labels[candidate.reason]} · {candidate.score} %</td></tr>)}
      </tbody></table></div>:<p>V skontrolovanom rozsahu sa nenašli kandidáti.</p>}
    </>}
    <Link href={`/admin/clanky/${article.id}`} prefetch={false}>Skryť porovnanie</Link>
  </section>;
}

async function ArticleTitleWarning({article}:{article:ManagedArticle}){
  if((env as unknown as {NOTION_PROFILE_AUTHORITY_MODE?:string}).NOTION_PROFILE_AUTHORITY_MODE!=="validated-text")return null;
  const db=(env as unknown as {DB?:D1Database}).DB;
  const report=db?await findSimilarArticles(db,article,{titlesOnly:true}).catch(()=>null):null;
  if(!report?.candidates.length)return null;
  return <section className="admin-panel" role="status"><strong>Možná duplicita článku</strong><p>{report.candidates.map(candidate=><span key={candidate.id}><Link href={`/admin/clanky/${candidate.id}`} prefetch={false}>{candidate.title}</Link>{" · "}</span>)}</p><p>Ide len o upozornenie. Uloženie ani publikovanie nie je blokované.</p></section>;
}

export default async function EditArticlePage({ params, searchParams }: Props) {
  const { id } = await params;
  const numericId = Number.parseInt(id, 10);
  if (!Number.isSafeInteger(numericId) || numericId < 1) notFound();
  const user = await requireAdminPageUser(`/admin/clanky/${id}`);
  const [article, breedOptions, managedSections, topicOptions] = await Promise.all([
    getManagedArticleById(numericId),
    listAdminArticleBreedOptions(500),
    listManagedPortalSections(),
    listArticleTopics({ includeInactive: true }),
  ]);
  if (!article) notFound();
  const profileCards = await getArticleProfileCards(article.blocks);
  const isNews = article.portalSection === "novinky";
  const query = await searchParams;
  const returnHref = adminReturnHref(query.returnTo, ["/admin/clanky", "/admin/kvalita/seo"]);
  const calendarDay = typeof query.calendarDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(query.calendarDay) ? query.calendarDay : null;
  const calendarTime = typeof query.calendarTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(query.calendarTime) ? query.calendarTime : "09:00";
  const returnToCalendar = calendarDay
    ? `/admin/clanky/kalendar?mesiac=${calendarDay.slice(0, 7)}&den=${calendarDay}&koncept=${numericId}&cas=${encodeURIComponent(calendarTime)}`
    : undefined;

  return (
    <AdminShell recordId={numericId}
      user={user}
      compactHeading
      eyebrow={article.status === "published" ? (isNews ? "Publikovaná novinka" : "Publikovaný článok") : article.status === "scheduled" ? "Naplánované publikovanie" : "Rozpracovaný koncept"}
      title={`Upraviť ${isNews ? "novinku" : "článok"}`}
      description="Zmeny ulož ako koncept alebo ich rovno publikuj na verejnom webe."
    >
      <Suspense fallback={null}>
        <AdminRecordViewStats entityType="ARTICLE" entityId={numericId} />
      </Suspense>
      {query.podobne!=="1"&&<Suspense fallback={null}><ArticleTitleWarning article={article}/></Suspense>}
      {query.podobne==="1"?<Suspense fallback={<p>Kontrolujú sa podobné články…</p>}><SimilarArticles article={article}/></Suspense>:<Link className="admin-secondary-action" href={`/admin/clanky/${article.id}?podobne=1`} prefetch={false}>Skontrolovať podobné články</Link>}
      <AdminArticleAuthorization articleId={numericId} />
      <AdminArticleEditor article={article} profileCards={profileCards} breedOptions={breedOptions} managedSections={managedSections} topicOptions={topicOptions} promoUtcDay={articlePromoUtcDay()} returnToCalendar={returnToCalendar} returnHref={returnHref} facebookDraftHandoff={query.facebookDraft === "1" && article.status === "draft"} />
    </AdminShell>
  );
}
