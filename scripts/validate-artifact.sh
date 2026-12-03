#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ "${SITES_ENV_READY:-}" != "1" ]]; then
  exec "${script_dir}/sites-env.sh" -- "$0" "$@"
fi

worker="${SITES_PROJECT_ROOT}/dist/server/index.js"
hosting="${SITES_PROJECT_ROOT}/dist/.openai/hosting.json"

[[ -f "${worker}" ]] || {
  echo "Missing Sites Worker entry: dist/server/index.js" >&2
  exit 66
}
[[ -f "${hosting}" ]] || {
  echo "Missing packaged Sites manifest: dist/.openai/hosting.json" >&2
  exit 66
}

node --no-warnings --experimental-loader "${SITES_PROJECT_ROOT}/tests/cloudflare-loader.mjs" --input-type=module - "${worker}" "${hosting}" <<'NODE'
import { readFile, readdir } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [workerPath, hostingPath] = process.argv.slice(2);
JSON.parse(await readFile(hostingPath, "utf8"));

const workerUrl = pathToFileURL(workerPath);
workerUrl.searchParams.set("sites-validation", `${process.pid}-${Date.now()}`);
const worker = await import(workerUrl.href);
if (!worker.default || typeof worker.default.fetch !== "function") {
  throw new Error("dist/server/index.js must have an ESM default export with fetch(request, env, ctx)");
}

// These scheduled V4 chunks call the existing canonical Admin operations.
// A dynamic import redirected to the Worker entry loses those exports.
const assets = join(dirname(workerPath), "assets");
const files = await readdir(assets);
for (const kind of ["runtime", "publish"]) {
  const pattern = new RegExp(`^notion-profile-v4-${kind}-[\\w-]+\\.js$`);
  const chunks = files.filter(name => pattern.test(name));
  if (chunks.length !== 1) {
    throw new Error(`Expected one prepared Notion V4 ${kind} chunk`);
  }
  const chunkPath = join(assets, chunks[0]);
  const source = await readFile(chunkPath, "utf8");
  const backToEntry = relative(dirname(chunkPath), resolve(workerPath));
  for (const [, specifier] of source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']/g)) {
    if (specifier === backToEntry) {
      throw new Error(`Prepared Notion V4 ${kind} dynamically imports the Worker entry instead of an Admin store`);
    }
  }
}
NODE

echo "Validated Sites artifact: ESM Worker default.fetch and hosting manifest are present."
