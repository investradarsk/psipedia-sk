import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { planCollapsibleArticleSources } from "../lib/article-source-dedup.ts";

import { assessArticleContentQa, blockerIssues } from "../lib/article-content-qa.ts";
import {
  buildDentalArticleRemediation,
  sanitizePublicArticleContent,
} from "../lib/article-content-remediation.ts";

function base(overrides = {}) {
  return {
    title: "Bezpečný testovací článok",
    excerpt: "Dostatočne dlhý redakčný perex pre publikačný QA test.",
    intro: "Dostatočne dlhý úvod článku bez interných redakčných poznámok.",
    takeaway: "",
    category: "Život so psom",
    portalSection: "clanky",
    status: "published",
    blocks: [{ id: "body", type: "text", content: "Finálny verejný obsah článku." }],
    sections: [],
    sources: [],
    ...overrides,
  };
}

function codes(payload) {
  return assessArticleContentQa(payload).map((item) => item.code);
}

test("CONTENT-QA placeholder detector catches high-confidence editorial patterns", () => {
  for (const text of [
    "TODO dopísať zdroj",
    "Odkaz: [URL článku po publikovaní]",
    "fixme: opraviť",
    "DOPLNIŤ: finálny text",
    "doplnit - zdroj",
    "SEM   DOPLNIŤ: citáciu",
    "PLACEHOLDER",
    "Lorem ipsum dolor sit amet",
    "Po   publikovaní   bude   vhodné prepojiť aj článok Ako spoznať bolesť u psa",
  ]) {
    assert.ok(
      codes(base({ blocks: [{ id: "body", type: "text", content: text }] })).includes(
        "EDITORIAL_PLACEHOLDER",
      ) ||
        codes(base({ blocks: [{ id: "body", type: "text", content: text }] })).includes(
          "POST_PUBLISH_EDITORIAL_NOTE",
        ),
      text,
    );
  }
});

test("PUBLIC-HYGIENE public article sanitation removes editorial instructions and preserves legitimate copy", () => {
  const sanitized = sanitizePublicArticleContent({
    ...base({
      excerpt: "Verejný perex. Súvisiaci článok: Ako vybrať granule bez marketingových mýtov.",
      intro:
        "Ak pes reaguje bolesťou, po publikovaní bude vhodné prepojiť aj článok Ako spoznať bolesť u psa.",
      takeaway: "Majiteľ môže doplniť vodu podľa potreby.",
      sections: [
        {
          heading: "Dentálna hygiena",
          paragraphs: [
            "Verejný text zostáva. Súvisiaca podsekcia: Hygiena šteniatka.",
            "Toto je súvisiaci článok o hygiene v bežnom redakčnom význame, nie interná inštrukcia.",
          ],
          bullets: ["PLACEHOLDER: doplniť neskôr", "Čistite zuby jemne."],
        },
      ],
      blocks: [
        { id: "todo", type: "text", content: "TODO: doplniť odkaz" },
        { id: "keep", type: "text", content: "Legitímna veta: používateľ môže doplniť vodu." },
      ],
    }),
    slug: "public-hygiene-test",
  });

  const publicText = JSON.stringify(sanitized);
  for (const phrase of [
    "po publikovaní bude vhodné",
    "Súvisiaca podsekcia:",
    "Súvisiaci článok:",
    "PLACEHOLDER:",
    "TODO:",
  ]) {
    assert.equal(publicText.includes(phrase), false, phrase);
  }
  assert.equal(sanitized.intro, "Ak pes reaguje bolesťou.");
  assert.match(sanitized.takeaway, /doplniť vodu/);
  assert.match(sanitized.sections[0].paragraphs.join(" "), /Toto je súvisiaci článok o hygiene/);
  assert.match(JSON.stringify(sanitized.blocks), /používateľ môže doplniť vodu/);
});

test("PUBLIC-HYGIENE public article routes sanitize before metadata and SSR rendering", () => {
  const portalRoute = readFileSync("app/[section]/[slug]/page.tsx", "utf8");
  const legacyRoute = readFileSync("app/clanky/[slug]/page.tsx", "utf8");
  assert.match(portalRoute, /sanitizePublicArticleContent/);
  assert.match(legacyRoute, /sanitizePublicArticleContent/);
  assert.match(portalRoute, /const article = sanitizePublicArticleContent\(storedArticle\)/);
  assert.match(legacyRoute, /const article = sanitizePublicArticleContent\(storedArticle\)/);
  assert.match(portalRoute, /buildArticleMetadata\(article\)/);
  assert.match(legacyRoute, /buildArticleMetadata\(article\)/);
});

