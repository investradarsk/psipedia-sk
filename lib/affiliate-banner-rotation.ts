/** Merchant destinations use the publisher's approved Dognet tracking channel. */
export const AFFILIATE_BANNER_PARTNERS = [
  {
    id: "zoohit",
    name: "Zoohit.sk",
    href: "https://go.dognet.com/?chid=PW4rE4bS&url=https%3A%2F%2Fwww.zoohit.sk%2F",
  },
  {
    id: "abc-zoo",
    name: "ABC-ZOO.sk",
    href: "https://go.dognet.com/?chid=PW4rE4bS&url=https%3A%2F%2Fabc-zoo.sk%2F",
  },
  {
    id: "fera",
    name: "Fera.sk",
    href: "https://go.dognet.com/?chid=PW4rE4bS&url=https%3A%2F%2Ffera.sk%2F",
  },
  { id: "dobra-miska", name: "Dobrá miska", href: "https://go.dognet.com/?chid=PW4rE4bS&url=https%3A%2F%2Fwww.dobra-miska.sk%2F" },
] as const;

export type AffiliateBannerPlacement = "horizontal" | "sidebar";

/**
 * Original banner images from Dognet. Never rebuild a merchant ad from
 * custom text, colors or logos; use only the publisher-provided <img> src.
 * Different image aspect ratios must not be cropped.
 *
 * ABC-ZOO: original image URLs were supplied as Dognet embed HTML.
 * Additional Zoohit, Fera and Dobrá miska images were verified in the publisher channel.
 */
export type AffiliateBannerFormat = AffiliateBannerPlacement | "mobile";
export type OriginalAffiliateCreative = {
  src: string;
  width: number;
  height: number;
};

export const AFFILIATE_BANNER_ORIGINAL_CREATIVES: Partial<
  Record<(typeof AFFILIATE_BANNER_PARTNERS)[number]["id"], Partial<Record<AffiliateBannerFormat, readonly OriginalAffiliateCreative[]>>>
> = {
  zoohit: {
    horizontal: [
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/3a047bf8.gif", width: 468, height: 60 }, // Dognet 55303
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/98cc7e35.gif", width: 468, height: 60 }, // Dognet 55317
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/06cdcbee.gif", width: 728, height: 90 }, // Dognet 55309
    ],
    sidebar: [
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/fdd41a82.gif", width: 300, height: 250 }, // Dognet 55315
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/d80883fb.jpg", width: 300, height: 250 }, // Dognet 55313
    ],
    mobile: [
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/f6deff15.jpg", width: 200, height: 200 }, // Dognet 55311
    ],
  },
  "abc-zoo": {
    mobile: [{
      src: "https://api.app.dognet.com/files/t/a4f/a4f633806f17fbe0b73988aa2f02eadd1eef84f1.png",
      width: 1080,
      height: 1080,
    }],
    sidebar: [{
      src: "https://api.app.dognet.com/files/t/00f/00fd437025798c026a889b20e1f19ec0f6bf45f8.png",
      width: 1080,
      height: 1350,
    }, {
      src: "https://api.app.dognet.com/files/t/027/027698d3980d5d99f5d9dab9e67530ead4c2cbcd.png",
      width: 1080,
      height: 1920,
    }],
  },
  fera: {
    horizontal: [
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/5ce98f7e.png", width: 750, height: 100 }, // Dognet 31715
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/f3c4f5bb.png", width: 468, height: 60 }, // Dognet 31711
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/91dfedc3.png", width: 750, height: 300 }, // Dognet 31725
    ],
    mobile: [
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/1ec8a46d.png", width: 250, height: 250 }, // Dognet 31721
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/509e29ef.png", width: 200, height: 200 }, // Dognet 31723
    ],
  },
  "dobra-miska": {
    horizontal: [
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/c7868efc.jpg", width: 300, height: 100 }, // Dognet 67871
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/49e74813.jpg", width: 468, height: 60 }, // Dognet 67869
    ],
    mobile: [
      { src: "https://visibility.postaffiliatepro.com/accounts/default1/banners/deda8efe.jpg", width: 250, height: 250 }, // Dognet 67889
    ],
  },
};

