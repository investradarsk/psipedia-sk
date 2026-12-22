"use client";

import { reuseAdminLibraryImage, type AdminImageInput } from "./admin-media-selection";
import { ADMIN_IMAGE_EXTENSIONS, ADMIN_IMAGE_SIGNATURE_BYTES, detectAdminImageType, type AdminImageMime } from "./admin-image-signature";
export const MAX_ADMIN_IMAGE_BYTES = 8 * 1024 * 1024;

export type AdminImageFolder = "articles" | "authors" | "breeds" | "directory" | "events" | "help" | "lost-found" | "eshops" | "section-visuals" | "facebook-images" | "media-library";
export type AdminImageUpload = {
  imageUrl: string;
  imageKey: string;
  filename: string;
  originalBytes: number;
  storedBytes: number;
  optimized: boolean;
  reused?: boolean;
  catalogueRegistered?: boolean;
};

function formatMegabytes(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(bytes >= 1024 * 1024 ? 1 : 2)} MB`;
}

export async function inspectAdminImageType(file: Blob) {
  return detectAdminImageType(new Uint8Array(await file.slice(0,ADMIN_IMAGE_SIGNATURE_BYTES).arrayBuffer()));
}

function canonicalImageFile(blob: Blob, name: string, type: AdminImageMime, lastModified: number) {
  const extension = ADMIN_IMAGE_EXTENSIONS[type];
  const base = (name.replace(/\.[^.]+$/, "") || "obrazok").slice(0,159-extension.length);
  const filename = `${base}.${extension}`;
  if (blob instanceof File && blob.type === type && blob.name === filename) return blob;
  return new File([blob],filename,{type,lastModified});
}

async function canvasBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error("Prehliadač nedokázal obrázok optimalizovať.")),
      "image/webp",
      quality,
    );
  });
}

async function imageLongestSide(file: File): Promise<number> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    return Math.max(bitmap.width, bitmap.height);
  } catch {
    // Older iOS/Safari implementations can display a photo even when
    // createImageBitmap is unavailable or rejects that format.
    const url = URL.createObjectURL(file);
    try {
      return await new Promise<number>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(Math.max(image.naturalWidth, image.naturalHeight));
        image.onerror = () => reject(new Error("Prehliadač nedokázal načítať obrázok."));
        image.src = url;
      });
    } finally { URL.revokeObjectURL(url); }
  } finally { bitmap?.close(); }
}

async function optimizeImageNative(file: File) {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const longestSide = Math.max(bitmap.width, bitmap.height);
    if (file.size <= 2.5 * 1024 * 1024 && longestSide <= 2400) return file;
    const scale = Math.min(1, 2400 / longestSide);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let blob = await canvasBlob(canvas, 0.84);
    if (blob.size > 4 * 1024 * 1024) blob = await canvasBlob(canvas, 0.72);
    if (blob.size >= file.size || await inspectAdminImageType(blob) !== "image/webp") return file;
    return canonicalImageFile(blob,file.name,"image/webp",file.lastModified);
  } catch {
    return file;
  } finally { bitmap?.close(); }
}

async function optimizeImage(file: File) {
  // Avoid re-encoding small originals (including logos and social graphics).
  if (file.size <= 2.5 * 1024 * 1024) {
    try {
      if (await imageLongestSide(file) <= 2400) return file;
    } catch { return file; }
  }
  try {
    // The Uppy Compressor engine is shared by the existing Uppy gallery,
    // single-image selectors and Facebook uploads. No remote uploader is
    // installed; the optimizer is loaded only when a file needs compression.
    const [{ default: Uppy }, { default: Compressor }] = await Promise.all([
      import("@uppy/core"), import("@uppy/compressor"),
    ]);
    const uppy = new Uppy({ autoProceed: false });
    try {
      const options = {
        quality: 0.84,
        maxWidth: 2400,
        maxHeight: 2400,
        mimeType: "image/webp",
        strict: true,
        checkOrientation: true,
        retainExif: false,
        convertTypes: [] as string[],
        convertSize: Infinity,
      };
      // The public Compressor.compress method returns a local Blob without
      // triggering Uppy upload events. Calling it here avoids running an
      // extra preprocessor in each picker and retains the original byte count.
      const blob = await new Compressor(uppy, options).compress(file);
      if (blob.size < file.size && await inspectAdminImageType(blob) === "image/webp") {
        return canonicalImageFile(blob,file.name,"image/webp",file.lastModified);
      }
      // Some Safari versions decode JPEG but cannot encode WebP. Preserve
      // JPEG type on that fallback; never flatten a transparent PNG to JPEG.
      if (file.type === "image/jpeg" && await inspectAdminImageType(blob) !== "image/webp") {
        const jpeg = await new Compressor(uppy, { ...options, mimeType: "image/jpeg" }).compress(file);
        if (jpeg.size < file.size && await inspectAdminImageType(jpeg) === "image/jpeg") {
          return canonicalImageFile(jpeg,file.name,"image/jpeg",file.lastModified);
        }
      }
      return file;
    } finally { uppy.destroy(); }
  } catch {
    // Import, decoding, memory, or codec failures must not break upload.
    return optimizeImageNative(file);
  }
}

export async function uploadAdminImage(file: AdminImageInput, folder: AdminImageFolder): Promise<AdminImageUpload> {
  if ("kind" in file) return reuseAdminLibraryImage(file, folder);
  const originalBytes = file.size;
  if (originalBytes > MAX_ADMIN_IMAGE_BYTES) throw new Error(`Obrázok má ${formatMegabytes(originalBytes)}. Maximum je 8 MB.`);
  const actualType = await inspectAdminImageType(file);
  const facebook = folder === "facebook-images";
  if (!actualType || (facebook && actualType === "image/avif")) {
    if (!actualType && (/\.(heic|heif)$/i.test(file.name) || /^image\/(heic|heif)(-sequence)?$/i.test(file.type))) {
      throw new Error("Formát HEIC/HEIF nie je podporovaný. Ulož fotografiu ako JPG alebo použi nastavenie iPhonu Najkompatibilnejšie.");
    }
    throw new Error(facebook ? "Použi súbor vo formáte JPG, PNG alebo WebP." : "Použi súbor vo formáte JPG, PNG, WebP alebo AVIF.");
  }
  const uploadFile = await optimizeImage(canonicalImageFile(file,file.name,actualType,file.lastModified));
  const response = await fetch("/api/admin/uploads", {
    method: "POST",
    headers: { "content-type": uploadFile.type, "x-upload-folder": folder, "x-file-name": encodeURIComponent(uploadFile.name.slice(0, 160)), "x-original-size": String(originalBytes) },
    body: uploadFile,
  });
  let data: Partial<AdminImageUpload> & { error?: string } = {};
  try { data = await response.json() as Partial<AdminImageUpload> & { error?: string }; } catch {}
  if (!response.ok || !data.imageUrl || !data.imageKey) {
    if (response.status === 413) throw new Error("Obrázok je príliš veľký. Maximum je 8 MB.");
    throw new Error(data.error || "Obrázok sa nepodarilo nahrať.");
  }
  let catalogueRegistered=data.catalogueRegistered;
  if(catalogueRegistered===false){
    // Repair only the catalogue entry, not the uploaded image.
    try{
      const registration=await fetch("/api/admin/media-library",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"register",key:data.imageKey})});
      catalogueRegistered=registration.ok;
    }catch{catalogueRegistered=false;}
  }
  return { imageUrl: data.imageUrl, imageKey: data.imageKey, filename: data.filename || uploadFile.name, originalBytes, storedBytes: data.storedBytes || uploadFile.size, optimized: uploadFile.size < originalBytes, catalogueRegistered };
}

export function adminImageUploadMessage(result: AdminImageUpload, nextStep: string) {
  if (result.reused) return `Obrázok bol vybraný z knižnice. ${nextStep}`;
  const optimization = result.optimized ? ` Optimalizovaný z ${formatMegabytes(result.originalBytes)} na ${formatMegabytes(result.storedBytes)}.` : "";
  const catalogueNotice=result.catalogueRegistered===false?" Uložený v R2, ale evidencia v knižnici zatiaľ zlyhala. Obnov ju importom z R2.":"";
  return `Obrázok je nahratý.${optimization}${catalogueNotice} ${nextStep}`;
}
