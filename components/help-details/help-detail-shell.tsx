import type { ProfileArticleLink } from "@/lib/profile-articles";
import { ProfileArticlesBanner } from "@/components/profile-articles-banner";
import { PublicHelpSectionNav } from "@/components/public-visual-system/public-help-category-nav";
import { applyHelpLifecycle } from "@/lib/help-lifecycle";
import { PublicHeading } from "@/components/public-heading";
import { HelpFinancialProgress } from "@/components/help-financial-progress";
import { ImageDisplay } from "@/components/image-display";
import { PublicMediaFallback } from "@/components/public-visual-system";
import { PublicHelpProfileDetailLayout } from "@/components/public-visual-system/public-help-profile-detail-layout";
import type { ReactNode } from "react";
import Link from "next/link";
import { Breadcrumbs } from "@/components/page-system";
import { ShieldCheckIcon } from "@/components/help-public-icons";
import {
  formatHelpDate,
  formatHelpUpdatedDate,
  getHelpCategory,
  helpFinancials,
  type HelpCase,
} from "@/lib/help";
import { getHelpPresentation, type HelpContact } from "@/lib/help-detail-presentation";
import { publicLocationLabel, publicLocationValue } from "@/lib/public-location";
import {
  DetailHero,
  DetailProfileTitle,
  DetailHeroActions,
  DetailContactsCard,
  DetailFactsCard,
  DetailOptionGrid,
  DetailParagraphs,
  DetailSection,
  type DetailFact,
} from "@/components/detail-primitives/detail-primitives";
import detailStyles from "@/components/detail-primitives/detail-primitives.module.css";
import styles from "./help-detail.module.css";

export type HelpFact = DetailFact;

function externalAction(item: HelpCase) {
  return Boolean(
    item.actionUrl &&
      (item.category !== "zbierky" || item.verified) &&
      (!item.resolved || item.category === "zbierky"),
  );
}

function safetyCopy(item: HelpCase) {
  if (item.resolved && item.category === "zbierky")
    return "Táto výzva je ukončená. Odkaz slúži na zobrazenie pôvodnej zbierky; nejde o aktuálnu žiadosť o príspevok.";
  switch (item.category) {
    case "zbierky":
      return "Finančnú pomoc posielajte iba cez uvedený dôveryhodný odkaz a pred platbou si skontrolujte organizátora aj účel zbierky.";
    case "adopcia":
    case "docasna-opatera":
      return "Pred prevzatím psa si overte organizáciu alebo kontaktnú osobu, podmienky odovzdania a všetky dôležité informácie o psovi.";
    case "stratene-a-najdene":
      return "Pri osobnom stretnutí dbajte na vlastnú bezpečnosť. Citlivé údaje alebo presnú súkromnú adresu nezverejňujte verejne.";
    default:
      return "Pred odoslaním peňazí, materiálnej pomoci alebo osobným stretnutím si overte organizáciu, účel pomoci a aktuálnosť uvedených údajov.";
  }
}

