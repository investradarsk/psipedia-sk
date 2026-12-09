/**
 * Decisions only. The adapters must produce complete, semantically equivalent
 * projections, verify identity and storage revisions, and perform the writes.
 * A digest is never evidence of a write or an authorization to publish.
 */
export const ARTICLE_EDITORIAL_GROUPS = [
  "title", "excerpt", "body", "takeaway", "sources", "hero", "heroDisplay",
  "relatedBreeds", "topics", "author", "socialCaption", "seoTitle",
  "metaDescription", "focusKeyword", "ogTitle", "ogDescription",
  "ogImage", "canonicalOverride", "noindex", "updatedLabel",
] as const;

export type ArticleEditorialGroup = typeof ARTICLE_EDITORIAL_GROUPS[number];

/** null = explicitly empty; absent = missing, unverified or unrepresentable. */
export type EditorialDigest = string | null;
export type EditorialObservation = Readonly<Partial<Record<ArticleEditorialGroup, EditorialDigest>>>;
export type EditorialReview = {
  group: ArticleEditorialGroup;
  reason: "INCOMPLETE_OBSERVATION" | "BASELINE_REQUIRED" | "CONCURRENT_EDITS";
};
export type EditorialTransfer = {
  group: ArticleEditorialGroup;
  observedNotion: EditorialDigest;
  observedAdmin: EditorialDigest;
  expected: EditorialDigest;
};
export type EditorialSyncPlan = {
  toNotion: EditorialTransfer[];
  toAdmin: EditorialTransfer[];
  confirmedEqual: EditorialObservation;
  review: EditorialReview[];
};

function digestAt(snapshot: EditorialObservation, group: ArticleEditorialGroup): EditorialDigest | undefined {
  if (!Object.hasOwn(snapshot, group)) return undefined;
  const value = snapshot[group];
  return value === null || (typeof value === "string" && /^[a-f0-9]{64}$/.test(value))
    ? value : undefined;
}

/**
 * Compare against the last read-back value agreed by BOTH systems, never a
 * timestamp or the aggregate hash of only one side. Equal observations may
 * safely seed the baseline; differing legacy values may not.
 *
 * Non-conflicting groups can progress independently, but the article is not
 * synchronized while any group requires review. An adapter must persist a new
 * common baseline only after an equality read-back (including after a write).
 */
export function planArticleEditorialSync(
  notion: EditorialObservation,
  admin: EditorialObservation,
  agreed: EditorialObservation,
  groups: readonly ArticleEditorialGroup[] = ARTICLE_EDITORIAL_GROUPS,
): EditorialSyncPlan {
  const result: EditorialSyncPlan = { toNotion: [], toAdmin: [], confirmedEqual: {}, review: [] };
  const confirmed: Partial<Record<ArticleEditorialGroup, EditorialDigest>> = {};
  const allowed = new Set<string>(ARTICLE_EDITORIAL_GROUPS);
  for (const group of new Set(groups)) {
    if (!allowed.has(group)) throw new Error("ARTICLE_EDITORIAL_GROUP_NOT_SUPPORTED");
    const observedNotion = digestAt(notion, group);
    const observedAdmin = digestAt(admin, group);
    const common = digestAt(agreed, group);
    if (observedNotion === undefined || observedAdmin === undefined) {
      result.review.push({ group, reason: "INCOMPLETE_OBSERVATION" });
    } else if (observedNotion === observedAdmin) {
      confirmed[group] = observedNotion;
    } else if (common === undefined) {
      result.review.push({ group, reason: "BASELINE_REQUIRED" });
    } else if (observedAdmin === common) {
      result.toAdmin.push({ group, observedNotion, observedAdmin, expected: observedNotion });
    } else if (observedNotion === common) {
      result.toNotion.push({ group, observedNotion, observedAdmin, expected: observedAdmin });
    } else {
      result.review.push({ group, reason: "CONCURRENT_EDITS" });
    }
  }
  return { ...result, confirmedEqual: confirmed };
}
