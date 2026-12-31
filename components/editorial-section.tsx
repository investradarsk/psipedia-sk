import { PublicEmptyState, PublicPagination } from "@/components/public-visual-system/public-result-states";
import Link from "next/link";
import { Fragment } from "react";
import { PublicPageAffiliateBanner } from "@/components/public-page-affiliate-banner";
import { PublicHeading } from "@/components/public-heading";
import { ArticleListItem } from "@/components/article-list-item";
import { EditorialTopicArticleGrid } from "@/components/editorial-topic-article-grid";
import { HorizontalCarouselControls } from "@/components/horizontal-carousel-controls";
import { ArrowIcon, HeartIcon, PawMark, SparkIcon, WhistleIcon } from "@/components/icons";
import { Breadcrumbs, PageContainer } from "@/components/page-system";
import { PortalSectionTabs } from "@/components/portal-section-tabs";
import { PuppyEquipmentLink } from "@/components/puppy-equipment-page";
import { DogHealthCalendarLink } from "@/components/dog-health-calendar-page";
import { DogCalculatorsLink } from "@/components/dog-calculators-page";
import { getManagedPortalSection } from "@/lib/section-store";
import { HomePortalSearch } from "@/components/home-portal-search";
import {
  PublicActionLink,
  PublicContentList,
  PublicFoundation,
  PublicIcon,
  PublicLandingSectionHeading,
  UnifiedSectionHero,
  UnifiedSectionHeroShell,
} from "@/components/public-visual-system";
import { StructuredData } from "@/components/structured-data";
import type { Article } from "@/lib/content";
import { buildCollectionPageJsonLd } from "@/lib/listing-seo";
import { getSectionHeroVisual } from "@/lib/section-visual-store";
import { PublicPhotoCallout } from "@/components/public-visual-system/public-photo-callout";
import { PublicBannerFrame } from "@/components/public-visual-system/public-banner-frame";
import { PublicBannerContent } from "@/components/public-visual-system/public-magazine-banner";
import { publicSectionPhotoPromos } from "@/lib/public-section-photo-promos";
import {
  articleHref,
  articlePortalSection,
  portalSubpageHref,
  type PortalSection,
  type PortalSubpage,
} from "@/lib/portal";
import styles from "./editorial-section.module.css";
import publicActionStyles from "./public-visual-system/public-visual-system.module.css";

type EditorialSectionSlug = "steniatka" | "starostlivost" | "aktivity";

function isEditorialSectionSlug(slug: string): slug is EditorialSectionSlug {
  return slug === "steniatka" || slug === "starostlivost" || slug === "aktivity";
}

function sectionToneClass(slug: EditorialSectionSlug) {
  if (slug === "starostlivost") return styles.careTone;
  if (slug === "aktivity") return styles.activityTone;
  return styles.puppyTone;
}

function nextStepImage(href: string) {
  if (href.includes("trener") || href.includes("kynologicke-kluby"))
    return "/images/trening-pri-nohe.webp";
  if (href.includes("veterinari") || href.includes("fyzioterapia"))
    return "/images/zdravie-veterinar.webp";
  if (href.includes("salony")) return "/images/breeds/anglicky-koker-spaniel.webp";
  if (href.includes("hotely")) return "/images/breeds/beagle.webp";
  return "/images/hero-labrador.webp";
}

function articleArea(article: Article, sectionSlug: EditorialSectionSlug) {
  if (sectionSlug === "steniatka") return article.portalSubpage;
  if (sectionSlug === "starostlivost") {
    return (
      article.portalSubpage ||
      (
        {
          Zdravie: "zdravie",
          Výživa: "vyziva",
          Výcvik: "vycvik",
          "Život so psom": "spravanie",
        } as Record<string, string>
      )[article.category]
    );
  }
  // A missing area must not silently become "Psie športy".
  return article.portalSubpage;
}

function orderedArticles(section: PortalSection, articles: Article[], subpage?: PortalSubpage, newestFirst = false) {
  const sectionSlug = section.slug;
  if (!isEditorialSectionSlug(sectionSlug)) return [];
  const candidates = articles.filter(
    (article) =>
      articlePortalSection(article) === sectionSlug &&
      (!subpage || articleArea(article, sectionSlug) === subpage.slug),
  );
  // On landings the lead must be the newest published article, not an older pin.
  if (newestFirst) return [...candidates].sort((a, b) => b.dateIso.localeCompare(a.dateIso));
  const featuredSlugs = subpage
    ? (subpage.featuredArticleSlugs ?? [])
    : section.subpages.flatMap((item) => item.featuredArticleSlugs ?? []);
  const featured = new Map(featuredSlugs.map((slug, index) => [slug, index]));
  return [...candidates].sort(
    (first, second) => (featured.get(first.slug) ?? 999) - (featured.get(second.slug) ?? 999),
  );
}

