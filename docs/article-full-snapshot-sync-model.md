# Article full-snapshot sync: forward-only cutover

**Latest owner decision (2026-12-10, supersedes earlier bulk migration plan below):** enable the new bidirectional mechanism for new editorial changes, test through both actual editors, and only then run a separate one-time Admin → Notion fill of missing mapped data. No bulk rewrite of existing articles before activation. Do not overwrite populated Notion fields during the later missing-data fill. Preserve intentional empty values after activation; they are not historical missing data.

Cutover requirements:
- Stop legacy article writers without stopping other agendas. Install internal queue schema inactive. Do not dispatch old or technical-only events as new editorial changes.
- Observe each existing linked pair independently without writing either editor. Unequal observed baselines are legitimate. An unchanged divergent pair must do nothing and must not be reported as synchronized.
- The first real edit after cutover transfers the complete supported article; distinguish unrepresented legacy fields from explicit empty values. Keep legacy Notion content accessible and editable until an equivalent native representation is ready. A legacy page lacking the new root must never be treated as an empty article.
- Existing legacy-page read compatibility, current schema/template readiness, safe handling of edit events during cutover, and production QA are release blockers. The new read-only observation helper is not a legacy-page migration or evidence that these blockers are resolved.
- Verify new and existing articles through real Admin and Notion saves (draft/scheduled/published), multiple cycles, images, clear values, delayed events, and exact readback. Do not activate merely because CI passes.
- After verification, the later owner-approved fill is limited to genuinely missing historical data. No change of populated editorial values or publication states. Keep identity recovery and duplicate prevention separate from data filling.

---

# Article full-snapshot sync: canonical model and cutover (step 3/6)

Decision: Admin/D1 defines the article model. Notion and Admin are two editors.
After a user mutation, enqueue the article identity and source; read the complete
current mapped snapshot from that source and replace the mapped destination
snapshot. No historical content/hash comparison, baseline approval, per-group
conflict gate, publication-state eligibility gate, or manual send checkbox.
Concurrent edits can overwrite each other in whole-snapshot delivery order.
Do not enable the new writer until schema and data migration are verified.

## Sources and observed schema

- Admin source at 1fbf6676cee5c6da8128b7f980967c3331728f7a:
  `lib/article-store.ts` (45 ManagedArticleInput keys),
  `components/admin-article-editor.tsx` (save payload),
  `lib/article-blocks.ts` (17 block variants), `lib/editorial-content.ts`.
- Notion article data source: ae042534-c878-427e-bc76-ef587a8c61cf.
- Read-only audit: 474 rows, 452 non-empty Psipedia IDs (not proof of mapping).
  Legacy Stav: Ready 214, Publikované 127, Draft 126, Archív 7.
  Do not infer publication dates/status from these legacy labels.
- Initially four additive Notion properties created:
  Stav článku (Admin), Kategória článku (Admin), Úvod článku, Typ novinky (Admin).
  No article values modified. Old properties remain operative for existing sync.

## Canonical mapping proposal (all 45 API input keys)

