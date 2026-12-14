import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { normalizeEditorialRichText, editorialRichTextPlainText } from "../lib/editorial-content.ts";
import { editorialToTiptap, tiptapToEditorial } from "../lib/tiptap-editorial-bridge.ts";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("ARTICLE-TIPTAP-4: v1 documents remain v1; canonical v2 safely preserves inline marks", () => {
  const old = { version: 1, type: "doc", content: [
    { type: "paragraph", content: [{ type: "text", text: "Starý text", marks: [{ type: "bold" }] }] },
  ] };
  assert.deepEqual(normalizeEditorialRichText(old), old);
  assert.deepEqual(tiptapToEditorial(editorialToTiptap(old)), old);
  const next = { version: 2, type: "doc", content: [
    { type: "paragraph", content: [{ type: "text", text: "Nový text", marks: [
      { type: "bold" }, { type: "color", color: "#1f4a3a" },
      { type: "highlight", color: "#fedeaa" }, { type: "underline" },
    ] }] },
  ] };
  assert.deepEqual(normalizeEditorialRichText(next), next);
  assert.equal(editorialRichTextPlainText(next), "Nový text");
  assert.deepEqual(tiptapToEditorial(editorialToTiptap(next)), next);
});

test("ARTICLE-TIPTAP-4: CSS injection and unrecognized v1 styles are never promoted", () => {
  const safe = normalizeEditorialRichText({
    version: 2, type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Test", marks: [
        { type: "color", color: "#bb1122;url(javascript:alert(1))" },
        { type: "highlight", color: "#abc123" },
      ] }] },
    ],
  });
  assert.ok(safe);
  assert.deepEqual(safe.content[0].content[0].marks, [{ type: "highlight", color: "#abc123" }]);
  const legacy = normalizeEditorialRichText({
    version: 1, type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Legacy", marks: [
        { type: "color", color: "#abcdef" }, { type: "italic" },
      ] }] },
    ],
  });
  assert.deepEqual(legacy.content[0].content[0].marks, [{ type: "italic" }]);
  assert.equal(normalizeEditorialRichText({ version: 3, type: "doc", content: [] }), null);
});

test("ARTICLE-TIPTAP-4: preview reuses public blocks/renderers and never saves or publishes", () => {
  const component = read("components/admin-article-fullscreen-preview.tsx");
  const parent = read("components/admin-article-editor.tsx");
  assert.match(component, /element\.showModal\(\)/);
  assert.match(component, /data-preview-device=\{device\}/);
  assert.match(component, /<EditorialRichText document=\{props\.introRichText\}/);
  assert.match(component, /<ArticleBlocks blocks=\{props\.blocks\} preview/);
  assert.match(component, /<ImageDisplay context="detail"/);
  assert.doesNotMatch(component, /fetch\(|\.submit\(|save\(|publish\(/);
  assert.match(parent, /<AdminArticleFullscreenPreview/);
  assert.match(parent, /setFullscreenPreviewOpen\(true\)/);
});

test("ARTICLE-TIPTAP-4: Notion synchronization rejects lossy outbound marks and guards styled inbound", () => {
  const outgoing = read("lib/notion-article-content-plan.ts");
  const incoming = read("lib/notion-article-sync.ts");
  assert.match(outgoing, /UNSUPPORTED_NOTION_EDITORIAL_STYLE/);
  assert.match(incoming, /preserveNotionUnrepresentableStyles/);
  assert.match(incoming, /NOTION_ARTICLE_STYLED_INTRO_REVIEW_REQUIRED/);
  assert.match(incoming, /NOTION_ARTICLE_STYLED_BLOCK_REVIEW_REQUIRED/);
});

test("ARTICLE-UI-REPAIR: one toolbar is inside the center column and the duplicate preview is removed", () => {
  const article = read("components/admin-article-editor.tsx");
  const workspaceAt = article.indexOf("<EditorWorkspace");
  const scopeAt = article.indexOf("<AdminTiptapArticleScope", workspaceAt);
  const formAt = article.indexOf('<form id="article-canonical-editor-form"', scopeAt);
  const closeScopeAt = article.indexOf("</AdminTiptapArticleScope>", formAt);
  const closeWorkspaceAt = article.indexOf("</EditorWorkspace>", closeScopeAt);
  assert.ok(workspaceAt >= 0 && scopeAt > workspaceAt);
  assert.ok(formAt > scopeAt && closeScopeAt > formAt && closeWorkspaceAt > closeScopeAt);
  assert.doesNotMatch(article, /previewDetailedOpen|setPreviewDetailedOpen/);
  assert.match(article, /Náhľad na celú obrazovku · počítač\/mobil/);
  assert.match(article, /data-article-compact-preview/);
});

test("ARTICLE-UI-REPAIR: palette is usable with restored text selection, HEX and keyboard access", () => {
  const editor = read("components/admin-tiptap-article-editor.tsx");
  const css = read("components/admin-tiptap-article-editor.module.css");
  assert.match(editor, /data-tiptap-color-panel=\{target\}/);
  assert.match(editor, /rememberedSelection/);
  assert.match(editor, /setTextSelection\(range\)/);
  assert.match(editor, /event\.preventDefault\(\); rememberSelection\(\)/);
  assert.match(editor, /sanitizeEditorialColor\(hex\)/);
  assert.match(editor, /event\.key === "Escape"/);
  assert.match(css, /\.nativeColor input \{[^}]*cursor: pointer/s);
  assert.match(css, /\.paletteGrid \{ display: grid/);
  assert.doesNotMatch(css, /\.colorControl input/);
});


test("Notion draft manifest image deletion and reordering do not block synchronization or copy unrelated styles", () => {
  const source = read("lib/notion-article-sync.ts");
  const start = source.indexOf("function hasPsipediaV2Styles(");
  const end = source.indexOf("/** Observe only.", start);
  assert.ok(start >= 0 && end > start);
  const javascript = ts.transpileModule(source.slice(start, end), {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const apply = new Function(javascript + "\nreturn preserveNotionUnrepresentableStyles;")();
  const photo = {id:"notion-manifest-example-4",type:"image",url:"https://example.invalid/dog.jpg",widthPercent:50,alignment:"center"};
  const next = {blocks:[{id:photo.id,type:"cta",text:"Adopcia",buttonText:"Profil",url:"/pomoc-psom/adopcia/beky",newTab:false,sponsored:false}]};
  assert.deepEqual(apply(next,{status:"draft",blocks:[photo]},{}).blocks,next.blocks);
  const resized = {blocks:[{...photo,widthPercent:75,alignment:"left"}]};
  assert.deepEqual(apply(resized,{status:"draft",blocks:[photo]},{}).blocks,resized.blocks);
  assert.throws(()=>apply(next,{status:"published",blocks:[photo]},{}),/NOTION_ARTICLE_STYLED_BLOCK_REVIEW_REQUIRED/);
  assert.throws(()=>apply(next,{status:"draft",blocks:[{...photo,id:"admin-photo"}]},{}),/NOTION_ARTICLE_STYLED_BLOCK_REVIEW_REQUIRED/);
  assert.throws(()=>apply({blocks:[]},{status:"draft",blocks:[photo]},{}),/NOTION_ARTICLE_STYLED_BLOCK_REVIEW_REQUIRED/);
});
