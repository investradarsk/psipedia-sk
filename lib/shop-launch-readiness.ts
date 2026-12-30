/**
 * Private launch-readiness overview for the admin shop.
 *
 * Pure aggregation of data the admin already has (supplier catalogues,
 * margins, print-file/SKU registry, shipping rates, demo coupons, legal
 * drafts and the public-shop gate). Read-only: it never changes prices,
 * enables the public shop or contacts suppliers. Seller/trade-licence and
 * Stripe are owner decisions, reported as such instead of as errors.
 */
export type LaunchReadinessStatus = "ready" | "attention" | "blocked" | "decision";

export type LaunchReadinessItem = {
  id: string;
  title: string;
  status: LaunchReadinessStatus;
  detail: string;
};

export type LaunchReadinessInput = {
  printify: { status: string; products: number; enabledVariants: number };
  printful: {
    templatesStatus: string;
    storeStatus: string;
    products: number;
    templatesHttpStatus?: number;
    storeHttpStatus?: number;
  };
  margins: { total: number; negative: number; low: number; unknown: number };
  print: { total: number; ready: number; readyPercent: number | null };
  shipping: { enabledSk: number; enabledCz: number };
  coupons: { demoCount: number };
  legal: { drafts: number; fieldsTotal: number; fieldsMissing: number };
  publicGateOpen: boolean;
};

export type LaunchReadinessSummary = {
  items: LaunchReadinessItem[];
  /** Whole percent of checklist items in "ready" state. */
  readyPercent: number;
  readyCount: number;
  /** Titles that stop a launch today (blocked + owner decisions). */
  blockers: string[];
};

/** Slovak label for a raw supplier feed status shown in the admin. */
function supplierStatusLabel(status: string): string {
  switch (status) {
    case "connected":
      return "pripojené";
    case "unconfigured":
      return "nenastavené";
    case "unauthorized":
      return "bez oprávnenia";
    case "unavailable":
      return "nedostupné";
    case "incomplete":
      return "neúplné";
    default:
      return status;
  }
}

function catalogueItem(input: LaunchReadinessInput): LaunchReadinessItem {
  const { printify } = input;
  if (printify.status !== "connected") {
    return {
      id: "catalog-printify",
      title: "Katalóg Printify",
      status: "blocked",
      detail:
        "Prepojenie nie je aktívne (stav: " + supplierStatusLabel(printify.status) + ").",
    };
  }
  if (printify.products === 0 || printify.enabledVariants === 0) {
    return {
      id: "catalog-printify",
      title: "Katalóg Printify",
      status: "attention",
      detail: "Prepojené, ale bez povolených produktov/variantov.",
    };
  }
  return {
    id: "catalog-printify",
    title: "Katalóg Printify",
    status: "ready",
    detail:
      printify.products + " produktov, " + printify.enabledVariants + " povolených variantov.",
  };
}

function printfulItem(input: LaunchReadinessInput): LaunchReadinessItem {
  const { printful } = input;
  const connected =
    printful.templatesStatus === "connected" || printful.storeStatus === "connected";
  if (!connected) {
    return {
      id: "catalog-printful",
      title: "Katalóg Printful",
      status: "blocked",
      detail:
        "Prepojenie nie je aktívne (šablóny: " +
        supplierStatusLabel(printful.templatesStatus) +
        (printful.templatesHttpStatus ? " HTTP " + printful.templatesHttpStatus : "") +
        ", kanál: " +
        supplierStatusLabel(printful.storeStatus) +
        (printful.storeHttpStatus ? " HTTP " + printful.storeHttpStatus : "") +
        ").",
    };
  }
  if (printful.products === 0) {
    return {
      id: "catalog-printful",
      title: "Katalóg Printful",
      status: "attention",
      detail: "Prepojené, ale zatiaľ bez produktov.",
    };
  }
  return {
    id: "catalog-printful",
    title: "Katalóg Printful",
    status: "ready",
    detail: printful.products + " produktov z Printful.",
  };
}

function marginsItem(input: LaunchReadinessInput): LaunchReadinessItem {
  const { margins } = input;
  if (margins.total === 0) {
    return {
      id: "margins",
      title: "Marže a cenotvorba",
      status: "blocked",
      detail: "Žiadne varianty na výpočet marže.",
    };
  }
  if (margins.negative > 0) {
    return {
      id: "margins",
      title: "Marže a cenotvorba",
      status: "blocked",
      detail: margins.negative + " variantov má zápornú maržu.",
    };
  }
  if (margins.unknown > 0 || margins.low > 0) {
    return {
      id: "margins",
      title: "Marže a cenotvorba",
      status: "attention",
      detail:
        margins.unknown +
        " neznámych a " +
        margins.low +
        " nízkych marží z " +
        margins.total +
        " variantov.",
    };
  }
  return {
    id: "margins",
    title: "Marže a cenotvorba",
    status: "ready",
    detail: "Všetkých " + margins.total + " variantov má zdravú maržu.",
  };
}

