import { PublicEmptyState } from "@/components/public-visual-system/public-result-states";
import Link from "next/link";
import { PublicPageAffiliateBanner } from "@/components/public-page-affiliate-banner";
import { ArticleCard } from "@/components/article-card";
import { ArrowIcon, BowlIcon, PawMark, SearchIcon, SparkIcon } from "@/components/icons";
import { Breadcrumbs, PageContainer } from "@/components/page-system";
import { HomePortalSearch } from "@/components/home-portal-search";
import {
  PublicActionLink,
  PublicSubcategoryNavigator,
  PublicContentShell,
  PublicContentList,
  PublicContentListItem,
  PublicDataCard,
  PublicFoundation,
  PublicLandingSectionHeading,
  UnifiedSectionHero,
  UnifiedSectionHeroShell,
} from "@/components/public-visual-system";
import { directoryCategories, getDirectoryCategory } from "@/lib/directory";
import type { PublicEshop } from "@/lib/eshop-ratings";
import { filterPublishedEshops } from "@/lib/eshop-search";
import type { Article } from "@/lib/content";
import type { PortalSection } from "@/lib/portal";
import { articlePortalSection, portalSubpageHref } from "@/lib/portal";
import type { PublicProfileReviewFeedItem } from "@/lib/profile-review-read";
import { getSectionHeroVisual } from "@/lib/section-visual-store";
import { PublicPhotoCallout } from "@/components/public-visual-system/public-photo-callout";
import { publicSectionPhotoPromos } from "@/lib/public-section-photo-promos";
import styles from "./reviews-hub.module.css";
import { ServiceReviewCatalog } from "@/components/service-review-catalog";
import type { ServiceReviewSort } from "@/lib/service-review-catalog";

export type ReviewsHubView = "all" | "products" | "services" | "eshops";

export function normalizeReviewsHubView(value: string | undefined): ReviewsHubView {
  return value === "produkty"
    ? "products"
    : value === "sluzby"
      ? "services"
      : value === "eshopy"
        ? "eshops"
        : "all";
}

function viewHref(view: ReviewsHubView) {
  if (view === "products") return "/recenzie?typ=produkty#obsah-recenzie";
  if (view === "services") return "/recenzie?typ=sluzby#obsah-recenzie";
  if (view === "eshops") return "/recenzie?typ=eshopy#obsah-recenzie";
  return "/recenzie#obsah-recenzie";
}

function reviewDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("sk-SK", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Bratislava",
  }).format(date);
}

function reviewExcerpt(value: string) {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > 240 ? `${clean.slice(0, 237)}…` : clean;
}

function profileTypeLabel(review: PublicProfileReviewFeedItem) {
  if (review.targetType === "HELP_ORGANIZATION") return "Organizácia";
  return getDirectoryCategory(review.targetCategory ?? "")?.label ?? "Služba pre psov";
}

function ReviewFeedCard({ review }: { review: PublicProfileReviewFeedItem }) {
  const date = reviewDate(review.publishedAt);
  return (
    <article className={styles.userReviewCard}>
      <header>
        <div>
          <span className={styles.reviewType}>{profileTypeLabel(review)}</span>
          <h3>
            <Link href={review.targetHref}>{review.targetName}</Link>
          </h3>
        </div>
        <strong className={styles.rating} aria-label={`Hodnotenie ${review.overallRating} z 5`}>
          {review.overallRating} <span aria-hidden="true">★</span>
        </strong>
      </header>
      <p>{reviewExcerpt(review.body)}</p>
      <footer>
        <span>{review.displayName}{review.guestUnverified ? " · bez e-mailového overenia" : ""}</span>
        {date ? <time dateTime={review.publishedAt}>{date}</time> : null}
        <Link href={`${review.targetHref}#recenzie`}>
          Celá recenzia <ArrowIcon size={16} />
        </Link>
      </footer>
    </article>
  );
}

// A review-section article is not automatically a hands-on product test.
// Explicit editorial metadata is required; the known licking-mat guide is
// classified conservatively until its source record can carry reviewFormat.
function productArticleKind(article: Article): "test" | "guide" | "article" {
  if (article.reviewFormat === "test") return "test";
  if (article.reviewFormat === "guide" || article.slug === "lizacia-podlozka-pre-psa-vyber-pouzivanie") return "guide";
  return "article";
}

