/** Private, browser-only proof settings; not a supplier print-area specification. */
export type ProofTemplate = {
  name: string;
  image: string;
  width: number;
  height: number;
  x: number;
  y: number;
  size: number;
  color: string;
  font: "sans" | "serif" | "bold";
  previewOnly?: boolean;
};
export const MAX_PROOF_BYTES = 8 * 1024 * 1024;
export const MAX_PROOF_PIXELS = 25_000_000;
export const proofKey = (supplier: string, id: string) => supplier + ":" + id;
export function validProofDimensions(width: number, height: number) {
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width >= 128 &&
    height >= 128 &&
    width <= 7000 &&
    height <= 7000 &&
    width * height <= MAX_PROOF_PIXELS
  );
}
export function proofNames(owner: string, dog: string) {
  return [owner.trim().slice(0, 25), dog.trim().slice(0, 25)].filter(Boolean).join(" & ");
}
export function clampProof(value: number, min: number, max: number) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}
export function proofTextGeometry(
  width: number,
  height: number,
  template: Pick<ProofTemplate, "x" | "y" | "size">,
) {
  const y = (height * clampProof(template.y, 10, 97)) / 100;
  return {
    x: (width * clampProof(template.x, 10, 90)) / 100,
    y,
    size: Math.min(
      (Math.min(width, height) * clampProof(template.size, 3, 18)) / 100,
      1.7 * Math.min(y, height - y),
    ),
    maxWidth:
      2 *
      Math.min(
        (width * clampProof(template.x, 10, 90)) / 100,
        (width * (100 - clampProof(template.x, 10, 90))) / 100,
      ) *
      0.9,
  };
}
export function defaultProofTemplate(
  name: string,
  image: string,
  width: number,
  height: number,
): ProofTemplate {
  return { name, image, width, height, x: 50, y: 82, size: 9, color: "#174d3a", font: "bold" };
}
