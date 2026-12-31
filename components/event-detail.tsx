import { onlineRegistrationClosed } from "@/lib/event-registration";
import { PublicPageAffiliateBanner } from "@/components/public-page-affiliate-banner";
import type { ProfileArticleLink } from "@/lib/profile-articles";
import { ProfileArticlesBanner } from "@/components/profile-articles-banner";
import { EventMarkdown } from "@/components/event-markdown";
import Link from "next/link";
import { ArrowIcon } from "@/components/icons";
import { EventCard } from "@/components/event-card";
import { EventImage } from "@/components/event-image";
import { EventsBackLink } from "@/components/events-return-link";
import { PublicLocationMap } from "@/components/map/public-location-map";
import type { PublicEntityMapResult } from "@/lib/map-query";
import type { PublicMapRuntime } from "@/lib/public-map-runtime";
import { Breadcrumbs, PageContainer } from "@/components/page-system";
import {
  DetailHero,
  DetailHeroActions,
  DetailSection,
  PublicDetailLayout,
} from "./detail-primitives/detail-primitives";
import detailStyles from "./detail-primitives/detail-primitives.module.css";
import { PublicActionLink, PublicFoundation, PublicPhotoLightboxLink } from "@/components/public-visual-system";
import {
  eventDateStatus,
  eventPortalCategory,
  eventTypePortalHref,
  formatEventDate,
  formatEventUpdatedAt,
  type DogEvent,
  type PublicEventCard,
} from "@/lib/events";
import { publicEventTimeLabel } from "@/lib/event-card-date";
import { publicEventLocationLines, publicLocationValue } from "@/lib/public-location";
import styles from "./events-public.module.css";

function eventLocationLines(event: DogEvent) {
  const lines = publicEventLocationLines(event);
  return lines.length
    ? lines
    : [/\bwebin[aá]r\b/iu.test(event.title) ? "Webinár" : "Miesto nie je uvedené"];
}

