import { clampProof, validProofDimensions } from "./shop-private-personalization.ts";

/** Square crop in source pixels; never exposes pixels outside the source. */
export function customerPhotoCrop(
  width: number,
  height: number,
  zoom: number,
  x: number,
  y: number,
) {
  const size = Math.min(width, height) / clampProof(zoom, 1, 3);
  return {
    size,
    left: ((width - size) * clampProof(x, 0, 100)) / 100,
    top: ((height - size) * clampProof(y, 0, 100)) / 100,
  };
}

export type CustomerPhotoShape = "round" | "square";
export type CustomerPhotoInk = "forest" | "black" | "white";
export const CUSTOMER_PHOTO_INKS: Record<CustomerPhotoInk, string> = {
  forest: "#174d3a",
  black: "#202520",
  white: "#ffffff",
};
export const MIN_PHOTO_PROOF_PIXELS = 600;
const MAX_PHOTO_PROOF_PIXELS = 2400;

/** Resolution of the actual photo crop, not the surrounding transparent artboard. */
export function customerPhotoQuality(size: number) {
  const pixels = Number.isFinite(size) ? Math.max(0, Math.floor(size)) : 0;
  const exportPixels = Math.min(pixels, MAX_PHOTO_PROOF_PIXELS);
  return {
    pixels,
    exportPixels,
    canExport: exportPixels >= MIN_PHOTO_PROOF_PIXELS,
    centimetersAt300Dpi: Math.floor((exportPixels / 300) * 2.54 * 10) / 10,
  };
}

export function customerPhotoArtboard(photoPixels: number) {
  // 388 pixels of the reference artboard are occupied by the photo.
  const scale = photoPixels / 388;
  return { width: Math.round(480 * scale), height: Math.round(560 * scale), scale };
}

/** Convert movement in display pixels to crop coordinates, keeping the image filled. */
export function panCustomerPhoto(
  width: number,
  height: number,
  crop: { zoom: number; x: number; y: number },
  dx: number,
  dy: number,
  displaySize: number,
) {
  const { size } = customerPhotoCrop(width, height, crop.zoom, crop.x, crop.y);
  if (!(displaySize > 0) || !Number.isFinite(dx) || !Number.isFinite(dy)) return crop;
  return {
    ...crop,
    x:
      width > size
        ? clampProof(crop.x - ((dx * size) / displaySize / (width - size)) * 100, 0, 100)
        : crop.x,
    y:
      height > size
        ? clampProof(crop.y - ((dy * size) / displaySize / (height - size)) * 100, 0, 100)
        : crop.y,
  };
}

/** A local high-resolution draft, separate from the small cart thumbnail.
 * Never serialized, uploaded or submitted by the private checkout. */
export type LocalPhotoDraft = {
  blob: Blob;
  width: number;
  height: number;
  filename: string;
  kind: "working" | "printify-area-draft" | "printful-area-draft";
  area?:
    | import("./shop-printify-photo-area.ts").PrintifyPhotoArea
    | import("./shop-printful-photo-area.ts").PrintfulPhotoArea;
  variantId?: string;
};
export type PreparePhotoDraft = () => Promise<LocalPhotoDraft>;
export const MAX_LOCAL_CART_ART_BYTES = 48 * 1024 * 1024;
export function localPhotoDraftFits(
  draft: LocalPhotoDraft,
  existing: readonly { photoDraft?: LocalPhotoDraft }[],
) {
  return (
    draft.blob.size > 0 &&
    draft.blob.type === "image/png" &&
    draft.blob.size + existing.reduce((sum, line) => sum + (line.photoDraft?.blob.size ?? 0), 0) <=
      MAX_LOCAL_CART_ART_BYTES
  );
}
export function downloadLocalPhotoDraft(draft: LocalPhotoDraft) {
  const url = URL.createObjectURL(draft.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = draft.filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A supported phone photo may be 48 MP even when its compressed file is small.
 * Bound source decoding and working canvas separately; keep aspect and avoid upscale. */
export function localPhotoWorkingDimensions(width: number, height: number) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 128 ||
    height < 128 ||
    width > 12000 ||
    height > 12000 ||
    width * height > 80_000_000
  )
    return null;
  const scale = Math.min(1, 7000 / width, 7000 / height, Math.sqrt(25_000_000 / (width * height)));
  const w = Math.floor(width * scale),
    h = Math.floor(height * scale);
  if (!validProofDimensions(w, h)) return null;
  return { width: w, height: h, resized: scale < 1 };
}

