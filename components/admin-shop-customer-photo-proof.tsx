"use client";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { proofNames, clampProof } from "@/lib/shop-private-personalization";
import {
  CUSTOMER_PHOTO_INKS,
  clearPhotoBackground,
  customerPhotoArtboard,
  customerPhotoCrop,
  customerPhotoQuality,
  panCustomerPhoto,
  type CustomerPhotoInk,
  type CustomerPhotoShape,
  type PreparePhotoDraft,
  localPhotoWorkingDimensions,
} from "@/lib/shop-private-photo";
import styles from "./admin-shop-customer-photo-proof.module.css";
import type { PrintfulPhotoArea } from "@/lib/shop-printful-photo-area";
import {
  supplierDraftLayout,
  type PhotoAreaResult,
  type PrintifyPhotoArea,
} from "@/lib/shop-printify-photo-area";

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

const fonts = { classic: "Georgia, serif", clean: "Arial, sans-serif", type: "monospace" };
type Design = { font: keyof typeof fonts; above: boolean; clear: boolean };
export type SavedPhotoDesign = {
  file: File;
  crop: Crop;
  shape: CustomerPhotoShape;
  ink: CustomerPhotoInk;
  design: Design;
  preview: string;
};
function drawPhotoMotif(
  canvas: HTMLCanvasElement,
  bitmap: DecodedPhoto,
  crop: Crop,
  shape: CustomerPhotoShape,
  ink: CustomerPhotoInk,
  names: string,
  photoPixels: number,
  design: Design,
) {
  const artboard = customerPhotoArtboard(photoPixels);
  canvas.width = artboard.width;
  canvas.height = artboard.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Náhľad sa nepodarilo vykresliť.");
  ctx.scale(artboard.scale, artboard.scale);
  const square = customerPhotoCrop(bitmap.width, bitmap.height, crop.zoom, crop.x, crop.y);
  let cutout: HTMLCanvasElement | undefined;
  if (design.clear) {
    const n = Math.min(2400,Math.round(photoPixels));
    cutout = document.createElement("canvas");
    cutout.width = cutout.height = n;
    const layer = cutout.getContext("2d");
    if (!layer) throw Error("canvas");
    layer.drawImage(bitmap.source,square.left,square.top,square.size,square.size,0,0,n,n);
    const pixels = layer.getImageData(0,0,n,n);
    if (!clearPhotoBackground(pixels.data,n)) throw Error("background");
    layer.putImageData(pixels,0,0);
  }
  ctx.save();
  if (design.above) ctx.translate(0, 88);
  ctx.beginPath();
  if (shape === "round") ctx.arc(240, 222, 194, 0, Math.PI * 2);
  else ctx.rect(46, 28, 388, 388);
  ctx.clip();
  if (cutout) ctx.drawImage(cutout,46,28,388,388);
  else ctx.drawImage(bitmap.source, square.left, square.top, square.size, square.size, 46, 28, 388, 388);
  ctx.restore();
  ctx.fillStyle = CUSTOMER_PHOTO_INKS[ink];
  ctx.font = "bold 30px " + fonts[design.font];
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Scale down the whole text instead of clipping the names.
  const measured = ctx.measureText(names).width;
  if (measured > 420) ctx.font = `bold ${(30 * 420) / measured}px ${fonts[design.font]}`;
  if (names) ctx.fillText(names, 240, design.above ? 56 : 476);
}

