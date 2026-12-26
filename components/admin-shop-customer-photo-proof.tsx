"use client";
import { useEffect, useRef, useState } from "react";
import {
  MAX_PROOF_BYTES,
  proofNames,
  validProofDimensions,
} from "@/lib/shop-private-personalization";
import {
  CUSTOMER_PHOTO_INKS,
  customerPhotoArtboard,
  customerPhotoCrop,
  customerPhotoQuality,
  type CustomerPhotoInk,
  type CustomerPhotoShape,
} from "@/lib/shop-private-photo";
import styles from "./admin-shop-customer-photo-proof.module.css";

const allowed = ["image/jpeg", "image/png", "image/webp"];
const initialCrop = { zoom: 1, x: 50, y: 50 };
type Crop = typeof initialCrop;

function drawPhotoMotif(
  canvas: HTMLCanvasElement,
  bitmap: ImageBitmap,
  crop: Crop,
  shape: CustomerPhotoShape,
  ink: CustomerPhotoInk,
  names: string,
  photoPixels: number,
) {
  const artboard = customerPhotoArtboard(photoPixels);
  canvas.width = artboard.width;
  canvas.height = artboard.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Náhľad sa nepodarilo vykresliť.");
  ctx.scale(artboard.scale, artboard.scale);
  const square = customerPhotoCrop(bitmap.width, bitmap.height, crop.zoom, crop.x, crop.y);
  ctx.save();
  ctx.beginPath();
  if (shape === "round") ctx.arc(240, 222, 194, 0, Math.PI * 2);
  else ctx.rect(46, 28, 388, 388);
  ctx.clip();
  ctx.drawImage(bitmap, square.left, square.top, square.size, square.size, 46, 28, 388, 388);
  ctx.restore();
  ctx.fillStyle = CUSTOMER_PHOTO_INKS[ink];
  ctx.font = "bold 30px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Scale down the whole text instead of clipping the names.
  const measured = ctx.measureText(names).width;
  if (measured > 420) ctx.font = `bold ${(30 * 420) / measured}px Georgia, serif`;
  if (names) ctx.fillText(names, 240, 476);
}

