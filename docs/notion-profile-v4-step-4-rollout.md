# V4 step 4 — rollout prerequisites (not authorized to execute)

V4 remains disabled. No production D1 or Notion writes are part of this PR.

- Apply the separately authorized manual migrations 0188 and 0189 before enabling V4. The latter is exactly the three-column identity registry.
- Run the main-only **Notion V4 — initialize verified profile identities** workflow in preview mode. Resolve any invalid/duplicate or orphan identities before accepting initialization. The explicit confirmation `INITIALIZE VERIFIED LINKS` permits registry inserts and readback only. No Notion writes. Re-run safely to verify the same links.
- Provision a separate Notion **date** property named **Naplánovať publikovanie** in each of the eight audited profile data sources before enabling scheduling. Never reinterpret historical publication dates. Leave it empty for existing records unless there is a genuine new proposal. A date-only proposal requires Admin to choose an explicit time. The approved date is stored as a UTC instant in the existing inbox. Changing a proposal cannot change an approved schedule without another Admin decision.
- Admin approves, edits and approves, or rejects in the existing profile lifecycle UI. Due jobs call native Admin publication functions. Public-origin lost/found reports require existing moderation and media review; the generic scheduled job deliberately returns REVIEW rather than bypassing that workflow.
- Admin creation is serialized by a deterministic inbox receipt. An ambiguous remote create response is reconciled by exact ID without repeating POST; unresolved cases enter existing REVIEW after bounded retries. Definitive HTTP rejections can retry.
- Do not enable until all step 4 integration and regression tests pass. No merge, migration application, Notion property provisioning or activation in this PR.