| Admin input | Notion representation / rule |
|---|---|
| slug | Slug; not identity |
| title | Názov |
| excerpt | Perex |
| category | Kategória článku (Admin), exact 5 options |
| portalSection | Sekcia portálu, exact 9 stable slugs |
| portalSubpage | Oblasť portálu (existing text, canonical subpage slug); Podsekcia legacy label until migrated |
| newsCategory | Typ novinky (Admin), exact six stable slug options; legacy text Typ novinky stays during cutover |
| status | Stav článku (Admin): draft, scheduled, published |
| accent | Derived forest, not user-editable |
| author | Redakčný autor |
| authorProfileId | Autor profil ID; nullable, validate real author identity |
| intro | Derived plain text of Úvod článku |
| introRichText | Úvod článku, native rich text plus lossless representation for unsupported styling if needed |
| takeaway | Derived plain text of To najdôležitejšie |
| takeawayRichText | To najdôležitejšie, native rich text plus lossless representation for unsupported styling if needed |
| sections | Legacy read compatibility only; normalized store uses blocks |
| blocks | Public article body in page, ordered and lossless codecs for all 17 types |
| sources | Explicit public sources, distinct from internal Research zdroje; derived from source blocks where applicable; preserve separate existing sources until represented |
| imageUrl | Hlavný obrázok URL; stable hosted or external URL, not temporary Notion file URL |
| imageKey | Internal storage pointer derived/resolved from URL; not human-editable |
| imageDisplay | Legacy compatibility: retain until lossless conversion into current display settings |
| imageFocusX | Legacy compatibility: retain until conversion |
| imageFocusY | Legacy compatibility: retain until conversion |
| thumbnailImageDisplay | Náhľad - režim, X, Y, zoom (all empty = null) |
| detailImageDisplay | Detail - režim, X, Y, zoom (all empty = null) |
| imageAlt | Alt text obrázka |
| imageCaption | Popis fotografie |
| imageCredit | Kredit fotografie |
| imageCreditUrl | Zdroj obrázka; retain distinct URL autora fotografie as legacy editorial metadata until audited |
| readingMinutes | Čas čítania (minúty) |
| publishedAt | Dátum publikácie (exact datetime/timezone) |
| contentUpdatedAt | Dátum poslednej aktualizácie (match Admin day semantics) |
| showUpdated | Zobraziť aktualizáciu |
| socialCaption | Popis na sociálne siete; no implicit Facebook publication |
| seoTitle | SEO title |
| metaDescription | Meta description |
| canonicalUrl | Canonical URL |
| noindex | Noindex |
| focusKeyword | Hlavné kľúčové slovo |
| ogTitle | OG title |
| ogDescription | OG popis |
| ogImageUrl | OG obrázok |
| ogImageKey | Internal storage pointer derived/resolved from URL |
| relatedBreedIds | Prepojené plemená, map through stable breed IDs |
| topicIds | Témy článku, authoritative Admin topic IDs with unique label mapping, including historical assignments |

System metadata (article ID, mapping Notion page ID, audit timestamps, user IDs,
queue status, URL Psipedia) is not editable content. Do not copy metadata-only
changes back as user edits. Technical fields must not become publication gates.
An explicit empty value is a real instruction to clear that mapped value.
An unreadable/incomplete source snapshot is a technical failure, not an empty
snapshot. Retry; never silently convert missing data into deletions.

## Value sets

- category: Výcvik, Zdravie, Výživa, Život so psom, Plemená
- portalSection: clanky, novinky, steniatka, starostlivost, aktivity, podujatia, adresar, pomoc-psom, recenzie
- newsCategory: zachrana-a-hrdinovia, veda-a-zdravie, pracovne-psy, ochrana-a-pravo, zo-sveta, zaujimavosti
- status: draft, scheduled, published
- thumbnail modes: auto, crop, blur; detail modes: natural, crop, blur
- image display x/y 0..100, zoom 1..2.5
- Dynamic sections/subsections, authors, topics and breed IDs: obtain from D1 before migration. Never guess based on old labels.

## Live Admin taxonomy verified (2026-12-10)

Owner-supplied read-only D1 exports: 493 articles, 453 paired, 40 without a pair (39 published and one QA draft). Notion view then contained 474 rows; no exact match for the 40 unpaired articles. Preserve existing IDs and public URLs; recover missing pages from full D1 data during cutover. The D1 export precedes creation of ID 2662 in Notion; repeat live inventory immediately before migration.

Admin editor filters portal settings by articleEnabled and visible, includes built-in clanky and novinky, and excludes href subpages. Verified six editable sections: clanky, novinky, steniatka, starostlivost, aktivity, recenzie. Existing 36 Podsekcia labels exactly match the exported enabled subpages (6 news, 11 puppies, 6 care, 5 activities, 8 reviews). Removed unused disabled section options adresar and pomoc-psom; restored podujatia after the subsequent D1 metadata export proved two existing published articles (2162 and 2171) use it. It is a historical value, not a new-article choice. Preserve existing placement and URL. No article values edited.

