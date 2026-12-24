import Link from "next/link";
import { createRoot } from "react-dom/client";
import baseThemeCss from "../../../app/globals.css?raw";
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
// The isolated fixture must resolve the same base palette and fonts as the live
// site. Only the canonical root declaration is copied; production data and
// global page layout are not loaded into this isolated storefront test.
const baseTokens = baseThemeCss.match(/:root\s*\{[^}]*\}/)?.[0];
if (!baseTokens) throw new Error("Missing canonical Psipedia theme tokens");
const themeStyle = document.createElement("style");
themeStyle.textContent = baseTokens;
document.head.prepend(themeStyle);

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
  { ...base, id: "a".repeat(24) },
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
createRoot(document.querySelector("#root")!).render(
  location.pathname.startsWith("/obchod") ? (
    <PublicShopFixture />
  ) : new URLSearchParams(location.search).has("shipping-editor") ? (
    <ShippingEditorFixture />
  ) : (
    <AdminRealShopPreview
      routeBase={location.pathname.startsWith("/admin/eshop") ? "/admin/eshop" : undefined}
      persistTestRecords={new URLSearchParams(location.search).has("persistent")}
      adminTools={<AdminShopLaunchChecklist />}
      shippingSettings={new URLSearchParams(location.search).has("shipping") ? settings : undefined}
      products={[
        base,
        { ...mug, photoPersonalization: new URLSearchParams(location.search).has("photo") },
      ]}
      categoryList={[
        { id: "tricka", name: "Tričká", description: "Výber tričiek" },
        { id: "hrnceky", name: "Hrnčeky", description: "Výber hrnčekov" },
      ]}
    />
  ),
);
