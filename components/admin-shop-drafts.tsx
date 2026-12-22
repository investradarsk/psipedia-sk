"use client";
import { useEffect, useState } from "react";
import {
  SHOP_KINDS,
  SHOP_KIND_LABELS,
  SHOP_SUPPLIERS,
  SHOP_SUPPLIER_LABELS,
  type ShopDraft,
  type ShopKind,
  type ShopSupplier,
} from "@/lib/shop-draft-catalog";
import styles from "./admin-shop-drafts.module.css";

const formatPrice = (cents: number) =>
  new Intl.NumberFormat("sk-SK", { style: "currency", currency: "EUR" }).format(cents / 100);
const blank = (): ShopDraft => ({
  id: crypto.randomUUID(),
  title: "Nový motív",
  slogan: "MÔJ PES",
  kind: "shirt",
  priceCents: 2490,
  supplier: "undecided",
  designNotes: "",
  personalization: "names",
  archived: false,
});

function ProductPreview({
  draft,
  owner,
  dog,
  breed,
  color,
  photo,
}: {
  draft: ShopDraft;
  owner: string;
  dog: string;
  breed: string;
  color: string;
  photo: string;
}) {
  const ink = color === "#eee8d8" ? "#183f2c" : "#f2e7cb";
  const shirt =
    "M90 62 142 44 175 68 208 44 260 62 303 130 260 155 245 126 245 315 105 315 105 126 90 155 47 130Z";
  const shapes: Record<ShopKind, React.ReactNode> = {
    shirt: <path d={shirt} fill={color} />,
    hoodie: (
      <>
        <path d={shirt} fill={color} />
        <path d="M142 44 Q135 -4 175 10 Q215 -4 208 44 L175 75Z" fill={color} />
        <path d="M155 255h40l15 33h-70Z" fill="none" stroke={ink} opacity=".35" />
      </>
    ),
    mug: (
      <>
        <path d="M247 113h20a43 43 0 0 1 0 86h-20" stroke={color} fill="none" strokeWidth="22" />
        <rect x="85" y="58" width="172" height="250" rx="22" fill={color} />
      </>
    ),
    poster: (
      <>
        <rect x="61" y="30" width="228" height="290" rx="4" fill="#806b47" />
        <rect x="72" y="41" width="206" height="268" fill={color} />
      </>
    ),
    tote: (
      <>
        <path d="M116 88V52a59 59 0 0 1 118 0v36" stroke={color} strokeWidth="15" fill="none" />
        <rect x="75" y="80" width="200" height="230" rx="10" fill={color} />
      </>
    ),
    pillow: <rect x="49" y="43" width="252" height="270" rx="42" fill={color} />,
  };
  return (
    <svg
      viewBox="0 0 350 350"
      role="img"
      aria-label="Schematický náhľad personalizovaného produktu"
      className={styles.previewSvg}
    >
      <rect width="350" height="350" rx="25" fill="#e1dfd3" />
      <ellipse cx="175" cy="320" rx="120" ry="12" fill="#bcb8aa" opacity=".55" />
      {shapes[draft.kind]}
      <g fill={ink} textAnchor="middle">
        <text
          x="175"
          y="113"
          fontSize="11"
          fontWeight="bold"
          textLength={Math.max(1, Math.min(126, draft.slogan.length * 7))}
          lengthAdjust="spacingAndGlyphs"
        >
          {draft.slogan}
        </text>
        {photo && draft.personalization === "names-photo" ? (
          <image
            href={photo}
            x="132"
            y="132"
            width="86"
            height="86"
            preserveAspectRatio="xMidYMid slice"
          />
        ) : (
          <g transform="translate(175 177)" stroke={ink} strokeWidth="2" fill="none">
            <circle r="44" />
            <path d="M-25 -5 Q-40 -35 -20 -27 L-8 -15 Q0 -22 8 -15L20 -27Q40 -35 25 -5 L21 18 Q0 37 -21 18Z" />
            <circle cx="-11" cy="3" r="2" fill={ink} />
            <circle cx="11" cy="3" r="2" fill={ink} />
            <path d="M-4 14H4L0 18Z" fill={ink} />
            <path d="M0 19v4m-7 0q7 8 14 0" />
          </g>
        )}
        <text
          x="175"
          y="242"
          fontSize="12"
          fontWeight="bold"
          textLength={Math.min(124, Math.max(12, (owner.length + dog.length + 3) * 7))}
          lengthAdjust="spacingAndGlyphs"
        >
          {owner || "Meno"} &amp; {dog || "Psík"}
        </text>
        {breed && (
          <text
            x="175"
            y="259"
            fontSize="9"
            textLength={Math.min(120, breed.length * 5)}
            lengthAdjust="spacingAndGlyphs"
          >
            {breed}
          </text>
        )}
      </g>
    </svg>
  );
}