export async function ReviewsHub({
  section,
  articles,
  profileReviews,
  eshops,
  view = "all",
  serviceCategory = "",
  serviceQuery = "",
  eshopQuery = "",
  eshopLoadFailed = false,
  serviceSort = "rating",
  servicePage = 1,
  serviceOpen = 0,
  serviceReviewPage = 1,
}: {
  section: PortalSection;
  articles: Article[];
  profileReviews: PublicProfileReviewFeedItem[];
  eshops: PublicEshop[];
  view?: ReviewsHubView;
  serviceCategory?: string;
  serviceQuery?: string;
  eshopQuery?: string;
  eshopLoadFailed?: boolean;
  serviceSort?: ServiceReviewSort;
  servicePage?: number;
  serviceOpen?: number;
  serviceReviewPage?: number;
}) {
  const reviewArticles = articles.filter((article) => articlePortalSection(article) === "recenzie");
  const subpages = section.subpages.filter((subpage) => subpage.visible !== false);
  const serviceCategories = directoryCategories;
  const showProducts = view === "all" || view === "products";
  const showServices = view === "all" || view === "services";
  const showEshops = view === "all" || view === "eshops";
  const populatedProducts = showProducts && reviewArticles.length >= 2;
  const populatedServices = view === "all" && profileReviews.length >= 2;
  const searchingEshops = view === "eshops";
  const query = searchingEshops ? eshopQuery.trim() : "";
  const matchingEshops = filterPublishedEshops(eshops, query);
  const populatedEshops = showEshops && matchingEshops.length >= 2;
  const heroVisual = await getSectionHeroVisual("section.recenzie");

  return (
    <main id="obsah">
      <PublicFoundation className={styles.foundation}>
        <UnifiedSectionHeroShell>
          <UnifiedSectionHero
            breadcrumbs={
              <Breadcrumbs>
                <Link href="/">Domov</Link>
                <span>/</span>
                <span>Recenzie a testy</span>
              </Breadcrumbs>
            }
            eyebrow="Rozhodovanie podľa skúseností"
            title="Recenzie a testy"
            intro="Praktické návody na výber produktov, porovnania, zdokumentované redakčné testy a skúsenosti používateľov so službami pre psov."
            visual={heroVisual}
            portalSearchSlot={
              <HomePortalSearch
                panelLabel={searchingEshops ? "Vyhľadávanie e-shopov" : "Vyhľadávanie článkov a testov"}
                eyebrow="ČO HĽADÁŠ?"
                title={searchingEshops ? "Nájdi e-shop." : "Nájdi článok alebo redakčný test."}
                shortcuts={[]}
                searchScope="reviews"
                action={searchingEshops ? "/recenzie" : "/hladat"}
                id="reviews-hub-query"
                label={searchingEshops ? "Hľadať e-shop" : "Hľadať v článkoch a testoch"}
                placeholder={searchingEshops ? "Názov e-shopu alebo sortiment…" : "Hľadať produkt alebo tému…"}
                defaultValue={query}
                allowEmpty={searchingEshops}
                buttonLabel={searchingEshops ? "Nájsť e-shop" : "Nájsť články"}
                hidden={searchingEshops ? [{ name: "typ", value: "eshopy" }] : [{ name: "sekcia", value: "recenzie" }]}
              />
            }
          />
        </UnifiedSectionHeroShell>

        <section
          className={styles.modeSection}
          id="obsah-recenzie"
          aria-labelledby="reviews-mode-heading"
        >
          <PublicContentShell variant="landing">
            <PublicLandingSectionHeading
              eyebrow="Kategórie recenzií"
              title="Vyberte, čo chcete pozrieť"
              description="Vyberte všetky recenzie, produkty, služby alebo e-shopy."
              id="reviews-mode-heading"
            />
            <PublicSubcategoryNavigator
              label="Kategórie recenzií a testov"
              mode="compact"
              mobileLayout="grid"
              columns={4}
              className={styles.reviewCategoryNav}
              items={[
                {
                  href: viewHref("all"),
                  title: "Všetko",
                  icon: <SparkIcon size={20} />,
                  current: view === "all",
                  rel: "nofollow",
                  prefetch: false,
                },
                {
                  href: viewHref("products"),
                  title: "Produkty",
                  icon: <BowlIcon size={20} />,
                  current: view === "products",
                  rel: "nofollow",
                  prefetch: false,
                },
                {
                  href: viewHref("services"),
                  title: "Služby",
                  icon: <PawMark size={20} />,
                  current: view === "services",
                  rel: "nofollow",
                  prefetch: false,
                },
                {
                  href: viewHref("eshops"),
                  title: "E-shopy",
                  icon: <SearchIcon size={20} />,
                  current: view === "eshops",
                  rel: "nofollow",
                  prefetch: false,
                },
              ]}
            />
          </PublicContentShell>
        </section>

        {showProducts ? (
          <>
            <section className={styles.section}>
              <PageContainer>
                <PublicLandingSectionHeading
                  eyebrow="Najnovšie články o produktoch"
                  title="Návody, porovnania a redakčné testy"
                  description="Pri produktoch rozlišujeme návod na výber od redakčného testu, pri ktorom prebehlo skutočné skúšanie. Partnerské odkazy označujeme."
                />
                {reviewArticles.length ? (
                  <PublicContentList className={styles.articleGrid} label="Najnovšie články o produktoch">
                    {(view === "all" ? reviewArticles.slice(0, 3) : reviewArticles).map((article) => {
                      const category = article.portalSubpage
                        ? subpages.find((item) => item.slug === article.portalSubpage)
                        : null;
                      const kind = productArticleKind(article);
                      return (
                        <ArticleCard
                          key={article.slug}
                          article={article}
                          variant="compact"
                          topicHref={category ? portalSubpageHref(section, category) : "/recenzie"}
                          topicLabel={kind === "test" ? `Redakčný test · Téma: ${category?.label ?? article.category}` : kind === "guide" ? `Nákupný sprievodca · Téma: ${category?.label ?? article.category}` : category?.label ?? "Články o produktoch"}
                          actionLabel={kind === "test" ? "Čítať test" : kind === "guide" ? "Čítať návod" : "Čítať článok"}
                        />
                      );
                    })}
                  </PublicContentList>
                ) : (
                  <PublicEmptyState variant="context" className={styles.emptyState}>
                    <strong>Prvé redakčné testy pripravujeme.</strong>
                    <p>
                      Po publikovaní sa nový test zobrazí automaticky medzi článkami a v príslušnej téme.
                    </p>
                  </PublicEmptyState>
                )}
                {view === "all" ? (
                  <div className={styles.sectionFooter}>
                    <PublicActionLink href={viewHref("products")} variant="tertiary" icon={<ArrowIcon size={16} />} rel="nofollow">
                      Zobraziť všetky články
                    </PublicActionLink>
                  </div>
                ) : null}
              </PageContainer>
            </section>

          </>
        ) : null}

        {populatedProducts && populatedServices ? <PublicPageAffiliateBanner rotationSlot={3} /> : null}

        {showServices ? (
          <section className={styles.section}>
            <PageContainer>
              <PublicLandingSectionHeading
                eyebrow="Skúsenosti používateľov"
                title={view === "all" ? "Najnovšie recenzie služieb" : "Hodnotenia služieb pre psov"}
                description="Vyberte kategóriu a porovnajte skúsenosti používateľov. Do priemeru sa započítavajú iba zverejnené recenzie Psipedia. Recenzie bez e-mailového overenia prechádzajú moderáciou a sú označené."
              />
              {view === "all" ? (profileReviews.length ? (
                <div className={styles.reviewGrid}>
                  {profileReviews.map((review) => (
                    <ReviewFeedCard key={review.id} review={review} />
                  ))}
                </div>
              ) : (
                <PublicEmptyState variant="context" className={styles.emptyState}>
                  <strong>Zatiaľ bez publikovaných používateľských recenzií.</strong>
                  <p>
                    Keď používatelia pridajú prvé schválené hodnotenia na profiloch, najnovšie sa
                    automaticky zobrazia aj tu.
                  </p>
                </PublicEmptyState>
              )) : null}
              <div className={styles.serviceLinks} aria-label="Kategórie služieb">
                {serviceCategories.map((category) => (
                  <PublicDataCard
                    key={category.slug}
                    href={`/recenzie?typ=sluzby&kategoria=${category.slug}#hodnotenia-sluzieb`}
                    title={category.label}
                    icon={<span aria-hidden="true">{category.icon}</span>}
                    actionLabel="Pozrieť hodnotenia"
                  />
                ))}
              </div>
              {view === "services" && serviceCategories.some((category) => category.slug === serviceCategory) ? (
                <ServiceReviewCatalog category={serviceCategory} query={serviceQuery} sort={serviceSort} page={servicePage} open={serviceOpen} reviewPage={serviceReviewPage} />
              ) : null}
              {view === "all" ? (
                <div className={styles.sectionFooter}>
                  <PublicActionLink href={viewHref("services")} variant="tertiary" icon={<ArrowIcon size={16} />} rel="nofollow">
                    Zobraziť recenzie služieb
                  </PublicActionLink>
                </div>
              ) : null}
            </PageContainer>
          </section>
        ) : null}

        {(populatedProducts || populatedServices) && populatedEshops ? <PublicPageAffiliateBanner rotationSlot={4} /> : null}

        {showEshops ? (
          <section className={styles.sectionAlt}>
            <PageContainer>
              <PublicLandingSectionHeading
                eyebrow="E-shopy"
                title="Hodnotenia nákupnej skúsenosti"
                description="Používateľ ohodnotí päť oblastí od 1 do 5. Na odoslanie stačí overený e-mail; externé hviezdičky sa do skóre Psipedia nemiešajú."
              />
              {searchingEshops && query ? (
                <p>{!eshopLoadFailed ? <>{matchingEshops.length} / {eshops.length} e-shopov · </> : null}<Link href={viewHref("eshops")}>Zrušiť vyhľadávanie</Link></p>
              ) : null}
              {matchingEshops.length ? (
                <PublicContentList className={styles.eshopGrid} label="E-shopy a ich hodnotenia">
                  {matchingEshops.map((shop) => (
                    <PublicContentListItem
                      key={shop.id}
                      href={`/recenzie/eshopy/${shop.slug}`}
                      title={shop.name}
                      eyebrow={<>E-shop{shop.focusTags.length ? ` · ${shop.focusTags.slice(0, 2).join(", ")}` : ""}</>}
                      image={shop.logoUrl ? { src: shop.logoUrl, alt: `Logo e-shopu ${shop.name}` } : undefined}
                      meta={
                        <>
                          {shop.averages ? (
                            <>
                              <strong aria-label={`Celkové hodnotenie ${shop.averages.overall} z 5`}>
                                {shop.averages.overall.toLocaleString("sk-SK", {
                                  minimumFractionDigits: 1, maximumFractionDigits: 1,
                                })} ★
                              </strong>
                              {" · "}
                              {shop.ratingCount} {shop.ratingCount === 1 ? "hodnotenie" : "hodnotení"}
                            </>
                          ) : <span>Bez hodnotení</span>}
                        </>
                      }
                      actionLabel="Detail a hodnotenie"
                    />
                  ))}
                </PublicContentList>
              ) : (
                <PublicEmptyState variant="context" className={styles.emptyState}>
                  {eshopLoadFailed ? <><strong>Profily e-shopov sa momentálne nepodarilo načítať.</strong><p>Skúste to prosím neskôr.</p></> : query ? <><strong>Nenašli sa žiadne e-shopy.</strong><p>Skúste iný názov alebo sortiment.</p></> : <strong>Zatiaľ nie sú zverejnené žiadne e-shopy.</strong>}
                </PublicEmptyState>
              )}
              {view === "all" ? (
                <div className={styles.sectionFooter}>
                  <PublicActionLink href={viewHref("eshops")} variant="tertiary" icon={<ArrowIcon size={16} />} rel="nofollow">
                    Zobraziť všetky e-shopy
                  </PublicActionLink>
                </div>
              ) : null}
            </PageContainer>
          </section>
        ) : null}

        {view === "all" ? (
          <PublicPhotoCallout
            promo={publicSectionPhotoPromos.reviews}
            bannerId="section-reviews"
          />
        ) : null}

        <section className={styles.trustStrip} aria-label="Pravidlá hodnotenia">
          <PageContainer className={styles.trustGrid}>
            <div>
              <strong>Článok alebo test</strong>
              <span>Skutočný test označujeme iba pri zdokumentovanom fyzickom testovaní; návody a porovnania označujeme samostatne.</span>
            </div>
            <div>
              <strong>Hodnotenia používateľov</strong>
              <span>
                Priemer pri službách zahŕňa všetky zverejnené recenzie vrátane moderovaných recenzií bez e-mailového overenia. Hodnotenia e-shopov vyžadujú overený e-mail.
              </span>
            </div>
            <div>
              <strong>Externé hodnotenia</strong>
              <span>Google ani iné externé skóre nikdy nemiešame do priemeru Psipedia.</span>
            </div>
          </PageContainer>
        </section>

        <section className={styles.methodology}>
          <PageContainer>
            <PublicLandingSectionHeading
              eyebrow="Ako hodnotíme"
              title="Jasné pravidlá pre testy aj používateľské recenzie"
              tone="inverse"
            />
            <div className={styles.methodGrid}>
              <article>
                <strong>1</strong>
                <h3>Kontext pred skóre</h3>
                <p>
                  Uvádzame veľkosť, vek, aktivitu psa a spôsob použitia, aby bol výsledok
                  zrozumiteľný.
                </p>
              </article>
              <article>
                <strong>2</strong>
                <h3>Transparentný obchodný vzťah</h3>
                <p>
                  Affiliate a sponzorovaný obsah musí byť označený. Obchodný vzťah nesmie meniť
                  používateľské hviezdičky.
                </p>
              </article>
              <article>
                <strong>3</strong>
                <h3>Oddelené zdroje hodnotenia</h3>
                <p>
                  Redakčný záver, priemer používateľov Psipedia a prípadné externé hodnotenia sú tri
                  samostatné informácie.
                </p>
              </article>
            </div>
          </PageContainer>
        </section>
      </PublicFoundation>
    </main>
  );
}
