/**
 * Sledovanie zásielok a reklamácie — návrh pred spustením predaja.
 *
 * Verejná stránka /obchod/sledovanie-zasielky je za gate
 * PSIPEDIA_PUBLIC_SHOP; formulár nič neodosiela a žiadne skutočné údaje
 * o objednávkach neexistujú. Stavy vysvetľujú výrobu na objednávku cez
 * Printify a Printful bez sľubovaných termínov. Admin panel reklamácií je
 * len návrh evidencie a pravidiel; skutočná evidencia vznikne až po
 * spustení predaja so serverovým úložiskom a právnou kontrolou.
 */
export type ShopOrderStatus =
  | "prijatá"
  | "vo výrobe"
  | "odoslaná"
  | "na ceste"
  | "doručená"
  | "problém s doručením";

export type ShopOrderStatusInfo = {
  status: ShopOrderStatus;
  label: string;
  explanation: string;
};

export const SHOP_ORDER_STATUSES: ShopOrderStatusInfo[] = [
  {
    status: "prijatá",
    label: "Objednávka prijatá",
    explanation:
      "Objednávku sme prijali a odovzdávame ju výrobnému partnerovi. V tomto kroku sa ešte nič nevyrába ani neodosiela.",
  },
  {
    status: "vo výrobe",
    label: "Vo výrobe u Printify / Printful",
    explanation:
      "Produkt sa vyrába na objednávku u partnera Printify alebo Printful, nemáme ho na sklade. Výroba preto trvá dlhšie než odoslanie tovaru zo skladu; presné lehoty uvedieme pri produktoch pri spustení predaja.",
  },
  {
    status: "odoslaná",
    label: "Odoslaná od výrobcu",
    explanation:
      "Výrobca zásielku odovzdal dopravcovi. Od tohto momentu bude k dispozícii sledovacie číslo dopravcu, ak ho dopravca poskytuje.",
  },
  {
    status: "na ceste",
    label: "Na ceste k vám",
    explanation:
      "Zásielka je u dopravcu. Ak objednávka obsahuje produkty od oboch partnerov, môžu prísť vo viacerých zásielkach v rôznych termínoch.",
  },
  {
    status: "doručená",
    label: "Doručená",
    explanation:
      "Zásielka bola doručená. Ak niečo nesedí — vada, poškodenie alebo nesprávny výrobok — môžete uplatniť reklamáciu podľa pravidiel nižšie.",
  },
  {
    status: "problém s doručením",
    label: "Problém s doručením",
    explanation:
      "Dopravca hlási problém, napríklad neúspešný pokus o doručenie alebo vrátenie zásielky. Po spustení predaja vás v takom prípade budeme kontaktovať a dohodneme ďalší postup.",
  },
];

const STATUS_ORDER: ShopOrderStatus[] = [
  "prijatá",
  "vo výrobe",
  "odoslaná",
  "na ceste",
  "doručená",
];

/** Forward-only progress; "problém s doručením" can occur after dispatch. */
export function canAdvanceOrderStatus(from: ShopOrderStatus, to: ShopOrderStatus): boolean {
  if (from === to) return false;
  if (to === "problém s doručením") return from === "odoslaná" || from === "na ceste";
  if (from === "problém s doručením") return to === "na ceste" || to === "doručená";
  return STATUS_ORDER.indexOf(to) > STATUS_ORDER.indexOf(from);
}

/** Order numbers will look like PSI-2027-000123; samples use UKAZKA. */
export function normalizeOrderNumber(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

export function validateOrderNumber(value: string): string[] {
  const normalized = normalizeOrderNumber(value);
  if (!normalized) return ["Zadajte číslo objednávky."];
  if (!/^(PSI-\d{4}-\d{4,8}|UKAZKA-\d{4})$/.test(normalized)) {
    return ["Číslo objednávky má tvar PSI-2027-000123. Skontrolujte ho v potvrdení objednávky."];
  }
  return [];
}

export type TrackingLookupResult = { ok: false; message: string };

/**
 * Draft lookup: tracking is not active before launch, so every lookup —
 * even a well-formed one — returns the pre-launch notice and no data.
 */
export function lookupOrderTracking(value: string): TrackingLookupResult {
  const errors = validateOrderNumber(value);
  if (errors.length > 0) return { ok: false, message: errors[0] };
  return {
    ok: false,
    message:
      "Sledovanie zásielok zatiaľ nie je aktívne — obchod pripravujeme a predaj nie je spustený. Nič sa neodoslalo ani neuložilo. Po spustení predaja tu po zadaní čísla objednávky uvidíte stav výroby a doručenia.",
  };
}

export const COMPLAINT_RULES: string[] = [
  "Reklamáciu môže uplatniť zákazník s číslom objednávky; fotografia vady a popis problému urýchlia vybavenie.",
  "Vadný, poškodený alebo nesprávne vyrobený tovar riešime podľa zákonných práv z vád; personalizácia tieto práva nevylučuje.",
  "Pri tovare vyrobenom podľa individuálneho zadania môže platiť zákonná výnimka z odstúpenia bez dôvodu, nie však z reklamácie vád.",
  "Každá reklamácia dostane stav a zákazník bude informovaný o výsledku; lehoty a kontakty zverejníme v obchodných podmienkach pri spustení predaja.",
  "Náklady na vrátenie vadného tovaru nesie predajca; presný postup vrátane adresy doplníme pred spustením, nič sa zatiaľ neposiela výrobcom.",
  "Osobné údaje z reklamácie používame len na jej vybavenie a uchovávame len nevyhnutný čas.",
];

export type ShopComplaintStatus =
  | "prijatá"
  | "čaká na fotografie"
  | "v riešení u výrobcu"
  | "vybavená"
  | "zamietnutá s odôvodnením";

export type ShopComplaint = {
  id: string;
  orderNumber: string;
  reason: string;
  status: ShopComplaintStatus;
};

/** Sample records only — no real complaints exist before launch. */
export const SAMPLE_COMPLAINTS: ShopComplaint[] = [
  {
    id: "UKAZKA-REKLAMACIA-1",
    orderNumber: "UKAZKA-0001",
    reason: "Ukážka: poškodená potlač na tričku",
    status: "čaká na fotografie",
  },
  {
    id: "UKAZKA-REKLAMACIA-2",
    orderNumber: "UKAZKA-0002",
    reason: "Ukážka: nesprávna veľkosť oproti objednávke",
    status: "prijatá",
  },
];

export function summarizeComplaints(complaints: ShopComplaint[]): {
  total: number;
  open: number;
} {
  const open = complaints.filter(
    (complaint) =>
      complaint.status !== "vybavená" && complaint.status !== "zamietnutá s odôvodnením",
  ).length;
  return { total: complaints.length, open };
}
