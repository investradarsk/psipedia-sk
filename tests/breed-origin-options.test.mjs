import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { breedOriginFilterLabels } from "../lib/breed-origin-filter.ts";
import { parseBreedAtlasFilters } from "../lib/breed-atlas.ts";
import { filterIndexedBreeds, indexBreedSearch } from "../lib/breed-browser-search.ts";

const require = createRequire(import.meta.url);
const source = readFileSync("components/breed-browser.tsx", "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.ReactJSX,
  },
}).outputText;
const exports = {};
const wrapper = ({ children }) => React.createElement("div", null, children);
const effects = [];
const links = [];
const replacements = [];
const browserWindow = {
  location: { pathname: "/plemena", search: "", hash: "#clanky-o-plemenach" },
  history: { replaceState: (_state, _title, url) => replacements.push(url) },
};
new Function("require", "exports", "window", "document", compiled)(
  (name) => {
    if (name === "react") return { ...require(name), useEffect: (effect) => effects.push(effect) };
    if (name === "react" || name === "react/jsx-runtime") return require(name);
    if (name === "@/lib/breed-browser-search")
      return {
        indexBreedSearch: (breeds) =>
          breeds.map((breed) => ({ origins: breedOriginFilterLabels(breed.origin), breed })),
        filterIndexedBreeds: (breeds) => breeds.map((entry) => entry.breed),
        groupVisibleBreeds: (breeds, groups) => groups.map((group) => ({ group, breeds })),
      };
    if (name === "@/lib/breed-atlas")
      return {
        parseBreedAtlasFilters,
        breedAtlasHref: ({ query }) =>
          query ? "/plemena?q=" + encodeURIComponent(query) : "/plemena",
        listFciSectionOptions: () => [],
        validFciSectionForGroup: () => "",
      };
    if (name === "next/navigation") return { useSearchParams: () => new URLSearchParams(browserWindow.location.search) };
    if (name === "next/link")
      return {
        default: ({ children, ...props }) => {
          links.push(props);
          return React.createElement("a", { href: props.href }, children);
        },
      };
    return new Proxy(
      {},
      {
        get: (_, key) =>
          key === "PublicSelect"
            ? ({ children, ...props }) => React.createElement("select", props, children)
            : wrapper,
      },
    );
  },
  exports,
  browserWindow,
  { querySelector: () => null },
);

test("atlas displays country choices and retains exact matching for old deep links", () => {
  const selected = "Čína; patronát nad štandardom FCI má Veľká Británia.";
  const breeds = [
    { name: "Prvý pes", origin: selected },
    { name: "Druhý pes", origin: "Čína (patronát Veľká Británia)" },
    { name: "Tretí pes", origin: "Belgicko a Francúzsko" },
  ];
  const html = renderToStaticMarkup(
    React.createElement(exports.BreedBrowser, {
      breeds,
      groups: [],
      initialFilters: { query: "", fciGroup: "", fciSection: "", origin: selected },
    }),
  );
  for (const name of ["Belgicko", "Čína", "Francúzsko"]) {
    assert.ok(html.includes(`<option value="${name}">${name}</option>`), html);
  }
  assert.ok(
    html.includes(`<option value="${selected}" selected="">Pôvod z uloženého odkazu</option>`),
  );
  assert.doesNotMatch(html, /<option value="Spojené kráľovstvo"/);

  const filters = { query: "", group: "all", section: "", origin: "Čína" };
  const indexed = indexBreedSearch(breeds);
  assert.deepEqual(filterIndexedBreeds(indexed, filters), breeds.slice(0, 2));
  assert.deepEqual(
    filterIndexedBreeds(indexed, { ...filters, origin: selected }),
    breeds.slice(0, 1),
  );
  assert.deepEqual(
    filterIndexedBreeds(indexed, { ...filters, origin: "Francúzsko" }),
    breeds.slice(2),
  );
});

test("structured origin wins and legacy qualifiers do not become country choices", () => {
  assert.deepEqual(breedOriginFilterLabels("Belgicko, Francúzsko", ["Belgicko", "Francúzsko"]), [
    "Belgicko",
    "Francúzsko",
  ]);
  assert.deepEqual(breedOriginFilterLabels("Belgicko, Francúzsko", ["Slovensko"]), ["Slovensko"]);
  assert.deepEqual(breedOriginFilterLabels("Anglicko; plemeno sa ďalej rozvíjalo v Austrálii."), [
    "Spojené kráľovstvo",
  ]);
  assert.deepEqual(breedOriginFilterLabels("Bosna a Hercegovina"), ["Bosna a Hercegovina"]);
  assert.deepEqual(breedOriginFilterLabels("Portugalsko – ostrov São Miguel, Azory."), [
    "Portugalsko",
  ]);
});

test("atlas filter URL synchronization preserves deep links and skips identical URLs", () => {
  function sync(query) {
    effects.length = 0;
    renderToStaticMarkup(
      React.createElement(exports.BreedBrowser, {
        breeds: [],
        groups: [],
        initialFilters: { query, fciGroup: "", fciSection: "", origin: "" },
      }),
    );
    effects.forEach((effect) => effect());
  }
  sync("");
  assert.deepEqual(replacements, []);
  sync("labrador");
  assert.deepEqual(replacements, ["/plemena?q=labrador#clanky-o-plemenach"]);
});

test("atlas group expansion intercepts plain clicks only", () => {
  links.length = 0;
  renderToStaticMarkup(
    React.createElement(exports.BreedBrowser, {
      breeds: Array.from({ length: 4 }, (_, index) => ({ slug: "breed-" + index, origin: "" })),
      groups: [{ number: 1, label: "Ovčiarske psy" }],
      initialFilters: { query: "", fciGroup: "", fciSection: "", origin: "" },
    }),
  );
  const link = links.find(({ onClick }) => onClick);
  assert.ok(link);
  for (const modifiers of [
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
  ]) {
    link.onClick({
      button: 0,
      ...modifiers,
      preventDefault: () => assert.fail("Native link action blocked"),
    });
  }
  let intercepted = false;
  link.onClick({
    button: 0,
    preventDefault: () => {
      intercepted = true;
    },
  });
  assert.ok(intercepted);
});
