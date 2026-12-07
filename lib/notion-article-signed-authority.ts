/** Explicit article field authority can resolve a signed edit without treating
 * the complete Notion page as an authoritative replacement. */
export function mayApplyPublishedNotionEdit(input: {
  published: boolean;
  matchesIdentity: boolean;
  activeNotionPage: boolean;
  notionState: string;
  signedFields: ReadonlySet<string> | null;
  modes: Readonly<Record<string, string>>;
}): boolean {
  const { published, matchesIdentity, activeNotionPage, notionState, signedFields, modes } = input;
  if (!published || !matchesIdentity || !activeNotionPage || !signedFields?.size ||
      !["Publikované", "Ready", "Na kontrolu"].includes(notionState)) return false;
  return signedFields.size === 2 && signedFields.has("intro") && signedFields.has("blocks") &&
    modes.intro === "notion" && modes.blocks === "notion";
}