export function ShopCustomerPhotoProof({
  dog,
  owner,
  demoPreview,
  adminPreview,
  productImage,
  supplierTarget,
  prepareDraftRef,
  profile,
}: {
  profile?: { saved?: SavedPhotoDesign; name?: string; save: (saved: SavedPhotoDesign) => void; apply: () => void };
  dog: string;
  owner: string;
  adminPreview?: (preview: string | null) => void;
  demoPreview?: (preview: string | null) => void;
  productImage?: string;
  supplierTarget?: { supplier: "Printify" | "Printful"; productId: string; variantId: string };
  prepareDraftRef?: { current: PreparePhotoDraft | null };
}) {
  const [design,setDesign] = useState<Design>({font:"classic",above:false,clear:false});
  const sourceFile = useRef<File | null>(null);
  const [bitmap, setBitmap] = useState<DecodedPhoto | null>(null);
  const [crop, setCrop] = useState(initialCrop);
  const [shape, setShape] = useState<CustomerPhotoShape>("round");
  const [ink, setInk] = useState<CustomerPhotoInk>("forest");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [filename, setFilename] = useState("");
  const [resized, setResized] = useState(false);
  const [motif, setMotif] = useState<string | null>(null);
  const [showProduct, setShowProduct] = useState(true);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const [failedProductImage, setFailedProductImage] = useState("");
  const productImageError = failedProductImage === productImage;
  const request = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const names = proofNames(owner, dog);
  const targetKey = supplierTarget
    ? supplierTarget.supplier + ":" + supplierTarget.productId + ":" + supplierTarget.variantId
    : "";
  const [areaLookup, setAreaLookup] = useState<{ key: string; result: PhotoAreaResult } | null>(
    null,
  );
  const [areaPending, setAreaPending] = useState("");
  const area =
    areaLookup?.key === targetKey && areaLookup.result.status === "connected"
      ? areaLookup.result
      : null;
  const draftCanvas = useRef<HTMLCanvasElement>(null);
  const [placement, setPlacement] = useState({ x: 50, y: 50 });
  const areaRevision = useRef(0);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        setAreaPending("");
        setAreaLookup(null);
      }
    });
    return () => {
      active = false;
      areaRevision.current += 1;
    };
  }, [targetKey]);
  async function checkArea() {
    if (!supplierTarget || !/^\d+$/.test(supplierTarget.variantId) || areaPending === targetKey)
      return;
    const generation = ++areaRevision.current;
    setAreaPending(targetKey);
    setPlacement({ x: 50, y: 50 });
    setAreaLookup(null);
    try {
      const response = await fetch(
        "/api/admin/eshop/" +
          supplierTarget.supplier.toLowerCase() +
          "-photo-area/" +
          encodeURIComponent(supplierTarget.productId) +
          "?variant=" +
          encodeURIComponent(supplierTarget.variantId),
        { cache: "no-store" },
      );
      const result = (await response.json()) as PhotoAreaResult;
      if (generation !== areaRevision.current) return;
      if (
        result.status === "connected" &&
        (result.productId !== supplierTarget.productId ||
          String(result.variantId) !== supplierTarget.variantId ||
          ("supplier" in result ? result.supplier : "Printify") !== supplierTarget.supplier)
      )
        throw Error("variant");
      setAreaLookup({ key: targetKey, result });
    } catch {
      if (generation === areaRevision.current)
        setAreaLookup({ key: targetKey, result: { status: "unavailable" } });
    } finally {
      if (generation === areaRevision.current) setAreaPending("");
    }
  }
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
  const layout =
    area && quality ? supplierDraftLayout(area.width, area.height, quality.pixels) : null;
  function drawSupplierDraft(
    output: HTMLCanvasElement,
    verifiedArea: PrintifyPhotoArea | PrintfulPhotoArea,
    preview: boolean,
  ) {
    if (!bitmap || !layout) throw Error("Chýba platný výrez.");
    const motifCanvas = document.createElement("canvas");
    drawPhotoMotif(
      motifCanvas,
      bitmap,
      crop,
      shape,
      ink,
      names,
      preview ? Math.min(layout.photoPixels, 388) : layout.photoPixels,
      design,
    );
    const scale = preview
      ? Math.min(1, 480 / Math.max(verifiedArea.width, verifiedArea.height))
      : 1;
    output.width = Math.max(1, Math.round(verifiedArea.width * scale));
    output.height = Math.max(1, Math.round(verifiedArea.height * scale));
    const ctx = output.getContext("2d");
    if (!ctx) throw Error("canvas");
    // Restrict movement to a conservative draft margin, not the supplier's certified safe area.
    const left =
      verifiedArea.width * 0.1 +
      ((verifiedArea.width * 0.8 - layout.motifWidth) * placement.x) / 100;
    const top =
      verifiedArea.height * 0.1 +
      ((verifiedArea.height * 0.8 - layout.motifHeight) * placement.y) / 100;
    ctx.drawImage(
      motifCanvas,
      left * scale,
      top * scale,
      layout.motifWidth * scale,
      layout.motifHeight * scale,
    );
  }
  useEffect(() => {
    if (!area || !layout || !draftCanvas.current) return;
    try {
      drawSupplierDraft(draftCanvas.current, area, true);
    } catch {
      /* The full export will report any rendering error. */
    }
    // Render only the small preview, never a large image on every drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, layout?.photoPixels, bitmap, crop, shape, ink, names, design, placement]);

  useEffect(() => {
    if (!prepareDraftRef || !bitmap || !quality?.canExport) return;
    const prepare: PreparePhotoDraft = async () => {
      const output = document.createElement("canvas");
      if (area && layout) drawSupplierDraft(output, area, false);
      else drawPhotoMotif(output, bitmap, crop, shape, ink, names, quality.exportPixels, design);
      const blob = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, "image/png"));
      if (!blob) throw Error("PNG");
      return {
        blob,
        width: output.width,
        height: output.height,
        kind:
          area && layout
            ? "supplier" in area
              ? "printful-area-draft"
              : "printify-area-draft"
            : "working",
        ...(area && layout ? { variantId: String(area.variantId), area } : {}),
        filename:
          area && layout
            ? `psipedia-navrh-${"supplier" in area ? "printful" : "printify"}-${area.productId}-${area.variantId}-${area.position}.png`
            : "psipedia-pracovny-fotomotiv.png",
      };
    };
    prepareDraftRef.current = prepare;
    return () => {
      if (prepareDraftRef.current === prepare) prepareDraftRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    prepareDraftRef,
    bitmap,
    crop,
    shape,
    ink,
    names,
    design,
    quality?.exportPixels,
    quality?.canExport,
    area,
    layout?.photoPixels,
    placement,
  ]);

  async function exportSupplierDraft() {
    if (!area || !layout || exporting) return;
    const generation = request.current;
    const areaGeneration = areaRevision.current;
    setExporting(true);
    setError("");
    try {
      const output = document.createElement("canvas");
      drawSupplierDraft(output, area, false);
      const blob = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, "image/png"));
      if (!blob) throw Error("PNG");
      if (request.current !== generation || areaRevision.current !== areaGeneration) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `psipedia-navrh-${"supplier" in area ? "printful" : "printify"}-${area.productId}-${area.variantId}-${area.position}.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      if (request.current === generation) setError("Tlačový návrh sa nepodarilo vytvoriť.");
    } finally {
      if (request.current === generation) setExporting(false);
    }
  }

  function remove(clearInput = true) {
    request.current += 1;
    sourceFile.current=null;
    setDesign(old=>({...old,clear:false}));
    setBitmap(null);
    setFilename("");
    setResized(false);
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

  // Restore on mount, never on a save or unrelated re-render.
  const initialDesign = useRef(profile?.saved);
  useEffect(() => {
    const saved = initialDesign.current;
    let active = true;
    if (saved) queueMicrotask(() => {
      if (active && !sourceFile.current && !input.current?.files?.length) void upload(saved.file, saved);
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function upload(file?: File, saved?: SavedPhotoDesign) {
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
      const working = localPhotoWorkingDimensions(decoded.width, decoded.height);
      if (!working) {
        decoded.close();
        if (input.current) input.current.value = "";
        setError("Fotografia musí mať aspoň 128 × 128 px, najviac 12 000 px na stranu a 80 Mpx.");
        return;
      }
      if (working.resized) {
        // Downsample locally once; never create a full-size canvas for a giant camera file.
        const smaller = document.createElement("canvas");
        smaller.width = working.width;
        smaller.height = working.height;
        try {
          const ctx = smaller.getContext("2d");
          if (!ctx) throw Error("canvas");
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(decoded.source, 0, 0, working.width, working.height);
        } finally {
          decoded.close();
        }
        setBitmap({
          source: smaller,
          width: working.width,
          height: working.height,
          close: () => {
            smaller.width = 0;
            smaller.height = 0;
          },
        });
        setResized(true);
      } else setBitmap(decoded);
      if (saved) {
        setCrop(saved.crop);
        setShape(saved.shape);
        setInk(saved.ink);
        setDesign(saved.design);
      }
      sourceFile.current=file;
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
      drawPhotoMotif(canvas.current, bitmap, crop, shape, ink, names, 388, design);
      const rendered = canvas.current.toDataURL("image/png");
      queueMicrotask(() => {
        if (active) { setMotif(rendered); setError(""); }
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
        if (active) setError(design.clear ? "Pozadie nie je dostatočne jednoliate. Vypnite odstránenie pozadia alebo zmeňte výrez." : "Náhľad sa nepodarilo vykresliť.");
      });
    }
    return () => {
      active = false;
    };
  }, [bitmap, crop, shape, ink, names, design, demoPreview, adminPreview, quality?.canExport]);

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
      drawPhotoMotif(output, bitmap, crop, shape, ink, names, quality.exportPixels, design);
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
      {profile?.saved && <button type="button" disabled={loading} onClick={()=>{
        profile.apply();
        if (input.current) input.current.value = "";
        void upload(profile.saved?.file, profile.saved);
      }}>Použiť uloženú fotku · {profile.name}</button>}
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
          {resized && (
            <p role="status">
              Veľká fotografia bola bezpečne zmenšená na pracovné rozlíšenie {bitmap.width} ×{" "}
              {bitmap.height} px. Originál sa nemení.
            </p>
          )}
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
          {profile && <button type="button" disabled={!dog.trim() || loading || !motif || !quality?.canExport}
            onClick={()=>{ if(sourceFile.current && motif)profile.save({file:sourceFile.current,crop,shape,ink,design,preview:motif}); }}>
            {profile.saved ? "Aktualizovať fotku a výrez v profile" : "Uložiť psa s pôvodnou fotkou"}
          </button>}
          <div className={styles.options}>
            <label>Písmo mena
              <select value={design.font} onChange={e=>setDesign({...design,font:e.target.value as Design["font"]})}>
                <option value="classic">Klasické</option>
                <option value="clean">Jednoduché</option>
                <option value="type">Písací stroj</option>
              </select>
            </label>
            <label>Umiestnenie mena
              <select value={design.above?"top":"bottom"} onChange={e=>setDesign({...design,above:e.target.value==="top"})}>
                <option value="bottom">Pod fotografiou</option>
                <option value="top">Nad fotografiou</option>
              </select>
            </label>
            <label>Pozadie výrezu
              <select value={design.clear?"clear":"keep"} onChange={e=>setDesign({...design,clear:e.target.value==="clear"})}>
                <option value="keep">Ponechať pôvodné</option>
                <option value="clear">Odstrániť jednofarebné pozadie</option>
              </select>
            </label>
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
          {supplierTarget && (
            <div className={styles.quality}>
              <strong>Príprava potlače cez {supplierTarget.supplier}</strong>
              <p>
                Overíme zvolený variant a presné rozmery tlačovej plochy priamo u dodávateľa.
                Fotografia sa zatiaľ nikam neposiela.
              </p>
              <button
                type="button"
                disabled={areaPending === targetKey}
                onClick={() => void checkArea()}
              >
                {areaPending === targetKey ? "Overujem rozmery…" : "Overiť tlačovú plochu"}
              </button>
              {areaLookup?.key === targetKey && areaLookup.result.status !== "connected" && (
                <p role="status">
                  {areaLookup.result.status === "unconfigured"
                    ? "Dodávateľský účet alebo obchod zatiaľ nie je nastavený."
                    : areaLookup.result.status === "unauthorized"
                      ? "API dodávateľa odmietlo prístup k rozmerom."
                      : areaLookup.result.status === "rate_limited"
                        ? "Dodávateľ dočasne obmedzil počet požiadaviek. Skúste neskôr."
                        : areaLookup.result.status === "unverified"
                          ? "Tento variant nemá jednoznačne overenú tlačovú plochu."
                          : "Rozmery variantu sa nepodarilo načítať."}{" "}
                  Výrobný súbor nevytvárame.
                </p>
              )}
              {area && (
                <>
                  <p role="status">
                    <strong>
                      {area.provider} · {area.position} · {area.width} × {area.height} px
                    </strong>
                  </p>
                  <small>
                    {area.country
                      ? "Krajina spiatočnej adresy dodávateľa: " + area.country + ". "
                      : ""}
                    {"supplier" in area && <span>Rozlíšenie dodávateľa: {area.dpi} DPI. </span>}
                    Miesto výroby a bezpečný okraj tlače zatiaľ nie sú potvrdené.
                  </small>
                  {layout ? (
                    <>
                      <p>
                        Pracovný návrh v rozmeroch vybraného variantu. Pohybom nastavte polohu
                        celého motívu.
                      </p>
                      <canvas
                        ref={draftCanvas}
                        className={ink === "white" ? styles.darkCanvas : undefined}
                        aria-label="Pracovný návrh tlačovej plochy"
                      />
                      <div className={styles.controls}>
                        <label>
                          Umiestnenie motívu vodorovne
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={placement.x}
                            onChange={(e) =>
                              setPlacement((p) => ({ ...p, x: Number(e.target.value) }))
                            }
                          />
                        </label>
                        <label>
                          Umiestnenie motívu zvisle
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={placement.y}
                            onChange={(e) =>
                              setPlacement((p) => ({ ...p, y: Number(e.target.value) }))
                            }
                          />
                        </label>
                      </div>
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={() => void exportSupplierDraft()}
                      >
                        Stiahnuť návrh pre vybraný variant
                      </button>
                      <small>
                        Rozmery sú z API, umiestnenie je pracovný návrh. Pred odoslaním do výroby
                        musí byť potvrdená bezpečná plocha a skutočný náhľad potlače.
                      </small>
                    </>
                  ) : (
                    <p>Výrez je pre tento podklad príliš malý. Vyberte kvalitnejšiu fotografiu.</p>
                  )}
                </>
              )}
            </div>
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
          : "Fotografia zostáva v tomto okne. Košík uchová aj samostatný kvalitný pracovný PNG, ktorý sa do záznamu skúšobnej objednávky neuloží. Nič sa neodosiela na výrobu."}
      </p>
    </section>
  );
}
