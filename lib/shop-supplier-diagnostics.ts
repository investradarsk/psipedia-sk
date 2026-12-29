/**
 * Read-only supplier diagnostics for the admin shop.
 *
 * Pure interpretation of the catalogue results the admin page already
 * fetched: it never contacts Printify/Printful, never sees a token and
 * never echoes a raw provider response. Printify's internal diagnostic
 * string is translated through an allowlist, so an unexpected value can
 * not leak into the page. Before this, only Printful had a status box
 * (and its store feed silently disappeared when unconfigured), while
 * Printify's state was buried in a collapsed panel and HTTP 429 looked
 * like a generic outage.
 */
import type { PrintifyCatalogue } from "@/lib/printify-catalog";
import type { PrintfulCatalogue, PrintfulFeed } from "@/lib/printful-catalog";

export type SupplierFeedState = "ok" | "attention" | "blocked";

export type SupplierFeedDiagnostic = {
  id: "printify" | "printful-templates" | "printful-store";
  label: string;
  state: SupplierFeedState;
  statusLabel: string;
  detail: string;
  /** Concrete next step for the owner, or null when nothing is needed. */
  nextStep: string | null;
  httpStatus: number | null;
};

export type SupplierDiagnostics = {
  feeds: SupplierFeedDiagnostic[];
  overall: SupplierFeedState;
  summary: string;
  /** When the admin page performed this live read, Europe/Bratislava. */
  checkedAtLabel: string;
};

function plural(count: number, one: string, few: string, many: string): string {
  if (count === 1) return one;
  if (count >= 2 && count <= 4) return few;
  return many;
}

function productsLabel(count: number): string {
  return count + " " + plural(count, "produkt", "produkty", "produktov");
}

function variantsLabel(count: number): string {
  return count + " " + plural(count, "variant", "varianty", "variantov");
}

const PRINTIFY_DIAGNOSTIC_TEXT: Record<string, string> = {
  "invalid pagination": "stránkovanie produktov má neočakávaný tvar",
  "invalid total or page size": "celkový počet alebo veľkosť stránky nesedí",
  "pagination safety limit":
    "katalóg presiahol bezpečný limit čítania (1 500 produktov), preto sa nenačítal vôbec",
  "missing reported results": "chýbajú produkty, ktoré dodávateľ hlási v celkovom počte",
  "invalid or duplicate product": "aspoň jeden produkt je neplatný alebo duplicitný",
  "empty nonterminal page": "prázdna stránka uprostred katalógu",
  "incomplete pagination": "stránkovanie sa nepodarilo dočítať do konca",
  "non-JSON response": "odpoveď nebola vo formáte JSON",
  "invalid JSON": "odpoveď JSON sa nedala prečítať",
  TimeoutError: "požiadavka vypršala",
  AbortError: "požiadavka bola prerušená",
  TypeError: "sieťové spojenie zlyhalo",
  NetworkError: "sieťové spojenie zlyhalo",
  "request error": "požiadavka zlyhala",
};

/** Translate the internal diagnostic through an allowlist; never echo it raw. */
function printifyDiagnostic(diagnostic: string | undefined): {
  httpStatus: number | null;
  text: string | null;
} {
  if (!diagnostic) return { httpStatus: null, text: null };
  const match = /^(shops|products): (.+)$/.exec(diagnostic);
  if (!match) return { httpStatus: null, text: null };
  const stage = match[1] === "shops" ? "pri čítaní obchodov" : "pri čítaní produktov";
  const http = /^HTTP (\d{3})$/.exec(match[2]);
  if (http) {
    const httpStatus = Number(http[1]);
    return { httpStatus, text: stage + " vrátil HTTP " + httpStatus };
  }
  const known = PRINTIFY_DIAGNOSTIC_TEXT[match[2]];
  return { httpStatus: null, text: known ? stage + ": " + known : null };
}

function rateLimitNextStep(supplier: string): string {
  return (
    supplier +
    " dočasne obmedzil počet požiadaviek (HTTP 429). Počkaj pár minút a obnov stránku raz; opakované obnovovanie limit len predlžuje."
  );
}