export function getAvailableAffiliateOriginalBanners(placement: AffiliateBannerFormat) {
  const formats: readonly AffiliateBannerFormat[] =
    placement === "sidebar" ? ["sidebar", "mobile"] : [placement];
  const groups = AFFILIATE_BANNER_PARTNERS.map((partner) =>
    formats.flatMap((format) => AFFILIATE_BANNER_ORIGINAL_CREATIVES[partner.id]?.[format] ?? [])
      .filter(({ width, height }) => width > 0 && height > 0 && (
        placement === "horizontal" ? width > height :
        placement === "mobile" ? width === height :
        width <= height * 1.25 && height <= width * 1.5
      )).map((creative) => ({ ...partner, creative })),
  );
  // Prefer one original from each merchant per round rather than grouping variants.
  return Array.from({ length: Math.max(...groups.map((group) => group.length)) }, (_, index) =>
    groups.flatMap((group) => group[index] ? [group[index]] : []),
  ).flat();
}

/** Retry only compatible originals, exactly once; never cross placement formats. */
export function getAffiliateBannerCandidates(format: AffiliateBannerFormat, selectedIndex: number) {
  const primary = getAvailableAffiliateOriginalBanners(format);
  const ordered = [...primary.slice(selectedIndex), ...primary.slice(0, selectedIndex)];
  const seen = new Set<string>();
  return ordered.filter(({ creative }) => {
    if (seen.has(creative.src)) return false;
    seen.add(creative.src);
    return true;
  });
}

// The owner wants affiliate inventory across the public site and partner area.
// Keep internal administration and non-page API routes ad-free.
export function canShowGlobalAffiliateBanner(pathname: string | null | undefined) {
  if (!pathname || !pathname.startsWith("/") || pathname.startsWith("//")) return false;
  const path = pathname.replace(/\/+$/, "") || "/";
  return !["/admin", "/api", "/autorizacia"].some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/** Extra placements belong to public content, not forms or account workflows. */
export function canShowPublicPageExtraAffiliate(pathname: string | null | undefined) {
  if (!pathname || !canShowGlobalAffiliateBanner(pathname)) return false;
  const segments = pathname.toLowerCase().split("/").filter(Boolean);
  if (["partner", "partneri", "ucet", "moj-ucet", "kontakt", "autorizacia", "prihlasenie", "registracia", "404", "500", "offline", "recenzia", "opravy-a-podnety", "odhlasenie-osloveni", "overenie-profilu"].includes(segments[0])) {
    return false;
  }
  return !segments.some((segment) => [
    "prihlasit", "prihlasenie", "registracia", "overenie", "obnova-hesla", "obnovit-heslo",
    "pridat", "pridat-profil", "nahlasit", "nahlasit-psa-v-nudzi", "novy-dopyt",
    "upravit", "hodnotit", "poslat-tip",
  ].includes(segment));
}

/** Spread first-page impressions across routes and days without storing an identifier. */
export function initialAffiliateBannerIndex(pathname: string, count: number, epochDay: number) {
  if (!Number.isSafeInteger(count) || count <= 0 || !Number.isSafeInteger(epochDay)) return 0;
  let index = ((epochDay % count) + count) % count;
  for (const character of pathname) index = (index + (character.codePointAt(0) ?? 0)) % count;
  return index;
}

export function nextAffiliateRotation(current: number | null | undefined, availableCount: number = AFFILIATE_BANNER_PARTNERS.length) {
  const length = Number.isSafeInteger(availableCount) && availableCount > 0
    ? availableCount
    : AFFILIATE_BANNER_PARTNERS.length;
  if (current == null || !Number.isSafeInteger(current) || current < 0) {
    return { selected: 0, next: 1 % length };
  }
  const selected = current % length;
  return { selected, next: (selected + 1) % length };
}
