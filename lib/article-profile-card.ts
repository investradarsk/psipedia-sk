export type ArticleProfileTarget =
  | { kind: "adoption" | "organization" | "event" | "eshop"; slug: string }
  | { kind: "directory" | "breed" | "help"; slug: string; category?: string }
  | { kind: "lost-found"; slug: string; category: "stratene-psy" | "najdene-psy" };

export type ArticleProfileCard = { name: string; image: string | null; kind: ArticleProfileTarget["kind"] };
export type ArticleProfileCards = Record<string, ArticleProfileCard>;

/** Match known public detail routes only; never fetch URLs from article copy. */
export function articleProfileReference(value: string): { path: string; target: ArticleProfileTarget } | null {
  const match = /^(?:https:\/\/(?:www\.)?psipedia\.sk)?(\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*[a-z0-9]+(?:-[a-z0-9]+)*)\/?(?:[?#][^\s\\]*)?$/i.exec(value.trim());
  if (!match) return null;
  const path = match[1];
  if (path !== path.toLowerCase()) return null;
  const [section, second, third, extra] = path.slice(1).split("/");
  if (!second || extra) return null;
  if (section === "adresar" && third) return { path, target: { kind: "directory", category: second, slug: third } };
  if (section === "plemena" && (third || !["atlas", "porovnat"].includes(second))) {
    return { path, target: { kind: "breed", category: third ? second : undefined, slug: third ?? second } };
  }
  if (section === "organizacie" && !third) return { path, target: { kind: "organization", slug: second } };
  if (section === "podujatia" && !third) return { path, target: { kind: "event", slug: second } };
  if (section === "recenzie" && second === "eshopy" && third) return { path, target: { kind: "eshop", slug: third } };
  if (section !== "pomoc-psom" || !third) return null;
  if (second === "adopcia") return { path, target: { kind: "adoption", slug: third } };
  if (second === "utulky") return { path, target: { kind: "organization", slug: third } };
  if (second === "stratene-psy" || second === "najdene-psy") {
    return { path, target: { kind: "lost-found", category: second, slug: third } };
  }
  return { path, target: { kind: "help", category: second, slug: third } };
}

export function articleProfileImage(value?: string | null): string | null {
  const url = value?.trim();
  if (!url || /[\s\\]/.test(url)) return null;
  if (/^\/(?:media|images)\//.test(url)) return url;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password ? url : null;
  } catch {
    return null;
  }
}