function SectionContentList({
  articles,
  label,
  limit = 8,
  featuredLead = false,
  topicGrid = false,
}: {
  articles: Article[];
  label: string;
  limit?: number;
  featuredLead?: boolean;
  topicGrid?: boolean;
}) {
  if (!articles.length) {
    return (
      <PublicEmptyState variant="context" className={styles.emptyState}>
        Ďalšie články pripravujeme.
      </PublicEmptyState>
    );
  }
  // The public topic page and both breed editorial surfaces now render this
  // very same responsive card component, rather than two visual copies.
  if (topicGrid) {
    return <EditorialTopicArticleGrid articles={articles} label={label} limit={limit} />;
  }
  return (
    <PublicContentList
      label={label}
      className={[
        styles.contentList,
        articles.length === 1 && !topicGrid && styles.singleArticleList,
        featuredLead && styles.featuredContentList,
      ].filter(Boolean).join(" ")}
    >
      {articles.slice(0, limit).map((article, index) => (
        <ArticleListItem
          article={article}
          desktopLayout={featuredLead
            ? (index === 0 ? "stacked" : undefined)
            : articles.length > 1 && Boolean(article.image)
              ? "stacked"
              : undefined}
          key={article.slug}
        />
      ))}
    </PublicContentList>
  );
}

function SearchBox({
  sectionSlug,
  subpage,
  placeholder: managedPlaceholder,
  buttonLabel: managedButtonLabel,
  shortcuts: managedShortcuts,
}: {
  sectionSlug: EditorialSectionSlug;
  subpage?: PortalSubpage;
  placeholder?: string;
  buttonLabel?: string;
  shortcuts?: Array<{ href: string; label: string }>;
}) {
  const sectionConfig = {
    steniatka: {
      label: "Čo potrebuješ vedieť o šteniatku?",
      placeholder: "Hľadaj prvú noc, socializáciu, kŕmenie alebo očkovanie…",
      button: "Hľadať v sprievodcovi",
    },
    starostlivost: {
      label: "Čo riešiš so svojím psom?",
      placeholder: "Čo riešiš? Napríklad hnačka, svrbenie alebo samota…",
      button: "Nájsť odpoveď",
    },
    aktivity: {
      label: "Akú aktivitu alebo tréning hľadáš?",
      placeholder: "Hľadaj tréning, šport, výlet alebo cestovanie…",
      button: "Hľadať v sekcii",
    },
  }[sectionSlug];
  const label = subpage ? `Hľadať v téme ${subpage.label}` : sectionConfig.label;
  const placeholder = subpage ? `Hľadať v téme ${subpage.label}…` : sectionConfig.placeholder;
  const hidden = [
    { name: "sekcia", value: sectionSlug },
    ...(subpage ? [{ name: "podsekcia", value: subpage.slug }] : []),
  ];

  return (
    <HomePortalSearch
      action="/hladat"
      panelLabel={`Vyhľadávanie: ${label}`}
      eyebrow="ČO POTREBUJEŠ VYRIEŠIŤ?"
      title={subpage ? `Hľadať v téme ${subpage.label}` : sectionConfig.label}
      shortcuts={managedShortcuts ?? []}
      id={`section-search-${sectionSlug}-${subpage?.slug ?? "all"}`}
      label={label}
      placeholder={managedPlaceholder ?? placeholder}
      buttonLabel={managedButtonLabel ?? sectionConfig.button}
      allowEmpty
      hidden={hidden}
      searchScope={sectionSlug}
    />
  );
}

