"use client";
import { DemoTerms } from "./admin-shop-checkout-form";
import { customerOffer, photoLabel, variantEuro } from "@/lib/shop-customer-offer";
import { catalogBreeds } from "@/lib/shop-breeds";
import { motifGroups, seriesCards, motifTitle } from "@/lib/shop-motif-series";
import { MotifSelector, ShopBreedFilter } from "./shop-breed-filter";
import { ShopGiftHero } from "./shop-gift-hero";
import { ShopPreviewLoadMore, useShopPreviewPagination } from "./shop-preview-pagination";
import { customerVariant, catalogMatcher } from "@/lib/shop-customer-labels";
import {
  useEffect,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type MouseEvent,
  type AriaAttributes,
} from "react";
import Link from "next/link";
import {
  parsePrivateShopPath,
  privateShopHref,
  type PrivateShopRoute,
} from "@/lib/shop-private-routes";
import { ArrowIcon, HeartIcon, PawMark } from "./icons";
import { House, ShoppingBag, ShoppingCart, UserRound, Menu, X } from "lucide-react";
import quickNav from "./mobile-quick-navigation.module.css";
import type { ShopPreviewProduct } from "@/lib/shop-supplier-preview";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import {
  initialShopVariant,
  shopVariantKey,
  getShopVariant,
  shopColorSize,
  variantForColor,
  variantForSize,
  galleryPhotos,
  initialPhotoForVariant,
  isVariantPhoto,
} from "@/lib/shop-detail-selection";
import {
  createCartLine,
  cartCount,
  SHOP_CART_MAX_LINES,
  SHOP_CART_MAX_QUANTITY,
  type ShopCartLine,
} from "@/lib/shop-private-cart";
import type { ShopShippingSettings } from "@/lib/private-shop-shipping";
import {
  AdminShopProofEditor,
  ShopPersonalizationProof,
  type ProofTemplates,
} from "./admin-shop-personalization-proof";
import {
  localPhotoDraftFits,
  photoDraftMatchesLine,
  type PreparePhotoDraft,
} from "@/lib/shop-private-photo";
import { ShopCustomerPhotoProof } from "./admin-shop-customer-photo-proof";
import { ORIGINAL_PROOF_PREVIEWS } from "@/lib/shop-private-proof-originals";
import { ShopProductZoom } from "./shop-product-zoom";
import { proofNames, proofKey } from "@/lib/shop-private-personalization";
import { AdminShopDemoAccount } from "./admin-shop-demo-account";
import {
  createDemoCustomer,
  demoCustomerCheckout,
  type DemoCustomerInput,
} from "@/lib/shop-private-customers";
import { AdminShopDemoOrders } from "./admin-shop-demo-orders";
import { MAX_DEMO_ORDERS, type DemoOrder } from "@/lib/shop-private-orders";
import { AdminShopCart } from "./admin-shop-cart";
import { useShopTestRecords } from "./use-shop-test-records";
import styles from "./admin-shop-storefront-preview.module.css";
import real from "./admin-real-shop-preview.module.css";
import { PrivateShopMockups, usePrivateShopMockups } from "./use-private-shop-mockups";
import { applyLazyPrintifyMockups, isPrivatePrintifyId } from "@/lib/shop-lazy-mockups";

function RouteAction({
  href,
  onClick,
  children,
  className,
  ...aria
}: AriaAttributes & {
  href?: string;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  if (!href)
    return (
      <button type="button" className={className} {...aria} onClick={onClick}>
        {children}
      </button>
    );
  return (
    <a
      href={href}
      className={className}
      {...aria}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        onClick();
      }}
    >
      {children}
    </a>
  );
}

