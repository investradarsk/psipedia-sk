import { copyFileSync, mkdirSync, statSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const base = new URL("../public/models/dog-lab/", import.meta.url);
const models = {
  "yamnet.tflite": "4d8b4a53282dc83ef04e3e7dbc4fbc98082e34e44ed798e16c3a0cdd4c584faf",
  "efficientdet_lite0_int8.tflite":
    "0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb",
};
for (const [file, hash] of Object.entries(models)) {
  if (
    createHash("sha256")
      .update(readFileSync(new URL(file, base)))
      .digest("hex") !== hash
  ) {
    throw new Error("Dog lab model integrity check failed: " + file);
  }
}
for (const type of ["audio", "vision"]) {
  const pkg = new URL("../node_modules/@mediapipe/tasks-" + type + "/", import.meta.url);
  const target = new URL("runtime/" + type + "/", base);
  mkdirSync(target, { recursive: true });
  for (const file of [
    type + "_wasm_internal.js",
    type + "_wasm_internal.wasm",
    type + "_wasm_nosimd_internal.js",
    type + "_wasm_nosimd_internal.wasm",
  ]) {
    const source = new URL("wasm/" + file, pkg);
    if (statSync(source).size > 25 * 1024 * 1024) throw new Error("Worker asset exceeds 25 MiB");
    copyFileSync(source, new URL(file, target));
  }
  for (const file of ["LICENSE", "NOTICE"]) {
    if (existsSync(new URL(file, pkg))) copyFileSync(new URL(file, pkg), new URL(file, target));
  }
}
