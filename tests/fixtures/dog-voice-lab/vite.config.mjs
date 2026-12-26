import { defineConfig } from "vite";
import { resolve } from "node:path";
export default defineConfig({
  root: resolve("."),
  resolve: { alias: { "@": resolve(".") } },
  esbuild: { jsx: "automatic" },
  server: { port: 4178, strictPort: true },
});
