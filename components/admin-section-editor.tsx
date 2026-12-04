"use client";

import type { AdminImageInput } from "@/lib/admin-media-selection";
import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { arrayMove } from "@dnd-kit/sortable";
import { AdminSortableOrderPreview } from "@/components/admin-sortable-order-preview";
import { AdminContentHistory } from "@/components/admin-content-history";
import { AdminLexicalTextField } from "@/components/admin-lexical-text-field";
import { AdminLexicalAppendButton } from "@/components/admin-lexical-append-button";
import { appendLexicalPlainText } from "@/lib/editorial-lexical-append";
import { AdminSingleImageUpload } from "@/components/admin-single-image-upload";
import { adminImageUploadMessage, uploadAdminImage } from "@/lib/admin-image-upload";
import {
  AdminActionButton,
  AdminDrawer,
  AdminHelpText,
  AdminDestructiveConfirmDialog,
} from "@/components/admin-interaction-system";
import type {
  ManagedPortalSection,
  ManagedPortalSectionArticleCountResult,
} from "@/lib/section-store";
import type { PortalSubpage } from "@/lib/portal";
import styles from "./admin-section-editor.module.css";
import { EditorActionBar, EditorStatus, EditorWorkspace } from "@/components/admin-editor-workspace";

function lines(value?: string[]) {
  return value?.join("\n") ?? "";
}

function fromLines(value: string) {
  return value.split("\n").map((item) => item.trim()).filter(Boolean);
}

function serviceLines(value?: { label: string; href: string }[]) {
  return value?.map((item) => `${item.label} | ${item.href}`).join("\n") ?? "";
}

function fromServiceLines(value: string) {
  return value.split("\n").map((item) => {
    const [label, ...href] = item.split("|");
    return { label: label.trim(), href: href.join("|").trim() };
  }).filter((item) => item.label && item.href);
}

function formattedUpdatedAt(value?: string) {
  if (!value) return "nezistené";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "nezistené";
  return new Intl.DateTimeFormat("sk-SK", { dateStyle: "medium" }).format(date);
}

type SettingsTarget = { sectionSlug: string; subIndex: number } | null;
// Disable interactive settings until React has hydrated the server-rendered editor.
// Otherwise an early click can be silently lost before the drawer handler attaches.
const subscribeToHydration = () => () => {};

function nextDefaultSubpageSlug(subpages: readonly Pick<PortalSubpage, "slug">[]) {
  const base = "nova-podsekcia";
  const used = new Set(subpages.map(({ slug }) => slug.trim().replace(/^\/+|\/+$/g, "").slice(0, 80)));
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}