function printItem(input: LaunchReadinessInput): LaunchReadinessItem {
  const { print } = input;
  if (print.total === 0) {
    return {
      id: "print-sku",
      title: "Tlačové podklady a SKU",
      status: "blocked",
      detail: "Žiadne varianty v evidencii tlačových podkladov.",
    };
  }
  if (print.ready === print.total) {
    return {
      id: "print-sku",
      title: "Tlačové podklady a SKU",
      status: "ready",
      detail: "Všetkých " + print.total + " variantov má overený súbor a SKU.",
    };
  }
  return {
    id: "print-sku",
    title: "Tlačové podklady a SKU",
    status: print.ready === 0 ? "blocked" : "attention",
    detail:
      print.ready +
      " z " +
      print.total +
      " variantov pripravených (" +
      (print.readyPercent ?? 0) +
      " %).",
  };
}

function shippingItem(input: LaunchReadinessInput): LaunchReadinessItem {
  const { shipping } = input;
  if (shipping.enabledSk > 0 && shipping.enabledCz > 0) {
    return {
      id: "shipping",
      title: "Doprava SK/CZ",
      status: "ready",
      detail: shipping.enabledSk + " spôsobov pre Slovensko, " + shipping.enabledCz + " pre Česko.",
    };
  }
  if (shipping.enabledSk > 0 || shipping.enabledCz > 0) {
    return {
      id: "shipping",
      title: "Doprava SK/CZ",
      status: "attention",
      detail:
        "Chýba povolená doprava pre " + (shipping.enabledSk > 0 ? "Česko" : "Slovensko") + ".",
    };
  }
  return {
    id: "shipping",
    title: "Doprava SK/CZ",
    status: "blocked",
    detail: "Žiadne povolené sadzby dopravy v admine.",
  };
}

function couponsItem(input: LaunchReadinessInput): LaunchReadinessItem {
  if (input.coupons.demoCount === 0) {
    return {
      id: "coupons",
      title: "Kupóny a akcie",
      status: "attention",
      detail: "Žiadne kupóny; pred spustením rozhodnúť, či budú.",
    };
  }
  return {
    id: "coupons",
    title: "Kupóny a akcie",
    status: "attention",
    detail:
      input.coupons.demoCount +
      " demo kupónov funguje v testovacom košíku; pred predajom treba schválené pravidlá.",
  };
}

function legalItem(input: LaunchReadinessInput): LaunchReadinessItem {
  const { legal } = input;
  if (legal.drafts === 0) {
    return {
      id: "legal",
      title: "Právne dokumenty",
      status: "blocked",
      detail: "Žiadne návrhy obchodných a právnych dokumentov.",
    };
  }
  if (legal.fieldsMissing > 0) {
    return {
      id: "legal",
      title: "Právne dokumenty",
      status: "attention",
      detail:
        legal.drafts +
        " návrhov dokumentov; chýba " +
        legal.fieldsMissing +
        " z " +
        legal.fieldsTotal +
        " údajov predajcu a právna kontrola.",
    };
  }
  return {
    id: "legal",
    title: "Právne dokumenty",
    status: "ready",
    detail: legal.drafts + " dokumentov s vyplnenými údajmi.",
  };
}

export function assessLaunchReadiness(input: LaunchReadinessInput): LaunchReadinessSummary {
  const items: LaunchReadinessItem[] = [
    catalogueItem(input),
    printfulItem(input),
    marginsItem(input),
    printItem(input),
    shippingItem(input),
    couponsItem(input),
    legalItem(input),
    {
      id: "public-gate",
      title: "Verejný obchod (gate)",
      status: input.publicGateOpen ? "ready" : "attention",
      detail: input.publicGateOpen
        ? "Gate PSIPEDIA_PUBLIC_SHOP je zapnutý."
        : "Gate je vypnutý; verejné stránky vracajú 404. Zapnúť až pri spustení predaja.",
    },
    {
      id: "seller",
      title: "Predajca a živnosť",
      status: "decision",
      detail: "Rozhodnutie Martina po dokončení e-shopu; zatiaľ sa nepredáva.",
    },
    {
      id: "stripe",
      title: "Platby (Stripe)",
      status: "decision",
      detail: "Rozhodnutie Martina po dokončení e-shopu; platby zatiaľ nie sú aktívne.",
    },
  ];
  const readyCount = items.filter((item) => item.status === "ready").length;
  return {
    items,
    readyCount,
    readyPercent: Math.round((readyCount / items.length) * 100),
    blockers: items
      .filter((item) => item.status === "blocked" || item.status === "decision")
      .map((item) => item.title),
  };
}