function printifyFeed(catalogue: PrintifyCatalogue): SupplierFeedDiagnostic {
  const base = { id: "printify" as const, label: "Printify – katalóg" };
  if (catalogue.status === "connected") {
    const enabledVariants = catalogue.products.reduce(
      (sum, product) => sum + product.variants.filter((variant) => variant.enabled).length,
      0,
    );
    const withoutEnabled = catalogue.products.filter(
      (product) => !product.variants.some((variant) => variant.enabled),
    ).length;
    const locked = catalogue.products.filter((product) => product.locked).length;
    const warnings: string[] = [];
    if (withoutEnabled > 0) {
      warnings.push(productsLabel(withoutEnabled) + " bez povoleného variantu");
    }
    if (locked > 0) warnings.push(productsLabel(locked) + " dočasne uzamknutých");
    if (!catalogue.currency) warnings.push("mena cien nie je overená");
    const empty = catalogue.products.length === 0 || enabledVariants === 0;
    return {
      ...base,
      state: empty || warnings.length > 0 ? "attention" : "ok",
      statusLabel: "Pripojené",
      detail:
        "Obchod " +
        catalogue.shop.title +
        ": " +
        productsLabel(catalogue.products.length) +
        ", " +
        variantsLabel(enabledVariants) +
        " povolených." +
        (warnings.length > 0 ? " Pozor: " + warnings.join("; ") + "." : ""),
      nextStep: empty
        ? "Vytvor produkt s povoleným variantom v Printify a obnov stránku."
        : withoutEnabled > 0
          ? "Skontroluj produkty bez povoleného variantu v paneli údajov Printify nižšie."
          : null,
      httpStatus: null,
    };
  }
  const { httpStatus, text } = printifyDiagnostic(catalogue.diagnostic);
  const detail = text ? "Diagnostika: " + text + "." : "Živé údaje sa nepodarilo načítať.";
  switch (catalogue.status) {
    case "unconfigured":
      return {
        ...base,
        state: "blocked",
        statusLabel: "Neprepojené",
        detail: "Prístup len na čítanie ešte nie je uložený.",
        nextStep:
          "Ulož token ako Worker secret PRINTIFY_API_TOKEN (oprávnenia shops.read a products.read). Hodnotu nikdy neposielaj cez chat.",
        httpStatus,
      };
    case "unauthorized":
      return {
        ...base,
        state: "blocked",
        statusLabel: "Prístup odmietnutý",
        detail,
        nextStep:
          "Skontroluj platnosť tokenu a oprávnenia shops.read a products.read; po výmene obnov stránku.",
        httpStatus,
      };
    case "choose_shop":
      return {
        ...base,
        state: "blocked",
        statusLabel: "Treba vybrať obchod",
        detail:
          "Token vidí " +
          (catalogue.shops?.length ?? 0) +
          " obchodov, katalóg sa zámerne nevyberá automaticky.",
        nextStep: "Nastav PRINTIFY_SHOP_ID na správny obchod v zabezpečenom prostredí.",
        httpStatus,
      };
    case "incomplete":
      return {
        ...base,
        state: "attention",
        statusLabel: "Neúplné údaje",
        detail: detail + " Neúplný katalóg sa nepoužíva ako živý.",
        nextStep:
          "Obnov stránku raz; ak stav trvá, poznač si diagnostiku vyššie – ide o tvar odpovede, nie o token.",
        httpStatus,
      };
    default:
      return {
        ...base,
        state: "attention",
        statusLabel: httpStatus === 429 ? "Dočasne obmedzené" : "Nedostupné",
        detail,
        nextStep:
          httpStatus === 429
            ? rateLimitNextStep("Printify")
            : "Obnov stránku o pár minút; ak stav trvá, poznač si diagnostiku vyššie.",
        httpStatus,
      };
  }
}

