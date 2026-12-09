export const editorialAuthorCells = { id: "Autor profil ID", byline: "Redakčný autor" } as const;

export type EditorialAuthorPair = { profileId: number | null; byline: string };

export const editorialAuthorProfileQuery = `
  SELECT display_name FROM editorial_author_profiles
  WHERE id = ? AND is_active = 1 LIMIT 1
`;

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && !!value && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function authorPair(profileId: unknown, byline: unknown): EditorialAuthorPair | undefined {
  if (profileId !== null && (typeof profileId !== "number" || !Number.isSafeInteger(profileId) || profileId < 1))
    return;
  if (typeof byline !== "string" || !byline || byline.length > 200 ||
      byline !== byline.trim().normalize("NFC") || /[\u0000-\u001f\u007f]/u.test(byline)) return;
  return { profileId, byline };
}

export function readNotionEditorialAuthor(properties: Record<string, unknown>): EditorialAuthorPair | undefined {
  const id = object(properties[editorialAuthorCells.id]);
  const byline = object(properties[editorialAuthorCells.byline]);
  if (id?.type !== "number" || id.has_more === true || byline?.type !== "rich_text" ||
      byline.has_more === true || !Array.isArray(byline.rich_text) || byline.rich_text.length >= 25) return;
  let text = "";
  for (const raw of byline.rich_text) {
    const item = object(raw), segment = object(item?.text), marks = object(item?.annotations);
    if (item?.type !== "text" || typeof item.plain_text !== "string" || segment?.content !== item.plain_text ||
        item.href != null || segment.link != null || (item.annotations !== undefined &&
          (!marks || Object.entries(marks).some(([key, value]) => key === "color" ? value !== "default" :
            !["bold","italic","strikethrough","underline","code"].includes(key) || value !== false)))) return;
    text += item.plain_text;
  }
  return authorPair(id.number, text);
}

export function readAdminEditorialAuthor(article: { authorProfileId: unknown; author: unknown }) {
  return authorPair(article.authorProfileId, article.author);
}

/** No default substitution and no Notion people-field lookup. */
export async function proveEditorialAuthor(
  database: Pick<D1Database, "prepare">, pair: EditorialAuthorPair | undefined,
): Promise<EditorialAuthorPair | undefined> {
  if (!pair) return;
  if (pair.profileId === null) return pair;
  const row = await database.prepare(editorialAuthorProfileQuery).bind(pair.profileId).first<{display_name:string}>();
  return row?.display_name === pair.byline ? pair : undefined;
}
