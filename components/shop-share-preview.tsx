"use client";
import { CancelDemo, DemoSteps, DemoTerms } from "./admin-shop-checkout-form";
import { motifGroups, seriesCards, motifTitle } from "@/lib/shop-motif-series";
import { MotifSelector, ShopBreedFilter } from "./shop-breed-filter";
import { ShopGiftHero } from "./shop-gift-hero";
import { ShopPreviewLoadMore, useShopPreviewPagination } from "./shop-preview-pagination";
import { customerVariant, catalogMatcher } from "@/lib/shop-customer-labels";
import { useEffect, useMemo, useRef, useState } from "react";
import { House, Heart, ShoppingBag, ShoppingCart, UserRound, Menu, X } from "lucide-react";
import {
  localPhotoDraftFits,
  type PreparePhotoDraft,
  type LocalPhotoDraft,
} from "@/lib/shop-private-photo";
import { ShopCustomerPhotoProof, type SavedPhotoDesign } from "./admin-shop-customer-photo-proof";
import {
  SHOP_CART_MAX_NAME,
  validCartQuantity,
} from "@/lib/shop-private-cart";
import {
  sharedPrice,
  SharedAccount,
  SharedCart,
  ShopQuantity,
  SharedCheckout,
  demoCartLimit,
  demoOrderLimit,
  demoSubtotal,
  demoCount,
  demoOffer,
  validDemoCart,
  type SharedLine,
  type SharedOrder,
  type SharedReceipt,
} from "./shop-share-demo";
import quickNav from "./mobile-quick-navigation.module.css";
import { ShopProductZoom } from "./shop-product-zoom";
import { proofNames } from "@/lib/shop-private-personalization";
import { PawMark } from "./icons";
import type { SharedShopProduct } from "@/lib/shop-share-preview";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import styles from "./admin-shop-storefront-preview.module.css";
import real from "./admin-real-shop-preview.module.css";
import share from "./shop-share-preview.module.css";
function SharedPhoto({
  urls,
  alt,
  lazy = true,
  compact = false,
}: {
  urls: string[];
  alt: string;
  lazy?: boolean;
  compact?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const url = urls[index];
  if (!url)
    return (
      <div
        className={real.noPhoto}
        role={compact ? undefined : "img"}
        aria-label={compact ? undefined : "Fotografia sa pripravuje"}
      >
        {compact ? "Bez fotografie" : "Fotografia sa pripravuje"}
      </div>
    );
  return (
    <img
      key={url}
      className={real.photo}
      src={url}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={lazy ? "lazy" : undefined}
      onError={() => setIndex((value) => value + 1)}
    />
  );
}
const priceLabel = (price: number | null) =>
  price === null ? "Cenu pripravujeme" : formatPreviewPrice(price);
const missing = "Odkaz už nie je platný. Požiadajte o nový odkaz.";
export function ShopSharePreview() {
  const [products, setProducts] = useState<SharedShopProduct[] | null>(null);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(true);
  const [stale, setStale] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const token = location.hash.slice(1);
    // Navigating to a different bearer fragment must never retain the previous demo state.
    function tokenChanged() {
      setProducts(null);
      window.location.reload();
    }
    window.addEventListener("hashchange", tokenChanged);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      const invalidTimer = setTimeout(() => setError(missing), 0);
      return () => {
        clearTimeout(invalidTimer);
        window.removeEventListener("hashchange", tokenChanged);
      };
    }
    const slowTimer = setTimeout(() => setSlow(true), 5000);
    let alive = true,
      timer: ReturnType<typeof setTimeout>;
    let expiry = 0;
    async function read(action: "read" | "check") {
      try {
        const r = await fetch("/api/shop-share-preview", {
          method: "POST",
          credentials: "omit",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, action }),
        });
        const data = (await r.json()) as {
          expiresAt?: string;
          products?: SharedShopProduct[];
          complete?: boolean;
          staleSuppliers?: string[];
        };
        if (!alive) return;
        if (!r.ok) {
          setProducts(null);
          setError(r.status === 404 ? missing : "Náhľad momentálne nie je dostupný.");
          return;
        }
        expiry = Date.parse(data.expiresAt ?? "");
        if (!Number.isFinite(expiry) || expiry <= Date.now()) {
          setProducts(null);
          setError(missing);
          return;
        }
        if (action === "read") {
          if (!Array.isArray(data.products)) throw Error("Invalid preview response");
          clearTimeout(slowTimer);
          setComplete(data.complete !== false);
          setStale(Array.isArray(data.staleSuppliers) && data.staleSuppliers.length > 0);
          setProducts(data.products);
        }
        timer = setTimeout(
          () => {
            if (Date.now() >= expiry) {
              setProducts(null);
              setError(missing);
            } else void read("check");
          },
          Math.min(60000, expiry - Date.now()),
        );
      } catch {
        if (alive) {
          setProducts(null);
          setError("Náhľad momentálne nie je dostupný.");
        }
      }
    }
    void read("read");
    return () => {
      alive = false;
      clearTimeout(timer);
      clearTimeout(slowTimer);
      window.removeEventListener("hashchange", tokenChanged);
    };
  }, []);
  if (!products)
    return (
      <main className={styles.store} data-shop-share-preview>
        <div className={styles.wrap}>
          <section className={share.state}>
            <h1>Psipedia – náhľad e-shopu</h1>
            <p role="status">
              {error ||
                (slow
                  ? "Aktualizujeme kolekciu od dodávateľov. Môže to chvíľu trvať…"
                  : "Načítavame kolekciu…")}
            </p>
            {error && error !== missing && (
              <button className={share.back} type="button" onClick={() => window.location.reload()}>
                Skúsiť znova
              </button>
            )}
          </section>
        </div>
      </main>
    );
  return <SharedStorefront products={products} complete={complete} stale={stale} />;
}
type DogProfile = { id:string; dog:string; owner:string; breed:string; saved?:SavedPhotoDesign };
const profileLimit = 3;

