import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  directoryMainImageMatches,
  parseDirectoryMainImageAction,
} from "../lib/directory-main-image-action.ts";

const key1 = "directory/2026/12345678-1234-1234-1234-1234567890ab.webp";
const key2 = "directory/2026/abcdefab-1234-1234-1234-abcdefabcdef.png";
const url1 = "/media/" + key1;
const url2 = "/media/" + key2;
const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("clear an existing Directory photo with no replacement", () => {
  const request = parseDirectoryMainImageAction("remove", null, null);
  assert.deepEqual(request, { kind: "remove", imageUrl: null, imageKey: null });
  assert.equal(directoryMainImageMatches({ imageUrl: url1, imageKey: key1 }, request), false);
  assert.equal(directoryMainImageMatches({ imageUrl: null, imageKey: null }, request), true);
});

test("remove, upload, save must commit the NEW URL and key", () => {
  const request = parseDirectoryMainImageAction("replace", url2, key2);
  assert.deepEqual(request, { kind: "replace", imageUrl: url2, imageKey: key2 });
  assert.equal(directoryMainImageMatches({ imageUrl: null, imageKey: null }, request), false);
  assert.equal(directoryMainImageMatches({ imageUrl: url2, imageKey: key1 }, request), false);
  assert.equal(directoryMainImageMatches({ imageUrl: url2, imageKey: key2 }, request), true);
});

test("new photo upload from an empty profile is a replacement, not a stale clear", () => {
  assert.deepEqual(parseDirectoryMainImageAction("replace", url1, key1), {
    kind: "replace", imageUrl: url1, imageKey: key1,
  });
  assert.deepEqual(parseDirectoryMainImageAction("keep", null, null), { kind: "keep" });
  assert.equal(parseDirectoryMainImageAction(undefined, null, null), null);
});

test("reject mismatched keys and arbitrary remote URLs", () => {
  for (const [url, key] of [
    [url1, key2], ["https://example.com/photo.webp", key1],
    ["/media/directory/2026/../../danger.webp", "directory/2026/../../danger.webp"],
    ["/media/directory/2026/non-uuid.webp", "directory/2026/non-uuid.webp"],
    ["", key1], [url1, ""],
  ]) {
    assert.throws(() => parseDirectoryMainImageAction("replace", url, key),
      /DIRECTORY_IMAGE_REPLACEMENT_INVALID/);
  }
  assert.throws(() => parseDirectoryMainImageAction("overwrite", url1, key1),
    /DIRECTORY_IMAGE_ACTION_INVALID/);
});

test("Admin sends media intent separately from editorial fields and verifies D1", () => {
  const editor = read("components/admin-directory-editor.tsx");
  const route = read("app/api/admin/directory/[id]/route.ts");
  assert.match(editor, /replaceMainImageRequestedRef\.current = \{ imageUrl: data\.imageUrl, imageKey: data\.imageKey \}/);
  assert.match(editor, /replaceMainImageRequestedRef\.current = null; removeMainImageRequestedRef\.current = true/);
  assert.match(editor, /\? "remove" : imageReplacement \? "replace" : "keep"/);
  assert.match(editor, /mainImageAction/);
  assert.match(editor, /confirmedProfile\.imageUrl !== imageReplacement\.imageUrl/);
  assert.match(editor, /confirmedProfile\.imageKey !== imageReplacement\.imageKey/);
  assert.match(route, /parseDirectoryMainImageAction/);
  assert.match(route, /await bucket\.head\(mainImageAction\.imageKey\)/);
  assert.match(route, /directoryMainImageMatches\(verifiedMedia, requestedMedia\)/);
  assert.doesNotMatch(route, /mirrorDirectoryMainImageToNotion/);
  assert.doesNotMatch(route, /recordDirectoryNotionAlert/);
});

test("old Directory R2 photo is not deleted while another profile still references it", () => {
  const route = read("app/api/admin/directory/[id]/route.ts");
  const shared = read("lib/notion-sync-shared.ts");
  assert.match(route, /cleanupUnreferencedNotionUpload\(db,/);
  assert.match(shared, /SELECT 1 AS used FROM directory_profiles WHERE image_key = \?/);
});

test("public main photo uses local relay for external images without weakening CSP", async () => {
  const { publicDirectoryImageSrc } = await import("../lib/directory-public-image.ts");
  assert.equal(publicDirectoryImageSrc(919, "https://www.matkovdvor.sk/img/hero-1920.webp"), "/api/public/directory/image/919");
  assert.equal(publicDirectoryImageSrc(919, "/media/directory/photo.webp"), "/media/directory/photo.webp");
  assert.equal(publicDirectoryImageSrc(919, "https://psipedia.sk/media/directory/photo.webp"), "/media/directory/photo.webp");
  for (const p of ["components/directory-profile-detail.tsx", "components/directory-card.tsx", "app/page.tsx"])
    assert.match(read(p), /src=\{publicDirectoryImageSrc\(/);
  assert.match(read("app/api/public/directory/image/[id]/route.ts"), /WHERE id = \? AND status = 'published'/);
});
test("relay only serves the published current source and caches validated bytes once", async () => {
  const { serveDirectoryExternalImage } = await import("../lib/directory-image-relay.ts");
  let source = "https://example.com/dog.webp", cached = null, downloaded = 0;
  const deps = {
    publishedSource: async id => id === 919 ? source : null,
    validate: value => new URL(value),
    fingerprint: async value => value,
    fetchPhoto: async () => { downloaded++; return { bytes: new Uint8Array([1,2,3]), contentType: "image/webp" }; },
    readCache: async () => cached ? { ...cached, body: new Response(cached.bytes).body } : null,
    writeCache: async (_, photo, sourceHash) => { cached = { bytes: photo.bytes, uploaded: new Date(), httpMetadata: { contentType: photo.contentType }, customMetadata: { sourceHash } }; },
  };
  assert.equal((await serveDirectoryExternalImage("42", deps)).status, 404);
  assert.equal((await serveDirectoryExternalImage("919?url=x", deps)).status, 404);
  const first = await serveDirectoryExternalImage("919", deps);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("content-type"), "image/webp");
  assert.deepEqual([...new Uint8Array(await first.arrayBuffer())], [1,2,3]);
  assert.equal((await serveDirectoryExternalImage("919", deps)).status, 200);
  assert.equal(downloaded, 1);
  source = "https://example.com/new.webp";
  assert.equal((await serveDirectoryExternalImage("919", deps)).status, 200);
  assert.equal(downloaded, 2);
  source = null;
  assert.equal((await serveDirectoryExternalImage("919", deps)).status, 404);
  assert.equal(downloaded, 2);
});
test("relay rejects invalid remote type and self recursion", async () => {
  const { serveDirectoryExternalImage } = await import("../lib/directory-image-relay.ts");
  let source = "https://example.com/dog.svg", calls = 0;
  const deps = { publishedSource: async () => source, validate: value => new URL(value), fingerprint: async value => value,
    fetchPhoto: async () => { calls++; return { bytes: new Uint8Array([1]), contentType: "image/svg+xml" }; } };
  assert.equal((await serveDirectoryExternalImage("919", deps)).status, 404);
  source = "https://psipedia.sk/api/public/directory/image/919";
  assert.equal((await serveDirectoryExternalImage("919", deps)).status, 404);
  assert.equal(calls, 1);
});
