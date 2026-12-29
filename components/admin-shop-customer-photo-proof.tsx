"use client";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { proofNames, clampProof, validProofDimensions } from "@/lib/shop-private-personalization";
import {
  CUSTOMER_PHOTO_INKS,
  customerPhotoArtboard,
  customerPhotoCrop,
  customerPhotoQuality,
  panCustomerPhoto,
  type CustomerPhotoInk,
  type CustomerPhotoShape,
} from "@/lib/shop-private-photo";
import styles from "./admin-shop-customer-photo-proof.module.css";

const allowed = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const MAX_LOCAL_PHOTO_BYTES = 20 * 1024 * 1024;
type DecodedPhoto = { source: CanvasImageSource; width: number; height: number; close: () => void };
function isPhotoFile(file: File) {
  return (
    allowed.includes(file.type.toLowerCase()) ||
    ((!file.type || file.type === "application/octet-stream") &&
      /\.(jpe?g|png|webp|hei[cf])$/i.test(file.name))
  );
}
async function decodePhoto(file: File): Promise<DecodedPhoto> {
  // Safari/iOS can decode images through its native image element even when
  // createImageBitmap is unavailable or rejects a supported camera format.
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width && bitmap.height)
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          close: () => bitmap.close(),
        };
      bitmap.close();
    } catch {
      /* try the image-element decoder instead */
    }
  }
  // The private share page permits data: but intentionally blocks blob: images.
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(Error("FileReader"));
    reader.onerror = () => reject(Error("FileReader"));
    reader.onabort = () => reject(Error("FileReader aborted"));
    const ext = file.name.split(".").pop()?.toLowerCase();
    const mime =
      ext === "jpg" || ext === "jpeg"
        ? "image/jpeg"
        : ext && ["png", "webp", "heic", "heif"].includes(ext)
          ? "image/" + ext
          : "";
    reader.readAsDataURL(
      allowed.includes(file.type.toLowerCase()) ? file : file.slice(0, file.size, mime),
    );
  });
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(Error("Image decode"));
    image.src = data;
  });
  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    close: () => {
      image.onload = null;
      image.onerror = null;
      image.removeAttribute("src");
    },
  };
}
const initialCrop = { zoom: 1, x: 50, y: 50 };
type Crop = typeof initialCrop;