/** Editorial copy only: visual, buttons and markup stay in the existing HubCallout. */
const topicCalloutCopy: Record<EditorialSectionSlug, Record<string, {
  title: string;
  description: string;
  related?: { href: string; label: string };
}>> = {
  steniatka: {
    "pred-kupou-psa": {
      title: "Rozhoduješ sa pre psa?",
      description: "Premysli si čas, rozpočet aj každodenný režim skôr, než si vyberieš šteniatko.",
      related: { href: "/adresar/chovatelske-stanice", label: "Chovateľské stanice" },
    },
    "vyber-plemena": {
      title: "Ktoré plemeno sa hodí do tvojho života?",
      description: "Porovnávaj povahu, potrebu pohybu a starostlivosť, nie iba vzhľad.",
      related: { href: "/plemena", label: "Prehľad plemien" },
    },
    "vyber-chovatela": {
      title: "Ako spoznáš zodpovedného chovateľa?",
      description: "Pýtaj sa na zdravie rodičov, podmienky odchovu aj dokumenty k šteniatku.",
      related: { href: "/adresar/chovatelske-stanice", label: "Nájsť chovateľa" },
    },
    "prve-dni": {
      title: "Šteniatko je doma. Čo riešiť ako prvé?",
      description: "Priprav mu bezpečné miesto, pokojný režim a dostatok času na privykanie.",
    },
    "hygiena": {
      title: "Ako začať s hygienickými návykmi?",
      description: "Krátke pravidelné prestávky vonku a odmeňovanie pomôžu viac než trestanie nehôd.",
    },
    "krmenie": {
      title: "Koľko a čím kŕmiť šteniatko?",
      description: "Kŕmnu dávku prispôsob veku, veľkosti plemena a kondícii rastúceho psa.",
    },
    "ockovanie-a-zdravie": {
      title: "Čo potrebuje šteniatko pre zdravý štart?",
      description: "S veterinárom nastav očkovanie, odčervenie a preventívne kontroly podľa veku.",
      related: { href: "/adresar/veterinari", label: "Nájsť veterinára" },
    },
    "rast-a-vyvoj": {
      title: "Rastie tvoje šteniatko primerane?",
      description: "Sleduj kondíciu a pohyb, neporovnávaj však iba číslo na váhe.",
      related: { href: "/adresar/veterinari", label: "Veterinári" },
    },
    "socializacia": {
      title: "Ako bezpečne ukázať šteniatku svet?",
      description: "Nové zvuky, ľudia a prostredia dávkuj postupne, bez zbytočného tlaku.",
      related: { href: "/adresar/treneri", label: "Nájsť trénera" },
    },
    "vycvik-steniatka": {
      title: "S ktorými návykmi začať?",
      description: "Privolanie, pokoj a kontakt s človekom buduj krátkymi pozitívnymi tréningami.",
      related: { href: "/adresar/treneri", label: "Nájsť trénera" },
    },
    "puberta": {
      title: "Mladý pes zrazu neposlúcha?",
      description: "V dospievaní pomáhajú jasné pravidlá, trpezlivosť a primerané očakávania.",
      related: { href: "/adresar/treneri", label: "Tréneri a školy" },
    },
  },
  starostlivost: {
    vyziva: {
      title: "Nevieš, či pes dostáva správnu dávku?",
      description: "Pri kŕmení záleží na kondícii, aktivite, veku aj prípadných zdravotných ťažkostiach.",
    },
    "srst-a-hygiena": {
      title: "Ako často upravovať srsť a pazúry?",
      description: "Starostlivosť prispôsob typu srsti a potrebám psa; sleduj aj kožu a uši.",
      related: { href: "/adresar/salony-a-sluzby", label: "Psie salóny" },
    },
    vycvik: {
      title: "Ako si vybudovať každodenné návyky?",
      description: "Zrozumiteľné pravidlá, odmeny a pravidelný tréning uľahčujú spoločný život.",
      related: { href: "/adresar/treneri", label: "Tréneri a školy" },
    },
    spravanie: {
      title: "Prečo sa pes správa inak ako zvyčajne?",
      description: "Pri zmene správania hľadaj príčinu v prostredí, emóciách aj zdravotnom stave.",
      related: { href: "/adresar/treneri", label: "Nájsť trénera" },
    },
    senior: {
      title: "Čo potrebuje pes vo vyššom veku?",
      description: "Prispôsob pohyb, odpočinok, výživu a preventívne kontroly jeho kondícii.",
      related: { href: "/adresar/veterinari", label: "Nájsť veterinára" },
    },
  },
  aktivity: {
    trening: {
      title: "Ako dosiahnuť lepší výsledok pri tréningu?",
      description: "Začni krátkymi zrozumiteľnými úlohami a odmeňuj správanie, ktoré chceš podporiť.",
      related: { href: "/adresar/treneri", label: "Nájsť trénera" },
    },
    "psie-sporty": {
      title: "Ktorý psí šport sa hodí pre tvojho psa?",
      description: "Vyberaj podľa veku, zdravotného stavu, motivácie a kondície, nie podľa trendu.",
      related: { href: "/adresar/kynologicke-kluby", label: "Kynologické kluby" },
    },
    "vylety-so-psom": {
      title: "Čo si pripraviť pred výletom?",
      description: "Mysli na vodu, počasie, terén, pravidlá lokality a primeranú dĺžku trasy.",
    },
    "dog-friendly-miesta": {
      title: "Kam vyraziť, aby sa dobre cítil aj pes?",
      description: "Vopred si over pravidlá vstupu, priestor na odpočinok a podmienky pre psy.",
    },
    "dovolenka-so-psom": {
      title: "Ako cestovať so psom bez stresu?",
      description: "Dopredu over ubytovanie, dopravu, doklady aj možnosti oddychu počas cesty.",
    },
  },
};

