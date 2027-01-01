export function normalizeEshopSearch(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("sk").replace(/[^\p{L}\p{N}]+/gu, "");
}

/** Only filter already-published shop rows, preserving their original ranking and count. */
export function filterPublishedEshops<T extends { name: string; slug: string; focusTags: string[] }>(shops: T[], query: string): T[] {
  const target = normalizeEshopSearch(query);
  if (!target) return shops;
  return shops.filter((shop) => [shop.name, shop.slug, ...shop.focusTags].some((value) => normalizeEshopSearch(value).includes(target)));
}