export function ShopCustomerPhotoProof({
  dog,
  owner,
  demoPreview,
  adminPreview,
}: {
  dog: string;
  owner: string;
  adminPreview?: (preview: string | null) => void;
  demoPreview?: (preview: string | null) => void;
}) {
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [crop, setCrop] = useState(initialCrop);
  const [shape, setShape] = useState<CustomerPhotoShape>("round");
  const [ink, setInk] = useState<CustomerPhotoInk>("forest");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const names = proofNames(owner, dog);
  const quality = bitmap
    ? customerPhotoQuality(
        customerPhotoCrop(bitmap.width, bitmap.height, crop.zoom, crop.x, crop.y).size,
      )
    : null;
  useEffect(
    () => () => {
      request.current += 1;
    },
    [],
  );
  useEffect(() => () => bitmap?.close(), [bitmap]);

  function remove() {
    request.current += 1;
    setBitmap(null);
    demoPreview?.(null);
    adminPreview?.(null);
    setCrop(initialCrop);
    setError("");
    setLoading(false);
    setExporting(false);
    if (input.current) input.current.value = "";
  }

  async function upload(file?: File) {
    if (!file) return;
    remove();
    if (!allowed.includes(file.type) || !file.size || file.size > MAX_PROOF_BYTES) {
      setError(
        /heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name)
          ? "Formát HEIC/HEIF zatiaľ nepodporujeme. Z iPhonu vyberte alebo uložte fotografiu ako JPG."
          : "Vyberte JPG, PNG alebo WebP do 8 MB.",
      );
      return;
    }
    const token = request.current;
    setLoading(true);
    try {
      // Decode locally; no object URL, upload, storage or external service.
      const decoded = await createImageBitmap(file);
      if (token !== request.current) {
        decoded.close();
        return;
      }
      if (!validProofDimensions(decoded.width, decoded.height)) {
        decoded.close();
        setError("Fotografia musí mať aspoň 128 × 128 px, najviac 7 000 px na stranu a 25 Mpx.");
        return;
      }
      setBitmap(decoded);
    } catch {
      if (token === request.current)
        setError("Fotografiu sa nepodarilo otvoriť. Skúste iný JPG, PNG alebo WebP.");
    } finally {
      if (token === request.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (!canvas.current || !bitmap) return;
    let active = true;
    try {
      drawPhotoMotif(canvas.current, bitmap, crop, shape, ink, names, 388);
      demoPreview?.(canvas.current.toDataURL("image/png"));
      adminPreview?.(quality?.canExport ? canvas.current.toDataURL("image/png") : null);
    } catch {
      queueMicrotask(() => {
        if (active) adminPreview?.(null);
        if (active) setError("Náhľad sa nepodarilo vykresliť.");
      });
    }
    return () => {
      active = false;
    };
  }, [bitmap, crop, shape, ink, names, demoPreview, adminPreview, quality?.canExport]);

  async function exportPng() {
    if (!bitmap || !quality?.canExport || exporting) return;
    const token = request.current;
    setExporting(true);
    setError("");
    try {
      const output = document.createElement("canvas");
      drawPhotoMotif(output, bitmap, crop, shape, ink, names, quality.exportPixels);
      const blob = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, "image/png"));
      if (token !== request.current) return;
      if (!blob) throw Error("PNG sa nepodarilo vytvoriť.");
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "psipedia-pracovny-fotomotiv.png";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      if (token === request.current) setError("PNG sa nepodarilo vytvoriť.");
    } finally {
      if (token === request.current) setExporting(false);
    }
  }

  return (
    <section className={styles.proof} aria-label="Personalizácia vlastnou fotografiou">
      <strong>Vlastná fotografia psa</strong>
      <p>Vyberte obľúbenú fotku, nastavte výrez a skontrolujte motív s menom.</p>
      <label className={styles.upload}>
        Nahrať fotku psa
        <input
          ref={input}
          type="file"
          accept={allowed.join(",")}
          onChange={(e) => void upload(e.target.files?.[0])}
        />
        <small>JPG, PNG, WebP · do 8 MB</small>
      </label>
      {loading && <p role="status">Načítavam fotografiu…</p>}
      {error && <p role="alert">{error}</p>}
      {bitmap && (
        <>
          <canvas
            ref={canvas}
            width={480}
            height={560}
            className={ink === "white" ? styles.darkCanvas : undefined}
            role="img"
            aria-label="Živý náhľad fotografie a mena"
          />
          <div className={styles.options}>
            <label>
              Tvar fotografie
              <select
                value={shape}
                onChange={(e) => setShape(e.target.value === "square" ? "square" : "round")}
              >
                <option value="round">Kruh</option>
                <option value="square">Štvorec</option>
              </select>
            </label>
            <label>
              Farba mena
              <select
                value={ink}
                onChange={(e) => {
                  const value = e.target.value;
                  setInk(value === "white" || value === "black" ? value : "forest");
                }}
              >
                <option value="forest">Tmavozelená</option>
                <option value="black">Čierna</option>
                <option value="white">Biela</option>
              </select>
            </label>
          </div>
          <div className={styles.controls}>
            {(
              [
                ["zoom", "Priblíženie", 1, 3, 0.05],
                ["x", "Vodorovný posun", 0, 100, 1],
                ["y", "Zvislý posun", 0, 100, 1],
              ] as const
            ).map(([key, title, min, max, step]) => (
              <label key={key}>
                {title}
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={crop[key]}
                  onChange={(e) => setCrop((old) => ({ ...old, [key]: Number(e.target.value) }))}
                />
              </label>
            ))}
          </div>
          <div className={styles.actions}>
            <button type="button" onClick={() => setCrop(initialCrop)}>
              Obnoviť výrez
            </button>
            <button type="button" onClick={remove}>
              Odstrániť fotku
            </button>
          </div>
          {quality && (
            <div className={styles.quality}>
              <p>
                Rozlíšenie výrezu:{" "}
                <strong>
                  {quality.pixels} × {quality.pixels} px
                </strong>
              </p>
              {quality.canExport ? (
                <p>
                  Pri 300 DPI je šírka fotografie približne{" "}
                  {quality.centimetersAt300Dpi.toLocaleString("sk-SK")} cm. Tlačovú plochu
                  konkrétneho produktu treba overiť.
                </p>
              ) : (
                <p>
                  {demoPreview
                    ? "Výrez má menej než 600 px. Pre kvalitnejší pracovný náhľad vyberte väčší originál alebo oddiaľte fotografiu."
                    : "Výrez má menej než 600 px. Oddiaľte fotografiu alebo vyberte väčší originál, aby ste mohli stiahnuť pracovný motív."}
                </p>
              )}
              {!demoPreview && (
                <button
                  type="button"
                  disabled={!quality.canExport || exporting}
                  onClick={() => void exportPng()}
                >
                  {exporting ? "Pripravujem PNG…" : "Stiahnuť pracovný PNG"}
                </button>
              )}
              {!demoPreview && (
                <small>
                  Transparentné pozadie, bez zväčšovania pôvodnej fotografie. Nie je to schválený
                  výrobný súbor.
                </small>
              )}
            </div>
          )}
        </>
      )}
      <p>
        {demoPreview
          ? "Fotografia a výrez zostávajú v pamäti tohto náhľadu. Nikam sa neposielajú a obnovením stránky sa odstránia. Ide o simuláciu, nie výrobný súbor."
          : "Fotografia zostane iba v tomto okne. V košíku uvidíte pracovný náhľad, do záznamu objednávky sa neuloží. Stiahnutý PNG je pracovný motív, nie maketa dodávateľa. Nič sa neodosiela na výrobu."}
      </p>
    </section>
  );
}