test("CONTENT-QA placeholder detector avoids broad Slovak false positives", () => {
  for (const content of [
    "Majiteľ môže doplniť vodu podľa potreby. Tento článok môžeme publikovať po bežnej redakčnej kontrole.",
    "Placeholder nesmie rozbiť titulok, utility ani začiatok čítania.",
  ]) {
    const issues = assessArticleContentQa(
      base({
        blocks: [{ id: "body", type: "text", content }],
      }),
    );
    assert.equal(
      issues.some(
        (item) =>
          item.code === "EDITORIAL_PLACEHOLDER" || item.code === "POST_PUBLISH_EDITORIAL_NOTE",
      ),
      false,
      content,
    );
  }
});

test("CONTENT-QA validates online and offline citations without inventing metadata", () => {
  assert.equal(
    blockerIssues(
      assessArticleContentQa(
        base({
          blocks: [
            {
              id: "source-web",
              type: "source",
              label: "WSAVA guideline",
              url: "https://wsava.org/example",
            },
          ],
        }),
      ),
    ).length,
    0,
  );

  assert.equal(
    blockerIssues(
      assessArticleContentQa(
        base({
          blocks: [
            {
              id: "source-offline",
              type: "source",
              label: "Veterinárna stomatológia",
              url: "",
              note: "Knižná publikácia, 3. vydanie.",
            },
          ],
        }),
      ),
    ).length,
    0,
  );

  assert.ok(
    codes(
      base({
        blocks: [{ id: "source-js", type: "source", label: "X", url: "javascript:alert(1)" }],
      }),
    ).includes("SOURCE_URL_UNSAFE"),
  );
  assert.ok(
    codes(
      base({
        blocks: [{ id: "source-data", type: "source", label: "X", url: "data:text/html,evil" }],
      }),
    ).includes("SOURCE_URL_UNSAFE"),
  );
  assert.ok(
    codes(
      base({
        blocks: [{ id: "source-empty", type: "source", label: "", url: "https://example.com" }],
      }),
    ).includes("SOURCE_TITLE_REQUIRED"),
  );
  assert.ok(
    codes(
      base({
        blocks: [
          {
            id: "source-date",
            type: "source",
            label: "Zdroj",
            url: "https://example.com",
            accessedAt: "neznámy",
          },
        ],
      }),
    ).includes("SOURCE_ACCESS_DATE_INVALID"),
  );
  assert.ok(
    codes(
      base({ blocks: [{ id: "source-offline-empty", type: "source", label: "Kniha", url: "" }] }),
    ).includes("SOURCE_IDENTITY_INCOMPLETE"),
  );
});

test("CONTENT-QA reports duplicate citations deterministically", () => {
  assert.ok(
    codes(
      base({
        blocks: [
          { id: "source-a", type: "source", label: "WSAVA", url: "https://wsava.org/guideline" },
          {
            id: "source-b",
            type: "source",
            label: "WSAVA duplicate",
            url: "https://wsava.org/guideline",
          },
        ],
      }),
    ).includes("SOURCE_DUPLICATE"),
  );
});

test("CONTENT-QA validates relation shape, plain-text notes, duplicates and unsafe raw markup", () => {
  assert.ok(
    codes(
      base({
        blocks: [{ id: "rel", type: "related", title: "Cieľ", href: "https://example.com" }],
      }),
    ).includes("RELATED_TARGET_NOT_INTERNAL"),
  );
  assert.ok(
    codes(base({ blocks: [{ id: "rel", type: "related", title: "", href: "" }] })).includes(
      "RELATED_TARGET_REQUIRED",
    ),
  );
  assert.ok(
    codes(
      base({
        blocks: [
          {
            id: "body",
            type: "text",
            content: "Súvisiaci článok: Ako vybrať granule bez marketingových mýtov.",
          },
        ],
      }),
    ).includes("PLAIN_TEXT_RELATION_NOTE"),
  );
  assert.ok(
    codes(
      base({
        blocks: [
          { id: "rel-a", type: "related", title: "Cieľ", href: "/clanky/ciel" },
          { id: "rel-b", type: "related", title: "Cieľ druhýkrát", href: "/clanky/ciel" },
        ],
      }),
    ).includes("RELATED_DUPLICATE"),
  );
  assert.ok(
    codes(
      base({ blocks: [{ id: "body", type: "text", content: "<script>alert(1)</script>" }] }),
    ).includes("UNSAFE_RAW_MARKUP"),
  );
  assert.ok(
    codes(
      base({ blocks: [{ id: "body", type: "text", content: "Tento článok je odborne overené." }] }),
    ).includes("UNSUPPORTED_VERIFICATION_CLAIM"),
  );
});

