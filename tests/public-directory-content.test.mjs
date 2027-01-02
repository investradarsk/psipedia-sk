import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import {
  directoryLocationMatch,
  directoryLocationOptions,
  canonicalDirectoryLocation,
} from "../lib/directory-location-aliases.ts";
import { onlineRegistrationClosed } from "../lib/event-registration.ts";
import { renderEventMarkdown } from "../lib/event-markdown.ts";
import { splitPhotoLicense, planCollapsibleArticleSources } from "../lib/article-source-dedup.ts";

test("same city filters across old and new addresses, without treating districts as cities", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE profiles(city TEXT)");
  const names = [
    "Bratislava-Petržalka",
    "Bratislava – Petržalka",
    "Bratislava - Petržalka",
    "Košice-Sever",
    "Košice – Sever",
    "Košice-okolie",
  ];
  for (const city of names) db.prepare("INSERT INTO profiles VALUES (?)").run(city);
  assert.deepEqual(directoryLocationOptions("city", names), [
    "Bratislava – Petržalka",
    "Košice – Sever",
  ]);
  assert.equal(canonicalDirectoryLocation("city", names[0]), names[1]);
  assert.deepEqual(directoryLocationOptions("district", names.slice(-1)), names.slice(-1));
  for (const city of names.slice(0, -1)) {
    const { sql, values } = directoryLocationMatch("city", "city", city);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS n FROM profiles WHERE " + sql).get(...values).n,
      city.startsWith("Košice") ? 2 : 3,
    );
  }
  db.close();
});

test("explicit Bratislava deadline, inclusive last minute, with ambiguous dates left alone", () => {
  const text = "Online prihlášky sú podľa propozícií otvorené do 29. decembra 2026 do 23:59.";
  assert.equal(onlineRegistrationClosed(text, new Date("2026-12-29T22:59:55Z")), false);
  assert.equal(onlineRegistrationClosed(text, new Date("2026-12-29T23:00:00Z")), true);
  assert.equal(
    onlineRegistrationClosed(
      "Online registrácia do 1. 7. 2026 o 12:00",
      new Date("2026-07-01T10:01:00Z"),
    ),
    true,
  );
  assert.equal(onlineRegistrationClosed(text + text, new Date("2027-01-01")), false);
  assert.equal(
    onlineRegistrationClosed("Štartovné do 1. 7. 2026 o 12:00", new Date("2027-01-01")),
    false,
  );
});

test("plain URLs and Markdown stay separate, with punctuation outside links", () => {
  const html = renderToStaticMarkup(
    renderEventMarkdown(
      "Viac: https://example.sk/info. [https://example.sk](https://example.sk) javascript:alert(1)",
    ),
  );
  assert.equal((html.match(/<a /g) ?? []).length, 2);
  assert.match(html, /info<\/a>\./);
  assert.doesNotMatch(html, /href="javascript/);
});

test("photo attribution is separate from editorial sources", () => {
  const url = "https://commons.wikimedia.org/wiki/File:Dog.jpg";
  const parsed = splitPhotoLicense(
    "Autor / Wikimedia Commons, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)",
  );
  assert.equal(parsed.credit, "Autor / Wikimedia Commons");
  assert.equal(parsed.license.label, "CC BY 4.0");
  assert.equal(splitPhotoLicense("Autor (https://example.sk)").license, null);
  const blocks = [
    { type: "source", label: "Fotografia a licencia", url },
    { type: "source", label: "VCA", url: "https://vcahospitals.com/" },
  ];
  assert.equal(planCollapsibleArticleSources(blocks, url).sourceCount, 1);
  assert.equal(planCollapsibleArticleSources(blocks).sourceCount, 2);
});
