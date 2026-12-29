import { copyFileSync, mkdirSync, statSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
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

// Apache-2.0 COCO-SSD lite_mobilenet_v2 fallback, downloaded at build time
// and integrity-pinned. No client calls to Google or other third parties.
const cocoRoot = new URL("coco-ssd/", base);
mkdirSync(cocoRoot, { recursive: true });
const cocoAssets = {
  "model.json": "3770b2528339b1e3340cb74360e1e40401816b009779aeb8d0cce3a4353ea3a9",
  "group1-shard1of5": "0e7af0f713e98521252321f7f84892c31cefccccec3ac64c84e5065b75ed5646",
  "group1-shard2of5": "74cc6cfc2c4510c9cd81b8ad4cebf6f6a8f305119bb365ce0eb96276da38519a",
  "group1-shard3of5": "50383033f893eae136392a403e8f70ade5efd90867df5695c4ca5ac640e14f38",
  "group1-shard4of5": "d856dc534c780068bbf6c666ce1516df2c8433d87578aa31fcdf197de7058cc2",
  "group1-shard5of5": "3d356f1fb6dfca6af78c56db34d9326706d0196e303f9de6b04f236ca79ed309",
};
function digest(data) {
  return createHash("sha256").update(data).digest("hex");
}
for (const [file, hash] of Object.entries(cocoAssets)) {
  const local = new URL(file === "model.json" ? "upstream-model.json" : file + ".bin", cocoRoot);
  if (existsSync(local) && digest(readFileSync(local)) === hash) continue;
  const previous = new URL(file, cocoRoot);
  if (existsSync(previous) && digest(readFileSync(previous)) === hash) {
    copyFileSync(previous, local);
    continue;
  }
  const response = await fetch(
    "https://storage.googleapis.com/tfjs-models/savedmodel/ssdlite_mobilenet_v2/" + file,
    { signal: AbortSignal.timeout(90_000) },
  );
  if (!response.ok) throw new Error("Dog fallback model download failed: " + file);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 25 * 1024 * 1024 || digest(bytes) !== hash)
    throw new Error("Dog fallback model integrity check failed: " + file);
  writeFileSync(local, bytes);
}
// Use explicit .bin paths for static asset routing; model weights remain byte-identical.
const manifest = JSON.parse(readFileSync(new URL("upstream-model.json", cocoRoot), "utf8"));
for (const group of manifest.weightsManifest)
  group.paths = group.paths.map((path) => path + ".bin");
writeFileSync(new URL("model.json", cocoRoot), JSON.stringify(manifest));
const tfjsTarget = new URL("runtime/tfjs/", base);
mkdirSync(tfjsTarget, { recursive: true });
const tfjsDist = new URL("../node_modules/@tensorflow/tfjs-backend-wasm/dist/", import.meta.url);
for (const file of [
  "tfjs-backend-wasm.wasm",
  "tfjs-backend-wasm-simd.wasm",
  "tfjs-backend-wasm-threaded-simd.wasm",
]) {
  const source = new URL(file, tfjsDist);
  if (statSync(source).size > 25 * 1024 * 1024) throw new Error("Worker asset exceeds 25 MiB");
  copyFileSync(source, new URL(file, tfjsTarget));
}

// Apache-2.0 DINOv2-S/14, quantized upstream ONNX conversion. Only model
// weights are downloaded at build time; all user inference is device-local.
const anatomyRoot = new URL("anatomy/", base);
mkdirSync(anatomyRoot, { recursive: true });
const dinoPath = new URL("dinov2-small.onnx", anatomyRoot);
const dinoHash = "3afdc8bc63b50558d6e5770f5b799bb82455c2311183a2de43803f343a29d917";
if (!existsSync(dinoPath) || digest(readFileSync(dinoPath)) !== dinoHash) {
  const response = await fetch(
    "https://huggingface.co/Xenova/dinov2-small/resolve/c2bb04a51fab207c420665f1946016107bffc701/onnx/model_quantized.onnx",
    { signal: AbortSignal.timeout(120_000) },
  );
  if (!response.ok) throw new Error("Dog anatomy backbone download failed");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 25 * 1024 * 1024 || digest(bytes) !== dinoHash)
    throw new Error("Dog anatomy backbone integrity check failed");
  writeFileSync(dinoPath, bytes);
}
const ortTarget = new URL("runtime/ort/", base);
mkdirSync(ortTarget, { recursive: true });
for (const file of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) {
  const source = new URL("../node_modules/onnxruntime-web/dist/" + file, import.meta.url);
  if (statSync(source).size > 25 * 1024 * 1024)
    throw new Error("Dog anatomy runtime exceeds asset limit");
  copyFileSync(source, new URL(file, ortTarget));
}

for (const [file, hash] of Object.entries({
  "pose-head.onnx": "4724952a61dfbecb6dc01470d62ff73bfedf4a6d7ac341ce6d83e056c94929d8",
  "posture-head.bin": "afd2b2f8345ea13bc01fb84ee4f595ea1d12be7847b23787d10b1b39d5b4fac9",
}))
  if (digest(readFileSync(new URL(file, anatomyRoot))) !== hash)
    throw new Error("Dog anatomy head integrity check failed: " + file);

// DogFLW 46-point face models for the partner beta, pinned to the exact evaluated revision.
// Upstream weights are CC BY-NC 4.0; project owner confirmed permission for this beta.
// Keep the attribution and do not infer permission for a later commercial release.
const facialRoot = new URL("face/", base);
mkdirSync(facialRoot, { recursive: true });
const facialSource = "https://huggingface.co/hugocornellier/dog-face-landmarks/resolve/ffe69649279e0c226e7061f917550ca8608abbfe/";
for (const [file, upstream, hash] of [
  ["localizer.tflite", "dog_face_localizer.tflite", "bf13f179335cec6046f5f158e218d4f5ef577f04af2896dbe8afbddc1e814b9d"],
  ["landmarks.tflite", "dog_face_landmarks_full.tflite", "4036cd3d332f75be99e267b414ab74e08d4c3a2d4e123d5df7db543b995dcaca"],
]) {
  const target = new URL(file, facialRoot);
  if (existsSync(target) && digest(readFileSync(target)) === hash) continue;
  const response = await fetch(facialSource + upstream, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error("Dog face model download failed: " + file);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 25 * 1024 * 1024 || digest(bytes) !== hash) throw new Error("Dog face model integrity check failed: " + file);
  writeFileSync(target, bytes);
}
const facialRuntime = new URL("runtime/", facialRoot);
mkdirSync(facialRuntime, { recursive: true });
for (const variant of ["", "_compat"]) for (const ext of ["js", "wasm"]) {
  const file = `litert_wasm${variant}_internal.${ext}`;
  const source = new URL("../node_modules/@litertjs/core/wasm/" + file, import.meta.url);
  if (statSync(source).size > 25 * 1024 * 1024) throw new Error("Dog face runtime exceeds asset limit");
  copyFileSync(source, new URL(file, facialRuntime));
}

// MediaPipe Pose Landmarker Lite, version 1. Load only from our own origin at runtime.
const wristAsset = new URL("motion/pose-v1.task", base);
const wristHash = "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a";
if (!existsSync(wristAsset) || digest(readFileSync(wristAsset)) !== wristHash) {
  const response = await fetch(
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
    {signal: AbortSignal.timeout(90000)},
  );
  if (!response.ok) throw Error("Pose landmarker download failed");
  const asset = Buffer.from(await response.arrayBuffer());
  if (digest(asset) !== wristHash) throw Error("Pose landmarker integrity check failed");
  writeFileSync(wristAsset, asset);
}