test("CONTENT-QA never requires a source for any article, including health and scheduled publication", () => {
  const categories = [
    { category: "Zdravie", portalSection: "clanky" },
    { category: "Zdravie", portalSection: "starostlivost", portalSubpage: "zdravie" },
    { category: "Život so psom", portalSection: "starostlivost", portalSubpage: "zdravie" },
    { category: "Život so psom", portalSection: "clanky" },
    { category: "Život so psom", portalSection: "novinky" },
  ];
  for (const status of ["draft", "published", "scheduled"]) {
    for (const category of categories) {
      const issues = assessArticleContentQa(base({ ...category, status, sources: [] }));
      assert.deepEqual(blockerIssues(issues), [], `Source-free ${status} ${category.portalSection} article must be valid`);
      assert.ok(!issues.some((item) => item.code === "HEALTH_SOURCE_REQUIRED"),
        "The removed source requirement must never return");
      if (category.category === "Zdravie" ||
          (category.portalSection === "starostlivost" && category.portalSubpage === "zdravie")) {
        assert.ok(issues.some((item) => item.code === "HEALTH_DISCLAIMER_RENDERED" && item.severity === "INFO"));
      }
    }
  }
});

test("CONTENT-QA keeps optional sources safe and never invents reviewer claims", () => {
  const health = assessArticleContentQa(base({ category: "Zdravie" }));
  assert.equal(JSON.stringify(health).includes("Overené"), false);
  assert.equal(JSON.stringify(health).includes("reviewer"), false);
  assert.ok(codes(base({
    category: "Zdravie",
    blocks: [
      { id: "body", type: "text", content: "Finálny obsah." },
      { id: "bad-source", type: "source", label: "Zdroj", url: "javascript:alert(1)" },
    ],
  })).includes("SOURCE_URL_UNSAFE"));
});

test("CONTENT-QA server integration gates publish/scheduled, keeps draft save path and returns structured 422", () => {
  const store = readFileSync("lib/article-store.ts", "utf8");
  const collectionRoute = readFileSync("app/api/admin/articles/route.ts", "utf8");
  const itemRoute = readFileSync("app/api/admin/articles/[id]/route.ts", "utf8");
  const editor = readFileSync("components/admin-article-editor.tsx", "utf8");

  assert.match(store, /status === "published" \|\| status === "scheduled"/);
  assert.match(store, /throw new ArticlePublishIntegrityError\(qaIssues\)/);
  assert.match(collectionRoute, /status: 422/);
  assert.match(itemRoute, /status: 422/);
  assert.match(collectionRoute, /issues: error\.issues/);
  assert.match(itemRoute, /issues: error\.issues/);
  assert.match(editor, /Chýbajú povinné údaje/);
  assert.match(editor, /Koncept môžeš ďalej ukladať/);
  assert.doesNotMatch(editor, />Overené</);
});