function SharedStorefront({
  products,
  complete,
  stale,
}: {
  products: SharedShopProduct[];
  complete: boolean;
  stale: boolean;
}) {
  const [breed, setBreed] = useState("");
  const [photoOnly, setPhotoOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selected, setSelected] = useState<SharedShopProduct | null>(null);
  const [image, setImage] = useState(0);
  const target = useRef<HTMLElement | null>(null);
  const returnScroll = useRef(0);
  const [screen, setScreen] = useState<
    "catalog" | "favorites" | "cart" | "checkout" | "account" | "complete"
  >("catalog");
  const [variant, setVariant] = useState("");
  const [dog, setDog] = useState("");
  const [owner, setOwner] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const preparePhoto = useRef<PreparePhotoDraft | null>(null);
  const addingLock = useRef(false);
  const [addingDraft, setAddingDraft] = useState(false);
  const [draftError, setDraftError] = useState("");

  const [quantity, setQuantity] = useState(1);
  const [profiles,setProfiles]=useState<DogProfile[]>([]);
  const [activeDog,setActiveDog]=useState("");
  const [editorVersion,setEditorVersion]=useState(0);
  const [profileNote,setProfileNote]=useState("");
  const profile=profiles.find(p=>p.id===activeDog);
  const [profileBreed,setProfileBreed]=useState("");
  const [recent,setRecent]=useState<SharedShopProduct[]>([]);
  function saveProfile(saved?:SavedPhotoDesign){
    const name=dog.trim();
    if(!name || (!profile && profiles.length>=profileLimit))return;
    const id=profile?.id??crypto.randomUUID();
    const next={id,dog:name,owner:owner.trim(),breed:profileBreed.trim(),saved};
    setProfiles(old=>profile?old.map(p=>p.id===id?next:p):[...old,next]);
    setActiveDog(id);
    setProfileNote(saved?"Fotka, výrez aj vzhľad mena sú uložené.":"Údaje sú uložené bez fotky.");
  }
  function switchProfile(next?:DogProfile){
    setActiveDog(next?.id??"");
    setDog(next?.dog??"");
    setOwner(next?.owner??"");
    setProfileBreed(next?.breed??"");
    setPhoto(null);
    setDraftError("");
    setProfileNote("");
    setEditorVersion(n=>n+1);
  }
  function deleteProfile(){
    if(!profile)return;
    const keep=profiles.filter(p=>p.id!==profile.id);
    setProfiles(keep);
    switchProfile(keep[0]);
  }
  function profilePicker(){
    if(!profiles.length)return null;
    return <div className={share.dogs} role="group" aria-label="Moje psy">
      {profiles.map(item=><button type="button" key={item.id} disabled={addingDraft}
        aria-pressed={item.id===activeDog} onClick={()=>{if(item.id!==activeDog)switchProfile(item)}}>
        {item.saved && <img alt="" src={item.saved.preview} />}
        {item.dog}{item.breed?" · "+item.breed:""}
      </button>)}
      {selected && profile && profiles.length<profileLimit &&
        <button type="button" disabled={addingDraft} onClick={()=>switchProfile()}>+ Ďalší pes</button>}
    </div>;
  }
  function applyProfile(){
    if(!profile)return;
    setDog(profile.dog);
    setOwner(profile.owner);
    setProfileBreed(profile.breed);
  }
  const [favorites, setFavorites] = useState<string[]>([]);
  const [voucher,setVoucher]=useState(false);
  const [cart, setCart] = useState<SharedLine[]>([]);
  const [orders, setOrders] = useState<SharedOrder[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const [sort, setSort] = useState("recommended");
  const zoom = useRef<HTMLDialogElement>(null);
  const scroll = () => target.current?.scrollIntoView({ block: "start" });
  function navigate(next: typeof screen) {
    setScreen(next);
    setSelected(null);
    setPhoto(null);
    setDog("");
    setOwner("");
    setMenuOpen(false);
    requestAnimationFrame(scroll);
  }
  function favorite(id: string) {
    setFavorites((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));
  }
  function selectVariant(p: SharedShopProduct, v: string) {
    const chosen =
      p.variants.includes(v) && sharedPrice(p, v)
        ? v
        : (p.variants.find((candidate) => sharedPrice(p, candidate)) ?? p.variants[0] ?? "");
    setVariant(chosen);
    const match = p.variantImageIndexes?.[p.variants.indexOf(chosen)]?.[0];
    setImage(typeof match === "number" && p.images[match] ? match : 0);
  }
  async function add() {
    if (addingLock.current) return;
    if (
      !selected ||
      !sharedPrice(selected, variant) ||
      !selected.variants.includes(variant) ||
      !validCartQuantity(quantity) ||
      !dog.trim() ||
      (selected.photoPersonalization && !photo) ||
      cart.length >= demoCartLimit
    )
      return;
    let photoDraft: LocalPhotoDraft | undefined;
    if (selected.photoPersonalization) {
      const prepare = preparePhoto.current;
      if (!prepare) return;
      addingLock.current = true;
      setAddingDraft(true);
      setDraftError("");
      try {
        photoDraft = await prepare();
        if (preparePhoto.current !== prepare) return;
        if (!localPhotoDraftFits(photoDraft, cart)) throw Error("limit");
      } catch {
        setDraftError(
          "Pracovný PNG sa nepodarilo pripraviť. Skúste menšiu fotografiu alebo odstráňte iný fotomotív z košíka.",
        );
        return;
      } finally {
        addingLock.current = false;
        setAddingDraft(false);
      }
    }
    setCart((old) => [
      ...old,
      {
        id: crypto.randomUUID(),
        product: selected,
        variant,
        dog: dog.trim(),
        owner: owner.trim(),
        photo,
        ...(photoDraft ? { photoDraft } : {}),
        quantity,
      },
    ]);
    navigate("cart");
  }
  async function cancelOrder(id: string) {
    if (!orders.some((o) => o.id === id && !o.cancelled)) return false;
    setOrders((list) => list.map((o) => (o.id === id ? { ...o, cancelled: true } : o)));
    return true;
  }
  function finish(receipt: SharedReceipt) {
    if (!validDemoCart(cart) || orders.length >= demoOrderLimit) return;
    const order = {
      id: "DEMO-" + String(orders.length + 1).padStart(3, "0"),
      lines: cart.map((line) => ({
        title: motifTitle(line.product),
        variant: line.variant,
        quantity: line.quantity,
      })),
      subtotal: demoOffer(cart,voucher).net,
      savings: demoSubtotal(cart)-demoOffer(cart,voucher).net,
      ...receipt,
      time: new Date().toLocaleString("sk-SK"),
    };
    setOrders((old) => [order, ...old]);
    setVoucher(false);
    setCart([]);
    navigate("complete");
  }
  const categories = [...new Set(products.map((p) => p.category))].sort((a, b) =>
    a.localeCompare(b, "sk"),
  );
  const series = useMemo(() => motifGroups(products), [products]);
  const matches = catalogMatcher(query, breed);
  const filtered = products.filter(
    (p) =>
      (screen !== "favorites" || favorites.includes(p.id)) &&
      (screen === "favorites" || !category || p.category === category) &&
      (!photoOnly || p.photoPersonalization === true) &&
      matches(p),
  );
  const visible = screen === "favorites" ? filtered : seriesCards(filtered, series);
  if (sort === "price-asc" || sort === "price-desc")
    visible.sort((a, b) =>
      a.priceCents === null
        ? b.priceCents === null
          ? 0
          : 1
        : b.priceCents === null
          ? -1
          : (a.priceCents - b.priceCents) * (sort === "price-asc" ? 1 : -1),
    );
  if (sort === "name") visible.sort((a, b) => a.title.localeCompare(b.title, "sk"));
  const page = useShopPreviewPagination(
    visible,
    JSON.stringify([category, breed, query, sort, screen === "favorites", photoOnly]),
  );
  const selectedPhotoIndexes =
    selected?.variantImageIndexes?.[selected.variants.indexOf(variant)] ?? [];
  const selectedPhotoIsExact = selectedPhotoIndexes.includes(image);
  const detailPhotoUrls = selected?.images[image]
    ? [
        selected.images[image],
        ...selected.images.filter(
          (_, i) => i !== image && (!selectedPhotoIsExact || selectedPhotoIndexes.includes(i)),
        ),
      ]
    : [];
  const choose = (name: string) => {
    setScreen("catalog");
    setPhoto(null);
    setDog("");
    setOwner("");
    setCategory(name);
    setMenuOpen(false);
    setSelected(null);
    setQuery("");
    setBreed("");
    setPhotoOnly(false);
    requestAnimationFrame(scroll);
  };
  const goHome = () => {
    setScreen("catalog");
    setPhoto(null);
    setDog("");
    setOwner("");
    setSelected(null);
    setCategory("");
    setQuery("");
    setBreed("");
    setPhotoOnly(false);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  };
  const related=useMemo(()=>{
    if(!selected)return [];
    const tags=selected.breedNames??[];
    return products.filter(p=>p.id!==selected.id && p.variants.some(v=>sharedPrice(p,v)) &&
      (p.category===selected.category || p.breedNames?.some(tag=>tags.includes(tag)) ||
        (selected.photoPersonalization && p.photoPersonalization)))
      .sort((a,b)=>Number(b.category!==selected.category)-Number(a.category!==selected.category)).slice(0,4);
  },[selected,products]);
  const additions=useMemo(()=>{
    const used=new Set(cart.map(item=>item.product.id));
    const tags=new Set(cart.flatMap(item=>item.product.breedNames??[]));
    const types=new Set(cart.map(item=>item.product.category));
    if(!used.size || cart.length>=demoCartLimit)return [];
    return products.filter(p=>!used.has(p.id) && !types.has(p.category) &&
      (p.photoPersonalization || p.breedNames?.some(name=>tags.has(name))) &&
      p.variants.some(v=>sharedPrice(p,v))).slice(0,3);
  },[cart,products]);
  function shelf(title:string,items:SharedShopProduct[]){
    if(!items.length)return null;
    return <section className={share.shelf} aria-label={title}>
      <h2>{title}</h2>
      <div>{items.map(item=><button type="button" key={item.id} onClick={()=>open(item)}>
        <SharedPhoto urls={item.images} alt="" compact />
        <span>{item.title}</span>
      </button>)}</div>
    </section>;
  }
  const selectedOrderable = selected?.variants.some((v) => !!sharedPrice(selected, v)) === true;
  const countLabel = (count: number) =>
    count + " " + (count === 1 ? "produkt" : count >= 2 && count <= 4 ? "produkty" : "produktov");
  const open = (p: SharedShopProduct) => {
    if (!selected) returnScroll.current = window.scrollY;
    setRecent(old=>[p,...old.filter(item=>item.id!==p.id)].slice(0,4));
    setProfileNote("");
    setSelected(p);
    setPhoto(null);
    setDog(profile?.dog??"");
    setOwner(profile?.owner??"");
    setProfileBreed(profile?.breed??breed);
    setQuantity(1);
    selectVariant(p, p.variants.find((v) => sharedPrice(p, v)) ?? p.variants[0] ?? "");
    requestAnimationFrame(scroll);
  };
  return (
    <main className={styles.store} data-shop-share-preview>
      <div className={styles.privateBar}>
        Neverejný náhľad · DEMO · Žiadne skutočné objednávky ani platby.
      </div>
      <header className={real.shopHeader}>
        <div className={real.shopHeadInner}>
          <button
            type="button"
            className={real.shopMenuTrigger}
            aria-label={menuOpen ? "Zavrieť menu" : "Otvoriť menu"}
            aria-controls="shared-shop-menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? <X size={25} aria-hidden="true" /> : <Menu size={25} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className={styles.brand + " " + share.brand}
            onClick={goHome}
            aria-label="Psipedia – úvod obchodu"
          >
            <span className={styles.brandMark}>
              <PawMark size={29} />
            </span>
            <span className={styles.wordmark}>
              psi<span>pedia</span>
              <small>.sk</small>
            </span>
            <span className={styles.shopLabel}>OBCHOD</span>
          </button>
          <div className={real.shopActions}>
            <button
              type="button"
              aria-label="Obľúbené"
              onClick={() => {
                setQuery("");
                setBreed("");
                navigate("favorites");
              }}
            >
              <Heart size={23} />
              <span>Obľúbené</span>
            </button>
            <button type="button" aria-label="Môj účet" onClick={() => navigate("account")}>
              <UserRound size={23} />
              <span>Účet</span>
            </button>
            <button
              type="button"
              className={real.shopCartLink}
              aria-label={`Košík ${demoCount(cart)}`}
              onClick={() => navigate("cart")}
            >
              <ShoppingCart size={23} />
              <span>Košík</span>
              <b>{demoCount(cart)}</b>
            </button>
          </div>
        </div>
        <nav
          className={real.shopNavigation}
          id="shared-shop-menu"
          data-open={menuOpen}
          aria-label="Hlavná navigácia obchodu"
        >
          <div className={real.shopNavigationInner}>
            <button type="button" onClick={goHome}>
              Úvod
            </button>
            <button type="button" onClick={() => choose("")}>
              Všetky darčeky
            </button>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setBreed("");
                navigate("favorites");
              }}
            >
              Obľúbené
            </button>
            <button type="button" onClick={() => navigate("account")}>
              Môj účet
            </button>
            {categories.map((name) => (
              <button
                type="button"
                key={name}
                onClick={() => choose(name)}
                aria-current={category === name ? "page" : undefined}
                aria-label={"Nakupovať " + name}
              >
                {name}
              </button>
            ))}
          </div>
        </nav>
      </header>
      <div className={styles.wrap}>
        {!complete && (
          <p className={real.note} role="status">
            {stale
              ? "Dodávateľ je dočasne nedostupný. Zobrazujeme posledný overený katalóg."
              : "Časť katalógu sa nepodarilo aktualizovať."}{" "}
            <button className={share.back} onClick={() => window.location.reload()}>
              Obnoviť katalóg
            </button>
          </p>
        )}
        {!selected && screen === "catalog" && (
          <>
            <ShopGiftHero>
              <button className={styles.primaryLight} onClick={() => choose("")}>
                Objaviť kolekciu →
              </button>
            </ShopGiftHero>
            {!!profiles.length && <div className={share.profile}>
              {profilePicker()}
              {profile && <>
              <strong>Darčeky pre psa · {profile.dog}</strong>
              {profile.breed && <button type="button" onClick={()=>{
                choose("");setBreed(profile.breed);
              }}>Vybrať plemeno · {profile.breed}</button>}
              {profile.saved && <button type="button" onClick={()=>{choose("");setPhotoOnly(true);}}>Produkty pre moju fotku</button>}
              <button type="button" onClick={deleteProfile}>Vymazať profil</button>
              </>}
            </div>}
            {shelf("Naposledy prezerané",recent)}
            <section className={real.categorySection}>
              <h2>Nakupujte podľa kategórie</h2>
              <div className={real.categoryGrid} data-expanded={expanded} id="shared-categories">
                {categories.map((name) => (
                  <button key={name} className={real.categoryCard} onClick={() => choose(name)}>
                    <SharedPhoto
                      key={name}
                      urls={products
                        .filter((p) => p.category === name)
                        .flatMap((p) => p.images.slice(0, 2))
                        .slice(0, 3)}
                      alt=""
                      compact
                    />
                    <span>
                      <strong>{name}</strong>
                      <small>
                        {countLabel(
                          seriesCards(
                            products.filter((p) => p.category === name),
                            series,
                          ).length,
                        )}
                      </small>
                    </span>
                    <span aria-hidden="true">→</span>
                  </button>
                ))}
              </div>
              {categories.length > 4 && (
                <button
                  className={real.categoryExpand}
                  aria-expanded={expanded}
                  aria-controls="shared-categories"
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded
                    ? "Zobraziť menej kategórií"
                    : "Všetky kategórie (" + categories.length + ")"}
                </button>
              )}
            </section>
          </>
        )}
        <section ref={target} className={styles.catalog}>
          {selected ? (
            <>
              <button
                className={share.back}
                onClick={() => {
                  setSelected(null);
                  setPhoto(null);
                  requestAnimationFrame(() =>
                    requestAnimationFrame(() => window.scrollTo({ top: returnScroll.current })),
                  );
                }}
              >
                ← Späť na kolekciu
              </button>
              <article className={share.detail}>
                <div>
                  {selected.images[image] ? (
                    <ShopProductZoom
                      key={selected.id}
                      dialog={zoom}
                      title={selected.title}
                      url={selected.images[image]}
                      gallery={selected.images.map((url) => ({ url }))}
                      onSelect={(url) => setImage(selected.images.indexOf(url))}
                      names={selected.photoPersonalization ? "" : proofNames(owner, dog)}
                      expanded={
                        <SharedPhoto
                          key={selected.id + ":zoom:" + image}
                          urls={[selected.images[image]]}
                          alt={selected.title + " – zväčšenie"}
                          lazy={false}
                        />
                      }
                    >
                      <SharedPhoto
                        key={selected.id + ":" + image}
                        urls={detailPhotoUrls}
                        alt={selected.title}
                        lazy={false}
                      />
                    </ShopProductZoom>
                  ) : (
                    <SharedPhoto urls={[]} alt={selected.title} />
                  )}
                  <div className={share.thumbs}>
                    {selected.images.map((url, i) => (
                      <button
                        key={url}
                        onClick={() => setImage(i)}
                        aria-label={"Fotografia " + (i + 1)}
                        aria-pressed={i === image}
                      >
                        <SharedPhoto key={url} urls={[url]} alt="" compact />
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className={styles.kicker}>
                    {[selected.category, ...(selected.breedNames ?? [])].join(" · ")}
                  </span>
                  <h1>{selected.title}</h1>
                  <strong className={share.price}>
                    {priceLabel(sharedPrice(selected, variant))}
                  </strong>
                  <p>{selected.description}</p>
                  <button
                    className={share.back}
                    type="button"
                    aria-pressed={favorites.includes(selected.id)}
                    onClick={() => favorite(selected.id)}
                  >
                    {favorites.includes(selected.id)
                      ? "♥ Odstrániť z obľúbených"
                      : "♡ Pridať do obľúbených"}
                  </button>
                  <MotifSelector
                    choices={series.get(selected)}
                    selected={selected}
                    onPick={(next) => {
                      setPhoto(null);
                      setSelected(next);
                      selectVariant(next, variant);
                    }}
                  />
                  {selected.variants.length > 0 ? (
                    <label className={share.field}>
                      Variant
                      <select
                        aria-label="Variant"
                        value={variant}
                        onChange={(e) => selectVariant(selected, e.target.value)}
                      >
                        {selected.variants.map((v) => (
                          <option key={v} value={v} disabled={!sharedPrice(selected, v)}>
                            {customerVariant(v)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <p role="status">
                      Varianty momentálne nie sú dostupné. Produkt si môžete prezrieť, ale zatiaľ ho
                      nevložíte do košíka.
                    </p>
                  )}
                  {variant && !selectedPhotoIsExact && (
                    <small>
                      Na fotografii je ukážka produktu. Farba alebo veľkosť sa môže líšiť od vášho
                      výberu.
                    </small>
                  )}
                  {selected.sizeGuide && (
                    <details>
                      <summary>Tabuľka veľkostí</summary>
                      <p>{selected.sizeGuide}</p>
                    </details>
                  )}
                  <h2>Vyskúšajte personalizáciu</h2>
                  <p>
                    Použite skúšobné mená. Náhľad motívu je ilustračný, nie presná výrobná maketa.
                  </p>
                  <div className={share.formGrid}>
                    <label>
                      Meno psa
                      <input
                        maxLength={SHOP_CART_MAX_NAME}
                        value={dog}
                        onChange={(e) => setDog(e.target.value)}
                        placeholder="Napr. Rex"
                      />
                    </label>
                    <label>
                      Meno majiteľa (nepovinné)
                      <input
                        maxLength={SHOP_CART_MAX_NAME}
                        value={owner}
                        onChange={(e) => setOwner(e.target.value)}
                        placeholder="Napr. Alex"
                      />
                    </label>
                  </div>
                  <details className={share.profile} open={profiles.length>0?true:undefined}>
                    <summary>{profile ? "Uložený profil · "+profile.dog : "Používať rovnaké údaje aj na ďalších produktoch"}</summary>
                    {profilePicker()}
                    <p>Najviac tri psy počas tejto návštevy. Obnovením stránky sa profily vymažú. Prepnutie psa nahradí rozpracovaný návrh. Košík zostane zachovaný.</p>
                    {profileNote && <p role="status">{profileNote}</p>}
                    <label className={share.field}>Plemeno v profile
                      <select value={profileBreed} onChange={e=>setProfileBreed(e.target.value)}>
                        <option value="">Bez výberu</option>
                        {[...new Set(products.flatMap(p=>p.breedNames??[]))].sort((a,b)=>a.localeCompare(b,"sk")).map(name=>
                          <option key={name}>{name}</option>)}
                      </select>
                    </label>
                    <button type="button" disabled={!dog.trim()} onClick={()=>saveProfile(profile?.saved)}
                      hidden={!!profile?.saved && (dog.trim()!==profile.dog || owner.trim()!==profile.owner)}>
                      {profile?.saved?"Uložiť plemeno":"Uložiť profil bez fotky"}</button>
                    {profile && <button type="button" disabled={addingDraft} onClick={deleteProfile}>Vymazať profil</button>}
                  </details>
                  {!selected.photoPersonalization &&
                    selected.images[image] &&
                    proofNames(owner, dog) && (
                      <button
                        type="button"
                        className={real.previewName}
                        onClick={() => zoom.current?.showModal()}
                      >
                        Ukázať meno na produkte
                      </button>
                    )}
                  {(dog || owner) && (
                    <div className={share.nameProof} aria-label="Živý pracovný náhľad mena">
                      <PawMark size={30} />
                      <strong>{dog}</strong>
                      {owner && <span>{owner}</span>}
                      <small>Pracovný motív · nie potlač dodávateľa</small>
                    </div>
                  )}
                  {selected.photoPersonalization && (
                    <ShopCustomerPhotoProof
                      key={selected.id+"-"+editorVersion}
                      dog={dog}
                      owner={owner}
                      profile={{saved:profile?.saved,name:profile?.dog,save:saveProfile,apply:applyProfile}}
                      demoPreview={setPhoto}
                      prepareDraftRef={preparePhoto}
                      productImage={selected.images[image]}
                    />
                  )}
                  <ShopQuantity key={"quantity-" + selected.id} value={quantity} onChange={setQuantity}
                    unit={sharedPrice(selected, variant)} disabled={addingDraft} />
                  {cart.length >= demoCartLimit && (
                    <p role="status">Košík je plný. Pred pridaním ďalšej položky niektorú odstráňte.</p>
                  )}
                  <button
                    type="button"
                    className={styles.primary + " " + share.addToCart}
                    disabled={
                      addingDraft ||
                      !sharedPrice(selected, variant) ||
                      !selected.variants.includes(variant) ||
                      !dog.trim() ||
                      (selected.photoPersonalization && !photo) ||
                      cart.length >= demoCartLimit
                    }
                    onClick={add}
                  >
                    {addingDraft
                      ? "Pripravujem fotomotív…"
                      : !selectedOrderable
                        ? "Momentálne nedostupné"
                        : "Pridať do skúšobného košíka"}
                  </button>
                  {draftError && <p role="alert">{draftError}</p>}
                  {selectedOrderable && !dog.trim() && (
                    <small className={share.fieldHelp}>
                      Na pridanie do košíka doplňte meno psa.
                    </small>
                  )}
                  {selectedOrderable && selected.photoPersonalization && !photo && (
                    <small className={share.fieldHelp}>Pre tento produkt vyberte fotografiu.</small>
                  )}
                  <p>Produkt je zatiaľ len v náhľade. Žiadny nákup ani výroba sa neuskutoční.</p>
                </div>
              </article>
              {shelf("Ďalšie produkty do darčekovej súpravy",related)}
            </>
          ) : screen === "cart" ? (
            <>
            <SharedCart voucher={voucher} setVoucher={setVoucher}
              lines={cart}
              onChange={setCart}
              onCheckout={() => navigate("checkout")}
              onBrowse={goHome}
              onOpen={open}
              canOrder={orders.length < demoOrderLimit}
            />
            {shelf("Doplniť darčekovú súpravu",additions)}
            </>
          ) : screen === "checkout" ? (
            <SharedCheckout voucher={voucher} lines={cart} onBack={() => navigate("cart")} onFinish={finish} />
          ) : screen === "account" ? (
            <SharedAccount
              onCancel={cancelOrder}
              orders={orders}
              signedIn={signedIn}
              onSignIn={() => setSignedIn(true)}
              onSignOut={() => setSignedIn(false)}
              onBrowse={goHome}
            />
          ) : screen === "complete" ? (
            <section className={share.demoPane}>
              <DemoSteps step={3} />
              <h1>
                {orders[0]?.cancelled ? "Objednávka zrušená" : "Skúšobná objednávka dokončená"}
              </h1>
              {orders[0] && (
                <>
                  <p>
                    {orders[0].shipping} · {orders[0].payment} ·{" "}
                    {priceLabel(orders[0].subtotal + orders[0].deliveryCents)}
                  </p>
                  {!orders[0].cancelled && (
                    <CancelDemo onCancel={() => cancelOrder(orders[0].id)} />
                  )}
                </>
              )}
              <p role="status">
                {orders[0]?.id} · Nič nebolo odoslané, zaplatené ani uložené na server.
              </p>
              <button className={styles.primary} onClick={() => navigate("account")}>
                Zobraziť históriu objednávok
              </button>
              <button className={share.back} onClick={goHome}>
                Pokračovať v nakupovaní
              </button>
            </section>
          ) : (
            <>
              <div className={styles.sectionHeading}>
                <div>
                  <span className={styles.kicker}>KOLEKCIA PSIPEDIA</span>
                  <h2>{screen === "favorites" ? "Obľúbené" : category || "Darčeky na mieru"}</h2>
                </div>
              </div>
              <div className={real.catalogTools} data-category={screen !== "favorites"}>
                <label>
                  Vyhľadať produkt
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Plemeno, motív alebo produkt"
                  />
                </label>
                {screen !== "favorites" && (
                  <label>
                    Kategória
                    <select value={category} onChange={(e) => setCategory(e.target.value)}>
                      <option value="">Všetky</option>
                      {categories.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                )}
                <ShopBreedFilter products={products} value={breed} onChange={setBreed} />
                <label>
                  Zoradiť
                  <select value={sort} onChange={(e) => setSort(e.target.value)}>
                    <option value="recommended">Odporúčané</option>
                    <option value="price-asc">Najnižšia cena</option>
                    <option value="price-desc">Najvyššia cena</option>
                    <option value="name">Podľa názvu</option>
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
              <div className={real.resultBar}>
                <span role="status">
                  {page.remaining ? "Zobrazených " + page.shown + " z " : ""}
                  {countLabel(visible.length)}
                </span>
                {(breed ||
                  photoOnly ||
                  query ||
                  (category && screen !== "favorites") ||
                  sort !== "recommended") && (
                  <button
                    type="button"
                    className={share.back}
                    onClick={() => {
                      setCategory("");
                      setQuery("");
                      setBreed("");
                      setPhotoOnly(false);
                      setSort("recommended");
                    }}
                  >
                    Zrušiť filtre
                  </button>
                )}
              </div>
              {visible.length === 0 && (
                <p className={real.note}>
                  {breed || query.trim() || photoOnly
                    ? "Nenašli sme žiadny produkt. Skúste upraviť filtre."
                    : screen === "favorites"
                      ? "Ťuknutím na srdiečko pri produkte ho uložíte medzi obľúbené."
                      : "V tejto kolekcii zatiaľ nie sú dostupné produkty."}
                </p>
              )}
              <div className={styles.grid}>
                {page.items.map((p) => (
                  <article key={p.id} className={styles.card + " " + share.productCard}>
                    <button
                      className={share.favorite}
                      type="button"
                      aria-label={
                        (favorites.includes(p.id)
                          ? "Odstrániť z obľúbených: "
                          : "Pridať do obľúbených: ") + p.title
                      }
                      aria-pressed={favorites.includes(p.id)}
                      onClick={() => favorite(p.id)}
                    >
                      <Heart size={20} fill={favorites.includes(p.id) ? "currentColor" : "none"} />
                    </button>
                    <button
                      className={real.cardImageOpen+" "+share.withDesign}
                      onClick={() => open(p)}
                      aria-label={"Zobraziť " + p.title}
                    >
                      <SharedPhoto key={p.id} urls={p.images} alt={p.title} />
                      {p.photoPersonalization && profile?.saved && <span className={share.dogBadge}>
                        <img src={profile.saved.preview} alt={"Návrh pre psa "+profile.dog} />
                      </span>}
                    </button>
                    <div className={share.card}>
                      <small>
                        {series.has(p) && !breed && screen !== "favorites"
                          ? p.category + " · Výber plemena"
                          : [p.category, ...(p.breedNames ?? [])].join(" · ")}
                      </small>
                      <h3>{p.title}</h3>
                      {p.photoPersonalization && <small>Personalizácia vlastnou fotkou psa</small>}
                      {!p.variants.some((v) => sharedPrice(p, v)) && (
                        <small>Momentálne nedostupné</small>
                      )}
                      <strong>
                        {p.variantPrices?.some((v) => v && v !== p.priceCents) ? "od " : ""}
                        {priceLabel(p.priceCents)}
                      </strong>
                      <button className={styles.primary} onClick={() => open(p)}>
                        Zobraziť produkt
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              <ShopPreviewLoadMore remaining={page.remaining} onMore={page.more} />
            </>
          )}
        </section>
        {screen !== "checkout" && <DemoTerms shared />}
        <footer className={share.footer}>Psipedia.sk · Neverejný náhľad e-shopu · DEMO</footer>
      </div>
      <nav className={quickNav.bar} aria-label="Rýchla navigácia obchodu">
        <button
          type="button"
          className={quickNav.item + " " + real.quickNavButton}
          aria-current={screen === "catalog" && !selected ? "page" : undefined}
          onClick={goHome}
        >
          <span className={quickNav.marker} />
          <House aria-hidden="true" />
          <span className={quickNav.label}>Úvod</span>
        </button>
        <button
          type="button"
          className={quickNav.item + " " + real.quickNavButton}
          aria-current={screen === "favorites" ? "page" : undefined}
          onClick={() => {
            setQuery("");
            setBreed("");
            navigate("favorites");
          }}
        >
          <span className={quickNav.marker} />
          <Heart aria-hidden="true" />
          <span className={quickNav.label}>Obľúbené</span>
        </button>
        <button
          type="button"
          className={quickNav.item + " " + real.quickNavButton}
          aria-current={screen === "cart" || screen === "checkout" ? "page" : undefined}
          onClick={() => navigate("cart")}
        >
          <span className={quickNav.marker} />
          <ShoppingBag aria-hidden="true" />
          <span className={quickNav.label}>Košík {demoCount(cart)}</span>
        </button>
        <button
          type="button"
          className={quickNav.item + " " + real.quickNavButton}
          aria-current={screen === "account" ? "page" : undefined}
          onClick={() => navigate("account")}
        >
          <span className={quickNav.marker} />
          <UserRound aria-hidden="true" />
          <span className={quickNav.label}>Môj účet</span>
        </button>
      </nav>
    </main>
  );
}
