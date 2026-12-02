# V4 — initial observations (step 3)

The approved 0188 SQL migration remains unactivated. Do not execute it or enable V4 in this PR.

At a separately authorized rollout, after 0188 has been applied and **while both editors are idle and V4 is off**:

1. Run `node scripts/notion-profile-v4-prepare-observations.mjs --prepare` with the existing read-only audit environment variables (`NOTION_SCHEMA_TOKEN`, optional fallback, `CLOUDFLARE_API_TOKEN`). It reads the existing eight Notion databases and canonical D1 IDs, matches stable IDs, and emits `notion-v4-observations.sql` locally. There are no remote writes. The initial-only script refuses ambiguous identities, unsupported property values, or already-existing dynamic bindings.
2. Review reported coverage. Resolve errors without guessing. Only a complete, successful run produces a usable SQL file. Unpaired pages are not initialized. Keep the two systems idle until the baseline is stored and activation is independently authorized.
3. Separately approve and execute the generated SQL against the already-created `notion_profile_v4_observed` table. It contains hashes and stable IDs only, not profile content. Confirm row count. Never execute against an unapproved database.

The webhook compares the current normalized Notion field to its recorded hash if the event supplies no changed IDs. A missing baseline remains deferred; it is never inferred from a difference between D1 and Notion. This is not a content import, a conflict resolver or an automatic startup job. Explicit IDs are handled by the normal scoped sync. Existing service-column IDs are preserved.
