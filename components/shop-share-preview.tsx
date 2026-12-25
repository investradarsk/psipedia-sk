"use client";
import { useEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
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
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selected, setSelected] = useState<SharedShopProduct | null>(null);
  const [image, setImage] = useState(0);
  const target = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const token = location.hash.slice(1);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      const invalidTimer = setTimeout(() => setError(missing), 0);
      return () => clearTimeout(invalidTimer);
    }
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
        const data = (await r.json()) as { expiresAt?: string; products?: SharedShopProduct[] };
        if (!alive) return;
        if (!r.ok) {
          setProducts(null);
          setSelected(null);
          setError(r.status === 404 ? missing : "Náhľad momentálne nie je dostupný.");
          return;
        }
        expiry = Date.parse(data.expiresAt ?? "");
        if (!Number.isFinite(expiry) || expiry <= Date.now()) {
          setProducts(null);
          setSelected(null);
          setError(missing);
          return;
        }
        if (action === "read") {
          if (!Array.isArray(data.products)) throw Error("Invalid preview response");
          setProducts(data.products);
        }
        timer = setTimeout(
          () => {
            if (Date.now() >= expiry) {
              setProducts(null);
              setSelected(null);
              setError(missing);
            } else void read("check");
          },
          Math.min(60000, expiry - Date.now()),
        );
      } catch {
        if (alive) {
          setProducts(null);
          setSelected(null);
          setError("Náhľad momentálne nie je dostupný.");
        }
      }
    }
    void read("read");
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);
  const scroll = () => target.current?.scrollIntoView({ block: "start" });
  if (!products)
    return (
      <main className={styles.store} data-shop-share-preview>
        <div className={styles.wrap}>
          <section className={share.state}>
            <h1>Psipedia – náhľad e-shopu</h1>
            <p role="status">{error || "Načítavame kolekciu…"}</p>
          </section>
        </div>
      </main>
    );
  const categories = [...new Set(products.map((p) => p.category))].sort((a, b) =>
    a.localeCompare(b, "sk"),
  );
  const normalize = (value: string) =>
    value
      .toLocaleLowerCase("sk")
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "");
  const visible = products.filter(
    (p) =>
      (!category || p.category === category) &&
      normalize(p.title + " " + p.category).includes(normalize(query)),
  );
  const choose = (name: string) => {
    setCategory(name);
    setMenuOpen(false);
    setSelected(null);
    setQuery("");
    requestAnimationFrame(scroll);
  };
  const goHome = () => {
    setSelected(null);
    setCategory("");
    setQuery("");
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  };
  const countLabel = (count: number) =>
    count + " " + (count === 1 ? "produkt" : count <= 4 ? "produkty" : "produktov");
  const open = (p: SharedShopProduct) => {
    setSelected(p);
    setImage(0);
    requestAnimationFrame(scroll);
  };
  return (
    <main className={styles.store} data-shop-share-preview>
      <div className={styles.privateBar}>
        Neverejný náhľad · Predaj zatiaľ nie je spustený. Objednávky nie sú možné.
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
          <span aria-hidden="true" />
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
        {!selected && (
          <>
            <section className={styles.hero}>
              <div className={styles.heroCopy}>
                <span className={styles.kicker}>
                  <PawMark size={16} /> DARČEKY PRE PSÍČKAROV
                </span>
                <h1>
                  Obchod
                  <br />
                  <span>Psipedia</span>
                </h1>
                <p>Tričká, hrnčeky a doplnky s vlastným menom či motívom.</p>
                <button className={styles.primaryLight} onClick={() => choose("")}>
                  Objaviť kolekciu →
                </button>
              </div>
              <div className={real.editorialHeroPhoto} aria-hidden="true" />
            </section>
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
                        {countLabel(products.filter((p) => p.category === name).length)}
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
                  requestAnimationFrame(scroll);
                }}
              >
                ← Späť na kolekciu
              </button>
              <article className={share.detail}>
                <div>
                  <SharedPhoto
                    key={selected.id + ":" + image}
                    urls={
                      selected.images.length
                        ? [selected.images[image], ...selected.images.filter((_, i) => i !== image)]
                        : []
                    }
                    alt={selected.title}
                    lazy={false}
                  />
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
                  <span className={styles.kicker}>{selected.category}</span>
                  <h1>{selected.title}</h1>
                  <strong className={share.price}>{priceLabel(selected.priceCents)}</strong>
                  <p>{selected.description}</p>
                  {selected.variants.length > 0 && (
                    <>
                      <h2>Varianty</h2>
                      <ul className={share.variants}>
                        {selected.variants.map((v) => (
                          <li key={v}>{v}</li>
                        ))}
                      </ul>
                    </>
                  )}
                  {selected.variants.length === 0 && <p>Varianty sa pripravujú.</p>}
                  {selected.photoPersonalization && <p>Personalizácia vlastnou fotografiou psa.</p>}
                  <p>Produkt je zatiaľ len v náhľade.</p>
                </div>
              </article>
            </>
          ) : (
            <>
              <div className={styles.sectionHeading}>
                <div>
                  <span className={styles.kicker}>KOLEKCIA PSIPEDIA</span>
                  <h2>{category || "Darčeky na mieru"}</h2>
                </div>
              </div>
              <div className={real.catalogTools}>
                <label>
                  Vyhľadať produkt
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Názov alebo typ darčeka"
                  />
                </label>
                <label>
                  Kategória
                  <select value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="">Všetky</option>
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
              </div>
              {visible.length === 0 && <p>V tejto kolekcii zatiaľ nie sú dostupné produkty.</p>}
              <div className={styles.grid}>
                {visible.map((p) => (
                  <article key={p.id} className={styles.card}>
                    <button
                      className={real.cardImageOpen}
                      onClick={() => open(p)}
                      aria-label={"Zobraziť " + p.title}
                    >
                      <SharedPhoto key={p.id} urls={p.images} alt={p.title} />
                    </button>
                    <div className={share.card}>
                      <small>{p.category}</small>
                      <h3>{p.title}</h3>
                      <strong>{priceLabel(p.priceCents)}</strong>
                      <button className={styles.primary} onClick={() => open(p)}>
                        Zobraziť produkt
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
        <footer className={share.footer}>Psipedia.sk · Neverejný náhľad e-shopu</footer>
      </div>
    </main>
  );
}
