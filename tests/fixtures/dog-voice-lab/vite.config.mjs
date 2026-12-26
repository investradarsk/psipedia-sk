import { defineConfig } from "vite";
import { resolve } from "node:path";
export default defineConfig({
  root: resolve("."),
  resolve: { alias: { "@": resolve(".") } },
  optimizeDeps: {
    noDiscovery: true,
    include: [
      "react",
      "react-dom/client",
      "react/jsx-dev-runtime",
      "@mediapipe/tasks-audio",
      "@mediapipe/tasks-vision",
      "@tensorflow/tfjs-core",
      "@tensorflow/tfjs-backend-wasm",
      "@tensorflow/tfjs-backend-cpu",
      "@tensorflow-models/coco-ssd",
      "onnxruntime-web/wasm",
    ],
  },
  esbuild: { jsx: "automatic" },
  server: {
    port: 4178,
    strictPort: true,
    hmr: false,
    headers: {
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'",
    },
  },
});
