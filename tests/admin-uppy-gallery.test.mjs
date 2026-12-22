import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Uppy gallery uses only the canonical admin API, with two concurrent bounded image uploads", () => {
  const uploader = read("components/admin-uppy-gallery-upload.tsx");
  const api = read("lib/admin-image-upload.ts");
  assert.match(uploader, /from "@uppy\/core"/);
  assert.match(uploader, /from "@uppy\/react\/dashboard-modal"/);
  assert.match(uploader, /uppy\.addUploader\(upload\)/);
  assert.match(uploader, /uppy\.emit\("upload-start", files\)/);
  assert.match(uploader, /uppy\.emit\("upload-progress", item/);
  assert.match(uploader, /uppy\.emit\("upload-success", item/);
  assert.match(uploader, /uppy\.emit\("upload-error", item/);
  assert.match(uploader, /failures\.length === 0\) setOpen\(false\)/);
  assert.match(uploader, /uppy\.info\("Niektoré fotografie/);
  assert.match(uploader, /await uploadAdminImage\(file, props\.current\.folder\)/);
  assert.match(uploader, /runAdminUploadQueue\(fileIds/);
  assert.match(uploader, /uploadedById\.get\(id\)/);
  assert.match(uploader, /failuresById\.get\(id\)/);
  assert.match(uploader, /MAX_ADMIN_IMAGE_BYTES/);
  assert.match(uploader, /maxNumberOfFiles: Math\.max\(1, remaining\)/);
  assert.match(uploader, /if \(item\.isRemote\) throw/);
  assert.doesNotMatch(uploader, /companionUrl|tus|aws-s3|transloadit|fetch\(/i);
  assert.match(api, /fetch\("\/api\/admin\/uploads"/);
  assert.match(api, /optimizeImage\(canonicalImageFile\(file,file\.name,actualType,file\.lastModified\)\)/);
  assert.match(api, /import\("@uppy\/compressor"\)/);
  assert.match(api, /blob\.size < file\.size/);
  assert.match(api, /originalBytes > MAX_ADMIN_IMAGE_BYTES/);
  assert.match(api, /imageLongestSide\(file\)/);
  assert.match(api, /return optimizeImageNative\(file\)/);
});

test("owner still saves gallery URLs; single-photo upload and all other APIs stay intact", () => {
  const gallery = read("components/admin-photo-gallery.tsx");
  const single = read("components/admin-single-image-upload.tsx");
  const layout = read("app/admin/layout.tsx");
  assert.match(gallery, /<AdminUppyGalleryUpload/);
  assert.match(gallery, /onUploaded=\{acceptUploaded\}/);
  assert.match(gallery, /onChange\(next\)/);
  assert.match(gallery, /Ulož zmeny profilu/);
  assert.match(gallery, /<AdminSortableGallery/);
  assert.match(gallery, /validateAdminPhotoGalleryUrl/);
  assert.match(single, /<AdminGalleryDropzone/);
  const uploader = read("components/admin-uppy-gallery-upload.tsx");
  assert.match(uploader, /@uppy\/dashboard\/css\/style\.min\.css/);
  assert.match(uploader, /@uppy\/core\/css\/style\.min\.css/);
  assert.doesNotMatch(layout, /@uppy\//);
});