function HubCallout({ sectionSlug, subpage }: { sectionSlug: EditorialSectionSlug; subpage?: PortalSubpage }) {
  const baseConfig = {
    steniatka: {
      icon: <PawMark />,
      eyebrow: "Začni podľa situácie",
      title: "Čakáš šteniatko alebo je už doma?",
      description: "Vyber si správny začiatok a pokračuj podľa fázy, v ktorej sa práve nachádzaš.",
      urgent: false,
      actions: [
        {
          href: "/steniatka/pred-kupou-psa",
          label: "Ešte sa rozhodujem",
          variant: "secondary" as const,
        },
        { href: "/steniatka/prve-dni", label: "Šteniatko je doma", variant: "primary" as const },
      ],
    },
    starostlivost: {
      icon: <HeartIcon />,
      eyebrow: "Keď ide o čas",
      title: "Má pes akútny problém?",
      description:
        "Pri sťaženom dýchaní, kolapse, silnom krvácaní, nafúknutom tvrdom bruchu alebo podozrení na otravu nečakaj na odpoveď z internetu.",
      urgent: true,
      actions: [
        {
          href: "/starostlivost/kedy-ist-so-psom-k-veterinarovi",
          label: "Kedy volať ihneď",
          variant: "secondary" as const,
        },
        { href: "/adresar/veterinari", label: "Nájsť veterinára", variant: "primary" as const },
      ],
    },
    aktivity: {
      icon: <WhistleIcon />,
      eyebrow: "Vyber rozumne",
      title: "Dobrá aktivita sedí konkrétnemu psovi",
      description:
        "Zohľadni vek a zdravie, motiváciu psa, čas aj prostredie. Náročnosť pridávaj postupne.",
      urgent: false,
      actions: [
        {
          href: "/aktivity/psie-sporty",
          label: "Porovnať možnosti",
          variant: "secondary" as const,
          icon: <ArrowIcon />,
        },
      ],
    },
  }[sectionSlug];
  const isHealthUrgent = sectionSlug === "starostlivost" && subpage?.slug === "zdravie";
  const copy = subpage ? topicCalloutCopy[sectionSlug][subpage.slug] : undefined;
  const config = subpage && !isHealthUrgent
    ? {
        icon: baseConfig.icon,
        eyebrow: "Rada pre túto tému",
        title: copy?.title ?? subpage.label,
        description: copy?.description ?? subpage.intro ?? subpage.description,
        urgent: false,
        actions: [
          { href: "#topic-related-heading", label: "Čítať články", variant: "secondary" as const, icon: undefined },
          ...(copy?.related
            ? [{ ...copy.related, variant: "primary" as const, icon: undefined }]
            : []),
        ],
      }
    : baseConfig;

  return (
    <PublicBannerFrame
      as="section"
      visual="light"
      size={sectionSlug === "steniatka" && !subpage ? "small" : subpage ? "medium" : "large"}
      data-banner-semantic={config.urgent ? "urgent" : undefined}
      aria-labelledby={`${sectionSlug}-hub-callout`}
    >
      <PublicBannerContent
        icon={<PublicIcon icon={config.icon} size="lg" className={styles.calloutIcon} />}
        eyebrow={config.urgent ? config.eyebrow : config.title}
        title={config.urgent ? config.title : config.description}
        headingId={`${sectionSlug}-hub-callout`}
        description={config.urgent ? config.description : undefined}
        actions={config.actions.map((action) => action.href === "#topic-related-heading" ? (
          // Native fragment navigation focuses the target; the router only scrolls.
          <a
            href={action.href}
            className={`${publicActionStyles.action} ${publicActionStyles.actionSecondary}`}
            data-public-action="secondary"
            key={action.href}
          >
            <span>{action.label}</span>
          </a>
        ) : (
          <PublicActionLink
            href={action.href}
            variant={action.variant}
            icon={"icon" in action ? action.icon : undefined}
            key={action.href}
          >
            {action.label}
          </PublicActionLink>
        ))}
      />
    </PublicBannerFrame>
  );
}