test("CONTENT-QA public renderer keeps safe clickable online sources and visible offline citations", () => {
  const renderer = readFileSync("components/article-blocks.tsx", "utf8");
  assert.match(renderer, /safeHref\(block\.url\) \|\| block\.note/);
  assert.match(renderer, /href\s*\?\s*\(?\s*<a\s+href=\{href\}/);
  assert.match(renderer, /:\s*\(?\s*<span>\{source\.label\}<\/span>/);
  assert.match(renderer, /rel="noreferrer"/);
});

test("CONTENT-QA dental remediation is exact, canonical-rich-text-safe and idempotent", () => {
  const input = {
    sections: [
      {
        heading: "Dentálna hygiena",
        paragraphs: ["Verejný text zostáva.", "Súvisiaca podsekcia: Hygiena šteniatka."],
        bullets: [],
      },
    ],
    blocks: [
      {
        id: "note",
        type: "text",
        content: "po publikovaní bude vhodné prepojiť aj článok Ako spoznať bolesť u psa",
      },
      {
        id: "nutrition",
        type: "text",
        content: "Súvisiaci článok: Ako vybrať granule bez marketingových mýtov.",
      },
      { id: "keep", type: "text", content: "Legitímna veta: používateľ môže doplniť vodu." },
    ],
    relatedNutritionArticleHref: "/starostlivost/ako-vybrat-granule-bez-marketingovych-mytov",
  };
  const first = buildDentalArticleRemediation(input);
  assert.equal(first.changed, true);
  assert.equal(first.removedEditorialNotes.length, 3);
  assert.equal(
    first.blocks.some((block) => block.id === "note"),
    false,
  );
  assert.equal(
    first.blocks.some((block) => block.id === "nutrition"),
    false,
  );
  assert.equal(
    first.blocks.some(
      (block) => block.type === "related" && block.href === input.relatedNutritionArticleHref,
    ),
    true,
  );
  assert.equal(
    first.blocks.some((block) => block.type === "text" && block.content.includes("doplniť vodu")),
    true,
  );

  const second = buildDentalArticleRemediation({
    sections: first.sections,
    blocks: first.blocks,
    relatedNutritionArticleHref: input.relatedNutritionArticleHref,
  });
  assert.equal(second.changed, false);
  assert.equal(second.addedRelatedArticle, false);
  assert.deepEqual(second.blocks, first.blocks);
});

test("CONTENT-QA dental remediation never invents a missing canonical target", () => {
  const result = buildDentalArticleRemediation({
    sections: [],
    blocks: [
      {
        id: "nutrition",
        type: "text",
        content: "Súvisiaci článok: Ako vybrať granule bez marketingových mýtov.",
      },
    ],
    relatedNutritionArticleHref: null,
  });
  assert.equal(result.addedRelatedArticle, false);
  assert.ok(result.manualRequired.some((item) => item.includes("nebol automaticky pridaný")));
});


test("CONTENT-QA ignores blank ordinary text blocks and warns about empty widgets and headings", () => {
  const blocks = [
    { id: "empty", type: "text", content: "" },
    { id: "spaces", type: "text", content: " \t\n" },
    { id: "heading", type: "h2", text: "" },
    { id: "tip", type: "tip", content: "" },
    { id: "warning", type: "warning", content: "" },
    { id: "quote", type: "quote", content: "" },
    { id: "real", type: "text", content: "Verejný obsah" },
  ];
  const issues = assessArticleContentQa(base({ blocks }));
  assert.deepEqual(blockerIssues(issues), []);
  assert.deepEqual(issues.filter(issue => issue.code === "EMPTY_REQUIRED_BLOCK" && issue.severity === "WARNING").map(issue => issue.blockId), ["heading", "tip", "warning", "quote"]);
});

const sources = [
  ["RNLI: rescue", "https://example.com/rnli"],
  ["ITV: reunion", "https://example.com/itv"],
  ["RNLI: earlier report", "https://example.com/earlier"],
  ["Wikimedia: photo", "https://example.com/photo"],
];
const article = (block) => ({ excerpt: "", intro: "", takeaway: "", sections: [], blocks: [{id:"sources",type:"h2",text:"Zdroje"},block] });
const linkedList = (version) => ({
  type:"doc", version,
  content:[{type:"bulletList",items:sources.map(([label,href])=>[{type:"text",text:label,marks:[{type:"link",href}]}])}]
});
for (const version of [1,2]) {
  test("whitespace cleanup preserves all four linked source entries (v"+version+")", () => {
    const richText = linkedList(version);
    const original = article({id:"bibliography",type:"text",content:sources.map(([label])=>label).join("  "),richText});
    const snapshot = structuredClone(original);
    const clean = sanitizePublicArticleContent(original);
    const plan = planCollapsibleArticleSources(clean.blocks);
    assert.deepEqual(clean.blocks[1].richText, richText);
    assert.equal(plan.sourceCount,4);
    assert.deepEqual(plan.manualBlocks[0].richText.content[0].items.map(item=>item[0].marks[0].href),sources.map(([,href])=>href));
    assert.deepEqual(original,snapshot);
  });
}
test("genuine editorial deletion never retains stale formatted notes", () => {
  const block={id:"body",type:"text",content:"Verejný text.\nTODO: doplniť zdroj",richText:{version:2,type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Verejný text."}]},{type:"paragraph",content:[{type:"text",text:"TODO: doplniť zdroj"}]}]}};
  const clean=sanitizePublicArticleContent(article(block));
  assert.equal(clean.blocks[1].content,"Verejný text.");
  assert.equal(clean.blocks[1].richText,undefined);
});
test("mismatched rich copy cannot reintroduce a previously removed note", () => {
  const richText=linkedList(2);
  richText.content[0].items.push([{type:"text",text:"TODO: doplniť zdroj"}]);
  const clean=sanitizePublicArticleContent(article({id:"bibliography",type:"text",content:sources.map(([label])=>label).join("  "),richText}));
  assert.equal(clean.blocks[1].richText,undefined);
});
test("non-editorial marked text survives whitespace cleanup across run boundaries", () => {
  const richText={version:2,type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Dobrá  "},{type:"text",text:"rada",marks:[{type:"italic"}]},{type:"text",text:"."}]}]};
  const clean=sanitizePublicArticleContent(article({id:"body",type:"text",content:"Dobrá  rada.",richText}));
  assert.deepEqual(clean.blocks[1].richText,richText);
});
