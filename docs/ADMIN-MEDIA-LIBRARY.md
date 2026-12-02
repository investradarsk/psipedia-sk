# Central media library — 1/4

## Existing architecture
- `app/api/admin/uploads/route.ts`: authenticated 8 MiB raster upload, known public prefixes, immutable R2 URLs. Keep this contract.
- `app/media/[...key]/route.ts`: original bytes and finite responsive WebP widths; existing URLs must not change.
- `media_assets`: separate partner/public-submission moderation lifecycle; do not repurpose it or import private/safe/candidate objects.
- Canonical records retain their current image URLs, image keys, gallery order and placement-specific ALT/credit.
- Existing Admin uses React Dropzone, AdminSingleImageUpload, AdminPhotoGallery, AdminSortableGallery; public PhotoSwipe exists. Prefer reuse over new packages.

## Foundation
0186 adds a catalogue of existing R2 keys, user galleries and many-to-many memberships. One item per key; no R2 copies. SHA-256 is nullable for future content-level deduplication (no hashing historical bytes in this stage). Archive is logical only. Deleting a gallery removes memberships only. No physical deletion endpoint. Existing media references are unchanged; global ALT is a default, not a forced update of content ALT.

The bounded import helper inventories only existing canonical folder/year/file raster keys and adds default gallery membership only on first registration. Import can be resumed with a cursor. Other legacy key shapes, external URLs, static images, videos, and approved partner media outside those namespaces require an explicit reference-based inventory in a later pass; they are not silently imported. No private bucket scan or production mutations have been performed. Existing R2 metadata is not proof of copyright.

## Rollout
- Before merge, verify 0186 remains the next migration (parallel PRs may require renumbering). Keep frozen Drizzle journal/snapshots unchanged.
- Production D1 migration requires the repository's authorized migration process; add the appropriate migration target and preflight/postflight before final rollout. Never replay a historical backlog blindly.
- Confirm actual production R2/D1 counts and key namespaces with authorized read-only access. No claim of live inventory completeness.
- Step 2: authenticated inventory/listing APIs, gallery CRUD, media detail, pagination, upload registration and resumable initial import. Step 3: reuse existing pickers in all Admin agendas, including Facebook. Step 4: integration/production acceptance, usage inventory, safe archive and remaining legacy assets. Never expose private moderation attachments. Do not delete physical objects without complete usage verification.
- Focused test: `node --experimental-strip-types --test tests/admin-media-library-foundation.test.mjs`.

## Step 2/4
- Admin Redakcia → Médiá, `/admin/media`; shared authenticated JSON API with no-store reads and strict mutation provenance.
- 48-item pages, search, MIME and date filters, multi-select gallery membership, create/rename/delete galleries, metadata editing, original downloads and logical archive/restore. Archive never removes public R2 bytes.
- Reuse AdminGalleryDropzone and optimized uploadAdminImage, with a generic media-library R2 prefix. Existing upload route best-effort registers all newly uploaded images; explicit registration on library upload ensures chosen gallery membership; repeat inventory reconciles missed entries. Existing uploads remain usable before migration.
- Manual inventory runs one bounded request per page and can stop between requests. No automatic production scan. Existing generic upload semantics and public URL format are unchanged. Physical deduplication, dimensions, crop/rotation, usage detection, legacy reference inventory, picker integration and production verification remain later steps. No additional npm dependencies.

## Step 3/4
Shared picker in single image, Uppy URL galleries, article blocks, breed gallery, editorial authors, section visuals, Facebook post and graphic editor. Device uploads are unchanged. Existing selection verifies active catalogue and R2 object on server before applying the existing editor state; no implicit save or publish. For legacy folder-specific validators (directory/help/breeds/section-visuals/Facebook), a deterministic derived object may be required across folders. Same source+target reuses that object; ordinary references reuse original key. Canvas downloads bytes only for actual editing. Logical deletion remains non-destructive; existing old-key cleanup skips known shared public image keys, including before initial inventory. Remaining: full usage/legacy audit and validation, dimensions, content dedup, crop UI and production migration. No live changes.

## Step 4/4 — final functional additions
- Legacy safe raster path shapes within existing public namespaces are indexed; private/candidate segments and compatibility copies are excluded. External/static assets are not imported as R2 files. Existing remote and static URLs remain intact.
- New uploads carry SHA-256, with byte-identical active item reuse for direct library uploads; historical images without a hash are not deduplicated and are never deleted automatically. Concurrent uploads are not guaranteed to deduplicate atomically.
- Read-only direct usage candidates across known canonical content tables; excludes private records, compatibility copies and external sites. No physical deletion based on this report.
- Dimensions can be read explicitly from original image, orientation filter uses measured dimensions. Simple centered crop, 90° rotations and max-side resize create a new file without changing existing URLs.
- Production remains untouched until authorized owner-only 0186 rollout, main deploy, live inventory and browser acceptance. CI fixes do not remove or bypass tests.

