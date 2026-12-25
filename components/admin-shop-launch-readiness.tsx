"use client";
import { useMemo, useSyncExternalStore } from "react";
import type { PrintifyCatalogue } from "@/lib/printify-catalog";
import type { PrintfulCatalogue } from "@/lib/printful-catalog";
import type { ShopShippingSettings } from "@/lib/private-shop-shipping";
import { computeShopMargin, summarizeShopMargins } from "@/lib/shop-margin";
import {
  assessPrintReadiness,
  parsePrintRegistry,
  printVariantKey,
  type PrintRegistryEntry,
  type PrintVariantRef,
} from "@/lib/shop-print-readiness";
import { DEMO_COUPONS } from "@/lib/shop-private-coupons";
import {
  emptyLaunchDraft,
  makeShopLegalDrafts,
  SHOP_LAUNCH_FIELDS,
} from "@/lib/shop-private-launch";
import { assessLaunchReadiness, type LaunchReadinessStatus } from "@/lib/shop-launch-readiness";
import styles from "./admin-shop-launch-readiness.module.css";

const PRINT_REGISTRY_KEY = "psipedia-shop-print-registry-v1";
const EMPTY_REGISTRY: Record<string, PrintRegistryEntry> = {};

let storedRegistryCache: Record<string, PrintRegistryEntry> | null = null;

function readStoredRegistry(): Record<string, PrintRegistryEntry> {
  if (storedRegistryCache) return storedRegistryCache;
  try {
    const raw = window.localStorage.getItem(PRINT_REGISTRY_KEY);
    storedRegistryCache = raw ? parsePrintRegistry(JSON.parse(raw)) : {};
  } catch {
    storedRegistryCache = {};
  }
  return storedRegistryCache;
}

const STATUS_LABEL: Record<LaunchReadinessStatus, string> = {
  ready: "Hotové",
  attention: "Pozor",
  blocked: "Blokuje",
  decision: "Rozhodnutie Martina",
};

/**
 * One read-only launch checklist joining catalogue, margins, print/SKU,
 * shipping, coupons, legal drafts and the public gate. It changes nothing:
 * no prices, no public switch, no supplier calls.
 */
export function AdminShopLaunchReadiness({
  catalogue,
  printful,
  shipping,
  publicGateOpen,
}: {
  catalogue: PrintifyCatalogue;
  printful: PrintfulCatalogue;
  shipping: ShopShippingSettings;
  publicGateOpen: boolean;
}) {
  const registry = useSyncExternalStore(
    () => () => {},
    readStoredRegistry,
    () => EMPTY_REGISTRY,
  );

  const summary = useMemo(() => {
    const printifyProducts = catalogue.status === "connected" ? catalogue.products : [];
    const enabledVariants = printifyProducts.flatMap((product) =>
      product.variants.filter((variant) => variant.enabled),
    );
    const margins = summarizeShopMargins(
      enabledVariants.map((variant) =>
        computeShopMargin({
          saleCents: variant.priceCents,
          productionCostCents: variant.costCents,
        }),
      ),
    );

    const printVariants: PrintVariantRef[] = [];
    for (const product of printifyProducts) {
      for (const variant of product.variants) {
        if (!variant.enabled) continue;
        printVariants.push({
          key: printVariantKey("printify", product.id, String(variant.id)),
          supplier: "printify",
          productTitle: product.title,
          variantTitle: variant.title,
        });
      }
    }
    let printfulProducts = 0;
    for (const feed of [printful.templates, printful.store]) {
      if (feed.status !== "connected") continue;
      printfulProducts += feed.products.length;
      for (const product of feed.products) {
        for (const variant of product.variants) {
          printVariants.push({
            key: printVariantKey("printful", product.id, variant.id),
            supplier: "printful",
            productTitle: product.title,
            variantTitle: variant.label,
          });
        }
      }
    }
    const print = assessPrintReadiness(printVariants, registry).summary;
    const legalDrafts = makeShopLegalDrafts(emptyLaunchDraft());

    return assessLaunchReadiness({
      printify: {
        status: catalogue.status,
        products: printifyProducts.length,
        enabledVariants: enabledVariants.length,
      },
      printful: {
        templatesStatus: printful.templates.status,
        storeStatus: printful.store.status,
        templatesHttpStatus:
          printful.templates.status === "connected" ? undefined : printful.templates.httpStatus,
        storeHttpStatus:
          printful.store.status === "connected" ? undefined : printful.store.httpStatus,
        products: printfulProducts,
      },
      margins,
      print: { total: print.total, ready: print.ready, readyPercent: print.readyPercent },
      shipping: {
        enabledSk: shipping.methods.filter((method) => method.enabled && method.country === "SK")
          .length,
        enabledCz: shipping.methods.filter((method) => method.enabled && method.country === "CZ")
          .length,
      },
      coupons: { demoCount: DEMO_COUPONS.length },
      legal: {
        drafts: legalDrafts.length,
        fieldsTotal: SHOP_LAUNCH_FIELDS.length,
        fieldsMissing: SHOP_LAUNCH_FIELDS.length,
      },
      publicGateOpen,
    });
  }, [catalogue, printful, shipping, publicGateOpen, registry]);

  return (
    <section className={styles.panel} aria-label="Pripravenosť spustenia e-shopu">
      <p className={styles.headline}>
        <strong>Pripravenosť spustenia: {summary.readyPercent} %</strong> ({summary.readyCount} z{" "}
        {summary.items.length} bodov hotových)
      </p>
      <p className={styles.notice}>
        Len prehľad z existujúcich údajov — nič nemení, nezapína verejný obchod ani ceny.
        {summary.blockers.length > 0 && (
          <> Spustenie dnes blokuje: {summary.blockers.join(", ")}.</>
        )}
      </p>
      <ul className={styles.list}>
        {summary.items.map((item) => (
          <li key={item.id} data-status={item.status}>
            <span className={styles.badge} data-status={item.status}>
              {STATUS_LABEL[item.status]}
            </span>
            <span>
              <strong>{item.title}</strong>
              <small>{item.detail}</small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