function Photo({ p, url, alt }: { p: ShopPreviewProduct; url?: string | null; alt?: string }) {
  const lazy = useContext(PrivateShopMockups);
  const remote = lazy?.entries[p.id];
  const effective = applyLazyPrintifyMockups(p, remote);
  // Only cards may substitute another genuine supplier view. A selected
  // variant photograph must not silently turn into another variant.
  const candidates =
    url !== undefined && url !== null
      ? [url]
      : [
          ...new Set(
            [effective.image, ...galleryPhotos(effective).map((photo) => photo.url)].filter(
              (value): value is string => !!value,
            ),
          ),
        ];
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const active = candidates.find((candidate) => !failedUrls.includes(candidate));
  const placeholder = useRef<HTMLDivElement>(null);
  const request = lazy?.request;
  const needsPhoto =
    !active &&
    (url === undefined || url === null) &&
    lazy?.enabled &&
    p.supplier === "Printify" &&
    isPrivatePrintifyId(p.id) &&
    !remote;
  useEffect(() => {
    if (!needsPhoto || !request || !placeholder.current) return;
    const element = placeholder.current;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          request(p.id);
          observer.disconnect();
        }
      },
      { rootMargin: "160px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [needsPhoto, p.id, request]);
  const waiting = needsPhoto || remote?.status === "loading";
  return active ? (
    // eslint-disable-next-line @next/next/no-img-element -- Verified real supplier mockup, not a local illustration
    <img
      className={real.photo}
      src={active}
      alt={alt ?? p.title + " – produktový náhľad od " + p.supplier}
      onError={() => setFailedUrls((previous) => [...previous, active])}
      referrerPolicy="no-referrer"
      loading="lazy"
    />
  ) : (
    <div
      ref={placeholder}
      className={real.noPhoto}
      role="img"
      aria-label={
        waiting ? "Načítava sa náhľad od dodávateľa" : "Náhľad od dodávateľa zatiaľ nie je dostupný"
      }
      aria-busy={waiting ? true : undefined}
    >
      {waiting
        ? "Načítava sa fotografia…"
        : remote?.status === "unavailable"
          ? "Náhľad je dočasne nedostupný"
          : "Fotografia zatiaľ nie je dostupná"}
    </div>
  );
}
export function AdminRealShopPreview({
  products: sourceProducts,
  categoryList = [],
  shippingSettings,
  adminTools,
  adminNavigation,
  supplierWarning,
  persistTestRecords = false,
  routeBase,
}: {
  products: ShopPreviewProduct[];
  categoryList?: { id?: string; name: string; description: string }[];
  routeBase?: string;
  shippingSettings?: ShopShippingSettings;
  adminTools?: ReactNode;
  adminNavigation?: ReactNode;
  supplierWarning?: string;
  persistTestRecords?: boolean;
}) {
  const products = useMemo(() => sourceProducts.map(customerOffer), [sourceProducts]);
  const lazyMockups = usePrivateShopMockups(routeBase === "/admin/eshop");
  const [route, setRoute] = useState<PrivateShopRoute>({ kind: "home" });
  const [workspace, setWorkspace] = useState<"shop" | "management">("shop");
  const [category, setCategory] = useState("Všetky");
  const [menuOpen, setMenuOpen] = useState(false);
  const [categoryCardsExpanded, setCategoryCardsExpanded] = useState(false);
  const [selected, setSelected] = useState<ShopPreviewProduct | null>(null);
  const [variant, setVariant] = useState("");
  const zoomDialog = useRef<HTMLDialogElement>(null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [breed, setBreed] = useState("");
  const [photoOnly, setPhotoOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("recommended");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favoritesReady, setFavoritesReady] = useState(false);
  useEffect(() => {
    // Defer browser-only state until after hydration; never persist names or other personal data.
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const saved: unknown = JSON.parse(
          sessionStorage.getItem("psipedia-shop-preview-favorites") || "[]",
        );
        if (Array.isArray(saved))
          setFavorites(
            [
              ...new Set(
                saved.filter((key): key is string => typeof key === "string" && key.length <= 100),
              ),
            ].slice(0, 100),
          );
      } catch {
        /* Shopping still works if browser storage is unavailable. */
      }
      setFavoritesReady(true);
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!favoritesReady) return;
    try {
      sessionStorage.setItem("psipedia-shop-preview-favorites", JSON.stringify(favorites));
    } catch {
      /* Browser storage is optional. */
    }
  }, [favorites, favoritesReady]);
  function toggleFavorite(p: ShopPreviewProduct) {
    const key = proofKey(p.supplier, p.id);
    setFavorites((old) =>
      old.includes(key) ? old.filter((saved) => saved !== key) : [...old, key].slice(-100),
    );
  }
  const series = useMemo(() => motifGroups(products), [products]);
  const matches = catalogMatcher(query, breed);
  const [owner, setOwner] = useState("");
  const [proof, setProof] = useState<string | null>(null);
  const preparePhoto = useRef<PreparePhotoDraft | null>(null);
  const addingPhoto = useRef(false);
  const [addingDraft, setAddingDraft] = useState(false);
  const [draftError, setDraftError] = useState("");

  const [dog, setDog] = useState("");
  const [cart, setCart] = useState<ShopCartLine[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const testRecords = useShopTestRecords(persistTestRecords);
  const { orders: demoOrders, customers } = testRecords.records;
  const [proofTemplates, setProofTemplates] = useState<ProofTemplates>(() => ({
    ...ORIGINAL_PROOF_PREVIEWS,
  }));
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const activeCustomer = customers.find((customer) => customer.id === activeCustomerId) ?? null;
  const [completedCart, setCompletedCart] = useState(false);
  useEffect(() => {
    if (!routeBase || !completedCart) return;
    function leaveConfirmation() {
      setCart([]);
      setCompletedCart(false);
    }
    window.addEventListener("popstate", leaveConfirmation);
    return () => window.removeEventListener("popstate", leaveConfirmation);
  }, [routeBase, completedCart]);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (!routeBase && (cartOpen || accountOpen) && d && !d.open) d.showModal();
    else if (!cartOpen && !accountOpen && d?.open) d.close();
  }, [cartOpen, accountOpen, routeBase]);
  const categories = [
    "Všetky",
    ...new Set([...categoryList.map((c) => c.name), ...products.map((p) => p.category)]),
  ];
  const activeCategory = categories.includes(category) ? category : "Všetky";
  const favoriteCount = products.filter((p) =>
    favorites.includes(proofKey(p.supplier, p.id)),
  ).length;
  const categoryCards = categories
    .slice(1)
    .map((name) => {
      const members = products.filter((p) => p.category === name);
      return {
        name,
        count: seriesCards(members, series).length,
        photo: members.find((p) => p.image) ?? members[0],
      };
    })
    .filter((entry) => entry.count > 0);
  const filtered = products.filter(
    (p) =>
      (activeCategory === "Všetky" || p.category === activeCategory) &&
      (!favoritesOnly || favorites.includes(proofKey(p.supplier, p.id))) &&
      (!photoOnly || p.photoPersonalization === true) &&
      matches(p),
  );
  const visible = favoritesOnly ? filtered : seriesCards(filtered, series);
  if (sort === "price-asc")
    visible.sort((a, b) => (a.priceCents ?? Infinity) - (b.priceCents ?? Infinity));
  if (sort === "price-desc") visible.sort((a, b) => (b.priceCents ?? -1) - (a.priceCents ?? -1));
  if (sort === "title") visible.sort((a, b) => a.title.localeCompare(b.title, "sk"));
  const page = useShopPreviewPagination(
    visible,
    JSON.stringify([activeCategory, breed, query, sort, favoritesOnly, photoOnly]),
  );
  const categoryDescription = categoryList.find((c) => c.name === activeCategory)?.description;
  const switching = useRef<ShopPreviewProduct | null>(null);
  const previousRouteProduct = useRef("");
  const selectedVariant = selected ? getShopVariant(selected, variant) : undefined;
  const colorSize = selected ? shopColorSize(selected, variant) : null;
  const selectedWithPhotos = selected
    ? applyLazyPrintifyMockups(selected, lazyMockups.entries[selected.id])
    : null;
  const gallery = selectedWithPhotos ? galleryPhotos(selectedWithPhotos) : [];
  const selectedInitialPhoto = selectedWithPhotos
    ? initialPhotoForVariant(selectedWithPhotos, variant)
    : "";
  const activePhoto =
    gallery.find((p) => p.url === photoUrl) ??
    gallery.find((p) => p.url === selectedInitialPhoto) ??
    gallery[0];
  const photoMatches =
    selectedWithPhotos && isVariantPhoto(selectedWithPhotos, variant, activePhoto);
  const selectedPrice = selected && selectedVariant ? variantEuro(selected, selectedVariant) : null;
  const canAdd = !!(
    selected &&
    selectedPrice &&
    (!selected.photoPersonalization || !!proof) &&
    selectedVariant &&
    selectedVariant.available !== false &&
    dog.trim() &&
    cart.length < SHOP_CART_MAX_LINES &&
    Number.isInteger(quantity) &&
    quantity >= 1 &&
    quantity <= SHOP_CART_MAX_QUANTITY
  );
  const categoryId = (name: string) =>
    categoryList.find((c) => c.name === name)?.id || (name === "Nezaradené" ? "nezaradene" : "");
  function categoryRoute(name: string): PrivateShopRoute {
    if (name === "Všetky") return { kind: "catalog" };
    const id = categoryId(name);
    return id ? { kind: "category", id } : { kind: "catalog" };
  }
  function hrefFor(next: PrivateShopRoute, selectedBreed = breed) {
    if (!routeBase) return undefined;
    const path = privateShopHref(routeBase, next);
    const keepBreed = ["category", "catalog", "favorites", "product"].includes(next.kind);
    return keepBreed && selectedBreed
      ? path + "?" + new URLSearchParams({ plemeno: selectedBreed })
      : path;
  }
  function changeBreed(name: string) {
    setBreed(name);
    if (!routeBase) return;
    const url = new URL(window.location.href);
    if (name) url.searchParams.set("plemeno", name);
    else url.searchParams.delete("plemeno");
    window.history.replaceState(window.history.state, "", url);
  }
  const productHref = (p: ShopPreviewProduct) =>
    hrefFor({ kind: "product", supplier: p.supplier, id: p.id });
  function navigate(next: PrivateShopRoute, selectedBreed = breed) {
    setMenuOpen(false);
    if (!routeBase) return;
    const href = hrefFor(next, selectedBreed);
    if (!href) return;
    if (!href.includes("?plemeno=")) setBreed("");
    if (window.location.pathname + window.location.search !== href || window.location.hash)
      window.history.pushState(null, "", href);
    if (completedCart) {
      setCart([]);
      setCompletedCart(false);
    }
    setRoute(next);
    window.scrollTo({ top: 0 });
  }
  function close() {
    if (testRecords.busy) return;
    if (completedCart) {
      setCart([]);
      setCompletedCart(false);
    }
    setSelected(null);
    setCartOpen(false);
    setAccountOpen(false);
    if (routeBase) navigate({ kind: "catalog" });
  }
  async function cancelDemo(id: string) {
    const order = demoOrders.find((item) => item.id === id);
    if (!order || order.state !== "new" || testRecords.busy) return false;
    return !!(await testRecords.mutate({ type: "status", id, state: "cancelled" }));
  }
  async function recordDemo(order: DemoOrder) {
    if (demoOrders.length >= MAX_DEMO_ORDERS || completedCart) return false;
    if (
      !(await testRecords.mutate({
        type: "order",
        order: { ...order, customerId: activeCustomer?.id ?? null },
      }))
    )
      return false;
    setCompletedCart(true);
    return true;
  }
  async function createCustomer(input: DemoCustomerInput) {
    const customer = createDemoCustomer(customers, input, crypto.randomUUID());
    if (!customer || !(await testRecords.mutate({ type: "customer", customer }))) return false;
    setActiveCustomerId(customer.id);
    return true;
  }
  function openAccount() {
    if (routeBase) navigate({ kind: "account" });
    else clearProductLocation();
    setSelected(null);
    setCartOpen(false);
    setAccountOpen(true);
  }
  function clearProductLocation() {
    if (window.location.hash.startsWith("#produkt="))
      window.history.replaceState(window.history.state, "", "#produkty");
  }
  function showCatalog(target = "produkty", nextCategory?: string) {
    setMenuOpen(false);
    if (routeBase) {
      if (nextCategory) {
        setQuery("");
        setSort("recommended");
      }
      navigate(
        target === "obsah"
          ? { kind: "home" }
          : target === "ako" || target === "faq"
            ? { kind: "help" }
            : categoryRoute(nextCategory ?? "Všetky"),
      );
      return;
    }
    setSelected(null);
    if (nextCategory) {
      resetFilters();
      setCategory(nextCategory);
    }
    const hash = "#" + target;
    if (window.location.hash !== hash) window.history.pushState(window.history.state, "", hash);
    requestAnimationFrame(() =>
      document.getElementById(target)?.scrollIntoView({ block: "start" }),
    );
  }
  const returnRoute = useRef<PrivateShopRoute>({ kind: "catalog" });
  const returnScroll = useRef(0);
  function open(p: ShopPreviewProduct) {
    if (!selected) returnScroll.current = window.scrollY;
    if (routeBase && route.kind !== "product") {
      returnRoute.current =
        route.kind === "category" || route.kind === "favorites" ? route : { kind: "catalog" };
    }
    const hash = "#produkt=" + encodeURIComponent(proofKey(p.supplier, p.id));
    if (routeBase) navigate({ kind: "product", supplier: p.supplier, id: p.id });
    else if (window.location.hash !== hash)
      window.history.pushState(window.history.state, "", hash);
    setSelected(p);
    setCartOpen(false);
    setAccountOpen(false);
    setOwner("");
    setDog("");
    setProof(null);
    setQuantity(1);
    const first = initialShopVariant(p);
    setVariant(first);
    setPhotoUrl(initialPhotoForVariant(p, first));
    requestAnimationFrame(() => document.getElementById("shop-product-title")?.focus());
  }
  useEffect(() => {
    if (routeBase) return;
    // Restore directly opened preview product and browser history without exposing a public route.
    function restoreProduct() {
      const hash = window.location.hash;
      if (!hash.startsWith("#produkt=")) {
        setSelected(null);
        return;
      }
      const p = products.find(
        (entry) => hash === "#produkt=" + encodeURIComponent(proofKey(entry.supplier, entry.id)),
      );
      if (!p) {
        setSelected(null);
        return;
      }
      if (selected?.supplier === p.supplier && selected.id === p.id) return;
      const first = initialShopVariant(p);
      setSelected(p);
      setVariant(first);
      setPhotoUrl(initialPhotoForVariant(p, first));
      setOwner("");
      setDog("");
      setProof(null);
      setQuantity(1);
      setCartOpen(false);
      setAccountOpen(false);
    }
    let active = true;
    queueMicrotask(() => {
      if (active) restoreProduct();
    });
    window.addEventListener("hashchange", restoreProduct);
    window.addEventListener("popstate", restoreProduct);
    return () => {
      active = false;
      window.removeEventListener("hashchange", restoreProduct);
      window.removeEventListener("popstate", restoreProduct);
    };
  }, [products, selected, routeBase]);
  useEffect(() => {
    if (!routeBase) return;
    function restorePath() {
      const current = parsePrivateShopPath(window.location.pathname, routeBase!);
      const requested = new URLSearchParams(window.location.search).get("plemeno");
      setBreed(requested && catalogBreeds(products).includes(requested) ? requested : "");
      // Old shared links retain their meaning.
      if (current.kind === "home" && window.location.hash.startsWith("#produkt=")) {
        const match = products.find(
          (p) =>
            window.location.hash === "#produkt=" + encodeURIComponent(proofKey(p.supplier, p.id)),
        );
        if (match) {
          const next = { kind: "product", supplier: match.supplier, id: match.id } as const;
          window.history.replaceState(null, "", privateShopHref(routeBase!, next));
          setRoute(next);
          return;
        }
      }
      setRoute(current);
    }
    queueMicrotask(restorePath);
    window.addEventListener("popstate", restorePath);
    return () => window.removeEventListener("popstate", restorePath);
  }, [routeBase, products]);
  const routeProduct =
    route.kind === "product"
      ? products.find((p) => p.supplier === route.supplier && p.id === route.id)
      : undefined;
  const routeCategory =
    route.kind === "category"
      ? (categoryList.find((c) => c.id === route.id)?.name ??
        (route.id === "nezaradene" ? "Nezaradené" : undefined))
      : undefined;
  const routeKind = route.kind;
  useEffect(() => {
    if (!routeBase) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setWorkspace(routeKind === "management" ? "management" : "shop");
      setCartOpen(routeKind === "cart" || routeKind === "checkout");
      setAccountOpen(routeKind === "account");
      setCategory(routeCategory ?? "Všetky");
      setFavoritesOnly(routeKind === "favorites");
      setSelected(routeProduct ?? null);
      const nextKey = routeProduct ? proofKey(routeProduct.supplier, routeProduct.id) : "";
      const sameProduct = !!nextKey && previousRouteProduct.current === nextKey;
      previousRouteProduct.current = nextKey;
      const keepChoice = routeProduct && switching.current === routeProduct;
      switching.current = null;
      // Catalog/settings/shipping can refresh while a customer edits a photo.
      // Keep local personalization on the same product, not on a different one.
      if (routeProduct && (keepChoice || sameProduct)) {
        if (sameProduct) {
          setVariant((old) =>
            routeProduct.variants.some((v) => shopVariantKey(v) === old && v.available !== false)
              ? old
              : initialShopVariant(routeProduct),
          );
          if (!routeProduct.photoPersonalization) setProof(null);
        }
        return;
      }
      if (routeProduct) {
        const first = initialShopVariant(routeProduct);
        setVariant(first);
        setPhotoUrl(initialPhotoForVariant(routeProduct, first));
      }
      setOwner("");
      setDog("");
      setProof(null);
      setQuantity(1);
      if (!["home", "catalog", "category", "product", "favorites"].includes(routeKind)) {
        setQuery("");
        setSort("recommended");
      }
    });
    return () => {
      active = false;
    };
  }, [routeBase, routeKind, routeProduct, routeCategory]);
  function pickMotif(next: ShopPreviewProduct) {
    const option = next.variants.find(
      (v) => v.available === true && v.label === selectedVariant?.label,
    );
    if (!option) return;
    const key = shopVariantKey(option);
    if (routeBase) {
      const target = { kind: "product", supplier: next.supplier, id: next.id } as const;
      const href = hrefFor(target);
      if (!href) return;
      switching.current = next;
      window.history.replaceState(window.history.state, "", href);
      setRoute(target);
    } else {
      window.history.replaceState(
        window.history.state,
        "",
        "#produkt=" + encodeURIComponent(proofKey(next.supplier, next.id)),
      );
    }
    setProof(null);
    setSelected(next);
    setVariant(key);
    setPhotoUrl(initialPhotoForVariant(next, key));
  }
  function changeVariant(value: string) {
    if (!selected) return;
    setVariant(value);
    setPhotoUrl(initialPhotoForVariant(selectedWithPhotos ?? selected, value));
  }
  async function add() {
    if (!selected || !canAdd || addingPhoto.current) return;

    const line = createCartLine(
      selected,
      { variant, owner, dog, quantity },
      crypto.randomUUID(),
      selected.photoPersonalization ? (proof ?? undefined) : undefined,
    );
    if (!line) return;
    if (selected.photoPersonalization) {
      const prepare = preparePhoto.current;
      if (!prepare) return;
      addingPhoto.current = true;
      setAddingDraft(true);
      setDraftError("");
      try {
        const draft = await prepare();
        if (preparePhoto.current !== prepare) return;
        if (!localPhotoDraftFits(draft, cart) || !photoDraftMatchesLine(draft, line))
          throw Error("limit");
        line.photoDraft = draft;
      } catch {
        setDraftError(
          "Pracovný PNG sa nepodarilo pripraviť. Skúste menšiu fotografiu alebo odstráňte iný fotomotív z košíka.",
        );
        return;
      } finally {
        addingPhoto.current = false;
        setAddingDraft(false);
      }
    }
    setProof(null);
    setCart((old) => [...old, { ...line, title: motifTitle(selected) }]);
    if (routeBase) navigate({ kind: "cart" });
    else clearProductLocation();
    setSelected(null);
    setCartOpen(true);
  }
  function showOrders() {
    close();
    if (routeBase) navigate({ kind: "management" });
    else setWorkspace("management");
  }
  function resetFilters() {
    changeBreed("");
    setPhotoOnly(false);
    setCategory("Všetky");
    setQuery("");
    setSort("recommended");
    setFavoritesOnly(false);
  }
  const filtersActive =
    activeCategory !== "Všetky" ||
    !!breed ||
    photoOnly ||
    !!query.trim() ||
    sort !== "recommended" ||
    favoritesOnly;
  const related = selected
    ? seriesCards(
        products.filter((p) => p !== selected && !series.get(selected)?.includes(p)),
        series,
      )
        .sort(
          (a, b) =>
            Number(b.category === selected.category) - Number(a.category === selected.category),
        )
        .slice(0, 4)
    : [];
  const serviceContent = (
    <>
      <div className={styles.modalHeader + " " + real.detailHeader}>
        {routeBase ? (
          <h1>
            {accountOpen ? "Môj účet" : route.kind === "checkout" ? "Pokladňa" : "Testovací košík"}
          </h1>
        ) : (
          <h2>{accountOpen ? "Môj účet" : "Testovací košík"}</h2>
        )}
        <button
          type="button"
          className={styles.close}
          aria-label="Zavrieť"
          disabled={testRecords.busy}
          onClick={close}
        >
          ×
        </button>
      </div>
      {accountOpen && (
        <AdminShopDemoAccount
          customers={customers}
          customer={activeCustomer}
          orders={demoOrders}
          onCancel={cancelDemo}
          onCreate={createCustomer}
          onSelect={setActiveCustomerId}
          persistent={persistTestRecords}
          disabled={!testRecords.ready || testRecords.busy}
          storageError={testRecords.error}
          onAddress={(country) => {
            if (activeCustomerId)
              void testRecords.mutate({ type: "address", id: activeCustomerId, country });
          }}
          onContinue={close}
        />
      )}
      {cartOpen && !selected && !accountOpen && (
        <AdminShopCart
          lines={cart}
          products={products}
          shippingSettings={shippingSettings}
          onChange={setCart}
          onContinue={close}
          onCancel={cancelDemo}
          onRecordDemo={recordDemo}
          persistent={persistTestRecords}
          storageError={testRecords.error}
          demoCapacity={
            testRecords.ready && !testRecords.busy && demoOrders.length < MAX_DEMO_ORDERS
          }
          onShowOrders={showOrders}
          initialCheckout={demoCustomerCheckout(activeCustomer)}
          customerName={activeCustomer?.name}
          routeStage={routeBase ? (route.kind === "checkout" ? "checkout" : "cart") : undefined}
          onRouteStage={routeBase ? (stage) => navigate({ kind: stage }) : undefined}
        />
      )}
    </>
  );
  return (
    <PrivateShopMockups.Provider value={lazyMockups}>
      <div className={real.workspace}>
        <div className={real.workspaceBar}>
          <div className={real.workspaceTitle}>
            <strong>Psipedia · E-shop</strong>
            <span>Neverejná príprava obchodu</span>
          </div>
          <nav className={real.workspaceTabs} aria-label="Pracovný režim e-shopu">
            <button
              type="button"
              aria-pressed={workspace === "shop"}
              onClick={() => (routeBase ? navigate({ kind: "home" }) : setWorkspace("shop"))}
            >
              Náhľad obchodu
            </button>
            <button
              type="button"
              aria-pressed={workspace === "management"}
              onClick={() =>
                routeBase ? navigate({ kind: "management" }) : setWorkspace("management")
              }
            >
              Správa e-shopu
              {demoOrders.length > 0 && (
                <span className={real.orderCount}>{demoOrders.length}</span>
              )}
            </button>
          </nav>
          <Link href="/admin" className={real.adminBack}>
            Späť do Adminu →
          </Link>
        </div>
        {supplierWarning && (
          <p className={real.managementStatus} role="status">
            {supplierWarning}
          </p>
        )}
        <section
          className={real.management}
          aria-label="Správa e-shopu"
          hidden={workspace !== "management"}
        >
          <div className={real.managementHeading}>
            <h1>Správa e-shopu</h1>
            <p>Katalóg, dodávatelia, ceny, doprava a testovacie objednávky na jednom mieste.</p>
          </div>
          <dl className={real.managementMetrics} aria-label="Prehľad súkromného e-shopu">
            <div>
              <dt>Produkty v náhľade</dt>
              <dd>{products.length}</dd>
            </div>
            <div>
              <dt>Kategórie</dt>
              <dd>{categoryList.length}</dd>
            </div>
            <div>
              <dt>Produkty bez ceny</dt>
              <dd>{products.filter((product) => product.priceCents == null).length}</dd>
            </div>
            <div>
              <dt>Testovacie objednávky</dt>
              <dd>{!persistTestRecords || testRecords.ready ? demoOrders.length : "—"}</dd>
            </div>
          </dl>
          {adminNavigation && (
            <div
              className={real.managementNavigation}
              onClick={(event) => {
                const anchor = (event.target as Element).closest("a[href^='#eshop-']");
                const id = anchor?.getAttribute("href")?.slice(1);
                if (!id) return;
                const target = document.getElementById(id);
                if (target instanceof HTMLDetailsElement) target.open = true;
                else if (target) {
                  const details = target.querySelector("details");
                  if (details) details.open = true;
                }
              }}
            >
              {adminNavigation}
            </div>
          )}
          {persistTestRecords && (
            <p className={real.managementStatus} role="status">
              {testRecords.error ||
                (!testRecords.ready
                  ? "Načítavam testovacie úložisko…"
                  : testRecords.busy
                    ? "Ukladám test…"
                    : "Testovacie záznamy sa ukladajú súkromne pre toto konto správcu.")}
            </p>
          )}
          {persistTestRecords &&
            testRecords.ready &&
            (customers.length > 0 || demoOrders.length > 0) && (
              <div className={real.managementClear}>
                {confirmClear ? (
                  <>
                    <p>Odstrániť všetky skúšobné kontá a objednávky tohto správcu?</p>
                    <button
                      type="button"
                      disabled={testRecords.busy}
                      onClick={async () => {
                        if (await testRecords.mutate({ type: "clear" })) {
                          setActiveCustomerId(null);
                          setConfirmClear(false);
                        }
                      }}
                    >
                      Potvrdiť vymazanie všetkých testov
                    </button>{" "}
                    <button type="button" onClick={() => setConfirmClear(false)}>
                      Zrušiť
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirmClear(true)}>
                    Vymazať všetky testovacie údaje
                  </button>
                )}
              </div>
            )}
          <AdminShopDemoOrders
            orders={demoOrders}
            persistent={persistTestRecords}
            disabled={!testRecords.ready || testRecords.busy}
            onShipment={(id, supplier, status) =>
              void testRecords.mutate({ type: "shipment", id, supplier, status })
            }
            onStatus={(id, state) => void testRecords.mutate({ type: "status", id, state })}
            onRemove={(id) => void testRecords.mutate({ type: "remove", id })}
          />
          <AdminShopProofEditor
            products={products}
            templates={proofTemplates}
            onChange={(key, value) =>
              setProofTemplates((old) => {
                const next = { ...old };
                if (value) next[key] = value;
                else delete next[key];
                return next;
              })
            }
          />
          {adminTools}
        </section>
        <div
          className={styles.store}
          data-routed-shop={routeBase ? "true" : undefined}
          hidden={workspace !== "shop"}
        >
          <header className={real.shopHeader}>
            <div className={real.shopHeadInner}>
              <button
                type="button"
                className={real.shopMenuTrigger}
                aria-label={menuOpen ? "Zavrieť menu" : "Otvoriť menu"}
                aria-controls="shop-category-menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((value) => !value)}
              >
                {menuOpen ? (
                  <X size={25} aria-hidden="true" />
                ) : (
                  <Menu size={25} aria-hidden="true" />
                )}
              </button>
              <a
                href={hrefFor({ kind: "home" }) || "#obsah"}
                className={styles.brand}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  showCatalog("obsah", "Všetky");
                }}
              >
                <span className={styles.brandMark}>
                  <PawMark size={29} />
                </span>
                <span className={styles.wordmark}>
                  psi<span>pedia</span>
                  <small>.sk</small>
                </span>
                <span className={styles.shopLabel}>OBCHOD</span>
              </a>
              <div className={real.shopActions}>
                <RouteAction
                  href={hrefFor({ kind: "account" })}
                  className={real.accountButton}
                  onClick={openAccount}
                >
                  <UserRound size={20} aria-hidden="true" /> <span>Môj účet</span>
                  {activeCustomer && (
                    <span className={real.accountActive} aria-label="Testovacie konto aktívne">
                      ●
                    </span>
                  )}
                </RouteAction>
                <RouteAction
                  href={hrefFor({ kind: "cart" })}
                  className={real.shopCartLink}
                  aria-label={`Košík ${completedCart ? 0 : cartCount(cart)}`}
                  onClick={() => {
                    if (routeBase) navigate({ kind: "cart" });
                    else clearProductLocation();
                    setSelected(null);
                    setAccountOpen(false);
                    setCartOpen(true);
                  }}
                >
                  <ShoppingCart size={23} aria-hidden="true" />
                  <span>Košík</span> <b>{completedCart ? 0 : cartCount(cart)}</b>
                </RouteAction>
              </div>
            </div>
            <nav
              className={real.shopNavigation}
              id="shop-category-menu"
              data-open={menuOpen}
              aria-label="Hlavná navigácia obchodu"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setMenuOpen(false);
                  event.currentTarget.parentElement
                    ?.querySelector<HTMLButtonElement>('button[aria-controls="shop-category-menu"]')
                    ?.focus();
                }
              }}
            >
              <div className={real.shopNavigationInner}>
                <RouteAction
                  href={hrefFor({ kind: "home" })}
                  aria-current={
                    (
                      routeBase
                        ? route.kind === "home"
                        : !selected && activeCategory === "Všetky" && !favoritesOnly
                    )
                      ? "page"
                      : undefined
                  }
                  onClick={() => showCatalog("obsah", "Všetky")}
                >
                  Úvod
                </RouteAction>
                <RouteAction
                  href={hrefFor({ kind: "catalog" })}
                  aria-current={routeBase && route.kind === "catalog" ? "page" : undefined}
                  onClick={() => showCatalog("produkty", "Všetky")}
                >
                  Všetky darčeky
                </RouteAction>
                {categories.slice(1).map((name) => (
                  <RouteAction
                    href={hrefFor(categoryRoute(name))}
                    key={name}
                    aria-label={"Nakupovať " + name}
                    aria-current={
                      (selected?.category ?? activeCategory) === name && !favoritesOnly
                        ? "page"
                        : undefined
                    }
                    onClick={() => showCatalog("produkty", name)}
                  >
                    {name}
                  </RouteAction>
                ))}
                <RouteAction
                  href={hrefFor({ kind: "favorites" })}
                  aria-current={!selected && favoritesOnly ? "page" : undefined}
                  onClick={() => {
                    if (routeBase) navigate({ kind: "favorites" });
                    else {
                      showCatalog("produkty", "Všetky");
                      setFavoritesOnly(true);
                    }
                  }}
                >
                  ♡ Obľúbené darčeky
                </RouteAction>
                <RouteAction
                  href={hrefFor({ kind: "help" })}
                  aria-current={routeBase && route.kind === "help" ? "page" : undefined}
                  onClick={() => showCatalog("faq")}
                >
                  Pomoc a otázky
                </RouteAction>
                <RouteAction
                  className={real.shopMenuAccount}
                  href={hrefFor({ kind: "account" })}
                  aria-current={routeBase && route.kind === "account" ? "page" : undefined}
                  onClick={() => {
                    setMenuOpen(false);
                    openAccount();
                  }}
                >
                  Môj účet
                </RouteAction>
              </div>
            </nav>
          </header>
          <main className={styles.wrap} id="obsah">
            {routeBase &&
            (route.kind === "missing" ||
              (route.kind === "product" && !routeProduct) ||
              (route.kind === "category" && !routeCategory)) ? (
              <section className={real.routePanel}>
                <h1>Stránka sa nenašla</h1>
                <p>Produkt alebo kategória už nie je dostupná.</p>
                <button type="button" onClick={() => navigate({ kind: "catalog" })}>
                  Všetky darčeky
                </button>
              </section>
            ) : routeBase && (cartOpen || accountOpen) ? (
              <section
                className={real.routePanel}
                aria-label={accountOpen ? "Môj účet" : "Testovací košík"}
              >
                {serviceContent}
              </section>
            ) : selected ? (
              <section className={real.productPage} aria-label="Detail produktu">
                <nav className={real.breadcrumbs} aria-label="Cesta k produktu">
                  <button type="button" onClick={() => showCatalog("produkty", "Všetky")}>
                    Obchod
                  </button>
                  <span aria-hidden="true">›</span>
                  <button type="button" onClick={() => showCatalog("produkty", selected.category)}>
                    {selected.category}
                  </button>
                  <span aria-hidden="true">›</span>
                  <span aria-current="page">{selected.title}</span>
                </nav>
                <button
                  type="button"
                  className={real.backToCatalog}
                  onClick={() => {
                    if (routeBase) navigate(returnRoute.current);
                    else showCatalog();
                    requestAnimationFrame(() =>
                      requestAnimationFrame(() => window.scrollTo({ top: returnScroll.current })),
                    );
                  }}
                >
                  ← Späť k produktom
                </button>
                <h1 className={real.productPageTitle} id="shop-product-title" tabIndex={-1}>
                  {selected.title}
                </h1>
                <div className={styles.productConfig + " " + real.productPageGrid}>
                  <div className={real.detailGallery}>
                    <div className={real.mainPhoto}>
                      {activePhoto ? (
                        <ShopProductZoom
                          dialog={zoomDialog}
                          key={proofKey(selected.supplier, selected.id)}
                          title={selected.title}
                          url={activePhoto.url}
                          gallery={gallery}
                          onSelect={setPhotoUrl}
                          names={selected.photoPersonalization ? "" : proofNames(owner, dog)}
                        >
                          <Photo key={activePhoto.url} p={selected} url={activePhoto.url} />
                        </ShopProductZoom>
                      ) : (
                        <Photo p={selected} url={null} />
                      )}
                    </div>
                    {gallery.length > 1 && (
                      <div
                        className={real.thumbnailList}
                        role="group"
                        aria-label="Fotografie produktu"
                      >
                        {gallery.map((image, index) => (
                          <button
                            key={image.url}
                            type="button"
                            aria-pressed={activePhoto?.url === image.url}
                            aria-label={
                              "Fotografia " + (index + 1) + (image.label ? " · " + image.label : "")
                            }
                            onClick={() => setPhotoUrl(image.url)}
                          >
                            <Photo
                              key={image.url}
                              p={selected}
                              url={image.url}
                              alt={"Produktový náhľad " + (index + 1)}
                            />
                          </button>
                        ))}
                      </div>
                    )}
                    <p className={styles.hint} aria-live="polite">
                      {!activePhoto
                        ? lazyMockups.enabled &&
                          selected.supplier === "Printify" &&
                          isPrivatePrintifyId(selected.id) &&
                          (!lazyMockups.entries[selected.id] ||
                            lazyMockups.entries[selected.id]?.status === "loading")
                          ? "Načítava sa fotografia od dodávateľa."
                          : "Fotografia od dodávateľa zatiaľ nie je dostupná."
                        : photoMatches
                          ? "Náhľad zodpovedá vybranému variantu."
                          : "Všeobecná fotografia produktu; nemusí zodpovedať farbe vybraného variantu."}
                    </p>
                    <p className={styles.hint}>
                      Fotografie sú náhľady od dodávateľa. Vaše meno sa doplní až pri príprave
                      tlače.
                    </p>
                  </div>
                  <form
                    className={styles.form}
                    onSubmit={(e) => {
                      e.preventDefault();
                      add();
                    }}
                  >
                    <div className={real.detailIntro}>
                      <small>
                        {[selected.category, ...(selected.breedNames ?? [])].join(" · ")}
                      </small>
                      <strong>
                        {selectedPrice
                          ? formatPreviewPrice(selectedPrice, selected.priceCurrency)
                          : "Cenu pripravujeme"}
                      </strong>
                      {selected.description && <p>{selected.description}</p>}
                      <button
                        type="button"
                        className={real.detailFavorite}
                        aria-label={"Obľúbený produkt: " + selected.title}
                        aria-pressed={favorites.includes(proofKey(selected.supplier, selected.id))}
                        onClick={() => toggleFavorite(selected)}
                      >
                        {favorites.includes(proofKey(selected.supplier, selected.id))
                          ? "♥ V obľúbených"
                          : "♡ Uložiť do obľúbených"}
                      </button>
                    </div>
                    <MotifSelector
                      choices={series.get(selected)}
                      selected={selected}
                      onPick={pickMotif}
                    />
                    {colorSize ? (
                      <div className={real.variantColumns}>
                        <label>
                          Farba
                          <select
                            aria-label="Farba"
                            value={colorSize.color}
                            onChange={(e) =>
                              changeVariant(variantForColor(selected, variant, e.target.value))
                            }
                          >
                            {colorSize.colors.map((c) => (
                              <option key={c.label} value={c.label} disabled={!c.available}>
                                {customerVariant(c.label)}
                                {!c.available ? " · nedostupná" : ""}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Veľkosť
                          <select
                            aria-label="Veľkosť"
                            value={colorSize.size}
                            onChange={(e) =>
                              changeVariant(variantForSize(selected, variant, e.target.value))
                            }
                          >
                            {!colorSize.size && <option value="">Vyberte</option>}
                            {colorSize.sizes.map((c) => (
                              <option key={c.label} value={c.label} disabled={!c.available}>
                                {customerVariant(c.label)}
                                {!c.available ? " · nedostupná" : ""}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    ) : (
                      <label>
                        Variant
                        <select
                          aria-label="Variant"
                          value={variant}
                          onChange={(e) => changeVariant(e.target.value)}
                        >
                          {!variant && <option value="">Vyberte</option>}
                          {selected.variants.map((v) => (
                            <option
                              disabled={v.available === false}
                              key={shopVariantKey(v)}
                              value={shopVariantKey(v)}
                            >
                              {customerVariant(v.label)}
                              {v.available === false ? " · nedostupný" : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {!selectedVariant && (
                      <p className={styles.hint}>
                        Dodávateľ momentálne neposkytuje dostupný variant pre tento produkt.
                      </p>
                    )}
                    {selectedVariant?.available === null && (
                      <p className={styles.hint}>
                        Dostupnosť variantu zatiaľ nie je potvrdená; ide len o test.
                      </p>
                    )}
                    {selected.sizeGuide && (
                      <div className={real.note} style={{ whiteSpace: "pre-wrap" }}>
                        <b>Veľkostná tabuľka / poznámka</b>
                        <p>{selected.sizeGuide}</p>
                      </div>
                    )}
                    <div className={real.personalization}>
                      <b>Prispôsobte svoj darček</b>
                      <p className={real.personalizationHelp}>
                        Zadajte meno presne tak, ako ho chcete mať na výrobku.
                      </p>
                      <label>
                        Meno majiteľa (nepovinné)
                        <input
                          maxLength={25}
                          value={owner}
                          onChange={(e) => setOwner(e.target.value)}
                        />
                      </label>
                      <label>
                        Meno psa
                        <input
                          maxLength={25}
                          required
                          value={dog}
                          onChange={(e) => setDog(e.target.value)}
                        />
                      </label>
                      {!selected.photoPersonalization && activePhoto && proofNames(owner, dog) && (
                        <>
                          <button
                            type="button"
                            className={real.previewName}
                            onClick={() => zoomDialog.current?.showModal()}
                          >
                            Ukázať meno na produkte
                          </button>
                          <p className={real.personalizationHelp}>
                            Na fotke si môžete vyskúšať polohu a farbu mena. Presnú polohu potlače
                            treba ešte overiť.
                          </p>
                        </>
                      )}
                      {selected.photoPersonalization ? (
                        <ShopCustomerPhotoProof
                          adminPreview={setProof}
                          prepareDraftRef={preparePhoto}
                          supplierTarget={
                            (selected.supplier === "Printify" ||
                              selected.printfulTemplate === true) &&
                            /^\d+$/.test(variant)
                              ? {
                                  supplier: selected.supplier,
                                  productId: selected.id,
                                  variantId: variant,
                                }
                              : undefined
                          }
                          productImage={activePhoto?.url}
                          key={proofKey(selected.supplier, selected.id)}
                          dog={dog}
                          owner={owner}
                        />
                      ) : (
                        <ShopPersonalizationProof
                          template={proofTemplates[proofKey(selected.supplier, selected.id)]}
                          owner={owner}
                          dog={dog}
                        />
                      )}
                    </div>
                    <label>
                      Počet kusov
                      <input
                        type="number"
                        min={1}
                        max={SHOP_CART_MAX_QUANTITY}
                        required
                        value={quantity || ""}
                        onChange={(e) => setQuantity(Number(e.target.value))}
                      />
                    </label>
                    {cart.length >= SHOP_CART_MAX_LINES && (
                      <p className={styles.hint}>
                        Testovací košík je plný. Pred pridaním ďalšej položky niektorú odstráňte.
                      </p>
                    )}
                    <div className={real.deliveryNote}>
                      <strong>Doručenie</strong>
                      <span>
                        Cenu dopravy zistíte v pokladni podľa krajiny. Výrobný termín zatiaľ nie je
                        potvrdený.
                      </span>
                    </div>
                    {!selectedPrice && (
                      <p className={real.note}>
                        Zatiaľ chýba cena v eurách. Produkt si môžete prezrieť, ale do košíka ho
                        ešte nepridáte.
                      </p>
                    )}
                    {draftError && <p role="alert">{draftError}</p>}
                    <div className={styles.priceLine + " " + real.detailPriceLine}>
                      <strong>
                        {selectedPrice && quantity >= 1 && quantity <= SHOP_CART_MAX_QUANTITY
                          ? formatPreviewPrice(selectedPrice * quantity, selected.priceCurrency)
                          : "Cenu pripravujeme"}
                      </strong>
                      <button
                        type="submit"
                        className={styles.primary}
                        disabled={!canAdd || addingDraft}
                      >
                        {addingDraft
                          ? "Pripravujem fotomotív…"
                          : selected.photoPersonalization && !proof
                            ? "Vyberte kvalitnú fotografiu"
                            : "Do testovacieho košíka"}
                      </button>
                    </div>
                  </form>
                </div>

                {related.length > 0 && (
                  <section className={real.related} aria-label="Ďalšie darčeky">
                    <h2>Mohlo by sa vám páčiť</h2>
                    <div className={real.relatedGrid}>
                      {related.map((p) => (
                        <RouteAction
                          href={productHref(p)}
                          className={real.relatedCard}
                          key={proofKey(p.supplier, p.id)}
                          onClick={() => open(p)}
                          aria-label={"Pozrieť darček " + p.title}
                        >
                          <Photo key={p.image ?? p.id} p={p} />
                          <span>
                            <strong>{p.title}</strong>
                            <small>
                              {p.priceCents
                                ? formatPreviewPrice(p.priceCents, p.priceCurrency)
                                : "Cenu pripravujeme"}
                            </small>
                          </span>
                        </RouteAction>
                      ))}
                    </div>
                  </section>
                )}
              </section>
            ) : (
              <>
                {(!routeBase || route.kind === "home") && (
                  <>
                    <ShopGiftHero>
                      <a
                        className={styles.primaryLight}
                        href={hrefFor({ kind: "catalog" }) || "#produkty"}
                        onClick={(e) => {
                          if (routeBase && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                            e.preventDefault();
                            navigate({ kind: "catalog" });
                          }
                        }}
                      >
                        Objaviť kolekciu →
                      </a>
                    </ShopGiftHero>
                    {categoryCards.length > 0 && (
                      <section
                        className={real.categorySection}
                        aria-label="Nakupujte podľa kategórie"
                      >
                        <h2>Nakupujte podľa kategórie</h2>
                        <div
                          id="shop-home-categories"
                          className={real.categoryGrid}
                          data-expanded={categoryCardsExpanded}
                        >
                          {categoryCards.map((entry) => (
                            <RouteAction
                              key={entry.name}
                              href={hrefFor(categoryRoute(entry.name))}
                              className={real.categoryCard}
                              aria-label={"Prejsť na kategóriu " + entry.name}
                              onClick={() => {
                                if (routeBase) navigate(categoryRoute(entry.name));
                                else {
                                  resetFilters();
                                  setCategory(entry.name);
                                  document
                                    .getElementById("produkty")
                                    ?.scrollIntoView({ block: "start" });
                                }
                              }}
                            >
                              {entry.photo ? (
                                <Photo p={entry.photo} alt="" />
                              ) : (
                                <div className={real.noPhoto} aria-hidden="true">
                                  Bez fotografie
                                </div>
                              )}
                              <span>
                                <strong>{entry.name}</strong>
                                <small>
                                  {entry.count}{" "}
                                  {entry.count === 1
                                    ? "produkt"
                                    : entry.count <= 4
                                      ? "produkty"
                                      : "produktov"}
                                </small>
                              </span>
                              <span aria-hidden="true">→</span>
                            </RouteAction>
                          ))}
                        </div>
                        {categoryCards.length > 4 && (
                          <button
                            className={real.categoryExpand}
                            type="button"
                            aria-controls="shop-home-categories"
                            aria-expanded={categoryCardsExpanded}
                            onClick={() => setCategoryCardsExpanded((expanded) => !expanded)}
                          >
                            {categoryCardsExpanded
                              ? "Zobraziť menej kategórií"
                              : `Všetky kategórie (${categoryCards.length})`}
                          </button>
                        )}
                      </section>
                    )}
                  </>
                )}
                {(!routeBase || route.kind !== "help") && (
                  <section id="produkty" className={styles.catalog}>
                    <div className={styles.sectionHeading}>
                      <div>
                        <span className={styles.kicker}>KOLEKCIA PSIPEDIA</span>
                        {routeBase && route.kind !== "home" ? (
                          <h1>
                            {route.kind === "category"
                              ? routeCategory
                              : route.kind === "favorites"
                                ? "Obľúbené darčeky"
                                : "Darčeky na mieru"}
                          </h1>
                        ) : (
                          <h2>Darčeky na mieru</h2>
                        )}
                      </div>
                    </div>
                    <div className={real.catalogTools}>
                      <label>
                        Vyhľadať produkt
                        <input
                          type="search"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          placeholder="Plemeno, motív alebo produkt"
                        />
                      </label>
                      <ShopBreedFilter products={products} value={breed} onChange={changeBreed} />
                      <label>
                        Zoradiť
                        <select
                          aria-label="Zoradiť"
                          value={sort}
                          onChange={(e) => setSort(e.target.value)}
                        >
                          <option value="recommended">Odporúčané</option>
                          <option value="price-asc">Najnižšia cena</option>
                          <option value="price-desc">Najvyššia cena</option>
                          <option value="title">Podľa názvu</option>
                        </select>
                      </label>
                    </div>
                    <label className={real.photoFilter}>
                      <input
                        type="checkbox"
                        checked={photoOnly}
                        onChange={(e) => setPhotoOnly(e.target.checked)}
                      />
                      Len produkty s vlastnou fotkou psa
                    </label>
                    {categoryDescription && <p className={real.note}>{categoryDescription}</p>}
                    <div className={real.resultBar}>
                      <span role="status">
                        {page.remaining ? "Zobrazených " + page.shown + " z " : ""}
                        {visible.length}{" "}
                        {visible.length === 1
                          ? "produkt"
                          : visible.length >= 2 && visible.length <= 4
                            ? "produkty"
                            : "produktov"}
                      </span>
                      <div className={real.resultActions}>
                        <button
                          type="button"
                          className={real.favoritesFilter}
                          aria-pressed={favoritesOnly}
                          onClick={() => {
                            if (routeBase)
                              navigate(favoritesOnly ? { kind: "catalog" } : { kind: "favorites" });
                            else {
                              resetFilters();
                              setFavoritesOnly(!favoritesOnly);
                            }
                          }}
                        >
                          <span aria-hidden="true">{favoritesOnly ? "♥" : "♡"}</span> Obľúbené (
                          {favoriteCount})
                        </button>
                        {filtersActive && (
                          <button
                            type="button"
                            onClick={() => {
                              resetFilters();
                              if (routeBase) navigate({ kind: "catalog" }, "");
                            }}
                          >
                            Zrušiť filtre
                          </button>
                        )}
                      </div>
                    </div>
                    {!visible.length ? (
                      <p className={real.note}>
                        {favoritesOnly && !favoriteCount
                          ? "Zatiaľ nemáte uložené žiadne obľúbené produkty. Vyberte si darček a ťuknite na srdiečko."
                          : breed || query.trim() || photoOnly
                            ? "Nenašli sme zodpovedajúce produkty."
                            : activeCategory === "Všetky"
                              ? "Produkty pripravujeme. Skúste sa zastaviť neskôr."
                              : "V tejto kategórii zatiaľ nie sú produkty."}
                      </p>
                    ) : (
                      <div className={styles.grid}>
                        {page.items.map((p) => (
                          <article key={p.supplier + p.id} className={styles.card}>
                            <div className={styles.cardArt}>
                              <RouteAction
                                href={productHref(p)}
                                className={real.cardImageOpen}
                                onClick={() => open(p)}
                                aria-label={"Zobraziť produkt " + p.title}
                              >
                                <Photo key={p.image ?? p.id} p={p} />
                              </RouteAction>
                              {series.has(p) && (
                                <span className={styles.personalBadge}>Výber plemena</span>
                              )}
                              <button
                                type="button"
                                className={real.favoriteButton}
                                aria-label={"Obľúbený produkt: " + p.title}
                                aria-pressed={favorites.includes(proofKey(p.supplier, p.id))}
                                onClick={() => toggleFavorite(p)}
                              >
                                <HeartIcon
                                  size={20}
                                  fill={
                                    favorites.includes(proofKey(p.supplier, p.id))
                                      ? "currentColor"
                                      : "none"
                                  }
                                />
                              </button>
                              {galleryPhotos(applyLazyPrintifyMockups(p, lazyMockups.entries[p.id]))
                                .length > 1 && (
                                <span className={real.photoCount}>
                                  {photoLabel(
                                    galleryPhotos(
                                      applyLazyPrintifyMockups(p, lazyMockups.entries[p.id]),
                                    ).length,
                                  )}
                                </span>
                              )}
                            </div>
                            <div className={styles.cardBody}>
                              <small>
                                {[
                                  p.category,
                                  ...(series.has(p) && !breed && !favoritesOnly
                                    ? []
                                    : (p.breedNames ?? [])),
                                ].join(" · ")}
                              </small>
                              <h3>{p.title}</h3>
                              {p.photoPersonalization && (
                                <small>Personalizácia vlastnou fotkou psa</small>
                              )}
                              <div className={styles.cardBottom}>
                                {p.priceCents ? (
                                  <strong>
                                    {p.variants.some(
                                      (v) =>
                                        v.available !== false &&
                                        v.retailCents &&
                                        v.retailCents !== p.priceCents,
                                    )
                                      ? "od "
                                      : ""}
                                    {formatPreviewPrice(p.priceCents, p.priceCurrency)}
                                  </strong>
                                ) : (
                                  <span className={real.pendingPrice}>Bez ceny</span>
                                )}
                                <RouteAction
                                  href={productHref(p)}
                                  onClick={() => open(p)}
                                  aria-label={"Detail produktu " + p.title}
                                  className={real.cardCustomize}
                                >
                                  <ArrowIcon size={18} />
                                  <span>Detail</span>
                                </RouteAction>
                              </div>
                              {!p.live && (
                                <small className={real.source}>Dostupnosť ešte overujeme</small>
                              )}
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                    <ShopPreviewLoadMore remaining={page.remaining} onMore={page.more} />
                  </section>
                )}
                {(!routeBase || route.kind === "home") && (
                  <section className={real.benefits} aria-label="Čo môžete prispôsobiť">
                    <div>
                      <span className={real.benefitNumber}>01</span>
                      <div>
                        <strong>Darček s vlastným menom</strong>
                        <small>Pre vášho psa alebo niekoho blízkeho.</small>
                      </div>
                    </div>
                    <div>
                      <span className={real.benefitNumber}>02</span>
                      <div>
                        <strong>Vyberte si variant</strong>
                        <small>Farby a veľkosti podľa produktu.</small>
                      </div>
                    </div>
                    <div>
                      <span className={real.benefitNumber}>03</span>
                      <div>
                        <strong>Výroba na mieru</strong>
                        <small>Personalizáciu skontrolujeme pred tlačou.</small>
                      </div>
                    </div>
                  </section>
                )}
                {(!routeBase || route.kind === "home" || route.kind === "help") && (
                  <>
                    <section className={styles.how} id="ako">
                      <div>
                        <span className={styles.kicker}>AKO TO FUNGUJE</span>
                        <h2>Darček, ktorý nikto iný nemá.</h2>
                      </div>
                      <ol>
                        <li>
                          <b>Vyberte produkt</b>
                          <p>Prezrite si fotografie a vyberte si darček.</p>
                        </li>
                        <li>
                          <b>Pridajte meno</b>
                          <p>Vyberte variant a doplňte meno psa.</p>
                        </li>
                        <li>
                          <b>Skontrolujte zadanie</b>
                          <p>Výslednú tlačovú grafiku pripravíme pred výrobou.</p>
                        </li>
                      </ol>
                    </section>
                    <section className={real.shopFaq} id="faq" aria-label="Časté otázky">
                      <h2>Časté otázky</h2>
                      <details>
                        <summary>Ako prispôsobiť darček?</summary>
                        <p>
                          Otvorte produkt, vyberte variant a napíšte meno psa, prípadne svoje meno.
                          Ak je pripravený grafický podklad, uvidíte pracovný náhľad potlače.
                        </p>
                      </details>
                      <details>
                        <summary>Koľko stojí doprava?</summary>
                        <p>
                          Nájdete ju v pokladni po výbere krajiny a dostupného spôsobu doručenia. Ak
                          sadzba ešte nie je nastavená, cenu zatiaľ neurčujeme.
                        </p>
                      </details>
                      <details>
                        <summary>Môžem už objednať?</summary>
                        <p>
                          Obchod je teraz v neverejnej príprave. Pokladňa je iba skúšobná, bez
                          platby a bez odoslania do výroby.
                        </p>
                      </details>
                    </section>
                  </>
                )}
              </>
            )}
          </main>
          {!cartOpen && <DemoTerms />}
          <footer className={styles.footer}>
            <div className={styles.wrap + " " + real.footerNav}>
              <div>
                <strong>Psipedia · Obchod</strong>
                <p>Personalizované darčeky pre ľudí, ktorí žijú psami.</p>
              </div>
              <nav aria-label="Pätička obchodu">
                <button type="button" onClick={() => showCatalog("produkty", "Všetky")}>
                  Všetky darčeky
                </button>
                <button type="button" onClick={() => showCatalog("ako")}>
                  Ako nakupovať
                </button>
                <button type="button" onClick={() => showCatalog("faq")}>
                  Časté otázky
                </button>
              </nav>
              <span>Neverejná ukážka. Nič sa neobjednáva ani neplatí.</span>
            </div>
          </footer>
          <nav
            className={quickNav.bar}
            aria-label="Mobilná navigácia obchodu"
            data-mobile-quick-navigation
            data-obscured={menuOpen ? "true" : undefined}
          >
            <button
              type="button"
              className={quickNav.item + " " + real.quickNavButton}
              aria-current={routeBase && route.kind === "home" ? "page" : undefined}
              onClick={() => showCatalog("obsah", "Všetky")}
            >
              <span className={quickNav.marker} aria-hidden="true" />
              <House aria-hidden="true" />
              <span className={quickNav.label}>Domov</span>
            </button>
            <button
              type="button"
              className={quickNav.item + " " + real.quickNavButton}
              aria-current={
                routeBase && ["catalog", "category", "product", "favorites"].includes(route.kind)
                  ? "page"
                  : undefined
              }
              onClick={() => showCatalog("produkty", "Všetky")}
            >
              <span className={quickNav.marker} aria-hidden="true" />
              <ShoppingBag aria-hidden="true" />
              <span className={quickNav.label}>Obchod</span>
            </button>
            <button
              type="button"
              className={quickNav.item + " " + real.quickNavButton}
              aria-label="Otvoriť košík"
              aria-current={cartOpen ? "page" : undefined}
              onClick={() => {
                if (routeBase) navigate({ kind: "cart" });
                else clearProductLocation();
                setSelected(null);
                setAccountOpen(false);
                setCartOpen(true);
              }}
            >
              <span className={quickNav.marker} aria-hidden="true" />
              <ShoppingCart aria-hidden="true" />
              <span className={quickNav.label}>
                <span>Košík {completedCart ? 0 : cartCount(cart)}</span>
              </span>
            </button>
            <button
              type="button"
              className={quickNav.item + " " + real.quickNavButton}
              aria-current={accountOpen ? "page" : undefined}
              onClick={openAccount}
            >
              <span className={quickNav.marker} aria-hidden="true" />
              <UserRound aria-hidden="true" />
              <span className={quickNav.label}>Konto</span>
            </button>
          </nav>
          <dialog
            ref={dialog}
            className={styles.dialog}
            aria-label={accountOpen ? "Môj účet" : "Testovací košík"}
            onCancel={(e) => {
              e.preventDefault();
              close();
            }}
          >
            {!routeBase && serviceContent}
          </dialog>
        </div>
      </div>
    </PrivateShopMockups.Provider>
  );
}
