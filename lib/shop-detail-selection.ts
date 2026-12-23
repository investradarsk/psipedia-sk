import type { ShopPreviewProduct } from "./shop-supplier-preview.ts";

type Variant = ShopPreviewProduct["variants"][number];
type GalleryPhoto = NonNullable<ShopPreviewProduct["gallery"]>[number];

export const shopVariantKey = (variant: Variant) => variant.id ?? variant.label;
export function getShopVariant(product: ShopPreviewProduct, key: string) {
  return product.variants.find(v => shopVariantKey(v) === key);
}
export function initialShopVariant(product: ShopPreviewProduct) {
  const match = product.variants.find(v => v.available !== false);
  return match ? shopVariantKey(match) : "";
}
function structuredOptions(product: ShopPreviewProduct) {
  const options = product.variants.map(v => {
    const parts = v.label.split(" / ");
    return parts.length === 2 && parts.every(p => p.trim())
      ? {variant:v,color:parts[0],size:parts[1]} : null;
  });
  if (!options.length || options.some(v => !v)) return null;
  const rows = options.filter((x): x is NonNullable<typeof x> => !!x);
  if (new Set(rows.map(r => JSON.stringify([r.color,r.size]))).size !== rows.length) return null;
  return rows;
}
export function shopColorSize(product: ShopPreviewProduct,key:string) {
  const rows=structuredOptions(product);
  if(!rows)return null;
  const current=rows.find(r=>shopVariantKey(r.variant)===key);
  const color=current?.color??rows.find(r=>r.variant.available!==false)?.color??rows[0].color;
  return {
    color,
    size:current?.size??"",
    colors:[...new Set(rows.map(r=>r.color))].map(label=>({label,available:rows.some(r=>r.color===label&&r.variant.available!==false)})),
    sizes:[...new Set(rows.map(r=>r.size))].map(label=>({label,available:rows.some(r=>r.color===color&&r.size===label&&r.variant.available!==false)})),
  };
}
export function variantForColor(product:ShopPreviewProduct,key:string,color:string) {
  const rows=structuredOptions(product);
  if(!rows)return "";
  const size=rows.find(r=>shopVariantKey(r.variant)===key)?.size;
  const candidates=rows.filter(r=>r.color===color&&r.variant.available!==false);
  const picked=candidates.find(r=>r.size===size)??candidates[0];
  return picked?shopVariantKey(picked.variant):"";
}
export function variantForSize(product:ShopPreviewProduct,key:string,size:string) {
  const rows=structuredOptions(product);
  const color=shopColorSize(product,key)?.color;
  const picked=rows?.find(r=>r.color===color&&r.size===size&&r.variant.available!==false);
  return picked?shopVariantKey(picked.variant):"";
}
export function galleryPhotos(product:ShopPreviewProduct):GalleryPhoto[] {
  const photos=product.gallery??[];
  if(!photos.length)return product.image?[{url:product.image,variantIds:[]}]:[];
  const knownIds=new Set(product.variants.flatMap(v=>v.id?[v.id]:[]));
  return photos.filter(photo=>!photo.variantIds.length||!knownIds.size||photo.variantIds.some(id=>knownIds.has(id)));
}
export function initialPhotoForVariant(product:ShopPreviewProduct,key:string) {
  const variant=getShopVariant(product,key);
  const photos=galleryPhotos(product);
  return (variant?.id?photos.find(f=>f.variantIds.includes(variant.id!)):undefined)?.url??photos[0]?.url??"";
}
export function isVariantPhoto(product:ShopPreviewProduct,key:string,photo:GalleryPhoto|undefined) {
  const id=getShopVariant(product,key)?.id;
  return !!id&&!!photo?.variantIds.includes(id);
}
