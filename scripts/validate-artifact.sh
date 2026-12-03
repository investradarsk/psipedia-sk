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

// The scheduled V4 handler is emitted into its own chunk. A dynamic import
// redirected to the Worker entry loses the internal Admin store exports.
const assets = join(dirname(workerPath), "assets");
const v4Runtime = (await readdir(assets)).filter(name => /^notion-profile-v4-runtime-[\w-]+\.js$/.test(name));
if (v4Runtime.length !== 1) {
  throw new Error("Expected one prepared Notion V4 runtime chunk");
}
const runtimePath = join(assets, v4Runtime[0]);
const runtime = await readFile(runtimePath, "utf8");
const backToEntry = relative(dirname(runtimePath), resolve(workerPath));
for (const [, specifier] of runtime.matchAll(/\bimport\s*\(\s*["']([^"']+)["']/g)) {
  if (specifier === backToEntry) {
    throw new Error("Prepared Notion V4 runtime dynamically imports the Worker entry instead of an Admin store");
  }
}
NODE

echo "Validated Sites artifact: ESM Worker default.fetch and hosting manifest are present."
