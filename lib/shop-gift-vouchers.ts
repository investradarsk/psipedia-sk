/**
 * Darčekové poukazy a akcie — návrh pred spustením predaja.
 *
 * Evidencia je zatiaľ len návrh v admine: žiadne skutočné kódy sa
 * negenerujú, nepredávajú ani neposielajú zákazníkom. Ukážkové záznamy
 * sú jasne označené UKAZKA a nesmú sa použiť pri nákupe. Skutočné
 * poukazy vzniknú až po spustení predaja, platbách a právnej kontrole
 * (platnosť, vrátenie peňazí, účtovanie DPH).
 */
export type VoucherStatus = "návrh" | "aktívny" | "čiastočne uplatnený" | "uplatnený" | "zrušený";

export type GiftVoucher = {
  /** Ukážkový identifikátor záznamu, nie kód pre zákazníka. */
  id: string;
  valueCents: number;
  remainingCents: number;
  /** ISO deň YYYY-MM-DD. */
  validFrom: string;
  validUntil: string;
  status: VoucherStatus;
};

/** Len ukážka evidencie; skutočné poukazy zatiaľ neexistujú. */
export const SAMPLE_VOUCHERS: readonly GiftVoucher[] = [
  {
    id: "UKAZKA-POUKAZ-20",
    valueCents: 2000,
    remainingCents: 2000,
    validFrom: "2027-01-01",
    validUntil: "2027-12-31",
    status: "návrh",
  },
  {
    id: "UKAZKA-POUKAZ-50",
    valueCents: 5000,
    remainingCents: 1250,
    validFrom: "2027-01-01",
    validUntil: "2027-12-31",
    status: "čiastočne uplatnený",
  },
];

export const VOUCHER_RULES: readonly string[] = [
  "Poukaz je platobný prostriedok, nie zľava: uplatní sa do výšky zostávajúcej hodnoty a zvyšok zostáva na poukaze.",
  "Poukaz sa dá kombinovať s akciovým kupónom; kupón sa počíta z produktov, poukaz až z konečnej sumy vrátane dopravy.",
  "Platnosť a podmienky vrátenia peňazí za nevyčerpaný poukaz určí predajca v obchodných podmienkach pred spustením predaja.",
  "Kód poukazu sa zákazníkovi vygeneruje až po zaplatení; v admine sa zobrazuje len maskovaný, celý kód vidí len majiteľ poukazu.",
  "Zrušený alebo expirovaný poukaz sa nedá uplatniť; čiastočne uplatnený len do zostávajúcej hodnoty.",
];

export const PROMOTION_RULES: readonly string[] = [
  "Akcia platí len v uvedenom termíne a do vypredania alebo odvolania; podmienky musia byť pri produkte aj v pokladni.",
  "Zľava sa počíta z ceny produktov, nikdy z dopravy, a konečná suma nesmie klesnúť pod nulu.",
  "Akcie sa navzájom nekombinujú, ak to podmienky akcie výslovne nepovoľujú; darčekový poukaz sa kombinovať dá.",
  "Pôvodná cena pri akcii musí byť skutočná predchádzajúca cena, nie vymyslená; žiadne falošné odpočty ani tlak na zákazníka.",
  "Demo kupóny PSIPEDIA10 a VITAJ5 sú len testovacie a pred spustením predaja sa nahradia schválenými pravidlami.",
];

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidVoucherDraft(voucher: GiftVoucher): boolean {
  return (
    voucher.id.trim().length > 0 &&
    Number.isSafeInteger(voucher.valueCents) &&
    voucher.valueCents > 0 &&
    Number.isSafeInteger(voucher.remainingCents) &&
    voucher.remainingCents >= 0 &&
    voucher.remainingCents <= voucher.valueCents &&
    DAY_PATTERN.test(voucher.validFrom) &&
    DAY_PATTERN.test(voucher.validUntil) &&
    voucher.validFrom <= voucher.validUntil
  );
}

export type VoucherState =
  | "návrh"
  | "ešte neplatí"
  | "platný"
  | "expirovaný"
  | "vyčerpaný"
  | "zrušený";

/** Stav poukazu k danému dňu (YYYY-MM-DD), bez ohľadu na uložený status návrhu. */
export function voucherStateAt(voucher: GiftVoucher, day: string): VoucherState {
  if (!isValidVoucherDraft(voucher) || voucher.status === "návrh") return "návrh";
  if (voucher.status === "zrušený") return "zrušený";
  if (voucher.remainingCents === 0) return "vyčerpaný";
  if (day < voucher.validFrom) return "ešte neplatí";
  if (day > voucher.validUntil) return "expirovaný";
  return "platný";
}

export type VoucherUse =
  | { ok: true; appliedCents: number; remainingAfterCents: number; payableCents: number }
  | { ok: false; message: string };

/**
 * Uplatnenie poukazu na konečnú sumu (vrátane dopravy, po kupóne).
 * Nikdy nevytvorí zápornú platbu; zvyšok hodnoty zostáva na poukaze.
 */
export function evaluateVoucherUse(
  voucher: GiftVoucher,
  totalCents: number,
  day: string,
): VoucherUse {
  const state = voucherStateAt(voucher, day);
  if (state !== "platný") {
    const messages: Record<Exclude<VoucherState, "platný">, string> = {
      návrh: "Tento poukaz zatiaľ nie je aktívny.",
      "ešte neplatí": "Platnosť poukazu ešte nezačala.",
      expirovaný: "Platnosť poukazu už skončila.",
      vyčerpaný: "Hodnota poukazu je už vyčerpaná.",
      zrušený: "Poukaz bol zrušený.",
    };
    return { ok: false, message: messages[state] };
  }
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0)
    return { ok: false, message: "Poukaz možno uplatniť až na kladnú konečnú sumu." };
  const appliedCents = Math.min(voucher.remainingCents, totalCents);
  return {
    ok: true,
    appliedCents,
    remainingAfterCents: voucher.remainingCents - appliedCents,
    payableCents: totalCents - appliedCents,
  };
}

export function summarizeVouchers(vouchers: readonly GiftVoucher[], day: string) {
  const counts: Record<VoucherState, number> = {
    návrh: 0,
    "ešte neplatí": 0,
    platný: 0,
    expirovaný: 0,
    vyčerpaný: 0,
    zrušený: 0,
  };
  let outstandingCents = 0;
  for (const voucher of vouchers) {
    const state = voucherStateAt(voucher, day);
    counts[state] += 1;
    if (state === "platný" || state === "ešte neplatí") outstandingCents += voucher.remainingCents;
  }
  return { counts, outstandingCents };
}

export function formatVoucherEur(cents: number): string {
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}