function drawPhotoMotif(
  canvas: HTMLCanvasElement,
  bitmap: DecodedPhoto,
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
  ctx.drawImage(bitmap.source, square.left, square.top, square.size, square.size, 46, 28, 388, 388);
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
  productImage,
}: {
  dog: string;
  owner: string;
  adminPreview?: (preview: string | null) => void;
  demoPreview?: (preview: string | null) => void;
  productImage?: string;
}) {
  const [bitmap, setBitmap] = useState<DecodedPhoto | null>(null);
  const [crop, setCrop] = useState(initialCrop);
  const [shape, setShape] = useState<CustomerPhotoShape>("round");
  const [ink, setInk] = useState<CustomerPhotoInk>("forest");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [filename, setFilename] = useState("");
  const [motif, setMotif] = useState<string | null>(null);
  const [showProduct, setShowProduct] = useState(true);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const [failedProductImage, setFailedProductImage] = useState("");
  const productImageError = failedProductImage === productImage;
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

  function remove(clearInput = true) {
    request.current += 1;
    setBitmap(null);
    setFilename("");
    setMotif(null);
    pointers.current.clear();
    demoPreview?.(null);
    adminPreview?.(null);
    setCrop(initialCrop);
    setError("");
    setLoading(false);
    setExporting(false);
    if (clearInput && input.current) input.current.value = "";
  }

  async function upload(file?: File) {
    if (!file) return;
    remove(false);
    if (!isPhotoFile(file) || !file.size || file.size > MAX_LOCAL_PHOTO_BYTES) {
      setError("Vyberte fotografiu JPG, PNG, WebP alebo HEIC/HEIF do 20 MB.");
      if (input.current) input.current.value = "";
      return;
    }
    const token = request.current;
    setLoading(true);
    try {
      // Decode locally; no upload, storage or external service.
      const decoded = await decodePhoto(file);
      if (token !== request.current) {
        decoded.close();
        return;
      }
      if (!validProofDimensions(decoded.width, decoded.height)) {
        decoded.close();
        if (input.current) input.current.value = "";
        setError("Fotografia musí mať aspoň 128 × 128 px, najviac 7 000 px na stranu a 25 Mpx.");
        return;
      }
      setBitmap(decoded);
      setFilename(file.name);
    } catch {
      if (token === request.current) {
        if (input.current) input.current.value = "";
        setError(
          /heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name)
            ? "Tento prehliadač nedokázal otvoriť HEIC/HEIF. Skúste fotku uložiť ako JPG a vybrať ju znova."
            : "Fotografiu sa nepodarilo otvoriť. Skúste iný JPG, PNG alebo WebP.",
        );
      }
    } finally {
      if (token === request.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (!canvas.current || !bitmap) return;
    let active = true;
    try {
      drawPhotoMotif(canvas.current, bitmap, crop, shape, ink, names, 388);
      const rendered = canvas.current.toDataURL("image/png");
      queueMicrotask(() => {
        if (active) setMotif(rendered);
      });
      const ready = quality?.canExport ? rendered : null;
      demoPreview?.(ready);
      adminPreview?.(ready);
    } catch {
      queueMicrotask(() => {
        if (active) {
          adminPreview?.(null);
          demoPreview?.(null);
          setMotif(null);
        }
        if (active) setError("Náhľad sa nepodarilo vykresliť.");
      });
    }
    return () => {
      active = false;
    };
  }, [bitmap, crop, shape, ink, names, demoPreview, adminPreview, quality?.canExport]);

  function pointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (!bitmap || (event.pointerType === "mouse" && event.button !== 0)) return;
    if (pointers.current.size >= 2) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  function pointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous || !bitmap) return;
    const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1];
    const next = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, next);
    const display = (event.currentTarget.getBoundingClientRect().width * 388) / 480;
    const oldDistance = other ? Math.hypot(previous.x - other.x, previous.y - other.y) : 0;
    const newDistance = other ? Math.hypot(next.x - other.x, next.y - other.y) : 0;
    setCrop((old) => {
      const zoom =
        oldDistance > 4 ? clampProof((old.zoom * newDistance) / oldDistance, 1, 3) : old.zoom;
      const divisor = other ? 2 : 1;
      return panCustomerPhoto(
        bitmap.width,
        bitmap.height,
        { ...old, zoom },
        (next.x - previous.x) / divisor,
        (next.y - previous.y) / divisor,
        display,
      );
    });
  }
  function pointerEnd(event: PointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(event.pointerId);
  }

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
          accept={allowed.join(",") + ",.jpg,.jpeg,.png,.webp,.heic,.heif"}
          onChange={(e) => void upload(e.target.files?.[0])}
        />
        <small>JPG, PNG, WebP, HEIC (podľa zariadenia) · do 20 MB</small>
      </label>
      {loading && <p role="status">Načítavam fotografiu…</p>}
      {error && <p role="alert">{error}</p>}
      {bitmap && (
        <>
          <p role="status" className={styles.loaded}>
            Fotografia načítaná: {filename}
          </p>
          <p id="photo-drag-help">
            Posúvajte fotografiu prstom alebo myšou. Dvoma prstami ju priblížte; môžete použiť aj
            posuvníky.
          </p>
          <canvas
            ref={canvas}
            width={480}
            height={560}
            className={ink === "white" ? styles.darkCanvas : undefined}
            role="img"
            aria-label="Živý náhľad fotografie a mena"
            aria-describedby="photo-drag-help"
            onPointerDown={pointerDown}
            onPointerMove={pointerMove}
            onPointerUp={pointerEnd}
            onPointerCancel={pointerEnd}
            onLostPointerCapture={pointerEnd}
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
            <button type="button" onClick={() => remove()}>
              Odstrániť fotku
            </button>
          </div>
          {productImage && motif && (
            <details
              className={styles.productProof}
              open={showProduct}
              onToggle={(e) => setShowProduct(e.currentTarget.open)}
            >
              <summary>Vyskúšať orientačný náhľad na produkte</summary>
              {!productImageError && showProduct && (
                <div className={styles.productStage}>
                  {/* Supplier photo stays unchanged. This overlay is only illustrative. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    key={productImage}
                    src={productImage}
                    alt="Pôvodná fotografia produktu"
                    onError={() => setFailedProductImage(productImage)}
                    referrerPolicy="no-referrer"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className={styles.motifOverlay} src={motif} alt="Orientačný fotomotív" />
                </div>
              )}
              {productImageError && <p>Náhľad dodávateľa nie je dostupný.</p>}
              <small>Ilustračné umiestnenie výrezu, nie presná potlač dodávateľa.</small>
            </details>
          )}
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
