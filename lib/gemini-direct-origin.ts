/** Direct Gemini origin uses existing immutable creator columns, not a new table. */
export const GEMINI_DIRECT_ACTOR_PATTERN = "gemini-direct+%@psipedia.sk";
export const geminiDirectActor = (jobId: number) => "gemini-direct+" + jobId + "@psipedia.sk";

export const geminiDirectSources = {
  directory: { table: "directory_profiles", creator: "created_by" },
  events: { table: "managed_events", creator: "created_by" },
  organizations: { table: "help_organizations", creator: "created_by" },
  adoptions: { table: "adoption_dogs", creator: "created_by" },
  "help-cases": { table: "help_cases", creator: "created_by" },
  "lost-found": { table: "lost_found_dog_private_details", creator: "created_by" },
} as const;
export type GeminiDirectAgenda = keyof typeof geminiDirectSources;

export async function isGeminiDirectOrigin(db: Pick<D1Database,"prepare">, agenda: string, id: number) {
  if (!Object.hasOwn(geminiDirectSources, agenda)) return false;
  const source = geminiDirectSources[agenda as GeminiDirectAgenda];
  const key = agenda === "lost-found" ? "report_id" : "id";
  return Boolean(await db.prepare("SELECT 1 AS found FROM " + source.table +
    " WHERE " + key + "=? AND " + source.creator + " LIKE ?").bind(id,GEMINI_DIRECT_ACTOR_PATTERN).first());
}