function nextSteps(sectionSlug: EditorialSectionSlug) {
  if (sectionSlug === "starostlivost") {
    return [
      {
        title: "Veterinári",
        description: "Ambulancie, kliniky a pohotovosti podľa lokality.",
        href: "/adresar/veterinari",
        icon: <HeartIcon size={22} />,
      },
      {
        title: "Fyzioterapia",
        description: "Rehabilitácia, regenerácia a podpora pohybu.",
        href: "/adresar/fyzioterapia",
        icon: <SparkIcon size={22} />,
      },
      {
        title: "Tréneri a školy",
        description: "Pomoc s výcvikom a problémovým správaním.",
        href: "/adresar/treneri",
        icon: <WhistleIcon size={22} />,
      },
      {
        title: "Psie salóny",
        description: "Úprava srsti a pravidelná hygienická starostlivosť.",
        href: "/adresar/salony-a-sluzby",
        icon: <SparkIcon size={22} />,
      },
    ];
  }
  if (sectionSlug === "aktivity") {
    return [
      {
        title: "Tréneri a psie školy",
        description: "Základy, športová príprava aj individuálne vedenie.",
        href: "/adresar/treneri",
        icon: <WhistleIcon size={22} />,
      },
      {
        title: "Kynologické kluby",
        description: "Cvičiská, športové kluby a miestne organizácie.",
        href: "/adresar/kynologicke-kluby",
        icon: <SparkIcon size={22} />,
      },
      {
        title: "Podujatia",
        description: "Preteky, tréningy, semináre a spoločné stretnutia.",
        href: "/podujatia",
        icon: <PawMark size={22} />,
      },
      {
        title: "Hotely a opatrovanie",
        description: "Starostlivosť o psa, keď nemôže cestovať s tebou.",
        href: "/adresar/hotely-a-opatrovanie",
        icon: <SparkIcon size={22} />,
      },
    ];
  }
  return [
    {
      title: "Veterinári",
      description: "Ambulancie, kliniky a pohotovosti podľa lokality.",
      href: "/adresar/veterinari",
      icon: <HeartIcon size={22} />,
    },
    {
      title: "Tréneri a školy",
      description: "Vedenie socializácie a prvých tréningových krokov.",
      href: "/adresar/treneri",
      icon: <WhistleIcon size={22} />,
    },
    {
      title: "Chovateľské stanice",
      description: "Nájdi chovateľov a over si pôvod aj zdravotné vyšetrenia.",
      href: "/adresar/chovatelske-stanice",
      icon: <SparkIcon size={22} />,
    },
  ];
}

function safetyNote(sectionSlug: EditorialSectionSlug) {
  if (sectionSlug === "starostlivost") {
    return (
      <>
        <strong>Dôležité:</strong> Psipedia nenahrádza veterinárne vyšetrenie. Pri akútnom stave
        alebo rýchlom zhoršovaní kontaktuj veterinára bez čakania.
      </>
    );
  }
  if (sectionSlug === "aktivity") {
    return (
      <>
        <strong>Bezpečný pohyb:</strong> Záťaž zvyšuj postupne. Pri bolesti, krívaní alebo
        zdravotnom obmedzení vhodný pohyb konzultuj s veterinárom alebo fyzioterapeutom.
      </>
    );
  }
  return (
    <>
      <strong>Dôležité pre rast:</strong> Očkovanie, zdravotné ťažkosti, výživu a primeranú záťaž
      rieš podľa konkrétneho šteniatka s veterinárom.
    </>
  );
}