export type PhotoDraftLineRef = {
  supplier: "Printify" | "Printful";
  productId: string;
  variantKey: string;
};
export function photoDraftMatchesLine(draft: LocalPhotoDraft, line: PhotoDraftLineRef) {
  if (draft.kind === "working") return draft.area === undefined && draft.variantId === undefined;
  const area = draft.area;
  if (!area) return false;
  const supplier = "supplier" in area ? area.supplier : "Printify";
  const variant = String(area.variantId);
  return (
    draft.kind === (supplier === "Printful" ? "printful-area-draft" : "printify-area-draft") &&
    supplier === line.supplier &&
    area.productId === line.productId &&
    line.variantKey === "id:" + variant &&
    draft.variantId === variant &&
    draft.width === area.width &&
    draft.height === area.height
  );
}
/** Private handoff manifest: verify PNG bytes and bind to the exact cart variant.
 * A local draft is never marked approved for production. No credentials, names,
 * addresses, supplier order request or personal data beyond the actual PNG. */
export async function localPrintManifest(draft: LocalPhotoDraft, line: PhotoDraftLineRef) {
  if (
    draft.kind === "working" ||
    !draft.area ||
    !photoDraftMatchesLine(draft, line) ||
    draft.blob.type !== "image/png" ||
    draft.blob.size > MAX_LOCAL_CART_ART_BYTES
  )
    return null;
  const bytes = await draft.blob.arrayBuffer();
  if (bytes.byteLength < 24) return null;
  const head = new Uint8Array(bytes, 0, 8);
  if (![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => head[i] === v)) return null;
  const view = new DataView(bytes);
  if (
    view.getUint32(8) !== 13 ||
    view.getUint32(12) !== 0x49484452 ||
    view.getUint32(16) !== draft.width ||
    view.getUint32(20) !== draft.height
  )
    return null;
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return {
    version: 1,
    mode: "draft-only",
    supplier: line.supplier,
    productId: line.productId,
    variantKey: line.variantKey,
    printArea: draft.area,
    artwork: {
      filename: draft.filename,
      width: draft.width,
      height: draft.height,
      bytes: bytes.byteLength,
      sha256: Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, "0")).join(""),
    },
    productionAllowed: false,
    requires: ["safe_area_review", "eu_production_verified", "paid_order", "supplier_order_scope"],
  };
}
export function downloadLocalManifest(
  manifest: NonNullable<Awaited<ReturnType<typeof localPrintManifest>>>,
) {
  const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = manifest.artwork.filename.replace(/\.png$/i, ".json");
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Clear only a uniform background connected to the outside edge.
// Reject ambiguous corners, nearly empty masks and nearly solid masks.
export function clearPhotoBackground(data: Uint8ClampedArray, n: number) {
  if (!Number.isInteger(n) || n < 8 || n > 2400 || data.length !== 4*n*n) return false;
  const corners = [0,n-1,n*(n-1),n*n-1];
  const rgb = [0,1,2].map(c=>corners.reduce((sum,i)=>sum+data[i*4+c],0)/4);
  const close = (i:number) => Math.max(Math.abs(data[i*4]-rgb[0]),
    Math.abs(data[i*4+1]-rgb[1]),Math.abs(data[i*4+2]-rgb[2]))<=32;
  if (!corners.every(i=>data[i*4+3]>245 && close(i))) return false;
  const seen=new Uint8Array(n*n), queue=new Uint32Array(n*n);
  let count=0;
  function visit(i:number) {
    if(seen[i]) return;
    seen[i]=1;
    if(close(i)) queue[count++]=i;
  }
  for(let i=0;i<n;i++){
    visit(i);visit(n*(n-1)+i);visit(i*n);visit(i*n+n-1);
  }
  for(let j=0;j<count;j++){
    const i=queue[j];
    if(i%n)visit(i-1);
    if(i%n<n-1)visit(i+1);
    if(i>=n)visit(i-n);
    if(i<n*(n-1))visit(i+n);
  }
  if(count<n*n*.05 || count>n*n*.9)return false;
  for(let j=0;j<count;j++) data[queue[j]*4+3]=0;
  return true;
}
