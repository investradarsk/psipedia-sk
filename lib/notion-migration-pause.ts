/** Independent write-side fence. Keep signed receipt ingestion enabled. */
export type NotionMigrationPauseBindings = { NOTION_MIGRATION_PAUSED?: string };

export function notionMigrationPaused(bindings: NotionMigrationPauseBindings): boolean {
  // Undefined is backwards compatible; a misconfigured explicit value is safe.
  return (bindings.NOTION_MIGRATION_PAUSED ?? "false") !== "false";
}