export function EventDetail({
  event,
  related = [],
  publicMap,
  articleLinks,
}: {
  articleLinks?: readonly ProfileArticleLink[];
  event: DogEvent;
  related?: PublicEventCard[];
  publicMap?: PublicEntityMapResult & PublicMapRuntime;
}) {
  const dateStatus = eventDateStatus(event);
  const timeLabel = publicEventTimeLabel(event);
  const locationLines = eventLocationLines(event);
  const typeHref = eventTypePortalHref(event.eventType);
  const category = eventPortalCategory(event.eventType);
  const statusLabel = event.cancelled
    ? "Zrušené podujatie"
    : dateStatus === "current"
      ? "Prebieha"
      : dateStatus === "past"
        ? "Uskutočnilo sa"
        : null;
  const showRegistration =
    dateStatus !== "past" && !event.cancelled && Boolean(event.registrationUrl) &&
    !onlineRegistrationClosed([event.description, event.practicalInfo].join("\n"));
  // Only create clickable links for actionable contact values. Keep legacy
  // free-text contacts readable even if they cannot form a valid tel:/mailto:.
  const normalizedPhone = event.contactPhone?.trim().replace(/[^+\d]/g, "") ?? "";
  const contactPhoneHref = /^\+?\d{6,15}$/.test(normalizedPhone) ? `tel:${normalizedPhone}` : null;
  const contactEmailHref =
    event.contactEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(event.contactEmail.trim())
      ? `mailto:${event.contactEmail.trim()}`
      : null;
  const hasActions = Boolean(showRegistration || event.websiteUrl || contactPhoneHref);
  const publicCity = publicLocationValue(event.city, "city");
  const publicRegion = publicLocationValue(event.region, "region");
  const updatedLabel = formatEventUpdatedAt(event.updatedAt);
  const hasMap = event.region !== "Online" && Boolean(publicMap?.items.length);

  return (
    <main id="obsah" className={styles.detailPage}>
      <PublicFoundation className={styles.foundation}>
        <DetailHero
          kind="event"
          breadcrumbs={
            <Breadcrumbs className={styles.breadcrumbs}>
              <Link href="/">Domov</Link>
              <span>/</span>
              <Link href="/podujatia">Podujatia</Link>
              <span>/</span>
              {category && (
                <>
                  <Link href={category.href}>{category.label}</Link>
                  <span>/</span>
                </>
              )}
              <span>{event.title}</span>
            </Breadcrumbs>
          }
          media={
            <PublicPhotoLightboxLink src={event.imageUrl || ""} alt={event.imageAlt || event.title}>
            <EventImage
              imageUrl={event.imageUrl}
              eventId={event.id}
              eventType={event.eventType}
              mode={event.imageDisplay}
              context="detail"
              config={event.detailImageDisplay}
              sizes="(max-width: 760px) calc(100vw - 32px), (max-width: 980px) 640px, 480px"
              alt={event.imageAlt || "Fotografia podujatia"}
              loading="eager"
              fetchPriority="high"
              decoding="async"
            />
            </PublicPhotoLightboxLink>
          }
          copy={
            <>
              <div className={detailStyles.tags}>
                {typeHref ? (
                  <Link href={typeHref}>{event.eventType}</Link>
                ) : (
                  <span>{event.eventType}</span>
                )}
                {statusLabel && (
                  <b
                    data-detail-state={
                      event.cancelled ? "cancelled" : dateStatus === "past" ? "past" : "current"
                    }
                  >
                    {statusLabel}
                  </b>
                )}
              </div>
              <h1 data-long-title={event.title.length >= 70 ? "" : undefined}>{event.title}</h1>
              {dateStatus === "past" && !event.cancelled && (
                <p className={detailStyles.lead} role="status" data-event-past-notice>
                  Podujatie sa už uskutočnilo. Tento detail zostáva dostupný ako archív.
                </p>
              )}
              {publicCity && (
                <p className={detailStyles.location}>
                  {publicCity}
                  {publicRegion ? ` · ${publicRegion}` : ""}
                </p>
              )}
              {event.excerpt && <p className={detailStyles.lead}>{event.excerpt}</p>}
              <dl
                className={detailStyles.factTiles}
                data-event-facts
                aria-label="Základné informácie o podujatí"
              >
                <div>
                  <dt>Termín</dt>
                  <dd>
                    {formatEventDate(event)}
                    {timeLabel && <span>{timeLabel}</span>}
                  </dd>
                </div>
                {locationLines.length > 0 && (
                  <div>
                    <dt>Miesto</dt>
                    <dd>
                      {locationLines.map((line) => (
                        <span key={line}>{line}</span>
                      ))}
                    </dd>
                  </div>
                )}
                {event.organizer && (
                  <div>
                    <dt>Organizátor</dt>
                    <dd>{event.organizer}</dd>
                  </div>
                )}
                {event.admissionFee && (
                  <div>
                    <dt>Vstupné</dt>
                    <dd>{event.admissionFee}</dd>
                  </div>
                )}
                {event.contactPhone && (
                  <div>
                    <dt>Verejný telefón</dt>
                    <dd>
                      {contactPhoneHref ? (
                        <a href={contactPhoneHref}>{event.contactPhone}</a>
                      ) : (
                        event.contactPhone
                      )}
                    </dd>
                  </div>
                )}
                {event.contactEmail && (
                  <div>
                    <dt>Verejný e-mail</dt>
                    <dd>
                      {contactEmailHref ? (
                        <a href={contactEmailHref}>{event.contactEmail}</a>
                      ) : (
                        event.contactEmail
                      )}
                    </dd>
                  </div>
                )}
              </dl>
              {updatedLabel && (
                <p className={styles.detailUpdated}>
                  Aktualizované: <time dateTime={event.updatedAt}>{updatedLabel}</time>
                </p>
              )}
              {hasActions && (
                <DetailHeroActions className={detailStyles.heroActions} label="Odkazy podujatia">
                  {showRegistration && event.registrationUrl && (
                    <PublicActionLink
                      className={detailStyles.primaryAction}
                      href={event.registrationUrl}
                      data-analytics-action="event-registration"
                      target="_blank"
                      rel="noreferrer"
                      icon={<ArrowIcon size={18} />}
                    >
                      Registrácia
                    </PublicActionLink>
                  )}
                  {event.websiteUrl && (
                    <PublicActionLink
                      className={detailStyles.secondaryAction}
                      href={event.websiteUrl}
                      variant="secondary"
                      target="_blank"
                      rel="noreferrer"
                      icon={<ArrowIcon size={17} />}
                    >
                      Oficiálna stránka
                    </PublicActionLink>
                  )}
                  {contactPhoneHref && (
                    <PublicActionLink
                      className={detailStyles.secondaryAction}
                      href={contactPhoneHref}
                      variant="secondary"
                    >
                      Zavolať
                    </PublicActionLink>
                  )}
                </DetailHeroActions>
              )}
            </>
          }
        />
        <PublicPageAffiliateBanner />
        {articleLinks?.some(article => article.direct) && (<ProfileArticlesBanner articles={articleLinks} />)}
        <PublicDetailLayout
          aside={
            hasMap && publicMap ? (
              <PublicLocationMap
                eyebrow="Miesto podujatia"
                title="Miesto podujatia"
                compactHeading
                items={publicMap.items}
                attribution={publicMap.attribution}
                googleApiKey={publicMap.googleApiKey}
                googleMapId={publicMap.googleMapId}
                rendererEnabled={publicMap.rendererEnabled}
                testRendererEnvironment={publicMap.testRendererEnvironment}
              />
            ) : undefined
          }
          asideLabel="Mapa podujatia"
        >
          <article className={detailStyles.body}>
            {event.description && (
              <DetailSection compactHeading title="O podujatí">
                <EventMarkdown value={event.description} />
              </DetailSection>
            )}
            {(event.description?.trim().length ?? 0) >= 500 &&
            (event.practicalInfo?.trim().length ?? 0) >= 150 ? (
              <PublicPageAffiliateBanner rotationSlot={3} />
            ) : null}
            {event.practicalInfo && (
              <DetailSection compactHeading title="Praktické informácie">
                <EventMarkdown value={event.practicalInfo} />
              </DetailSection>
            )}
          </article>
        </PublicDetailLayout>
        <PageContainer>
          <div className={styles.returnBar}>
            <EventsBackLink fallbackHref={typeHref ?? "/podujatia"} />
          </div>
        </PageContainer>

        {!articleLinks?.some(article => article.direct) && (<ProfileArticlesBanner articles={articleLinks} />)}

        {related.length > 0 && (
          <section className={styles.relatedSection} aria-labelledby="event-related-title">
            <PageContainer>
              <div className={styles.relatedHeading}>
                <div>
                  <span className="eyebrow">Z kalendára</span>
                  <h2 id="event-related-title">
                    {dateStatus === "past" ? "Najbližšie podujatia" : "Ďalšie podujatia"}
                  </h2>
                </div>
              </div>
              <div className={`${styles.relatedList} ${styles.cardGrid}`} data-event-related-grid>
                {related.map((item) => (
                  <EventCard key={item.id} event={item} variant="grid" />
                ))}
              </div>
              <div className={styles.relatedFooter}>
                <Link href="/podujatia" className={styles.officialLink}>
                  Všetky podujatia <ArrowIcon size={18} />
                </Link>
              </div>
            </PageContainer>
          </section>
        )}
      </PublicFoundation>
    </main>
  );
}
