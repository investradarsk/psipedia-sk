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