export function HelpDetailShell({
  item: rawItem,
  title,
  contextTitle,
  children,
  sidebar,
  articleLinks,
}: {
  articleLinks?: readonly ProfileArticleLink[];
  item: HelpCase;
  title?: string;
  contextTitle?: string | null;
  children: ReactNode;
  sidebar: ReactNode;
}) {
  const item = applyHelpLifecycle(rawItem);
  const category = getHelpCategory(item.category);
  const presentation = getHelpPresentation(item);
  const updatedLabel = formatHelpUpdatedDate(item.updatedAt);
  const showTrust = presentation.sources.length > 0 || Boolean(updatedLabel);
  const heroTitle = title?.trim() || item.title;
  const imageAlt = item.dogName ? `${item.dogName} – ${item.title}` : item.title;
  const location = publicLocationLabel([
    publicLocationValue(item.city, "city"),
    publicLocationValue(item.region, "region"),
  ]);

  return (
    <main id="obsah" tabIndex={-1} className={styles.detail}>
      <DetailHero
        kind="help"
        mediaPresentation="compact"
        breadcrumbs={
          <Breadcrumbs>
            <Link href="/">Domov</Link>
            <span>/</span>
            <Link href="/pomoc-psom">Pomoc psom</Link>
            <span>/</span>
            <Link href={`/pomoc-psom/${item.category}`}>{category?.label ?? "Pomoc psom"}</Link>
            <span>/</span>
            <span>{heroTitle}</span>
          </Breadcrumbs>
        }
        copy={
          <>
            <DetailProfileTitle
              title={heroTitle}
              category={category?.singular ?? "Pomoc psom"}
              categoryClassName={styles.tag}
              badgeClassName={styles.tags}
              badges={
                <>
                  {item.urgent && !item.resolved && <span className={styles.urgent}>Urgentné</span>}
                  {item.resolved && <span className={styles.resolved}>Ukončené / vyriešené</span>}
                </>
              }
            />
            {contextTitle && contextTitle !== heroTitle && (
              <p className={styles.contextTitle}>{contextTitle}</p>
            )}

            <div className={styles.heroMeta}>
              {location ? (
                <span>
                  <strong>Lokalita</strong> {location}
                </span>
              ) : null}
              {item.reportedDate && (
                <span>
                  <strong>Dátum</strong> {formatHelpDate(item.reportedDate)}
                </span>
              )}
            </div>
            {item.excerpt && <p className={styles.excerpt}>{item.excerpt}</p>}
            {externalAction(item) && (
              <DetailHeroActions label="Odkazy pomoci" className={styles.heroActions}>
                <a
                  className={styles.primaryAction}
                  href={item.actionUrl ?? undefined}
                  target="_blank"
                  rel="noreferrer"
                >
                  {item.actionLabel || "Zistiť viac"} ↗
                </a>
              </DetailHeroActions>
            )}
          </>
        }
        media={
          item.imageUrl ? (
            <ImageDisplay
              roleHint="generic"
              fallbackOnError
              context="detail"
              config={item.detailImageDisplay}
              src={item.imageUrl}
              alt={imageAlt}
              loading="eager"
            />
          ) : (
            <PublicMediaFallback size="detail" label="Fotografia záznamu zatiaľ nie je dostupná" />
          )
        }
      />

      <PublicHelpSectionNav current={item.category} />
      {articleLinks?.some(article => article.direct) && (<ProfileArticlesBanner articles={articleLinks} />)}
      <section className={styles.content}>
        <PublicHelpProfileDetailLayout aside={sidebar} asideLabel="Praktické informácie">
          <article className={styles.copy}>{children}</article>
        </PublicHelpProfileDetailLayout>
        {showTrust && (
          <div className={styles.shell}>
            <section className={styles.trust} aria-labelledby={`help-trust-${item.id}`}>
              <span className={styles.trustIcon} aria-hidden="true">
                <ShieldCheckIcon size={18} />
              </span>
              <div>
                <PublicHeading role="panel" as="h2" id={`help-trust-${item.id}`}>
                  Aktuálnosť a zdroje
                </PublicHeading>
                <p>
                  Uvádzame verejné údaje a zdroje uložené pri tomto zázname. Informácie sa môžu
                  časom meniť.
                </p>
                <div className={styles.trustMeta}>
                  {updatedLabel && (
                    <span>
                      Aktualizované: <strong>{updatedLabel}</strong>
                    </span>
                  )}
                  {presentation.sources.map((source) =>
                    source.href ? (
                      <a
                        key={`${source.label}-${source.value}`}
                        href={source.href}
                        target="_blank"
                        rel="noreferrer nofollow"
                      >
                        {source.label} ↗
                      </a>
                    ) : (
                      <span key={`${source.label}-${source.value}`}>
                        {source.label}: {source.value}
                      </span>
                    ),
                  )}
                </div>
              </div>
            </section>
          </div>
        )}
      </section>

      <section className={styles.safety} aria-labelledby={`help-safety-${item.id}`}>
        <div className={`${styles.shell} ${styles.safetyInner}`}>
          <span className={styles.safetyIcon} aria-hidden="true">
            !
          </span>
          <div>
            <PublicHeading role="panel" as="h2" id={`help-safety-${item.id}`}>
              Pomáhajte bezpečne
            </PublicHeading>
            <p>{safetyCopy(item)}</p>
          </div>
          <Link href="/zasady-obsahu">Ako overujeme obsah →</Link>
        </div>
      </section>
      {!articleLinks?.some(article => article.direct) && (<ProfileArticlesBanner articles={articleLinks} />)}
    </main>
  );
}

export { DetailSection as HelpSection, DetailParagraphs as HelpParagraphs };

export function HelpFactsCard({
  title = "Základné informácie",
  facts,
}: {
  title?: string;
  facts: Array<HelpFact | null | false | undefined>;
}) {
  return <DetailFactsCard title={title} facts={facts} />;
}

export function HelpContactsCard({
  contacts,
  note,
}: {
  contacts: HelpContact[];
  note?: string | null;
}) {
  return (
    <DetailContactsCard
      title="Kontakty"
      contacts={contacts.map((contact) => ({
        label: contact.label,
        id: `${contact.label}-${contact.value}`,
        value: contact.href ? (
          <a
            href={contact.href}
            target={contact.external ? "_blank" : undefined}
            rel={contact.external ? "noreferrer" : undefined}
          >
            {contact.external ? `${contact.label === "Web" ? "Otvoriť web" : contact.label === "Facebook" || contact.label === "Instagram" ? contact.label : contact.value}` : contact.value}
          </a>
        ) : (
          <strong>{contact.value}</strong>
        ),
      }))}
      note={note}
    />
  );
}

export function HelpOptions({ options }: { options: Array<{ label: string; value: string }> }) {
  return <DetailOptionGrid options={options} />;
}

export function HelpProgressCard({ item }: { item: HelpCase }) {
  if (!helpFinancials(item)) return null;
  return (
    <section className={detailStyles.card}>
      <PublicHeading role="panel" as="h2">
        Stav zbierky
      </PublicHeading>
      <HelpFinancialProgress item={item} />
      {item.raisedAmount !== null ? (
        <p className={detailStyles.noteNeutral}>
          Dátum overenia vyzbieranej sumy zatiaľ nie je evidovaný. Dátum aktualizácie profilu nemusí
          znamenať kontrolu sumy.
        </p>
      ) : null}
    </section>
  );
}