export async function EditorialSectionHub({
  section,
  articles,
}: {
  section: PortalSection;
  articles: Article[];
}) {
  const sectionSlug = section.slug;
  if (!isEditorialSectionSlug(sectionSlug)) return null;
  // Tools keep their own pages and navigation, not empty article-category cards.
  const subpages = section.subpages.filter((subpage) =>
    subpage.visible !== false &&
    !(sectionSlug === "starostlivost" && ["zdravotny-kalendar", "kalkulacky"].includes(subpage.slug)),
  );
  const visibleAreaSlugs = new Set(subpages.map((subpage) => subpage.slug));
  const unassignedArticles = articles.filter(
    (article) => articlePortalSection(article) === sectionSlug
      && !visibleAreaSlugs.has(articleArea(article, sectionSlug) ?? ""),
  );
  // Four clear life-stage groups replace consecutive undifferentiated
  // puppy topic sections. Canonical topic URLs and all content stay intact.
  const puppyStages = [
    {
      title: "Pred príchodom psa",
      description: "Rozhodnutie, plemeno a zodpovedný chov.",
      slugs: ["pred-kupou-psa", "vybava", "vyber-plemena", "vyber-chovatela"],
    },
    {
      title: "Prvé mesiace doma",
      description: "Bezpečné prostredie, výživa a základné návyky.",
      slugs: ["prve-dni", "hygiena", "krmenie"],
    },
    {
      title: "Zdravie a rast",
      description: "Prevencia a primeraný telesný vývoj.",
      slugs: ["ockovanie-a-zdravie", "rast-a-vyvoj"],
    },
    {
      title: "Výchova a dospievanie",
      description: "Socializácia, tréning a pokojná puberta.",
      slugs: ["socializacia", "vycvik-steniatka", "puberta"],
    },
  ];
  // The same editorial stage/card template is shared by all three sections.
  // Only the editorial grouping and section-level colour token differ.
  const careStages = [
    {
      title: "Zdravie a každodenná starostlivosť",
      description: "Prevencia, výživa a zdravé návyky.",
      slugs: ["zdravie", "vyziva", "srst-a-hygiena"],
    },
    {
      title: "Život so psom",
      description: "Správanie, výchova a starostlivosť v každom veku.",
      slugs: ["vycvik", "spravanie", "senior"],
    },
  ];
  const activityStages = [
    {
      title: "Výcvik a šport",
      description: "Učenie, spolupráca a vhodný pohyb.",
      slugs: ["trening", "psie-sporty"],
    },
    {
      title: "Spoločne vonku a na cestách",
      description: "Výlety, miesta a bezpečné cestovanie.",
      slugs: ["vylety-so-psom", "dog-friendly-miesta", "dovolenka-so-psom"],
    },
  ];
  const configuredStages =
    sectionSlug === "steniatka"
      ? puppyStages
      : sectionSlug === "starostlivost"
        ? careStages
        : activityStages;
  const configuredSlugs = new Set(configuredStages.flatMap((stage) => stage.slugs));
  const otherSlugs = subpages.map((page) => page.slug).filter((slug) => !configuredSlugs.has(slug));
  // Managed Notion/Admin categories must not disappear when new topics are added.
  const topicStages = otherSlugs.length
    ? [
        ...configuredStages,
        {
          title: "Ďalšie témy",
          description: "Ďalšie užitočné sprievodcovské oblasti.",
          slugs: otherSlugs,
        },
      ]
    : configuredStages;
  const editorialStages = topicStages.map((stage) => ({
    ...stage,
    groups: subpages.filter((subpage) => stage.slugs.includes(subpage.slug)).map((subpage) => ({
      subpage,
      related: orderedArticles(section, articles, subpage, true),
    })),
  }));
  const nextCards = nextSteps(sectionSlug);
  const hasScrollableServices = sectionSlug !== "starostlivost" && nextCards.length > 3;
  const heroVisual = await getSectionHeroVisual(`section.${sectionSlug}`);
  const schema = buildCollectionPageJsonLd({
    name: section.label,
    description: section.description,
    path: `/${sectionSlug}`,
    breadcrumbs: [
      { name: "Domov", path: "/" },
      { name: section.label, path: `/${sectionSlug}` },
    ],
    items: subpages.map((subpage) => ({
      name: subpage.label,
      path: portalSubpageHref(section, subpage),
    })),
  });

  return (
    <PublicFoundation className={`${styles.foundation} ${sectionToneClass(sectionSlug)}`}>
      <main id="obsah" className={styles.main}>
        <StructuredData value={schema} />
        <UnifiedSectionHeroShell>
          <UnifiedSectionHero
            breadcrumbs={
              <Breadcrumbs>
                <Link href="/">Domov</Link>
                <span>/</span>
                <span>{section.label}</span>
              </Breadcrumbs>
            }
            eyebrow={section.eyebrow}
            title={section.label}
            intro={section.description}
            visual={heroVisual}
            portalSearchSlot={<SearchBox sectionSlug={sectionSlug} />}
          />
        </UnifiedSectionHeroShell>

        <div className={styles.desktopTopicPicker}>
          <PortalSectionTabs section={section} />
        </div>

        <PageContainer className={styles.calloutShell} data-section-public-callout>
          <HubCallout sectionSlug={sectionSlug} />
        </PageContainer>
        {sectionSlug === "steniatka" && <PageContainer><PuppyEquipmentLink section={section} /></PageContainer>}

        <div className={styles.topicGroups} data-section-subcategories data-section-topic-groups>
          <PageContainer>
            {editorialStages.map((stage, stageIndex) => (
              <Fragment key={stage.title}>
              {stage.groups.some(({ related }) => related.length > 0) ? (
                <PublicPageAffiliateBanner rotationSlot={1 + stageIndex * 3} />
              ) : null}
              <section
                className={styles.topicStage}
                data-editorial-stage={stage.title}
                data-puppy-stage={sectionSlug === "steniatka" ? stage.title : undefined}
              >
                <header className={styles.topicStageHeading}>
                  <PublicHeading as="h2" role="section">
                    {stage.title}
                  </PublicHeading>
                  <p>{stage.description}</p>
                </header>
                <div className={styles.topicStageGrid}>
                  {stage.groups.map(({ subpage, related }) => {
                      const href = portalSubpageHref(section, subpage);
                      const headingId = `area-${sectionSlug}-${subpage.slug}`;
                      return (
                        <section
                          key={subpage.slug}
                          className={styles.topicGroup}
                          aria-labelledby={headingId}
                          data-section-article-group
                        >
                          <PublicHeading
                            as="h3"
                            role="section"
                            className={styles.topicGroupTitle}
                            id={headingId}
                          >
                            <Link href={href}>{subpage.label}</Link>
                          </PublicHeading>
                          <div data-section-content-list data-section-featured-list>
                            {related.length > 0 ? (
                              <SectionContentList
                                articles={related}
                                label={`Články z oblasti ${subpage.label}`}
                                limit={5}
                                featuredLead
                              />
                            ) : (
                              <p className={styles.topicGroupEmpty}>
                                Články z tejto oblasti pripravujeme.
                              </p>
                            )}
                          </div>
                          {related.length > 0 ? (
                            <div className={styles.topicGroupFooter}>
                              <PublicActionLink href={href} variant="tertiary" icon={<ArrowIcon />}>
                                Všetky články z oblasti
                              </PublicActionLink>
                            </div>
                          ) : null}
                        </section>

                      );
                    })}
                </div>
              </section>
              {sectionSlug === "starostlivost" && stageIndex === 0
                ? <DogHealthCalendarLink section={section} /> : null}
              </Fragment>
            ))}
            {unassignedArticles.length > 0 && (
              <>
              <PublicPageAffiliateBanner rotationSlot={1 + editorialStages.length * 3} />
              <section className={styles.topicStage} aria-label="Ďalšie články">
                <PublicHeading as="h2" role="section">Ďalšie články</PublicHeading>
                <SectionContentList articles={unassignedArticles} label="Ďalšie články" limit={8} />
                <p>
                  <Link href="/clanky">Všetky články v spoločnom archíve</Link>
                </p>
              </section>
              </>
            )}
          </PageContainer>
        </div>

        <PublicPhotoCallout
          promo={publicSectionPhotoPromos[sectionSlug]}
          bannerId={`section-${sectionSlug}`}
        />

        <section className={styles.nextSection} aria-labelledby={`${sectionSlug}-next`}>
          <PageContainer className={sectionSlug === "starostlivost" ? styles.careServices : undefined}>
            <PublicLandingSectionHeading
              eyebrow="Ďalší krok"
              title="Užitočné služby a pokračovanie"
              id={`${sectionSlug}-next`}
              action={
                hasScrollableServices ? (
                  <HorizontalCarouselControls
                    targetId={`${sectionSlug}-next-carousel`}
                    className={styles.carouselControls}
                    buttonClassName={styles.carouselControl}
                  />
                ) : null
              }
            />
            <div
              id={`${sectionSlug}-next-carousel`}
              className={styles.nextCarousel}
              data-section-next-carousel
              role={sectionSlug === "starostlivost" ? undefined : "region"}
              aria-label={sectionSlug === "starostlivost" ? undefined : "Užitočné služby a pokračovanie"}
            >
              {nextCards.map((item) => (
                <Link
                  href={item.href}
                  className={styles.nextCard}
                  data-section-next-card
                  key={item.href}
                >
                  {sectionSlug === "starostlivost" ? (
                    <span className={styles.careServiceIcon} aria-hidden="true">{item.icon}</span>
                  ) : (
                    <span className={styles.nextCardMedia}>
                      <img src={nextStepImage(item.href)} alt="" loading="lazy" decoding="async" />
                      <span className={styles.nextCardIcon} aria-hidden="true">{item.icon}</span>
                    </span>
                  )}
                  <span className={styles.nextCardCopy}>
                    <strong>{item.title}</strong>
                    <span>{item.description}</span>
                    <span className={styles.nextCardAction}>
                      Otvoriť <ArrowIcon size={18} />
                    </span>
                  </span>
                </Link>
              ))}
            </div>
            {hasScrollableServices ? (
              <div className={styles.carouselCue} aria-hidden="true">
                <span>←</span>
                <i />
                <i />
                <i />
                <span>→</span>
              </div>
            ) : null}
            <p className={styles.safetyNote}>{safetyNote(sectionSlug)}</p>
          </PageContainer>
        </section>
        {sectionSlug === "starostlivost" && <PageContainer><DogCalculatorsLink section={section} /></PageContainer>}
      </main>
    </PublicFoundation>
  );
}

