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
