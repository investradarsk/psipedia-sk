import { createServer } from "vite";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

// root is the checkout being reviewed (the PR or its matching Git ancestor).
export async function startShopFixture(root, port = 5197) {
  // Resolve the fixture's palette from the production source without importing
  // the full application stylesheet or any production data into the test.
  const baseTokens = readFileSync(resolve(root, "app/globals.css"), "utf8").match(
    /:root\s*\{[^}]*\}/,
  )?.[0];
  assert.ok(baseTokens, "canonical theme tokens available");
  const server = await createServer({
    configFile: false,
    plugins: [
      {
        name: "shop-route-fixture",
        transformIndexHtml() {
          return [{ tag: "style", children: baseTokens, injectTo: "head-prepend" }];
        },
        configureServer(s) {
          s.middlewares.use((req, _res, next) => {
            if (
              req.url?.startsWith("/admin/eshop") ||
              req.url?.startsWith("/obchod") ||
              req.url?.startsWith("/autorizacia/eshop")
            )
              req.url = "/tests/fixtures/private-shop-ui/index.html";
            next();
          });
        },
      },
    ],
    root,
    resolve: {
      alias: {
        "@": root,
        "next/link": resolve(root, "tests/fixtures/private-shop-ui/link.tsx"),
        "next/navigation": resolve(root, "tests/fixtures/private-shop-ui/navigation.ts"),
      },
    },
    optimizeDeps: {
      entries: ["tests/fixtures/private-shop-ui/index.html"],
      include: ["react", "react-dom/client", "react/jsx-dev-runtime"],
    },
    server: { host: "127.0.0.1", port, strictPort: true, hmr: false },
  });
  await server.listen();
  return server;
}