export async function EditorialSectionTopic({
  section,
  subpage,
  articles,
  pagination,
  listingSchemaPath,
}: {
  section: PortalSection;
  subpage: PortalSubpage;
  articles: Article[];
  pagination?: { page: number; hasNext: boolean };
  listingSchemaPath?: string | null;
}) {
  const sectionSlug = section.slug;
  if (!isEditorialSectionSlug(sectionSlug)) return null;
  const topicArticles = orderedArticles(section, articles, subpage);
  const heroVisual = await getSectionHeroVisual(`subsection.${sectionSlug}.${subpage.slug}`);
  const isHealthLanding = sectionSlug === "starostlivost" && subpage.slug === "zdravie";
  const relatedCareSection = sectionSlug === "steniatka" && ["ockovanie-a-zdravie", "krmenie", "pred-kupou-psa"].includes(subpage.slug) ? await getManagedPortalSection("starostlivost") : null;
  const path = portalSubpageHref(section, subpage);
  // The route owns indexability. Keep query/filter pages out of the clean collection graph.
  const schemaPath = listingSchemaPath === undefined ? path : listingSchemaPath;
  const schema = schemaPath && topicArticles.length ? buildCollectionPageJsonLd({
    name: `${subpage.label} – ${section.label}`,
    description: subpage.description,
    path: schemaPath,
    breadcrumbs: [
      { name: "Domov", path: "/" },
      { name: section.label, path: `/${sectionSlug}` },
      { name: subpage.label, path: schemaPath },
    ],
    items: topicArticles.map((article) => ({ name: article.title, path: articleHref(article) })),
  }) : null;

  return (
    <PublicFoundation className={`${styles.foundation} ${sectionToneClass(sectionSlug)}`}>
      <main id="obsah" className={styles.main}>
        {schema && <StructuredData value={schema} />}
        <UnifiedSectionHeroShell>
          <UnifiedSectionHero
            breadcrumbs={
              <Breadcrumbs>
                <Link href="/">Domov</Link>
                <span>/</span>
                <Link href={`/${sectionSlug}`}>{section.label}</Link>
                <span>/</span>
                <span>{subpage.label}</span>
              </Breadcrumbs>
            }
            eyebrow={section.eyebrow}
            title={subpage.label}
            intro={subpage.description}
            visual={heroVisual}
            portalSearchSlot={
              <SearchBox
                sectionSlug={sectionSlug}
                subpage={subpage}
                shortcuts={
                  isHealthLanding
                    ? [
                        { href: "/adresar/veterinari", label: "Veterinári" },
                        { href: "/starostlivost/vyziva", label: "Výživa" },
                      ]
                    : undefined
                }
              />
            }
          />
        </UnifiedSectionHeroShell>

        <PortalSectionTabs section={section} activeSlug={subpage.slug} />

        <PageContainer className={styles.topicBody} data-section-public-topic-body>
          <div
            className={styles.topicEmergency}
            data-section-topic-banner
            data-health-urgent={isHealthLanding ? "" : undefined}
          >
            <HubCallout sectionSlug={sectionSlug} subpage={subpage} />
          </div>
          {sectionSlug === "steniatka" && ["pred-kupou-psa", "prve-dni"].includes(subpage.slug) && <PuppyEquipmentLink section={section} />}
          {sectionSlug === "starostlivost" && ["zdravie", "vyziva"].includes(subpage.slug) && <DogHealthCalendarLink section={section} />}
          {relatedCareSection?.visible && subpage.slug === "ockovanie-a-zdravie" && <DogHealthCalendarLink section={relatedCareSection} />}
          {sectionSlug === "starostlivost" && subpage.slug === "vyziva" && <DogCalculatorsLink section={section} />}
          {relatedCareSection?.visible && ["krmenie", "pred-kupou-psa"].includes(subpage.slug) && <DogCalculatorsLink section={relatedCareSection} />}
          <section
            className={styles.relatedSection}
            aria-labelledby="topic-related-heading"
            data-section-content-list
          >
            <PublicLandingSectionHeading
              eyebrow="Články v oblasti"
              title={subpage.label}
              id="topic-related-heading"
              headingTabIndex={-1}
            />
            {topicArticles.length >= 2 ? <PublicPageAffiliateBanner /> : null}
            <SectionContentList
              articles={topicArticles}
              label={`Články v oblasti ${subpage.label}`}
              limit={Math.max(10, topicArticles.length)}
              topicGrid
            />
            {pagination && (pagination.page > 1 || pagination.hasNext) && (
              <PublicPagination
                label="Stránkovanie článkov"
                currentPage={pagination.page}
                totalPages={null}
                previousHref={pagination.page > 1
                  ? (pagination.page === 2 ? path : `${path}?strana=${pagination.page - 1}`) + "#topic-related-heading"
                  : undefined}
                nextHref={pagination.hasNext
                  ? `${path}?strana=${pagination.page + 1}#topic-related-heading`
                  : undefined}
                previousLabel="← Predchádzajúce články"
                nextLabel="Ďalšie články →"
                showDisabledControls={false}
              />
            )}
          </section>
          <p className={styles.safetyNote}>{safetyNote(sectionSlug)}</p>
        </PageContainer>
      </main>
    </PublicFoundation>
  );
}
