"use client";
import Link from "next/link";
import { PawMark } from "./icons";
import { BEER_PRINT_PREVIEW } from "@/lib/shop-preview-art";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  COLORS,
  PRODUCTS,
  VARIANTS,
  formatPreviewPrice,
  sumPreviewCart,
  type Product,
} from "@/lib/shop-preview-catalog";
import styles from "./admin-shop-storefront-preview.module.css";

type Customization = {
  owner: string;
  dog: string;
  breed: string;
  color: string;
  size: string;
  photo: string;
};
type CartItem = Customization & { product: Product; id: string; qty: number; cents: number };
const formatPrice = formatPreviewPrice;

function defaultCustom(product: Product): Customization {
  return {
    owner: "",
    dog: "",
    breed: "Labrador",
    color: product.color,
    size: VARIANTS[product.kind][0],
    photo: "",
  };
}

function Mockup({
  product,
  custom,
  hero = false,
}: {
  product: Product;
  custom?: Customization;
  hero?: boolean;
}) {
  const c = custom?.color ?? product.color;
  const dark = c === "#262b27" || c === "#2b513b";
  const ink = dark ? "#f5deaa" : "#274737";
  const accent = dark ? "#cf8849" : "#b66a40";
  const owner = custom?.owner.trim() || "MARTIN";
  const dog = custom?.dog.trim() || "NEO";
  const name = `${owner} & ${dog}`.toUpperCase();
  const shirt = (
    <>
      <path
        d="M92 52 141 29 Q175 50 209 29L258 52 305 116 261 146 245 124 245 302 105 302 105 124 89 146 45 116Z"
        fill={c}
        stroke="#0002"
        strokeWidth="1.5"
      />
      <path
        d="M141 29 Q175 78 209 29M106 125L105 302M244 125L245 302"
        stroke="#0003"
        strokeWidth="2"
        fill="none"
      />
    </>
  );
  const shapes: Record<Product["kind"], ReactNode> = {
    shirt,
    hoodie: (
      <>
        {shirt}
        <path d="M141 40Q130 3 175 6Q220 3 209 40L175 75Z" fill={c} stroke="#0003" />
        <path d="M132 256L218 256 210 291 140 291Z" fill="none" stroke="#0003" />
      </>
    ),
    mug: (
      <>
        <path d="M247 91Q311 71 301 154Q298 192 245 187" stroke={c} strokeWidth="19" fill="none" />
        <path d="M88 65Q175 41 249 65L249 266Q171 286 88 266Z" fill={c} stroke="#0002" />
        <ellipse cx="168" cy="65" rx="80" ry="15" fill="#b9ada0" />
        <ellipse cx="168" cy="66" rx="72" ry="10" fill="#6e6960" />
      </>
    ),
    poster: (
      <>
        <rect x="61" y="20" width="228" height="292" rx="3" fill="#856549" />
        <rect x="72" y="32" width="206" height="268" fill={c} />
        <rect x="79" y="39" width="192" height="254" fill="none" stroke="#0002" />
      </>
    ),
    tote: (
      <>
        <path d="M112 92V60a63 63 0 0 1 126 0V92" stroke={c} strokeWidth="15" fill="none" />
        <path d="M74 81H276L260 303H90Z" fill={c} stroke="#0002" />
        <path d="M83 90 98 294H252l15-204" stroke="#0002" fill="none" />
      </>
    ),
    pillow: (
      <>
        <path
          d="M58 34Q175 49 292 34Q277 171 292 307Q175 293 58 307Q73 171 58 34"
          fill={c}
          stroke="#0002"
        />
        <path
          d="M68 45Q175 58 282 45Q266 171 282 296Q175 283 68 296Q84 171 68 45"
          stroke="#0002"
          strokeDasharray="3 4"
          fill="none"
        />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 350 340"
      role="img"
      aria-label={`Ilustračný náhľad: ${product.title}`}
      className={styles.art}
    >
      <rect width="350" height="340" fill={hero ? "#d7d4bf" : "#eae7dc"} />
      <ellipse cx="175" cy="308" rx="126" ry="13" fill="#48443a" opacity=".12" />
      {shapes[product.kind]}
      <g fill={ink} textAnchor="middle">
        {product.theme === "beer" ? (
          <image href={BEER_PRINT_PREVIEW} x="115" y="91" width="120" height="144" />
        ) : (
          <>
            <text
              x="175"
              y="115"
              fontSize="13"
              fontFamily="Georgia,serif"
              fontWeight="bold"
              textLength={Math.min(133, product.slogan.length * 7)}
              lengthAdjust="spacingAndGlyphs"
            >
              {product.slogan}
            </text>
            {custom?.photo && product.photo ? (
              <image
                href={custom.photo}
                x="132"
                y="130"
                width="86"
                height="86"
                preserveAspectRatio="xMidYMid slice"
              />
            ) : (
              <g transform="translate(175 172)" aria-hidden="true">
                <circle r="41" fill={accent} fillOpacity=".22" stroke={accent} strokeWidth="1.7" />
                {/* Friendly dog head in a two-colour, retro badge; not breed-accurate print art. */}
                <path
                  d="M-23 -7Q-44 -28 -29 -34Q-18 -38 -11 -17Q0 -24 11 -17Q18 -38 29 -34Q44 -28 23 -7L20 13Q16 32 0 34Q-16 32 -20 13Z"
                  fill={ink}
                />
                <path d="M-16 8Q0 -2 16 8Q20 21 0 26Q-20 21-16 8Z" fill={c} />
                <circle cx="-10" cy="-4" r="2.4" fill={c} />
                <circle cx="10" cy="-4" r="2.4" fill={c} />
                <path d="M-6 10H6L0 16Z" fill={ink} />
                {product.theme === "coffee" && (
                  <g transform="translate(-32 12)">
                    <path d="M-9-5H8L5 12H-6Z" fill={accent} stroke={ink} />
                    <path
                      d="M8-3Q17 -4 15 3Q13 7 7 6M-4-8Q-8-12-3-16M3-8Q-1-12 4-16"
                      stroke={ink}
                      strokeWidth="1.7"
                      fill="none"
                    />
                  </g>
                )}
                {product.theme === "sport" && (
                  <path
                    d="M-42 32h84M-33 38h66"
                    stroke={accent}
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                )}
              </g>
            )}
          </>
        )}
        <text
          x="175"
          y="240"
          fontSize="12"
          fontFamily="Georgia,serif"
          fontWeight="bold"
          textLength={Math.min(127, name.length * 7)}
          lengthAdjust="spacingAndGlyphs"
        >
          {name}
        </text>
        {custom?.breed && (
          <text x="175" y="254" fontSize="8">
            {custom.breed.slice(0, 28)}
          </text>
        )}
      </g>
    </svg>
  );
}

function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className={styles.modalHeader}>
        <h2>{title}</h2>
        <button type="button" className={styles.close} onClick={onClose} aria-label="Zavrieť">
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function ShopStorefrontPreview() {
  const [category, setCategory] = useState("Všetky");
  const [selected, setSelected] = useState<Product | null>(null);
  const [custom, setCustom] = useState<Customization | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [finished, setFinished] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const photoUrls = useRef(new Set<string>());
  useEffect(
    () => () => {
      for (const url of photoUrls.current) URL.revokeObjectURL(url);
    },
    [],
  );
  const visible = PRODUCTS.filter((p) => category === "Všetky" || p.category === category);
  const count = cart.reduce((total, line) => total + line.qty, 0);
  const subtotal = sumPreviewCart(cart);
  function open(product: Product) {
    setSelected(product);
    setCustom(defaultCustom(product));
    setPhotoError("");
  }
  function edit(patch: Partial<Customization>) {
    setCustom((old) => (old ? { ...old, ...patch } : null));
  }
  function addToCart() {
    if (!selected || !custom) return;
    const price = selected.cents;
    setCart((old) => [
      ...old,
      { ...custom, product: selected, qty: 1, cents: price, id: crypto.randomUUID() },
    ]);
    setSelected(null);
    setCustom(null);
    setFinished(false);
    setCartOpen(true);
  }
  function quantity(id: string, delta: number) {
    setCart((old) =>
      old.map((line) =>
        line.id === id ? { ...line, qty: Math.max(1, Math.min(99, line.qty + delta)) } : line,
      ),
    );
  }
  return (
    <div className={styles.store}>
      <div className={styles.privateBar}>
        <span>
          <b>🔒 Neverejný náhľad</b> · ukážkové ceny a produkty
        </span>
        <Link href="/admin">Späť do Adminu →</Link>
      </div>
      <header className={styles.header}>
        <div className={styles.wrap + " " + styles.headerInner}>
          <a href="#obsah" className={styles.brand}>
            <span className={styles.brandMark}><PawMark size={29} /></span>
            <span className={styles.wordmark}>psi<span>pedia</span><small>.sk</small></span>
            <span className={styles.shopLabel}>OBCHOD</span>
          </a>
          <nav aria-label="Obchod">
            <a href="#produkty">Darčeky</a>
            <a href="#ako">Ako to funguje</a>
          </nav>
          <button
            type="button"
            className={styles.cartButton}
            onClick={() => {
              setFinished(false);
              setCartOpen(true);
            }}
          >
            Košík <b>{count}</b>
          </button>
        </div>
      </header>
      <main className={styles.wrap} id="obsah">
        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <span className={styles.kicker}>DARČEKY S PRÍBEHOM</span>
            <h1>
              Pre ľudí, ktorí
              <br />
              žijú psami.
            </h1>
            <p>
              Vtipné tričká, osobné portréty a malé radosti s menom vášho najlepšieho parťáka. Každý
              kúsok je originál.
            </p>
            <a className={styles.primaryLight} href="#produkty">
              Objaviť kolekciu →
            </a>
          </div>
          <div className={styles.heroVisual}>
            <div className={styles.heroProduct}>
              <Mockup product={PRODUCTS[0]} hero />
            </div>
            <div className={styles.heroTag}>
              <span>Naše originály</span>
              <strong>Ja, pes a pivo.</strong>
              <small>Tričko na mieru</small>
            </div>
          </div>
        </section>
        <section id="produkty" className={styles.catalog}>
          <div className={styles.sectionHeading}>
            <div>
              <span className={styles.kicker}>KOLEKCIA PSIPEDIA</span>
              <h2>Darčeky na mieru</h2>
            </div>
            <p>Originálne motívy. Vlastné mená. Vaša jedinečná verzia.</p>
          </div>
          <div className={styles.filters} aria-label="Kategórie produktov">
            {["Všetky", "Oblečenie", "Domov", "Doplnky"].map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={category === item}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <div className={styles.grid}>
            {visible.map((product) => (
              <article key={product.id} className={styles.card}>
                <div className={styles.cardArt}>
                  <Mockup product={product} />
                  <span className={styles.personalBadge}>Personalizované</span>
                </div>
                <div className={styles.cardBody}>
                  <small>{product.category}</small>
                  <h3>{product.title}</h3>
                  <p>{product.description}</p>
                  <div className={styles.cardBottom}>
                    <strong>{formatPrice(product.cents)}</strong>
                    <button type="button" onClick={() => open(product)}>
                      Prispôsobiť <span aria-hidden="true">→</span>
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
        <section className={styles.projectCatalog} aria-label="Interný stav kolekcie">
          <div className={styles.sectionHeading}>
            <div>
              <span className={styles.kicker}>LEN PRE ADMINISTRÁTORA</span>
              <h2>Rozpracovaná kolekcia</h2>
            </div>
            <p>16 pripravených tlačových motívov. Štyri koncepty sú uložené u dodávateľov; zatiaľ sa nepredávajú.</p>
          </div>
          <div className={styles.supplierGrid}>
            <div><h3>Printify · 2 koncepty</h3><ul><li>Ja, pes a pivo – tričko</li><li>Káva. Pes. Pohoda. – hrnček</li></ul></div>
            <div><h3>Printful · 2 šablóny</h3><ul><li>Maškrty pre psa – taška</li><li>Psí tím – vyšívaná mikina</li></ul></div>
          </div>
          <h3>Originálne motívy pripravené na import</h3>
          <ol className={styles.motifList}>
            {["Ja, pes a pivo", "Ranná káva až po venčení", "Výplata je moja, rozpočet určuje pes", "Môj osobný tréner", "Dvojnásobná láska. Dvojnásobné chlpy.", "Navždy v mojom srdci", "Najlepšia trasa", "Jazvečík – malé nohy, veľká osobnosť", "Border kólia – oddych nepoznám", "Domov je tam, kde čaká", "Pozor! Stráži gauč", "Nosework – nos do práce", "Psia mama od roku", "Deň, keď sme sa našli", "Agility – spolu cez každú prekážku", "Môj človek sa venčí na vôdzke"].map((motif) => <li key={motif}>{motif}</li>)}
          </ol>
          <p className={styles.hint}>Tlačové súbory sú v súkromnom katalógu; ukážky vyššie slúžia na testovanie nákupného procesu.</p>
        </section>
        <section className={styles.how} id="ako">
          <div>
            <span className={styles.kicker}>AKO TO FUNGUJE</span>
            <h2>Darček, ktorý nikto iný nemá.</h2>
          </div>
          <ol>
            <li>
              <b>Vyberte motív</b>
              <p>Nájdite ten, ktorý vás vystihuje.</p>
            </li>
            <li>
              <b>Pridajte vlastný príbeh</b>
              <p>Mená, farbu, veľkosť a pri vybraných produktoch fotku.</p>
            </li>
            <li>
              <b>Skontrolujte náhľad</b>
              <p>Uvidíte výsledok pred pridaním do košíka.</p>
            </li>
          </ol>
        </section>
      </main>
      <footer className={styles.footer}>
        <div className={styles.wrap}>
          <strong>Psipedia · Obchod</strong>
          <span>Pracovná ukážka. Nič sa neposiela výrobcom ani do platobnej brány.</span>
        </div>
      </footer>
      {selected && custom && (
        <Modal
          title={selected.title}
          onClose={() => {
            setSelected(null);
            setCustom(null);
          }}
        >
          <div className={styles.productConfig}>
            <div>
              <Mockup product={selected} custom={custom} />
              <small className={styles.hint}>Ilustračný náhľad, nie finálna tlačová grafika.</small>
            </div>
            <form
              className={styles.form}
              onSubmit={(event) => {
                event.preventDefault();
                addToCart();
              }}
            >
              <label>
                Tvoje meno
                <input
                  value={custom.owner}
                  maxLength={25}
                  onChange={(e) => edit({ owner: e.target.value })}
                  placeholder="Martin"
                />
              </label>
              <label>
                Meno psa
                <input
                  value={custom.dog}
                  maxLength={25}
                  onChange={(e) => edit({ dog: e.target.value })}
                  placeholder="Neo"
                />
              </label>
              <label>
                Plemeno (ukážkový text)
                <input
                  value={custom.breed}
                  maxLength={28}
                  onChange={(e) => edit({ breed: e.target.value })}
                />
              </label>
              <label>
                Farba
                <select value={custom.color} onChange={(e) => edit({ color: e.target.value })}>
                  {[...COLORS, { name: "Šalviová", value: "#b8bca7" }]
                    .filter(
                      (c) => selected.theme !== "beer" || ["#262b27", "#2b513b"].includes(c.value),
                    )
                    .map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Veľkosť / variant
                <select value={custom.size} onChange={(e) => edit({ size: e.target.value })}>
                  {VARIANTS[selected.kind].map((size) => (
                    <option key={size}>{size}</option>
                  ))}
                </select>
              </label>
              {selected.photo && (
                <label>
                  Vlastná fotka (voliteľné)
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      if (
                        !/^image\/(png|jpeg|webp)$/.test(file.type) ||
                        file.size > 8 * 1024 * 1024
                      ) {
                        setPhotoError("Vyberte JPG, PNG alebo WebP do 8 MB.");
                        return;
                      }
                      const url = URL.createObjectURL(file);
                      photoUrls.current.add(url);
                      setPhotoError("");
                      edit({ photo: url });
                    }}
                  />
                  {photoError && <span role="alert">{photoError}</span>}
                </label>
              )}
              <div className={styles.priceLine}>
                <span>Cena za kus (ukážka)</span>
                <strong>{formatPrice(selected.cents)}</strong>
              </div>
              <button type="submit" className={styles.primary}>
                Pridať do košíka
              </button>
            </form>
          </div>
        </Modal>
      )}
      {cartOpen && (
        <Modal title="Váš košík" onClose={() => setCartOpen(false)}>
          <div className={styles.cartBody}>
            {finished ? (
              <div className={styles.finish} role="status">
                <h3>Ukážka dokončená</h3>
                <p>Žiadna platba neprebehla. Nič sa neobjednalo ani neposlalo výrobcom.</p>
                <button className={styles.primary} onClick={() => setCartOpen(false)}>
                  Pokračovať v prehliadaní
                </button>
              </div>
            ) : (
              <>
                {cart.length === 0 ? (
                  <p>Košík je zatiaľ prázdny.</p>
                ) : (
                  cart.map((line) => (
                    <div key={line.id} className={styles.cartLine}>
                      <div className={styles.cartArt}>
                        <Mockup product={line.product} custom={line} />
                      </div>
                      <div>
                        <h3>{line.product.title}</h3>
                        <p>
                          {line.owner || "Meno"} &amp; {line.dog || "Psík"} · {line.size}
                        </p>
                        <div className={styles.quantity}>
                          <button aria-label="Znížiť počet" onClick={() => quantity(line.id, -1)}>
                            −
                          </button>
                          <span>{line.qty}</span>
                          <button aria-label="Zvýšiť počet" onClick={() => quantity(line.id, 1)}>
                            +
                          </button>
                          <button
                            onClick={() =>
                              setCart((old) => old.filter((item) => item.id !== line.id))
                            }
                          >
                            Odstrániť
                          </button>
                        </div>
                      </div>
                      <strong>{formatPrice(line.cents * line.qty)}</strong>
                    </div>
                  ))
                )}
                {cart.length > 0 && (
                  <>
                    <div className={styles.priceLine}>
                      <span>Medzisúčet (bez dopravy)</span>
                      <strong>{formatPrice(subtotal)}</strong>
                    </div>
                    <p className={styles.hint}>
                      Dopravu a reálne ceny doplníme po napojení výrobcov. Stripe zatiaľ nie je
                      pripojený.
                    </p>
                    <button
                      className={styles.primary}
                      type="button"
                      onClick={() => setFinished(true)}
                    >
                      Vyskúšať ukážku platby
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
