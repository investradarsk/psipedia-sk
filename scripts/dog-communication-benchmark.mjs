// Run from the repository root with prepared dog-lab assets and a local, read-only media directory.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { build } from "esbuild";
import { readFileSync, readdirSync, statSync, createReadStream } from "node:fs";
import { join, resolve, extname } from "node:path";
import { createHash } from "node:crypto";
const root = resolve(process.argv[2]);
const sha = (data) => createHash("sha256").update(data).digest("hex");
const bundle = await build({
  stdin: {
    contents: `
import {analyzeAudio} from "./lib/dog-voice-analysis-client";
import {inspectBodyMedia} from "./lib/dog-voice-body-client";
import {mergeVocalWindows} from "./lib/dog-voice-lab";
window.api={analyzeAudio,inspectBodyMedia,mergeVocalWindows};
`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: "esm",
  write: false,
});
const server = createServer((req, res) => {
  if (req.url === "/") res.setHeader("Content-Type", "text/html");
  if (req.url === "/")
    return res.end('<input type=file><script type=module src="/lab.js"></script>');
  if (req.url === "/lab.js") {
    res.setHeader("Content-Type", "text/javascript");
    return res.end(bundle.outputFiles[0].contents);
  }
  if (!/^\/models\/dog-lab\/[\w./-]+$/.test(req.url) || req.url.includes("..")) {
    res.writeHead(404);
    return res.end();
  }
  const file = join("public", req.url);
  res.setHeader(
    "Content-Type",
    {
      ".js": "text/javascript",
      ".mjs": "text/javascript",
      ".wasm": "application/wasm",
      ".json": "application/json",
    }[extname(file)] ?? "application/octet-stream",
  );
  createReadStream(file)
    .on("error", () => res.destroy())
    .pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const url = "http://127.0.0.1:" + server.address().port;
  for (const dir of ["quiet-audio", "photos", "video"]) {
    for (const file of readdirSync(join(root, dir)).sort()) {
      if (!/\.(wav|jpg|webm|mov|mp4)$/i.test(file)) continue;
      const path = join(root, dir, file);
      if (statSync(path).size > 500 * 1024 * 1024) throw Error("Oversized input");
      console.error(file);
      const page = await browser.newPage();
      await page.route("**/*", (route) =>
        route
          .request()
          .url()
          .startsWith(url + "/")
          ? route.continue()
          : route.abort(),
      );
      page.on("pageerror", (e) => console.error(e.message));
      await page.goto(url + "/", { waitUntil: "domcontentloaded" });
      await page.locator("input").setInputFiles(path);
      const result = await page.evaluate(async (dir) => {
        const file = document.querySelector("input").files[0];
        const media = document.createElement(
          dir === "photos" ? "img" : dir === "video" ? "video" : "audio",
        );
        const blob = URL.createObjectURL(file);
        const signal = new AbortController().signal;
        try {
          await new Promise((ok, fail) => {
            media.preload = "auto";
            document.body.append(media);
            setTimeout(() => fail(Error("decode timeout")), 15000);
            media.onerror = () => fail(Error("decode"));
            media.onload = media.onloadeddata = ok;
            media.src = blob;
          });
          const start = performance.now();
          const duration = Math.min(7, media.duration);
          let audio = [],
            frames = [];
          if (dir !== "photos" && !file.name.startsWith("Goldendoodle")) {
            const sound = await window.api.analyzeAudio(
              file,
              duration,
              signal,
              false,
              undefined,
              0,
              duration,
            );
            audio = window.api
              .mergeVocalWindows(sound.windows)
              .map((e) => [e.vocal, e.start, e.end]);
          }
          if (dir !== "quiet-audio")
            frames = await window.api.inspectBodyMedia(
              media,
              signal,
              () => {},
              0,
              duration,
              audio.map(([, a, b]) => (a + b) / 2),
            );
          return {
            ms: Math.round(performance.now() - start),
            audio,
            frames: frames.map((f) =>
              f.dogs.map((d) => [
                d.anatomy?.posture ?? null,
                d.anatomy?.points.length ?? 0,
                d.trackId ?? null,
              ]),
            ),
          };
        } finally {
          URL.revokeObjectURL(blob);
        }
      }, dir);
      console.log(JSON.stringify({ dir, file, sha256: sha(readFileSync(path)), ...result }));
      await page.close();
    }
  }
} finally {
  await browser?.close();
  server.close();
}
