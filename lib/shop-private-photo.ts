import { clampProof } from "./shop-private-personalization.ts";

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
  kind: "working" | "printify-area-draft";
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
