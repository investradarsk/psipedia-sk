"use client";
import { useEffect, useRef, useState } from "react";
import type { ShopPreviewProduct } from "@/lib/shop-supplier-preview";
import {
  clampProof,
  defaultProofTemplate,
  MAX_PROOF_BYTES,
  proofKey,
  proofNames,
  proofTextGeometry,
  validProofDimensions,
  type ProofTemplate,
} from "@/lib/shop-private-personalization";
import styles from "./admin-shop-personalization-proof.module.css";

export type ProofTemplates = Record<string, ProofTemplate>;
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(Error("Obrázok sa nepodarilo načítať."));
    image.src = src;
  });
}
function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(Error("Neplatný súbor."));
    reader.onerror = () => reject(Error("Súbor sa nepodarilo načítať."));
    reader.readAsDataURL(file);
  });
}
function draw(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement | null,
  template: ProofTemplate | null,
  text: string,
  full = false,
) {
  const w = template?.width ?? 600,
    h = template?.height ?? 420,
    ratio = full ? 1 : Math.min(1, 640 / w, 540 / h);
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (image) ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const geom = proofTextGeometry(
    canvas.width,
    canvas.height,
    template ?? { x: 50, y: 55, size: 11 },
  );
  const font = template?.font ?? "bold",
    face = font === "serif" ? "Georgia, serif" : "Arial, sans-serif";
  const setFont = (size: number) => {
    ctx.font = `${font === "bold" ? 700 : 400} ${size}px ${face}`;
  };
  setFont(geom.size);
  const measured = ctx.measureText(text).width;
  if (measured > geom.maxWidth) setFont((geom.size * geom.maxWidth) / measured);
  ctx.fillStyle = template?.color ?? "#174d3a";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (text) ctx.fillText(text, geom.x, geom.y, geom.maxWidth);
}
export function ShopPersonalizationProof({
  template,
  owner,
  dog,
  allowExport = false,
}: {
  template?: ProofTemplate;
  owner: string;
  dog: string;
  allowExport?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cachedImage = useRef<{ src: string; promise: Promise<HTMLImageElement> } | null>(null);
  const [error, setError] = useState("");
  const names = proofNames(owner, dog);
  const color = template?.color ?? "#174d3a";
  const rgb = Number.parseInt(color.slice(1), 16);
  const light =
    0.299 * ((rgb >> 16) & 255) + 0.587 * ((rgb >> 8) & 255) + 0.114 * (rgb & 255) > 160;
  useEffect(() => {
    let active = true;
    async function render() {
      try {
        if (template && cachedImage.current?.src !== template.image)
          cachedImage.current = { src: template.image, promise: loadImage(template.image) };
        if (!template) cachedImage.current = null;
        const image = cachedImage.current ? await cachedImage.current.promise : null;
        if (active && ref.current) {
          draw(ref.current, image, template ?? null, names);
          setError("");
        }
      } catch {
        if (active) setError("Náhľad grafiky sa nepodarilo vykresliť.");
      }
    }
    void render();
    return () => {
      active = false;
    };
  }, [template, names]);
  async function exportPng() {
    if (!template || template.previewOnly || !names) return;
    try {
      const img = await loadImage(template.image),
        canvas = document.createElement("canvas");
      draw(canvas, img, template, names, true);
      canvas.toBlob((blob) => {
        if (!blob) {
          setError("PNG sa nepodarilo vytvoriť.");
          return;
        }
        const url = URL.createObjectURL(blob),
          a = document.createElement("a");
        a.href = url;
        a.download = "psipedia-pracovny-nahlad-potlace.png";
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, "image/png");
    } catch {
      setError("Export sa nepodaril.");
    }
  }
  return (
    <section className={styles.proof} aria-label="Živý náhľad personalizácie">
      <strong>
        {template ? "Pracovný náhľad potlače" : "Náhľad textu bez grafického podkladu"}
      </strong>
      <div className={styles.canvasWrap + (light ? " " + styles.darkCanvas : "")}>
        <canvas
          ref={ref}
          role="img"
          aria-label={names ? "Náhľad textu " + names : "Náhľad bez mena"}
        />
      </div>
      <p>
        {template
          ? `Podklad: ${template.width} × ${template.height} px. ${template.previewOnly ? "Originálny motív v nízkom rozlíšení; na export treba nahrať čistý výrobný podklad." : "Rozloženie a farbu treba overiť podľa tlačovej plochy dodávateľa."}`
          : "K tomuto produktu ešte nie je priradený čistý tlačový podklad. Fotografia dodávateľa sa nemení."}
      </p>
      {error && <p role="alert">{error}</p>}
      {allowExport && template && !template.previewOnly && (
        <button type="button" disabled={!names} onClick={() => void exportPng()}>
          Stiahnuť pracovný PNG náhľad
        </button>
      )}
    </section>
  );
}
export function AdminShopProofEditor({
  products,
  templates,
  onChange,
}: {
  products: readonly ShopPreviewProduct[];
  templates: ProofTemplates;
  onChange: (key: string, value: ProofTemplate | null) => void;
}) {
  const [selected, setSelected] = useState("");
  const [owner, setOwner] = useState("Martin"),
    [dog, setDog] = useState("Neo");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const selectedProduct =
    products.find((product) => proofKey(product.supplier, product.id) === selected) ?? products[0];
  const key = selectedProduct ? proofKey(selectedProduct.supplier, selectedProduct.id) : "";
  const template = templates[key];
  async function upload(file: File | undefined, productKey: string) {
    if (!file || !productKey || busy) return;
    setError("");
    if (!templates[productKey] && Object.keys(templates).length >= 8) {
      setError("Najviac 8 dočasných podkladov. Odstráň niektorý existujúci.");
      return;
    }
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size > MAX_PROOF_BYTES) {
      setError("Vyber PNG alebo JPG do 8 MB.");
      return;
    }
    setBusy(true);
    try {
      const src = await readFile(file);
      const total = Object.entries(templates)
        .filter(([id]) => id !== productKey)
        .reduce((sum, [, item]) => sum + item.image.length, src.length);
      if (total > 32 * 1024 * 1024)
        throw Error("Limit dočasných podkladov je 32 MB. Odstráň niektorý existujúci.");
      const img = await loadImage(src);
      if (!validProofDimensions(img.naturalWidth, img.naturalHeight))
        throw Error("Podklad musí mať aspoň 128 × 128 px, najviac 7 000 px na stranu a 25 Mpx.");
      onChange(
        productKey,
        defaultProofTemplate(file.name, src, img.naturalWidth, img.naturalHeight),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Podklad sa nepodarilo načítať.");
    } finally {
      setBusy(false);
    }
  }
  function update(patch: Partial<ProofTemplate>) {
    if (template) onChange(key, { ...template, ...patch });
  }
  return (
    <details className={styles.panel}>
      <summary>Personalizácia · editor náhľadu potlače</summary>
      <p>
        Priraď čistý tlačový podklad ku konkrétnemu produktu. Pracuje iba v pamäti prehliadača; po
        obnovení zmizne. PNG je kandidát na kontrolu, nie schválený výrobný súbor. Nič sa neposiela
        dodávateľom.
      </p>
      {!products.length ? (
        <p>Žiadny produkt nie je dostupný.</p>
      ) : (
        <>
          <label>
            Produkt pre tlačový podklad
            <select
              value={key}
              disabled={busy}
              onChange={(event) => {
                setSelected(event.target.value);
                setError("");
              }}
            >
              {products.map((product) => (
                <option
                  key={proofKey(product.supplier, product.id)}
                  value={proofKey(product.supplier, product.id)}
                >
                  {product.title} · {product.supplier}
                </option>
              ))}
            </select>
          </label>
          <label>
            Čistý podklad (PNG alebo JPG)
            <input
              type="file"
              aria-label="Čistý podklad (PNG alebo JPG)"
              accept="image/png,image/jpeg"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void upload(file, key);
              }}
            />
          </label>
          {busy && <p role="status">Načítavam podklad…</p>}
          {error && <p role="alert">{error}</p>}
          {template && (
            <>
              <p>Podklad: {template.name}</p>
              <div className={styles.settings}>
                <label>
                  Vodorovná poloha ({template.x} %)
                  <input
                    type="range"
                    min={10}
                    max={90}
                    value={template.x}
                    onChange={(event) =>
                      update({ x: clampProof(Number(event.target.value), 10, 90) })
                    }
                  />
                </label>
                <label>
                  Zvislá poloha ({template.y} %)
                  <input
                    type="range"
                    min={10}
                    max={97}
                    value={template.y}
                    onChange={(event) =>
                      update({ y: clampProof(Number(event.target.value), 10, 97) })
                    }
                  />
                </label>
                <label>
                  Veľkosť textu ({template.size} %)
                  <input
                    type="range"
                    min={3}
                    max={18}
                    value={template.size}
                    onChange={(event) =>
                      update({ size: clampProof(Number(event.target.value), 3, 18) })
                    }
                  />
                </label>
                <label>
                  Farba textu
                  <input
                    type="color"
                    value={template.color}
                    onChange={(event) => update({ color: event.target.value })}
                  />
                </label>
                <label>
                  Písmo
                  <select
                    value={template.font}
                    onChange={(event) =>
                      update({ font: event.target.value as ProofTemplate["font"] })
                    }
                  >
                    <option value="bold">Tučné</option>
                    <option value="sans">Bez pätiek</option>
                    <option value="serif">Pätkové</option>
                  </select>
                </label>
              </div>
              <button type="button" onClick={() => onChange(key, null)}>
                Odstrániť dočasný podklad
              </button>
            </>
          )}
          <div className={styles.settings}>
            <label>
              Skúšobné meno majiteľa
              <input
                maxLength={25}
                value={owner}
                onChange={(event) => setOwner(event.target.value)}
              />
            </label>
            <label>
              Skúšobné meno psa
              <input maxLength={25} value={dog} onChange={(event) => setDog(event.target.value)} />
            </label>
          </div>
          <ShopPersonalizationProof template={template} owner={owner} dog={dog} allowExport />
        </>
      )}
    </details>
  );
}
