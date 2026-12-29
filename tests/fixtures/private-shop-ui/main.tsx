import { buildSupplierShopPreview } from "../../../lib/shop-supplier-preview";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AdminShopDeferredWorkspace } from "../../../app/admin/eshop/eshop-client";
import { AdminShopCatalogWorkspace } from "../../../components/admin-shop-catalog-workspace";
import Link from "next/link";
import { AdminShopSharePreview } from "../../../components/admin-shop-share-preview";
import { ShopSharePreview } from "../../../components/shop-share-preview";
import { createRoot } from "react-dom/client";
import "../../../app/premium-foundation.css";
import { useState } from "react";
import { AdminShopShippingSettings } from "../../../components/admin-shop-shipping-settings";
import { AdminShopLaunchChecklist } from "../../../components/admin-shop-launch-checklist";
import { PublicShopAccount } from "../../../components/public-shop-account";
import { PublicShopCatalog, PublicShopHero } from "../../../components/public-shop-catalog";
import {
  AddToPublicCart,
  PublicCartView,
  PublicCartLink,
} from "../../../components/public-shop-cart";
import { PublicCheckoutView } from "../../../components/public-shop-checkout";
import { PublicShopFooter } from "../../../components/public-shop-footer";
import { toPublicShopProducts } from "../../../lib/shop-public-catalog";
import publicStyles from "../../../app/obchod/obchod.module.css";
import { AdminRealShopPreview } from "../../../components/admin-real-shop-preview";
import type { ShopPreviewProduct } from "../../../lib/shop-supplier-preview";
import type { ShopShippingSettings } from "../../../lib/private-shop-shipping";
const settings: ShopShippingSettings = {
  revision: 1,
  methods: [
    {
      id: "sk-courier",
      country: "SK",
      title: "Testovací kuriér SK",
      priceCents: 490,
      freeFromCents: 7000,
      enabled: true,
      position: 1,
    },
    {
      id: "sk-disabled",
      country: "SK",
      title: "Zakázaná doprava",
      priceCents: 100,
      freeFromCents: null,
      enabled: false,
      position: 2,
    },
    {
      id: "cz-delivery",
      country: "CZ",
      title: "Testovací kuriér CZ",
      priceCents: 690,
      freeFromCents: null,
      enabled: true,
      position: 1,
    },
  ],
};
const base: ShopPreviewProduct = {
  id: "test-shirt",
  title: "Testovacie tričko",
  description: "Vlastný popis produktu.",
  supplier: "Printify",
  category: "Tričká",
  priceCents: 2490,
  image: "/tests/fixtures/private-shop-ui/black.svg",
  live: true,
  variants: [
    { id: "1", label: "Black / M", available: true },
    { id: "2", label: "Black / L", available: true },
    { id: "3", label: "Forest Green / M", available: false },
    { id: "4", label: "Forest Green / L", available: true },
  ],
  gallery: [
    {
      url: "/tests/fixtures/private-shop-ui/black.svg",
      variantIds: ["1", "2"],
      label: "Predná strana",
    },
    { url: "/tests/fixtures/private-shop-ui/green.svg", variantIds: ["4"], label: "Predná strana" },
  ],
};
// Exercise the real private channel mapping with a USD cost and a numeric retail value.
const [supplierShirt] = buildSupplierShopPreview(
  {
    status: "connected",
    currency: "USD",
    shop: { id: 1, title: "Test", channel: "custom" },
    products: [
      {
        id: base.id,
        title: base.title,
        visible: false,
        locked: false,
        images: [],
        variants: base.variants.map((v) => ({
          id: Number(v.id),
          title: v.label,
          available: v.available,
          enabled: true,
          isDefault: v.id === "1",
          priceCents: 2490,
          costCents: 897,
        })),
      },
    ],
  },
  undefined,
  undefined,
  { euroDemo: true },
);
const mug: ShopPreviewProduct = {
  ...base,
  id: "test-mug",
  title: "Testovací hrnček",
  category: "Hrnčeky",
  priceCents: 1490,
  image: "/tests/fixtures/private-shop-ui/black.svg",
  variants: [{ id: "5", label: "11oz", available: true }],
  gallery: [{ url: "/tests/fixtures/private-shop-ui/black.svg", variantIds: [] }],
};
function ShippingEditorFixture() {
  const [shipping, setShipping] = useState<ShopShippingSettings>({ revision: 0, methods: [] });
  return <AdminShopShippingSettings settings={shipping} onChange={setShipping} />;
}
const publicProducts = toPublicShopProducts([
  { ...base, id: "a".repeat(24), breedNames: ["Labradorský retriever", "Nemecký ovčiak"] },
  ...(new URLSearchParams(location.search).has("many")
    ? Array.from({ length: 300 }, (_, i) => ({
        ...base,
        id: (i + 1).toString(16).padStart(24, "0"),
        title: "Vychádzka " + (i + 1),
        breedNames: ["Nemecký ovčiak"],
      }))
    : []),
  { ...mug, id: "b".repeat(24) },
]);
function PublicShopFixture() {
  const path = location.pathname;
  const product = publicProducts.find((item) => path === `/obchod/${item.slug}`);
  return (
    <main className={publicStyles.page}>
      <nav aria-label="Navigácia skúšobného obchodu">
        <Link href="/obchod">Obchod Psipedia.sk</Link> · <PublicCartLink /> ·{" "}
        <Link href="/obchod/konto">Moje konto</Link>
      </nav>
      {path === "/obchod/kosik" ? (
        <>
          <h1>Košík</h1>
          <PublicCartView products={publicProducts} />
        </>
      ) : path === "/obchod/pokladna" ? (
        <>
          <h1>Pokladňa</h1>
          <PublicCheckoutView products={publicProducts} shippingSettings={settings} />
        </>
      ) : path === "/obchod/konto" ? (
        <>
          <h1>Moje konto</h1>
          <PublicShopAccount products={publicProducts} />
        </>
      ) : path === "/obchod/kategoria/tricka" ? (
        <>
          <h1>Tričká</h1>
          <PublicShopCatalog
            products={publicProducts.filter((item) => item.category === "Tričká")}
          />
        </>
      ) : product ? (
        <>
          <h1>{product.title}</h1>
          <AddToPublicCart product={product} />
        </>
      ) : (
        <>
          <PublicShopHero featured={publicProducts[0]} />
          <nav aria-label="Kategórie obchodu">
            <ul className={publicStyles.categoryLinks}>
              <li>
                <Link href="/obchod/kategoria/tricka">Tričká</Link>
              </li>
            </ul>
          </nav>
          <PublicShopCatalog products={publicProducts} />
        </>
      )}
      <PublicShopFooter />
    </main>
  );
}
// Realistic size of the private catalog, used only to test responsive label
// layout and link contrast. These are local test fixtures, not supplier data.
const denseCategories = [
  "Tričká",
  "Hrnčeky",
  "Mikiny",
  "Tašky",
  "Vankúše",
  "Zápisníky",
  "Plagáty",
  "Fľaše",
  "Čiapky a šiltovky",
  "Kľúčenky",
  "Podšálky",
  "Detské oblečenie",
  "Kryty na mobil",
  "Podložky pod myš",
  "Obrazy na plátne",
].map((name, i) => ({ id: `dense-${i}`, name, description: "" }));
const denseProducts = denseCategories.flatMap((category, i) =>
  Array.from(
    { length: i < 3 ? 4 : 1 },
    (_, j): ShopPreviewProduct => ({
      ...base,
      id: `dense-${i}-${j}`,
      title: `Testovací produkt ${i + 1}.${j + 1}`,
      category: category.name,
    }),
  ),
);
const largeShop = new URLSearchParams(location.search).has("large-shop");
const largeProducts = Array.from(
  { length: 101 },
  (_, i): ShopPreviewProduct => ({
    ...base,
    id: (i + 1).toString(16).padStart(24, "0"),
    title: "Testovací veľký produkt " + (i + 1),
    photoPersonalization: i >= 99,
    breedNames: i === 100 ? ["Labradorský retriever"] : [],
    image: null,
    gallery: [],
  }),
);
const denseShop = new URLSearchParams(location.search).has("dense-shop");
createRoot(document.querySelector("#root")!).render(
  new URLSearchParams(location.search).has("deferred-workspace") ? (
    <QueryClientProvider client={new QueryClient()}><AdminShopDeferredWorkspace publicGateOpen={false}/></QueryClientProvider>
  ) : new URLSearchParams(location.search).has("breed-editor") ? (
    <QueryClientProvider client={new QueryClient()}>
      <AdminShopCatalogWorkspace products={[base, new URLSearchParams(location.search).has("photo") ? { ...mug, title: "Testovací hrnček s vlastnou fotkou" } : mug]} />
    </QueryClientProvider>
  ) : location.pathname === "/autorizacia/eshop" ? (
    <ShopSharePreview />
  ) : location.pathname.startsWith("/obchod") ? (
    <PublicShopFixture />
  ) : new URLSearchParams(location.search).has("share-refresh") ? (
    <AdminShopSharePreview />
  ) : new URLSearchParams(location.search).has("shipping-editor") ? (
    <ShippingEditorFixture />
  ) : (
    <AdminRealShopPreview
      routeBase={location.pathname.startsWith("/admin/eshop") ? "/admin/eshop" : undefined}
      persistTestRecords={new URLSearchParams(location.search).has("persistent")}
      adminNavigation={
        new URLSearchParams(location.search).has("overview") ? (
          <nav aria-label="Obsah správy e-shopu">
            <a href="#eshop-test-panel">Testovací panel</a>
          </nav>
        ) : undefined
      }
      adminTools={
        <>
          <AdminShopLaunchChecklist />
          {new URLSearchParams(location.search).has("overview") && (
            <details id="eshop-test-panel">
              <summary>Skúšobný panel</summary>
              <p>Obsah panelu</p>
            </details>
          )}
        </>
      }
      shippingSettings={new URLSearchParams(location.search).has("shipping") ? settings : undefined}
      products={
        new URLSearchParams(location.search).has("offers")
          ? [
              {
                ...base,
                title: "Labrador – môj parťák na každý deň",
                priceCurrency: "USD",
                description: "Potlač pri západe slnka. Kľúčové slová: labrador",
              },
              mug,
            ]
          : new URLSearchParams(location.search).has("motifs")
            ? [
                { ...base, motifSeries: "rano", breedNames: ["Labradorský retriever"] },
                {
                  ...base,
                  id: "other-shirt",
                  motifSeries: "rano",
                  breedNames: ["Zlatý retriever"],
                  variants: base.variants.map((v) => ({ ...v, id: "other-" + v.id })),
                  image: "/tests/fixtures/private-shop-ui/green.svg",
                  gallery: [
                    {
                      url: "/tests/fixtures/private-shop-ui/green.svg",
                      variantIds: ["other-1", "other-2", "other-4"],
                    },
                  ],
                },
              ]
            : largeShop
              ? largeProducts
              : denseShop
                ? denseProducts
                : [
                    {
                      ...base,
                      priceCurrency: supplierShirt.priceCurrency,
                      priceCents: supplierShirt.priceCents,
                      variants: supplierShirt.variants,
                    },
                    {
                      ...mug,
                      ...(new URLSearchParams(location.search).has("photo-printful") ? {id:"123",supplier:"Printful" as const,printfulTemplate:true as const} : {}),
                      photoPersonalization: new URLSearchParams(location.search).has("photo"),
                    },
                  ]
      }
      categoryList={
        largeShop
          ? [{ id: "tricka", name: "Tričká", description: "Výber tričiek" }]
          : denseShop
            ? denseCategories
            : [
                { id: "tricka", name: "Tričká", description: "Výber tričiek" },
                { id: "hrnceky", name: "Hrnčeky", description: "Výber hrnčekov" },
              ]
      }
    />
  ),
);
