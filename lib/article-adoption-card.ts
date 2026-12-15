/** Resolve only editorial links to canonical Psipedia adoption profiles. */
export function articleAdoptionSlug(value: string): string | null {
  const match = /^(?:https:\/\/(?:www\.)?psipedia\.sk)?\/pomoc-psom\/adopcia\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(value.trim());
  return match?.[1] ?? null;
}

export type ArticleAdoptionCard = { name: string; image: string | null };
export type ArticleAdoptionCards = Record<string, ArticleAdoptionCard>;
