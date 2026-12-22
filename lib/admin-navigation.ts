import { ADMIN_PROFILE_HOME, profileTypeForPath } from "./admin-profile-workspace.ts";
import { QUALITY_HOME, qualityTabForPath } from "./admin-quality-workspace.ts";

export type AdminNavigationItem = {
  label: string;
  href: string;
  matches?: readonly string[];
  exact?: boolean;
};

export type AdminNavigationGroup = {
  label: string;
  items: readonly AdminNavigationItem[];
};

export const adminNavigationGroups: readonly AdminNavigationGroup[] = [
  { label: "Prehľad", items: [
    { label: "Pracovný prehľad", href: "/admin", exact: true },
    { label: "Upozornenia", href: "/admin/operations" },
  ] },
  { label: "Redakcia", items: [
    { label: "Články", href: "/admin/clanky", matches: ["/admin/novy", "/admin/steniatka"] },
    { label: "Podujatia", href: "/admin/podujatia" },
    { label: "Recenzie a testy", href: "/admin/recenzie" },
    { label: "Plemená", href: "/admin/plemena" },
    { label: "Sekcie", href: "/admin/sekcie" },
    { label: "Facebook obrázky", href: "/admin/facebook-obrazky" },
    { label: "Médiá", href: "/admin/media" },
    { label: "Tipy", href: "/admin/tipy" },
    { label: "Hodnotenia", href: "/admin/hodnotenia" },
    { label: "Psie meniny", href: "/admin/meniny" },
  ] },
  { label: "Profily", items: [
    { label: "Všetky profily", href: ADMIN_PROFILE_HOME,
      matches: ["/admin/sluzby-pre-psov", "/admin/pomoc-psom", "/admin/pomoc", "/admin/adopcie", "/admin/stratene-najdene", "/admin/organizacie"] },
    { label: "Katalóg služieb", href: "/admin/sluzby-pre-psov/katalog" },
  ] },
  { label: "Partneri", items: [
    { label: "Podania a dopyty", href: "/admin/podania", matches: ["/admin/dopyty"] },
    { label: "Partneri", href: "/admin/partners" },
    { label: "Profilové recenzie", href: "/admin/recenzie-profilov" },
  ] },
  { label: "Kvalita a automatizácie", items: [
    { label: "Kvalita údajov", href: QUALITY_HOME, matches: ["/admin/kontrola-odkazov"] },
    { label: "Automatizácie", href: "/admin/automatizacie-gemini",
      matches: ["/admin/automatizacie", "/admin/operations/automation"] },
  ] },
  { label: "Systém", items: [
    { label: "Nastavenia", href: "/admin/nastavenia" },
    { label: "Nástroje", href: "/admin/nastroje",
      matches: ["/admin/import", "/admin/operations/outreach", "/admin/operations/possible-matches"] },
    { label: "Mapy", href: "/admin/mapy", matches: ["/admin/operations/geo"] },
    { label: "Štatistiky", href: "/admin/nastavenia/statistiky" },
    { label: "Komponenty a šablóny", href: "/admin/komponenty" },
    { label: "Navigácia", href: "/admin/navigacia" },
    { label: "Monetizácia", href: "/admin/monetizacia" },
    { label: "E-shop (príprava)", href: "/admin/eshop" },
    { label: "Právne", href: "/admin/pravne" },
  ] },
] as const;

export const adminNavigationItems = adminNavigationGroups.flatMap((group) => group.items);

function normalizedPath(pathname: string) {
  const value = pathname.split("?")[0]?.split("#")[0] || "/admin";
  return value.length > 1 && value.endsWith("/") ? value.slice(0, -1) : value;
}

function pathMatchesPrefix(pathname: string, prefix: string, exact = false) {
  const path = normalizedPath(pathname);
  const candidate = normalizedPath(prefix);
  return exact ? path === candidate : path === candidate || path.startsWith(candidate + "/");
}

function itemMatchScore(pathname: string, item: AdminNavigationItem) {
  const candidates = [item.href, ...(item.matches ?? [])];
  let score = -1;
  for (const candidate of candidates) {
    const exact = item.exact && candidate === item.href;
    if (pathMatchesPrefix(pathname, candidate, exact)) score = Math.max(score, normalizedPath(candidate).length);
  }
  return score;
}

export function findActiveAdminNavigationItem(pathname: string) {
  // This runs for desktop/mobile navigation and breadcrumbs on every route
  // transition. Avoid allocating and sorting intermediate arrays each time.
  let bestItem: AdminNavigationItem | null = null;
  let bestScore = -1;

  for (const item of adminNavigationItems) {
    const score = itemMatchScore(pathname, item);
    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  return bestItem;
}

function detailLabel(pathname: string) {
  const path = normalizedPath(pathname);
  if (/\/(novy|nove)$/.test(path)) return "Nový záznam";
  if (/\/sluzby-pre-psov\/katalog$/.test(path)) return "Katalóg";
  if (/\/audit$/.test(path)) return "Audit";
  if (/\/pokrytie$/.test(path)) return "Pokrytie";
  if (/\/prehlad$/.test(path)) return "Prehľad";
  if (/\/zdroje$/.test(path)) return "Zdroje";
  if (/\/zmeny-stavu$/.test(path)) return "Zmeny stavu";
  if (/\/adresy$/.test(path)) return "Adresy";
  return "Detail";
}

export function getAdminBreadcrumbs(pathname: string) {
  const active = findActiveAdminNavigationItem(pathname);
  if (!active || normalizedPath(pathname) === "/admin") {
    return [{ label: "Pracovný prehľad", href: "/admin", current: true }] as const;
  }

  const breadcrumbs: Array<{ label: string; href: string; current?: boolean }> = [
    { label: "Pracovný prehľad", href: "/admin" },
    { label: active.label, href: active.href },
  ];

  const qualityTab = active.href === QUALITY_HOME ? qualityTabForPath(pathname) : undefined;
  if (qualityTab && qualityTab.id !== "findings") {
    breadcrumbs.push({ label: qualityTab.label, href: qualityTab.href, current: true });
    return breadcrumbs;
  }

  const profile = active.href === ADMIN_PROFILE_HOME ? profileTypeForPath(pathname) : undefined;
  if (profile && profile.href !== ADMIN_PROFILE_HOME) {
    breadcrumbs.push({ label: profile.label, href: profile.href });
    if (normalizedPath(pathname) === profile.href) {
      breadcrumbs[breadcrumbs.length - 1].current = true;
    } else {
      breadcrumbs.push({ label: detailLabel(pathname), href: normalizedPath(pathname), current: true });
    }
    return breadcrumbs;
  }

  // /admin/novy is a real create editor, not a legacy list-root alias.
  const isLegacyRoot = normalizedPath(pathname) !== "/admin/novy" &&
    (active.matches ?? []).some((alias) => normalizedPath(alias) === normalizedPath(pathname));
  if (normalizedPath(pathname) !== normalizedPath(active.href) && !isLegacyRoot) {
    breadcrumbs.push({ label: detailLabel(pathname), href: normalizedPath(pathname), current: true });
  } else {
    breadcrumbs[breadcrumbs.length - 1] = { ...breadcrumbs[breadcrumbs.length - 1], current: true };
  }

  return breadcrumbs;
}
