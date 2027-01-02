import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { RESPONSIVE_MEDIA_WIDTHS, responsiveMediaSrcSet } from "../lib/responsive-media.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("R2 image thumbnails use only approved responsive widths and preserve original image URLs", () => {
  assert.deepEqual(RESPONSIVE_MEDIA_WIDTHS, [160, 320, 480, 640, 768, 960, 1280, 1600, 1920]);
  assert.equal(
    responsiveMediaSrcSet("/media/articles/2026/dog.png", [640, 320, 640]),
    "/media/articles/2026/dog.png?w=320 320w, /media/articles/2026/dog.png?w=640 640w",
  );
  assert.equal(responsiveMediaSrcSet("/media/breeds/labrador.webp", [160]), "/media/breeds/labrador.webp?w=160 160w");
  assert.equal(responsiveMediaSrcSet("/media/breeds/labrador.webp", [1, 99999, 100]), undefined);
});

test("unowned, private, malformed and previously parameterized images cannot enter responsive variants", () => {
  for (const src of [
    "https://example.org/dog.png",
    "//example.org/dog.png",
    "/images/hero-labrador.webp",
    "/migrated-media/articles/dog.webp",
    "/media/safe/private.webp",
    "/media/quarantine/private.webp",
    "/media/../safe/private.webp",
    "/media/foo/bar.webp?key=123",
    "/media/foo/bar.webp#fragment",
    "/media/foo/<script>.webp",
    "/media/foo/../bar.webp",
    "",
  ]) assert.equal(responsiveMediaSrcSet(src), undefined, src);
});

test("media route transforms only approved raster widths and preserves original R2 response fallback", () => {
  const route = read("app/media/[...key]/route.ts");
  assert.match(route, /RESPONSIVE_MEDIA_WIDTHS\.some/);
  assert.match(route, /new URL\(request\.url\)\.searchParams\.get\("w"\)/);
  assert.match(route, /bindings\.IMAGES/);
  assert.match(route, /\.transform\(\{ width \}\)/);
  assert.match(route, /image\/webp/);
  assert.match(route, /const key = segments\.join\("\/"\)/);
  assert.match(route, /segments\[0\] === "quarantine"/);
  assert.match(route, /segments\[0\] === "safe"/);
  assert.match(route, /object = await bucket\.get\(key\)/);
  assert.match(route, /object\.writeHttpMetadata\(headers\)/);
});