export function AdminShopDrafts() {
  const [drafts, setDrafts] = useState<ShopDraft[]>([]);
  const [revision, setRevision] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [owner, setOwner] = useState("Martin");
  const [dog, setDog] = useState("Neo");
  const [breed, setBreed] = useState("Labrador");
  const [color, setColor] = useState("#173c2c");
  const [photo, setPhoto] = useState("");
  const selected = drafts.find((item) => item.id === active);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/eshop", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = (await response.json()) as { drafts: ShopDraft[]; revision: string | null };
        if (!cancelled) {
          setDrafts(data.drafts);
          setRevision(data.revision);
          setActive(data.drafts.find((d) => !d.archived)?.id ?? data.drafts[0]?.id ?? null);
          setState("ready");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState("failed");
          setMessage("Katalóg sa nepodarilo načítať.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo);
    },
    [photo],
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function change(patch: Partial<ShopDraft>) {
    setDrafts((old) => old.map((item) => (item.id === active ? { ...item, ...patch } : item)));
    setDirty(true);
    setMessage("");
  }
  function add() {
    const item = blank();
    setDrafts((old) => [...old, item]);
    setActive(item.id);
    setDirty(true);
    setMessage("");
  }
  async function save() {
    setSaving(true);
    setMessage("");
    try {
      const result = await fetch("/api/admin/eshop", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ drafts, revision }),
      });
      const data = (await result.json()) as {
        error?: string;
        drafts: ShopDraft[];
        revision: string;
      };
      if (!result.ok) throw new Error(data.error ?? "Uloženie sa nepodarilo.");
      setDrafts(data.drafts);
      setRevision(data.revision);
      setDirty(false);
      setMessage("Koncepty uložené. Obchod zostáva neverejný.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Uloženie sa nepodarilo.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className={styles.workspace}>
      <div className={styles.notice}>
        <strong>🔒 Neverejná príprava</strong>
        <span>
          Žiadne verejné stránky, platby ani objednávky. Plánovaná platba: Stripe (EUR), výroba:
          Printify alebo Printful. Ceny sú pracovné návrhy.
        </span>
      </div>
      {state !== "ready" ? (
        <p role="status">{state === "loading" ? "Načítavam koncepty…" : message}</p>
      ) : (
        <>
          <div className={styles.toolbar}>
            <div>
              <strong>{drafts.filter((d) => !d.archived).length} konceptov</strong>
              <small> · {drafts.filter((d) => d.archived).length} archivovaných</small>
            </div>
            <div className={styles.buttons}>
              <button
                type="button"
                className={styles.secondary}
                disabled={saving || drafts.length >= 100}
                onClick={add}
              >
                + Nový koncept
              </button>
              <button type="button" disabled={saving || !dirty} onClick={save}>
                {saving ? "Ukladám…" : "Uložiť koncepty"}
              </button>
            </div>
          </div>
          {message && (
            <p role="status" className={styles.message}>
              {message}
            </p>
          )}
          <div className={styles.columns}>
            <div className={styles.list} aria-label="Koncepty produktov">
              {drafts.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={styles.item}
                  aria-pressed={active === d.id}
                  onClick={() => setActive(d.id)}
                >
                  <span>
                    <strong>{d.title}</strong>
                    <small>
                      {SHOP_KIND_LABELS[d.kind]} · {d.archived ? "Archív" : "Koncept"}
                    </small>
                  </span>
                  <b>{formatPrice(d.priceCents)}</b>
                </button>
              ))}
            </div>
            {selected ? (
              <div className={styles.editor}>
                <h2>Vlastnosti produktu</h2>
                <fieldset disabled={saving} className={styles.fields}>
                  <label>
                    Názov
                    <input
                      value={selected.title}
                      maxLength={100}
                      onChange={(e) => change({ title: e.target.value })}
                    />
                  </label>
                  <label>
                    Text motívu
                    <input
                      value={selected.slogan}
                      maxLength={80}
                      onChange={(e) => change({ slogan: e.target.value })}
                    />
                  </label>
                  <label>
                    Produkt
                    <select
                      value={selected.kind}
                      onChange={(e) => change({ kind: e.target.value as ShopKind })}
                    >
                      {SHOP_KINDS.map((k) => (
                        <option value={k} key={k}>
                          {SHOP_KIND_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Cena (EUR)
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="1000"
                      value={selected.priceCents / 100}
                      onChange={(e) =>
                        change({ priceCents: Math.round(Number(e.target.value) * 100) })
                      }
                    />
                  </label>
                  <label>
                    Výrobca
                    <select
                      value={selected.supplier}
                      onChange={(e) => change({ supplier: e.target.value as ShopSupplier })}
                    >
                      {SHOP_SUPPLIERS.map((s) => (
                        <option key={s} value={s}>
                          {SHOP_SUPPLIER_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Personalizácia
                    <select
                      value={selected.personalization}
                      onChange={(e) =>
                        change({
                          personalization:
                            e.target.value === "names-photo" ? "names-photo" : "names",
                        })
                      }
                    >
                      <option value="names">Mená a plemeno</option>
                      <option value="names-photo">Mená, plemeno a fotka</option>
                    </select>
                  </label>
                  <label className={styles.full}>
                    Pracovné poznámky ku grafike
                    <textarea
                      rows={3}
                      maxLength={1000}
                      value={selected.designNotes}
                      onChange={(e) => change({ designNotes: e.target.value })}
                    />
                  </label>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => change({ archived: !selected.archived })}
                  >
                    {selected.archived ? "Obnoviť koncept" : "Archivovať koncept"}
                  </button>
                </fieldset>
              </div>
            ) : (
              <div className={styles.editor}>Vyber alebo vytvor koncept.</div>
            )}
            {selected && (
              <div className={styles.preview}>
                <h2>Náhľad obchodu</h2>
                <small>Ilustračný, nie tlačová grafika</small>
                <ProductPreview
                  draft={selected}
                  owner={owner}
                  dog={dog}
                  breed={breed}
                  color={color}
                  photo={photo}
                />
                <strong>{formatPrice(selected.priceCents)}</strong>
                <div className={styles.fields}>
                  <label>
                    Tvoje meno
                    <input
                      maxLength={25}
                      value={owner}
                      onChange={(e) => setOwner(e.target.value)}
                    />
                  </label>
                  <label>
                    Meno psa
                    <input maxLength={25} value={dog} onChange={(e) => setDog(e.target.value)} />
                  </label>
                  <label>
                    Plemeno (text v náhľade)
                    <input
                      maxLength={30}
                      value={breed}
                      onChange={(e) => setBreed(e.target.value)}
                    />
                  </label>
                  <label>
                    Farba
                    <select value={color} onChange={(e) => setColor(e.target.value)}>
                      <option value="#173c2c">Lesná zelená</option>
                      <option value="#242a27">Čierna</option>
                      <option value="#eee8d8">Krémová</option>
                    </select>
                  </label>
                  {selected.personalization === "names-photo" && (
                    <label className={styles.full}>
                      Skúšobná fotka (iba v prehliadači)
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (
                            file &&
                            /^image\/(png|jpeg|webp)$/.test(file.type) &&
                            file.size <= 8 * 1024 * 1024
                          )
                            setPhoto(URL.createObjectURL(file));
                          else setPhoto("");
                        }}
                      />
                    </label>
                  )}
                </div>
                <p>Platba a výroba sú vypnuté. Neskôr pripojíme vybraného partnera.</p>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
