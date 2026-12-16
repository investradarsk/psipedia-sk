import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
const footer = readFileSync(new URL("../components/site-footer.tsx", import.meta.url), "utf8");

test("RSS feed is discoverable from every page head and footer", () => {
  // metadata.alternates.types alone is not emitted by Vinext, so the
  // autodiscovery link must be rendered explicitly in the root layout.
  assert.match(
    layout,
    /<link rel="alternate" type="application\/rss\+xml"[^>]*href="\/feed\.xml" \/>/,
  );
  assert.match(footer, /<a href="\/feed\.xml">RSS<\/a>/);
});