function printfulFeed(
  id: "printful-templates" | "printful-store",
  label: string,
  feed: PrintfulFeed,
  templatesUnconfigured: boolean,
): SupplierFeedDiagnostic {
  const base = { id, label };
  if (feed.status === "connected") {
    const variants = feed.products.reduce((sum, product) => sum + product.variants.length, 0);
    const withoutVariants = feed.products.filter((product) => product.variants.length === 0).length;
    const warnings: string[] = [];
    if (feed.variantsIncomplete) {
      warnings.push("niektoré varianty nemajú overený popis alebo dostupnosť");
    }
    if (withoutVariants > 0) {
      warnings.push(productsLabel(withoutVariants) + " bez načítaných variantov");
    }
    const empty = feed.products.length === 0;
    return {
      ...base,
      state: empty || warnings.length > 0 ? "attention" : "ok",
      statusLabel: "Pripojené",
      detail:
        productsLabel(feed.products.length) +
        ", " +
        variantsLabel(variants) +
        "." +
        (warnings.length > 0 ? " Pozor: " + warnings.join("; ") + "." : ""),
      nextStep: empty
        ? id === "printful-templates"
          ? "Vytvor šablónu produktu v Printful a obnov stránku."
          : "Skontroluj, či sú produkty v predajnom kanáli Printful synchronizované."
        : null,
      httpStatus: null,
    };
  }
  const httpStatus = feed.httpStatus ?? null;
  const httpText = httpStatus ? " (HTTP " + httpStatus + ")" : "";
  switch (feed.status) {
    case "unconfigured":
      // Both feeds unconfigured means no token at all; only the store feed
      // unconfigured means the token works but the store ID is missing.
      if (id === "printful-store" && !templatesUnconfigured) {
        return {
          ...base,
          state: "blocked",
          statusLabel: "Chýba ID kanála",
          detail: "Token je uložený, ale predajný kanál nie je určený.",
          nextStep:
            "Nastav PRINTFUL_STORE_ID na ID predajného kanála v zabezpečenom prostredí a obnov stránku.",
          httpStatus,
        };
      }
      return {
        ...base,
        state: "blocked",
        statusLabel: "Neprepojené",
        detail: "Prístup len na čítanie ešte nie je uložený; zobrazujú sa uložené šablóny.",
        nextStep:
          "Ulož token ako Worker secret PRINTFUL_API_TOKEN. Hodnotu nikdy neposielaj cez chat.",
        httpStatus,
      };
    case "unauthorized": {
      // A 403 with a scope reason means the token was created without this
      // endpoint's scope; Printful scopes cannot be added to an existing
      // token, so the fix is a new account-level token with both read scopes.
      const scope = id === "printful-store" ? "sync_products/read" : "product_templates/read";
      return {
        ...base,
        state: "blocked",
        statusLabel: "Prístup odmietnutý",
        detail:
          feed.reason === "missing_scope"
            ? "Token nemá oprávnenie " + scope + " pre tento zdroj" + httpText + "."
            : feed.reason === "store_context"
              ? "Printful neprijal kontext predajného kanála (PRINTFUL_STORE_ID)" + httpText + "."
              : "Printful odmietol prístup" + httpText + ".",
        nextStep:
          feed.reason === "missing_scope"
            ? "V Printful Developer Portal vytvor nový account-level token s oprávneniami product_templates/read aj sync_products/read (existujúcemu tokenu sa oprávnenia pridať nedajú) a ulož ho ako Worker secret PRINTFUL_API_TOKEN. Hodnotu nikdy neposielaj cez chat."
            : feed.reason === "store_context"
              ? "Over, že PRINTFUL_STORE_ID je ID existujúceho predajného kanála tohto Printful účtu (Stores v Printful dashboarde), a obnov stránku."
              : id === "printful-store"
                ? "Skontroluj platnosť tokenu, oprávnenie sync_products/read a či PRINTFUL_STORE_ID patrí tomuto účtu."
                : "Skontroluj platnosť tokenu a oprávnenie product_templates/read (account-level token).",
        httpStatus,
      };
    }
    case "incomplete":
      return {
        ...base,
        state: "attention",
        statusLabel: "Neúplné údaje",
        detail:
          "Printful vrátil neúplné alebo neočakávané údaje" +
          httpText +
          ". Nepoužívajú sa ako živé." +
          (id === "printful-store"
            ? " Pri kanáli to môže znamenať aj neplatné PRINTFUL_STORE_ID."
            : ""),
        nextStep: "Obnov stránku raz; ak stav trvá, poznač si HTTP kód vyššie.",
        httpStatus,
      };
    default:
      return {
        ...base,
        state: "attention",
        statusLabel: httpStatus === 429 ? "Dočasne obmedzené" : "Nedostupné",
        detail: "Živé údaje sa nepodarilo načítať" + httpText + ".",
        nextStep:
          httpStatus === 429
            ? rateLimitNextStep("Printful")
            : "Obnov stránku o pár minút; ak stav trvá, poznač si HTTP kód vyššie.",
        httpStatus,
      };
  }
}

const STATE_RANK: Record<SupplierFeedState, number> = { ok: 0, attention: 1, blocked: 2 };

export function buildSupplierDiagnostics(
  catalogue: PrintifyCatalogue,
  printful: PrintfulCatalogue,
  checkedAt: Date,
): SupplierDiagnostics {
  const feeds = [
    printifyFeed(catalogue),
    printfulFeed(
      "printful-templates",
      "Printful – šablóny",
      printful.templates,
      printful.templates.status === "unconfigured",
    ),
    printfulFeed(
      "printful-store",
      "Printful – predajný kanál",
      printful.store,
      printful.templates.status === "unconfigured",
    ),
  ];
  const overall = feeds.reduce<SupplierFeedState>(
    (worst, feed) => (STATE_RANK[feed.state] > STATE_RANK[worst] ? feed.state : worst),
    "ok",
  );
  const connected = feeds.filter((feed) => feed.statusLabel === "Pripojené").length;
  const summary =
    overall === "ok"
      ? "Všetky tri dodávateľské zdroje sú pripojené a úplné."
      : connected +
        " z 3 dodávateľských zdrojov pripojených; " +
        (overall === "blocked"
          ? "aspoň jeden zdroj treba nastaviť alebo opraviť prístup."
          : "aspoň jeden zdroj potrebuje pozornosť.");
  const checkedAtLabel = new Intl.DateTimeFormat("sk-SK", {
    timeZone: "Europe/Bratislava",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(checkedAt);
  return { feeds, overall, summary, checkedAtLabel };
}
