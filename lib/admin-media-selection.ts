import type { AdminImageFolder, AdminImageUpload } from "./admin-image-upload";
export type AdminLibraryImage = {kind:"library";key:string;url:string;name:string;type:string;size:number;alt:string;credit:string};
export type AdminImageInput = File | AdminLibraryImage;
/** Existing asset selection is a server-verified reference, not a local file upload. */
export async function reuseAdminLibraryImage(image:AdminLibraryImage,folder?:AdminImageFolder):Promise<AdminImageUpload>{
  const response=await fetch("/api/admin/media-library",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"select",key:image.key,folder})});
  const body=await response.json() as {error?:string;imageUrl:string;imageKey:string;filename:string;storedBytes:number};
  if(!response.ok||!body.imageKey||body.imageUrl!=="/media/"+body.imageKey)throw Error(body.error||"Fotografia nie je dostupná.");
  return {imageUrl:body.imageUrl,imageKey:body.imageKey,filename:body.filename,storedBytes:body.storedBytes,originalBytes:body.storedBytes,optimized:false,reused:true};
}
export async function loadAdminLibraryFile(image:AdminLibraryImage):Promise<File>{
  const selected=await reuseAdminLibraryImage(image);
  if(selected.storedBytes>8*1024*1024)throw Error("Fotografia presahuje 8 MB.");
  const response=await fetch(selected.imageUrl,{credentials:"same-origin",redirect:"error"});
  if(!response.ok)throw Error("Fotografiu sa nepodarilo načítať.");
  const blob=await response.blob();
  if(!blob.size||blob.size>8*1024*1024||!["image/jpeg","image/png","image/webp"].includes(blob.type))throw Error("Použi JPG, PNG alebo WebP do 8 MB.");
  return new File([blob],image.name,{type:blob.type});
}
