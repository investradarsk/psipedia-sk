/** Shared image container signatures; MIME/filename metadata is not evidence of format. */
export const ADMIN_IMAGE_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
} as const;
export type AdminImageMime = keyof typeof ADMIN_IMAGE_EXTENSIONS;
export const ADMIN_IMAGE_SIGNATURE_BYTES = 40;

export function detectAdminImageType(bytes: Uint8Array): AdminImageMime | null {
  const decoder = new TextDecoder();
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((byte,index)=>bytes[index]===byte)) return "image/png";
  if (bytes.length >= 12 && decoder.decode(bytes.slice(0,4)) === "RIFF" && decoder.decode(bytes.slice(8,12)) === "WEBP") return "image/webp";
  if (bytes.length >= 16 && decoder.decode(bytes.slice(4,8)) === "ftyp") {
    const brands = decoder.decode(bytes.slice(8,Math.min(bytes.length,ADMIN_IMAGE_SIGNATURE_BYTES)));
    if (brands.includes("avif") || brands.includes("avis")) return "image/avif";
  }
  return null;
}
