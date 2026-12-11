import type { EditorialAuthorProfile } from "./editorial-authors";

const LOAD_ERROR = "Zoznam autorov sa nepodarilo načítať. Skús to znova.";

export async function fetchAdminEditorialAuthors(signal?: AbortSignal): Promise<EditorialAuthorProfile[]> {
  const response = await fetch("/api/admin/editorial-authors", { cache: "no-store", signal }).catch(() => {
    throw new Error(LOAD_ERROR);
  });
  if (!response.ok) {
    throw new Error(response.status === 429
      ? "Zoznam autorov je dočasne nedostupný. Skús to o chvíľu znova."
      : LOAD_ERROR);
  }

  const data = await response.json().catch(() => null) as { authors?: EditorialAuthorProfile[] } | null;
  if (!Array.isArray(data?.authors)) throw new Error(LOAD_ERROR);
  return data.authors;
}
