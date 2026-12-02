import {reuseAdminLibraryImage,type AdminLibraryImage} from "./admin-media-selection.ts";
import type {AdminImageFolder} from "./admin-image-upload";
/** All selections are checked by the existing authenticated selection API.
 * Append only after every image passed validation. No content writes here.
 */
export async function prepareGalleryAppend(current:string[],images:AdminLibraryImage[],limit:number){
 if(!images.length||images.length>48||!Number.isSafeInteger(limit)||limit<1)throw Error("Neplatný výber galérie.");
 const next=[...current];
 for(const image of images){const receipt=await reuseAdminLibraryImage(image);if(!next.includes(receipt.imageUrl))next.push(receipt.imageUrl);}
 if(next.length>limit)throw Error("Galéria má limit "+limit+" fotografií. Voľných miest: "+Math.max(0,limit-current.length)+".");
 return next;
}
export async function prepareOrderedMedia(images:AdminLibraryImage[],folder:AdminImageFolder,limit:number){
 if(!images.length||images.length>limit)throw Error("Neplatný počet fotografií.");
 const receipts=[];
 for(const image of images)receipts.push(await reuseAdminLibraryImage(image,folder));
 if(new Set(receipts.map(r=>r.imageKey)).size!==receipts.length)throw Error("Výber obsahuje rovnaké fotografie.");
 return receipts;
}