## Owner rollout procedure
1. Merge only once latest CI and review pass. Verify migration 0186 is still unique; if renumbered, update pinned blob and workflow together. No automatic migration or historical backlog.
2. From main, run Actions → Production D1 Media Library 0186 (manual), mode audit, confirmation AUDIT-0186-psipedia-sk-db. Review report for absent or matching full schema; a partial schema stops.
3. Run mode apply, confirmation APPLY-0186-psipedia-sk-db; requires production environment approval and correct database identity. Exact SQL only, recovery bookmark and postflight (3 tables, 4 explicit indexes, 11 initial galleries; empty items and memberships). Existing migration ledger unchanged, consistent with isolated 0174 pattern; generic APPLY remains disabled.
4. Open /admin/media after deployment; load existing R2 images manually and record actual counts. Verify desktop + mobile: new gallery, upload, select in article and profile, multi-selection, Facebook graphic source, archive/restore. Do not mark production accepted until confirmed. Static/external images, videos, and private attachments remain outside this raster catalogue.

Gallery ordering is persisted per gallery; arrows exchange adjacent visible entries, after normalizing the existing order. The library picker and gallery views use the same stored order. Browser E2E and production rollout remain acceptance gates.

## V2 step 1/4 — maintenance
Manual, authenticated maintenance only. Stats count catalogue bytes (not all R2; gallery sums can overlap). Exact SHA-256 duplicate groups; hash older files in three-item pages, skip missing/oversize (>8 MiB) or changed objects. No automatic deduplication/deletion. Unused inspection is a conservative candidate check across persisted D1 tables (including histories and drafts) and known deterministic R2 compatibility keys. Reference scan uncertainty blocks removal. Basename matches may overprotect. Archived items require 24h grace and owner confirmation that concurrent content edits/imports are stopped. R2 and D1 do not share an atomic transaction: do not run cleanup concurrently with writers, external URLs and unsaved browser drafts cannot be checked. Removal checks again, deletes only the selected source object, verifies absence, then clears catalogue memberships and row. Retry after partial D1 cleanup is safe when all checks pass. No migration needed. Full visual UI, bulk global audit, visual similarity and browser acceptance remain future steps.

## V2 step 2/4 — photo workspace
Responsive library with compact collapsible filters and maintenance, catalogue summary, gallery icons/counts, favorites persisted as reserved gallery `favorites` (lazy creation, no migration), grid/list, adjustable density, contain/cover, incremental 48-item loading, max 48 selected, Shift ranges, Ctrl/Cmd toggles, keyboard buttons, desktop drag-to-gallery (add, not move) and explicit reorder mode (swap), native drawer and zoom, bulk metadata update limited to one allowlisted field. Selected/page unused checks are session-local and max eight per request sequence, not a bucket-wide report. Exact SHA-256 groups remain the only duplicate classification; visual similarity uses a separate, bounded browser thumbnail comparison (difference hash, max 48 images and 40 candidate pairs), never a deletion decision. Picker shares visual style and ordered selected thumbnails. No production writes. Browser E2E, full CI and final safety acceptance pending.

Visual matching is approximate, limited to loaded/selected thumbnails, and can miss crops or produce false positives. Candidate pairs are shown side by side; selecting both does not delete anything. Exact-byte SHA-256 grouping remains separate.

## V2 step 3/4 — direct content assignment
Selected photos open a scoped Admin record search. The target editor receives a 30-minute, same-tab browser handoff bound to its exact numeric route, never a server-side write or an automatic save. Explicit confirmation uses existing validated media selection and existing save controls. Supported: directory cover and breeder-only gallery; breed cover/gallery; adoption and lost/found cover/gallery; event, other help and organization cover; eshop logo; article cover/OG (not inline blocks). Gallery append preserves existing order, skips existing URLs/keys and checks native caps. Facebook accepts up to ten compatible photos in a new unsaved post, one in graphic editor or append to a mutable standalone draft without video or Notion/article ownership. No publish/schedule call on transfer. Strict legacy folder rules can create deterministic compatibility copies; other references reuse the original. No new SQL schema. Browser acceptance and concurrency safety still pending.