export function AdminSectionEditor({
  initialSections,
  articleCounts,
  initialOpenSlug,
}: {
  initialSections: ManagedPortalSection[];
  articleCounts: ManagedPortalSectionArticleCountResult;
  initialOpenSlug?: string;
}) {
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const [sections, setSections] = useState(initialSections);
  const [open, setOpen] = useState<string | null>(
    initialSections.some((section) => section.slug === initialOpenSlug)
      ? initialOpenSlug ?? null
      : initialSections[0]?.slug ?? null,
  );
  const [query, setQuery] = useState(initialOpenSlug ?? "");
  const [settingsTarget, setSettingsTarget] = useState<SettingsTarget>(null);
  const [pendingRemoval, setPendingRemoval] = useState<{slug:string;index:number;label:string}|null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState("");
  const [dirty, setDirty] = useState(false);
  const updateSections: typeof setSections = (value) => { setDirty(true); setSections(value); };
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const visibleSections = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("sk-SK");
    if (!needle) return sections;
    return sections.filter((section) =>
      [section.label, section.slug, section.description, ...section.subpages.flatMap((subpage) => [subpage.label, subpage.slug])]
        .join(" ")
        .toLocaleLowerCase("sk-SK")
        .includes(needle),
    );
  }, [query, sections]);

  const settingsSection = settingsTarget ? sections.find((section) => section.slug === settingsTarget.sectionSlug) : null;
  const settingsSubpage = settingsSection && settingsTarget ? settingsSection.subpages[settingsTarget.subIndex] : null;

  function update(slug: string, patch: Partial<ManagedPortalSection>) {
    updateSections((current) => current.map((section) => section.slug === slug ? { ...section, ...patch } : section));
    setMessage("");
    setError("");
  }

  function updateSubpage(sectionSlug: string, index: number, patch: Partial<PortalSubpage>) {
    updateSections((current) => current.map((section) => section.slug === sectionSlug
      ? { ...section, subpages: section.subpages.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item) }
      : section));
    setMessage("");
    setError("");
  }

  async function uploadSubpageImage(sectionSlug: string, subIndex: number, file: AdminImageInput) {
    const subpage = sections.find((item) => item.slug === sectionSlug)?.subpages[subIndex];
    if (!subpage || saving || uploading) return;
    const uploadKey = `${sectionSlug}:${subIndex}`;
    setUploading(uploadKey);
    setError("");
    setMessage("");
    try {
      // Keep the former puppy-area image folder and canonical sections PUT contract.
      const result = await uploadAdminImage(file, "articles");
      updateSubpage(sectionSlug, subIndex, {
        imageUrl: result.imageUrl,
        imageAlt: subpage.imageAlt || subpage.label,
      });
      setMessage(adminImageUploadMessage(result, "Ulož sekcie, aby sa fotografia zobrazila na webe."));
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Fotografiu sa nepodarilo nahrať.");
    } finally {
      setUploading("");
    }
  }

  function move(index: number, direction: -1 | 1) {
    updateSections((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next.map((section, position) => ({ ...section, position }));
    });
  }

  function reorderSections(from: number, to: number) {
    if (from === to || from < 0 || to < 0) return;
    updateSections((current) => {
      if (from >= current.length || to >= current.length) return current;
      return arrayMove(current, from, to).map((section, position) => ({ ...section, position }));
    });
    setMessage("");
    setError("");
  }

  function reorderSubpages(slug: string, from: number, to: number) {
    if (from === to || from < 0 || to < 0) return;
    updateSections((current) => current.map((section) => section.slug === slug &&
      from < section.subpages.length && to < section.subpages.length
      ? { ...section, subpages: arrayMove(section.subpages, from, to) }
      : section));
    setMessage("");
    setError("");
  }

  function addSubpage(slug: string) {
    updateSections((current) => current.map((section) => section.slug === slug
      ? { ...section, subpages: [...section.subpages, { slug: nextDefaultSubpageSlug(section.subpages), label: "Nová podsekcia", description: "" }] }
      : section));
  }

  function removeSubpage(slug: string, index: number) {
    const target=sections.find(item=>item.slug===slug)?.subpages[index];
    if (target) setPendingRemoval({slug,index,label:target.label});
  }
  function confirmRemoveSubpage() {
    const selection=pendingRemoval;
    setPendingRemoval(null);
    if (!selection) return;
    updateSections(current=>current.map(item=>item.slug===selection.slug
      ? {...item,subpages:item.subpages.filter((_,i)=>i!==selection.index)}
      : item));
    setMessage("");
    setError("");
  }

  function moveSubpage(slug: string, index: number, direction: -1 | 1) {
    updateSections((current) => current.map((section) => {
      if (section.slug !== slug) return section;
      const target = index + direction;
      if (target < 0 || target >= section.subpages.length) return section;
      const subpages = [...section.subpages];
      [subpages[index], subpages[target]] = [subpages[target], subpages[index]];
      return { ...section, subpages };
    }));
  }

  async function save() {
    if (saving || uploading) return;
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch("/api/admin/sections", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sections }),
      });
      const data = await response.json() as { sections?: ManagedPortalSection[]; error?: string };
      if (!response.ok || !data.sections) throw new Error(data.error || "Sekcie sa nepodarilo uložiť.");
      setSections(data.sections);
      setDirty(false);
      setMessage("Sekcie sú uložené. Verejný web používa nové texty, viditeľnosť aj poradie.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Sekcie sa nepodarilo uložiť.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <EditorWorkspace
      mode="page"
      title="Editor sekcií a podsekcií"
      hidePageTitle
      description="Verejné názvy, hierarchia, texty, poradie a SEO zostávajú v pôvodnom editore."
      status={<EditorStatus label={dirty ? "Neuložené zmeny" : "Uložené"} tone={dirty ? "warning" : "success"} />}
      sections={visibleSections.map((section) => ({ id: `portal-section-${section.slug}`, label: section.label }))}
      dirty={dirty}
      onClose={() => { setDirty(false); window.setTimeout(() => window.location.assign("/admin"), 0); }}
      closeLabel="Späť do administrácie"
      actions={<EditorActionBar
        message={<span role={error ? "alert" : "status"}>{error || message || (dirty ? "Neuložené zmeny" : "Všetky zmeny uložené")}</span>}
        primary={<AdminActionButton variant="primary" disabled={saving || Boolean(uploading) || !dirty} onClick={() => void save()}>{saving ? "Ukladám…" : "Uložiť sekcie"}</AdminActionButton>}
      />}
    >
    <section className={styles.workspace} data-admin-content-module="sections" data-testid="admin-section-management" data-admin-section-hydrated={hydrated ? "true" : "false"}>
      <div className={styles.toolbar}>
        <label className={styles.search}>
          <span>Hľadať sekciu alebo podsekciu</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder="Napr. Šteniatka, zdravie, socializácia…"
          />
        </label>
        <div className={styles.contractNote}>
          <strong>Hierarchia:</strong> hlavná sekcia → podsekcie/kategórie.
          <span>Poradie a viditeľnosť sa premietajú na verejný web.</span>
        </div>
      </div>

      {!query.trim() && (
        <details className={styles.orderDetails}>
          <summary>Zmeniť poradie hlavných sekcií</summary>
        <AdminSortableOrderPreview
          title="Hlavné sekcie – pracovné poradie"
          description="Potiahni kartu na nové miesto. Rovnaké poradie sa zobrazí na verejnom webe až po kliknutí na Uložiť sekcie."
          items={sections.map((section) => ({
            id: section.slug,
            label: section.label,
            detail: "/" + section.slug + " · " + section.subpages.length + " podsekcií",
            icon: section.icon,
            visible: section.visible,
          }))}
          onReorder={reorderSections}
          disabled={saving || Boolean(uploading)}
        />
        </details>
      )}

      <div className={styles.list}>
        {visibleSections.map((section) => {
          const index = sections.findIndex((item) => item.slug === section.slug);
          const counts = articleCounts.counts[section.slug];
          const articleCountText = !section.articleEnabled
            ? "Články sa tu nespravujú"
            : articleCounts.available
              ? `${counts?.total ?? 0} spolu · ${counts?.published ?? 0} publikovaných · ${counts?.draft ?? 0} konceptov · ${counts?.scheduled ?? 0} naplánovaných`
              : "Počty článkov nedostupné";
          const directAdminHref = `/admin/clanky?section=${encodeURIComponent(section.slug)}`;

          return (
            <article className={styles.sectionCard} key={section.slug} id={`portal-section-${section.slug}`} data-admin-editor-section tabIndex={-1} onFocus={(event) => { if (event.target === event.currentTarget) setOpen(section.slug); }}>
              <header className={styles.sectionRow}>
                <button
                  type="button"
                  className={styles.sectionToggle}
                  aria-expanded={open === section.slug}
                  aria-controls={`section-editor-${section.slug}`}
                  onClick={() => setOpen(open === section.slug ? null : section.slug)}
                >
                  <span className={styles.icon} aria-hidden="true">{section.icon}</span>
                  <span className={styles.sectionIdentity}>
                    <strong>{section.label}</strong>
                    <small>/{section.slug}</small>
                  </span>
                </button>

                <div className={styles.meta}>
                  <span className={styles.typeBadge}>Hlavná sekcia</span>
                  <span className={section.visible ? styles.visibleBadge : styles.hiddenBadge}>
                    {section.visible ? "Zobrazená" : "Skrytá"}
                  </span>
                  <span>{section.subpages.length} podsekcií</span>
                  <span>{articleCountText}</span>
                  <span>Upravené {formattedUpdatedAt(section.updatedAt)}</span>
                </div>

                <div className={styles.rowActions}>
                  <Link href={`/${section.slug}`} target="_blank">Verejná stránka ↗</Link>
                  {section.articleEnabled && <Link href={directAdminHref}>{section.slug === "steniatka" ? "Články sekcie" : "Správa článkov"}</Link>}
                  {section.slug === "steniatka" && <Link href="/admin/steniatka/pokrytie">Pokrytie tém</Link>}
                  <button type="button" onClick={() => update(section.slug, { visible: !section.visible })}>
                    {section.visible ? "Skryť" : "Zobraziť"}
                  </button>
                  <button type="button" aria-label={`Posunúť ${section.label} vyššie`} disabled={Boolean(uploading) || index === 0} onClick={() => move(index, -1)}>↑</button>
                  <button type="button" aria-label={`Posunúť ${section.label} nižšie`} disabled={Boolean(uploading) || index === sections.length - 1} onClick={() => move(index, 1)}>↓</button>
                </div>
              </header>

              {open === section.slug && (
                <div className={styles.editor} id={`section-editor-${section.slug}`}>
                  <section className={styles.primaryFields} aria-label={`Verejný obsah sekcie ${section.label}`}>
                    <div className={styles.fieldGrid}>
                      <label>
                        <span>Názov sekcie</span>
                        <input value={section.label} onChange={(event) => update(section.slug, { label: event.currentTarget.value })} />
                      </label>
                      <label>
                        <span>Krátky nadpis</span>
                        <input value={section.eyebrow} onChange={(event) => update(section.slug, { eyebrow: event.currentTarget.value })} />
                      </label>
                    </div>
                    <label>
                      <span>Popis pre karty a vyhľadávače</span>
                      <AdminLexicalTextField rows={2} value={section.description} onChange={(next) => update(section.slug, { description: next })} ariaLabel="Popis" />
                    </label>
                    <label>
                      <span>Úvodný text sekcie</span>
                      <AdminLexicalTextField rows={4} value={section.intro} onChange={(next) => update(section.slug, { intro: next })} ariaLabel="Úvodný text" />
                    </label>
                    <AdminHelpText term="Editor">
                      Spoločný Lexical editor upravuje pôvodné plain text polia. Štruktúrované zoznamy a SEO zostávajú bez zmeny.
                    </AdminHelpText>
                  </section>

                  <AdminContentHistory
                    entityType="section"
                    entityKey={section.slug}
                    label={section.label}
                    disabled={saving || dirty}
                  />

                  <div className={styles.subsectionHeading}>
                    <div>
                      <strong>Podsekcie a kategórie</strong>
                      <small>Obsahujú verejný názov, adresu, texty a voliteľné SEO/meta nastavenia.</small>
                    </div>
                    <AdminActionButton variant="secondary" onClick={() => addSubpage(section.slug)}>+ Pridať podsekciu</AdminActionButton>
                  </div>

                  {section.subpages.length > 1 && (
                    <AdminSortableOrderPreview
                      title={"Karty podsekcií – " + section.label}
                      description="Usporiadaj karty vo výslednom poradí. Pri presúvaní sa nemení ich obsah ani adresa. Uloženie zostáva spoločné pre celú sekciu."
                      items={section.subpages.map((subpage, subIndex) => ({
                        id: String(subIndex),
                        label: subpage.label,
                        detail: "/" + section.slug + "/" + subpage.slug,
                        icon: subpage.icon,
                        visible: subpage.visible,
                      }))}
                      onReorder={(from, to) => reorderSubpages(section.slug, from, to)}
                      disabled={saving || Boolean(uploading)}
                    />
                  )}
                  <div className={styles.subsectionList}>
                    {section.subpages.map((subpage, subIndex) => {
                      const completeness = [
                        subpage.intro,
                        subpage.popularTopics?.length,
                        subpage.commonQuestions?.length,
                        subpage.warningSigns?.length,
                        subpage.serviceLinks?.length,
                      ].filter(Boolean).length;
                      const isReviewSection = section.slug === "recenzie";
                      const isStructuredSection = ["starostlivost", "aktivity", "steniatka", "recenzie"].includes(section.slug);
                      const isActivitySection = section.slug === "aktivity";
                      const isPuppySection = section.slug === "steniatka";

                      return (
                        <article className={styles.subsection} key={`${subpage.slug}-${subIndex}`}>
                          <header className={styles.subsectionHeader}>
                            <div>
                              <span aria-hidden="true">{subpage.icon || "🐾"}</span>
                              <span>
                                <strong>{subpage.label || "Nová podsekcia"}</strong>
                                <small>/{section.slug}/{subpage.slug}</small>
                              </span>
                              <span className={styles.childBadge}>Podsekcia</span>
                              {isStructuredSection && <span className={styles.completeness}>{completeness}/5 obsahových častí</span>}
                            </div>
                            <div className={styles.subsectionActions}>
                              <button type="button" onClick={() => updateSubpage(section.slug, subIndex, { visible: subpage.visible === false })}>
                                {subpage.visible === false ? "Skrytá" : "Zobrazená"}
                              </button>
                              <button type="button" disabled={!hydrated} onClick={() => setSettingsTarget({ sectionSlug: section.slug, subIndex })}>Nastavenia</button>
                              <button type="button" aria-label="Posunúť podsekciu vyššie" disabled={Boolean(uploading) || subIndex === 0} onClick={() => moveSubpage(section.slug, subIndex, -1)}>↑</button>
                              <button type="button" aria-label="Posunúť podsekciu nižšie" disabled={Boolean(uploading) || subIndex === section.subpages.length - 1} onClick={() => moveSubpage(section.slug, subIndex, 1)}>↓</button>
                            </div>
                          </header>

                          <div className={styles.fieldGrid}>
                            <label>
                              <span>Ikona</span>
                              <input value={subpage.icon ?? ""} onChange={(event) => updateSubpage(section.slug, subIndex, { icon: event.currentTarget.value })} placeholder="🐾" />
                            </label>
                            <label>
                              <span>Názov</span>
                              <input value={subpage.label} onChange={(event) => updateSubpage(section.slug, subIndex, { label: event.currentTarget.value })} />
                            </label>
                          </div>
                          <label>
                            <span>Popis na karte</span>
                            <AdminLexicalTextField rows={2} value={subpage.description} onChange={(next) => updateSubpage(section.slug, subIndex, { description: next })} ariaLabel="Popis" />
                          </label>
                          <label>
                            <span>Úvod podstránky</span>
                            <AdminLexicalTextField rows={3} value={subpage.intro ?? ""} onChange={(next) => updateSubpage(section.slug, subIndex, { intro: next })} ariaLabel="Úvodný text" />
                            {isPuppySection && !subpage.href && <AdminLexicalAppendButton disabled={saving || Boolean(uploading)} onAppend={(text) => updateSubpage(section.slug, subIndex, { intro: appendLexicalPlainText(subpage.intro ?? "", text) })} />}
                          </label>

                          {isStructuredSection && (
                            <details className={styles.structured} open={subIndex === 0}>
                              <summary>
                                {isReviewSection ? "Obsah kategórie recenzií a testov" : isActivitySection ? "Obsah oblasti výcviku a aktivít" : isPuppySection ? "Obsah oblasti Šteniatok" : "Obsah poradenskej oblasti"}
                              </summary>
                              <p>Každú položku zoznamu napíš na samostatný riadok. Odkazy zapisuj ako <code>Názov | /adresa</code>.</p>
                              <div className={styles.fieldGrid}>
                                <label>
                                  <span>{isReviewSection ? "Témy a kritériá výberu" : isActivitySection ? "Aktivity a témy" : isPuppySection ? "Témy tejto fázy" : "Najčastejšie témy"}</span>
                                  <textarea rows={5} value={lines(subpage.popularTopics)} onChange={(event) => updateSubpage(section.slug, subIndex, { popularTopics: fromLines(event.currentTarget.value) })} />
                                </label>
                                <label>
                                  <span>Najčastejšie otázky</span>
                                  <textarea rows={5} value={lines(subpage.commonQuestions)} onChange={(event) => updateSubpage(section.slug, subIndex, { commonQuestions: fromLines(event.currentTarget.value) })} />
                                </label>
                                <label>
                                  <span>{isReviewSection ? "Ako vyberať a čo porovnávať" : isActivitySection ? "Ako začať" : isPuppySection ? "Čo urobiť teraz" : "Čo sledovať alebo urobiť doma"}</span>
                                  <textarea rows={6} value={lines(subpage.homeSteps)} onChange={(event) => updateSubpage(section.slug, subIndex, { homeSteps: fromLines(event.currentTarget.value) })} />
                                </label>
                                <label>
                                  <span>{isReviewSection ? "Na čo si dať pozor" : isActivitySection ? "Bezpečnosť a limity" : isPuppySection ? "Na čo si dať pozor" : "Varovné signály"}</span>
                                  <textarea rows={6} value={lines(subpage.warningSigns)} onChange={(event) => updateSubpage(section.slug, subIndex, { warningSigns: fromLines(event.currentTarget.value) })} />
                                </label>
                                <label className={styles.fullField}>
                                  <span>{isReviewSection ? "Metodika testovania a redakčný kontext" : isActivitySection ? "Čo zvážiť pri výbere" : isPuppySection ? "Dôležité pre túto fázu" : "Kedy vyhľadať odborníka"}</span>
                                  <AdminLexicalTextField rows={3} value={subpage.expertAdvice ?? ""} onChange={(next) => updateSubpage(section.slug, subIndex, { expertAdvice: next })} ariaLabel="Odborná rada" />
                                </label>
                                <label>
                                  <span>{isReviewSection ? "Súvisiace odkazy a služby" : isActivitySection || isPuppySection ? "Kontakty a súvisiace služby" : "Užitočné kontakty"}</span>
                                  <textarea rows={4} value={serviceLines(subpage.serviceLinks)} onChange={(event) => updateSubpage(section.slug, subIndex, { serviceLinks: fromServiceLines(event.currentTarget.value) })} />
                                </label>
                                <label>
                                  <span>Pripnuté články – slugy</span>
                                  <textarea rows={4} value={lines(subpage.featuredArticleSlugs)} onChange={(event) => updateSubpage(section.slug, subIndex, { featuredArticleSlugs: fromLines(event.currentTarget.value) })} />
                                </label>
                              </div>
                            </details>
                          )}

                          <div className={styles.subsectionFooter}>
                            {section.articleEnabled && (
                              <Link href={section.slug === "steniatka" ? `/admin/novy?sekcia=steniatka&oblast=${subpage.slug}` : "/admin/novy"}>
                                + Vytvoriť obsah
                              </Link>
                            )}
                            <button type="button" className={styles.remove} disabled={Boolean(uploading)} onClick={() => removeSubpage(section.slug, subIndex)}>Odstrániť podsekciu</button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {!visibleSections.length && (
        <div className={styles.empty}>
          <strong>Nenašla sa zodpovedajúca sekcia.</strong>
          <span>Skús iný názov, slug alebo názov podsekcie.</span>
        </div>
      )}

      <AdminDrawer
        open={Boolean(settingsSubpage && settingsSection)}
        title={settingsSubpage ? `Nastavenia: ${settingsSubpage.label}` : "Nastavenia podsekcie"}
        description="Sekundárne technické, obrazové a SEO nastavenia. Zmeny sa uložia spolu s celou sekciou."
        onClose={() => setSettingsTarget(null)}
        footer={<AdminActionButton variant="primary" onClick={() => setSettingsTarget(null)}>Hotovo</AdminActionButton>}
      >
        {settingsSection && settingsSubpage && settingsTarget && (
          <div className={styles.drawerFields}>
            <label>
              <span>Slug / adresa</span>
              <input
                value={settingsSubpage.slug}
                onChange={(event) => updateSubpage(settingsSection.slug, settingsTarget.subIndex, {
                  slug: event.currentTarget.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
                })}
              />
            </label>
            <label>
              <span>Obrázok</span>
              <input
                value={settingsSubpage.imageUrl ?? ""}
                onChange={(event) => updateSubpage(settingsSection.slug, settingsTarget.subIndex, { imageUrl: event.currentTarget.value })}
                placeholder="/media/... alebo https://..."
              />
            </label>
            <AdminSingleImageUpload
              label={settingsSubpage.imageUrl ? "Vybrať inú fotografiu" : "Nahrať fotografiu"}
              onFile={(file) => uploadSubpageImage(settingsSection.slug, settingsTarget.subIndex, file)}
              busy={uploading === `${settingsSection.slug}:${settingsTarget.subIndex}`}
              disabled={saving || Boolean(uploading)}
              onRejected={setError}
            />
            {settingsSubpage.imageUrl && (
              <>
                <img src={settingsSubpage.imageUrl} alt={settingsSubpage.imageAlt || settingsSubpage.label} width={240} height={135} style={{ objectFit: "cover", maxWidth: "100%", borderRadius: 8 }} />
                <button type="button" disabled={saving || Boolean(uploading)} onClick={() => updateSubpage(settingsSection.slug, settingsTarget.subIndex, { imageUrl: "", imageAlt: "" })}>Odstrániť fotografiu</button>
              </>
            )}
            {uploading === `${settingsSection.slug}:${settingsTarget.subIndex}` && <span role="status">Nahrávanie fotografie…</span>}
            <label>
              <span>ALT text obrázka</span>
              <input
                value={settingsSubpage.imageAlt ?? ""}
                onChange={(event) => updateSubpage(settingsSection.slug, settingsTarget.subIndex, { imageAlt: event.currentTarget.value })}
              />
            </label>
            <label>
              <span>SEO title</span>
              <input
                value={settingsSubpage.seoTitle ?? ""}
                onChange={(event) => updateSubpage(settingsSection.slug, settingsTarget.subIndex, { seoTitle: event.currentTarget.value })}
              />
            </label>
            <label>
              <span>Meta description</span>
              <textarea
                rows={4}
                value={settingsSubpage.metaDescription ?? ""}
                onChange={(event) => updateSubpage(settingsSection.slug, settingsTarget.subIndex, { metaDescription: event.currentTarget.value })}
              />
            </label>
          </div>
        )}
      </AdminDrawer>
      <AdminDestructiveConfirmDialog
        open={Boolean(pendingRemoval)}
        title={pendingRemoval ? `Odstrániť podsekciu „${pendingRemoval.label}“?` : "Odstrániť podsekciu?"}
        description="Zmena sa zapíše iba do rozpracovanej konfigurácie. Verejný web sa aktualizuje až po kliknutí na Uložiť sekcie."
        affectedCount={1}
        affectedLabel="podsekciu"
        confirmLabel="Odstrániť podsekciu"
        onCancel={()=>setPendingRemoval(null)}
        onConfirm={confirmRemoveSubpage}
      />
    </section>
    </EditorWorkspace>
  );
}