test("homepage uses the shared responsive hero and cards use R2 srcsets", () => {
  const homepage = read("app/page.tsx");
  const unifiedHero = read("components/public-visual-system/unified-section-hero.tsx");
  // The homepage now delegates its hero image, crop and priority to this shared component.
  assert.match(homepage, /<UnifiedSectionHero\s+[\s\S]*?visual=\{homeHero\}/);
  assert.match(unifiedHero, /publicHeroImageSrcSet\(visual\.imageUrl/);
  assert.match(read("lib/public-hero-image.ts"), /responsiveMediaSrcSet\(src, \[640, 960, 1280, 1600, 1920\]\)/);
  assert.match(unifiedHero, /sizes=/);
  assert.match(unifiedHero, /fetchPriority=\{variant === "homepage-style" \? "high" : undefined\}/);
  assert.match(unifiedHero, /style=\{visualStyle\(visual\)\}/);
  for (const [path, token] of [
    ["components/public-visual-system/public-article-card.tsx", "image.src"],
    ["components/public-visual-system/public-visual-system.tsx", "image.src"],
    ["components/breed-photo.tsx", "props.src"],
  ]) {
    const source = read(path);
    assert.match(source, new RegExp(`responsiveMediaSrcSet\\(\\s*${token.replaceAll(".", "\\.")}`), path);
    assert.match(source, /sizes=/, path);
  }
  assert.match(homepage, /loading="lazy"/);
});

test("public GET/HEAD route preserves image metadata, protects private storage, and retains video ranges", async () => {
  const calls = [];
  const original = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 42, 43, 44, 45]);
  const resized = new Uint8Array([0x52, 0x49, 0x46, 0x46, 2]);
  const rows = new Map([
    ["articles/dog.png", { bytes: original, contentType: "image/png", etag: '"png-source"' }],
    ["facebook-images/clip.mp4", { bytes: original, contentType: "video/mp4", etag: '"video-source"' }],
  ]);
  let failTransform = false;
  const object = (key) => {
    const row = rows.get(key);
    return row && {
      size: row.bytes.length,
      httpEtag: row.etag,
      writeHttpMetadata(headers) { headers.set("Content-Type", row.contentType); },
    };
  };
  const bucket = {
    async head(key) { calls.push(["head", key]); return object(key) ?? null; },
    async get(key, options) {
      calls.push(["get", key]);
      const row = rows.get(key);
      if (!row) return null;
      const isRange = options?.range?.get("range") === "bytes=1-3";
      return {
        ...object(key),
        body: new Blob([isRange ? row.bytes.slice(1, 4) : row.bytes]).stream(),
        ...(isRange ? { range: { offset: 1, length: 3 } } : {}),
      };
    },
  };
  globalThis.__PUBLIC_MEDIA_HEAD_TEST_ENV__ = {
    BUCKET: bucket,
    IMAGES: {
      input(stream) {
        return {
          transform({ width }) {
            calls.push(["transform", width]);
            return {
              async output() {
                await new Response(stream).arrayBuffer();
                if (failTransform) throw new Error("test variant failure");
                return {
                  response() {
                    return new Response(resized, { headers: {
                      "content-type": "image/webp", "content-length": String(resized.length),
                      etag: '"discard-this-etag"',
                    } });
                  },
                };
              },
            };
          },
        };
      },
    },
  };
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "cloudflare:workers") return {
        url: "data:text/javascript,export const env=globalThis.__PUBLIC_MEDIA_HEAD_TEST_ENV__",
        shortCircuit: true,
      };
      if (specifier === "@/lib/responsive-media") return {
        url: new URL("../lib/responsive-media.ts", import.meta.url).href,
        shortCircuit: true,
      };
      return nextResolve(specifier, context);
    },
  });
  const imageHeaders = (response) => Object.fromEntries(
    ["content-type", "content-length", "etag", "cache-control", "x-content-type-options"].map(
      (key) => [key, response.headers.get(key)],
    ),
  );
  try {
    const { GET, HEAD } = await import("../app/media/[...key]/route.ts");
    const request = (method, segments, query = "", headers) => (method === "HEAD" ? HEAD : GET)(
      new Request("https://psipedia.sk/media/" + segments.map(encodeURIComponent).join("/") + query, { method, headers }),
      { params: Promise.resolve({ key: segments }) },
    );

    const canonicalHead = await request("HEAD", ["articles", "dog.png"]);
    assert.equal(canonicalHead.status, 200);
    assert.deepEqual(calls, [["head", "articles/dog.png"]], "canonical HEAD must not download or transform image bytes");
    assert.equal(canonicalHead.body, null);
    assert.equal(await canonicalHead.text(), "");
    const canonicalGet = await request("GET", ["articles", "dog.png"]);
    assert.equal(canonicalGet.status, 200);
    assert.deepEqual(new Uint8Array(await canonicalGet.arrayBuffer()), original);
    assert.deepEqual(imageHeaders(canonicalHead), imageHeaders(canonicalGet));
    assert.deepEqual(imageHeaders(canonicalHead), {
      "content-type": "image/png", "content-length": "8", etag: '"png-source"',
      "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff",
    });

    calls.length = 0;
    for (const segments of [
      ["quarantine", "hidden.png"], ["safe", "hidden.png"], ["quality-missing-candidates", "hidden.png"],
      ["quarantine/hidden.png"], ["safe/hidden.png"], ["quality-missing-candidates/hidden.png"],
      ["quarantine%2Fhidden.png"], ["safe%252Fhidden.png"], ["quality-missing-candidates%2Fhidden.png"],
      ["articles", "..", "safe", "hidden.png"], ["articles/../safe/hidden.png"], ["articles%2F..%2Fsafe%2Fhidden.png"],
      ["", "articles", "dog.png"], ["articles", ""], ["articles", "public\\hidden.png"],
    ]) {
      for (const method of ["GET", "HEAD"]) {
        const response = await request(method, segments, "?w=320");
        assert.equal(response.status, 404, method + " " + segments.join("/"));
        if (method === "HEAD") assert.equal(response.body, null);
      }
    }
    assert.deepEqual(calls, [], "protected keys must never reach R2 or the transformer");
    const missingHead = await request("HEAD", ["articles", "missing.png"]);
    assert.equal(missingHead.status, 404);
    assert.equal(missingHead.body, null);
    assert.deepEqual(calls, [["head", "articles/missing.png"]]);

    calls.length = 0;
    const unsupported = await request("HEAD", ["articles", "dog.png"], "?w=999999");
    assert.deepEqual(imageHeaders(unsupported), imageHeaders(canonicalHead));
    assert.deepEqual(calls, [["head", "articles/dog.png"]]);
    calls.length = 0;
    const variantHead = await request("HEAD", ["articles", "dog.png"], "?w=320");
    assert.equal(variantHead.body, null);
    assert.equal(variantHead.status, 200);
    assert.deepEqual(calls, [["get", "articles/dog.png"], ["transform", 320]]);
    const variantGet = await request("GET", ["articles", "dog.png"], "?w=320");
    assert.deepEqual(new Uint8Array(await variantGet.arrayBuffer()), resized);
    assert.deepEqual(imageHeaders(variantHead), imageHeaders(variantGet));
    assert.equal(variantHead.headers.get("content-type"), "image/webp");
    assert.equal(variantHead.headers.get("content-length"), String(resized.length));
    assert.equal(variantHead.headers.get("etag"), null);
    failTransform = true;
    const fallbackHead = await request("HEAD", ["articles", "dog.png"], "?w=320");
    const fallbackGet = await request("GET", ["articles", "dog.png"], "?w=320");
    assert.deepEqual(imageHeaders(fallbackHead), imageHeaders(fallbackGet));
    assert.deepEqual(imageHeaders(fallbackHead), imageHeaders(canonicalHead));
    assert.deepEqual(new Uint8Array(await fallbackGet.arrayBuffer()), original);

    calls.length = 0;
    const videoHead = await request("HEAD", ["facebook-images", "clip.mp4"], "", { Range: "bytes=1-3" });
    assert.equal(videoHead.status, 200);
    assert.equal(videoHead.body, null);
    assert.equal(videoHead.headers.get("accept-ranges"), "bytes");
    assert.equal(videoHead.headers.get("content-length"), "8");
    assert.equal(videoHead.headers.get("etag"), '"video-source"');
    assert.deepEqual(calls, [["head", "facebook-images/clip.mp4"]]);
    const videoGet = await request("GET", ["facebook-images", "clip.mp4"], "", { Range: "bytes=1-3" });
    assert.equal(videoGet.status, 206);
    assert.equal(videoGet.headers.get("content-range"), "bytes 1-3/8");
    assert.equal(videoGet.headers.get("content-length"), "3");
    assert.equal(videoGet.headers.get("accept-ranges"), "bytes");
    assert.deepEqual(new Uint8Array(await videoGet.arrayBuffer()), original.slice(1, 4));
  } finally {
    hooks.deregister();
    delete globalThis.__PUBLIC_MEDIA_HEAD_TEST_ENV__;
  }
});