Authors: ID 1 Redakcia Psipedia, ID 2 Martin; both active. Added Autor článku (Admin) select with these exact labels; map to numeric IDs, retaining legacy fields until cutover. Topics: ID 1 Zuby, ID 2 nosework; both active. Existing Notion topic field was empty on all 474 rows; removed unused TEST option and added nosework. Schema now 66 properties.

A scheduled article with published_at <= now is publicly visible by existing article-store queries. Preserve raw status and exact timestamp while representing effective visibility separately. Do not turn past scheduled articles into drafts.

## Latest owner-provided D1 metadata inventory

494 rows: draft 309, scheduled 101, published 84. Categories: Život so psom 272, Zdravie 93, Výcvik 90, Výživa 24, Plemená 15. All author labels map to the two active profiles: Redakcia Psipedia 448, Martin 46; raw author_profile_id is null for 40 historical articles and must not silently be replaced. All six news values are valid; 98 news articles, 396 null news values. 144 raw portal_subpage values are null and must remain null until an explicit edit. Latest metadata has one more article (2662) than the prior mapping export, and 2661 changed draft to published between exports. Treat exports as point-in-time evidence, refresh before writes. Do not populate hundreds of live Notion pages while the old article writer is active: even a new property mutation can emit a page event and cause legacy import. Bulk seed canonical fields in step 5 after replacing/pausing legacy article writers, matching stable page/article pairs. No per-field comparison in normal sync.

## Body representation and migration

Admin supports text, h2, h3, image, gallery, bullet-list, numbered-list,
tip, warning, quote, table, source, related, breed-banner, psipedia-promo,
cta, embed. Preserve block order, stable IDs, rich-text marks, links, media,
attribution, and type-specific parameters. Native Notion blocks where lossless;
for features not natively supported, implement one reversible typed representation
rather than requiring human-authored manifests or silently flattening them.
Prove roundtrip including explicit deletion; do not activate until all types work.
Existing research/brief/checklists are internal and must not enter public content.
Keep original page content and legacy fields until backed up and migrated.

## Coordinated cutover

1. Obtain actual D1 inventory and authoritative stable IDs, states, dates, dynamic
   options and media references. Export backups of both systems.
2. Disable/coordinate existing article writers before changing legacy fields or
   templates. Keep other agendas unaffected. Resolve unmapped/duplicate IDs.
3. Populate new canonical fields from D1 and preserve existing Notion-only material.
   Choose explicitly which side wins the initial one-time content migration.
   Do not infer that Ready means scheduled, or mass publish/unpublish.
4. Implement full-snapshot writer in both directions. Reuse shared storage/media
   normalization, keep identity/authentication/URL safety, protect system metadata,
   serialize deliveries for each article, suppress sync-generated echo events,
   and retry technical failures. No per-field historical comparison or REVIEW
   requirement. Ensure create, ordinary edit, inline edit, bulk action and schedule
   transitions enter the same delivery mechanism. Provide recovery for lost events.
5. Simplify Notion views and template; remove legacy send gate and redundant fields
   only after migration and writer cutover. Retain private editorial notes outside
   the public payload. Do not automatically publish Facebook posts.
6. Test every mapped field and 17 block types both directions including clearing,
   photo replacement, state changes, rapid edits, duplicate delivery, missed
   events, partial failure and retry. Record actual production readback before
   broad activation.

The legacy Typ novinky column contains 469 empty values, 4 Slovensko and 1 Svet; these are not the Admin categories and must not be used to infer them.

Read-only D1 inventory export: `scripts/article-full-snapshot-inventory.mjs`.
Run from an authorized checkout with `node scripts/article-full-snapshot-inventory.mjs --remote --out /private/path/article-inventory.json`. It reads articles, mapping, topics, author profiles, section settings and relation assignments using fixed SELECTs; the output stays outside the repo. Live credentials/execution were unavailable in this chat; do not treat the export as completed or as a consistent transactional snapshot across tables. Reconcile under a paused article writer before migration.

Status: additive schema preparation verified; no runtime activation, article edits,
D1 inventory verification, migration, or synchronization tests performed in this step.
