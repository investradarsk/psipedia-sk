import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { articleToCanonicalContinuousDocument } from "../lib/article-continuous-document.ts";
import { continuousDocumentToArticleFields } from "../lib/article-continuous-roundtrip.ts";
import { legacyRichTextToDocument } from "../lib/editorial-content.ts";

function fixture() {
  const intro = "Úvodný **text** s odkazom.";
  return {
    intro,
    introRichText: legacyRichTextToDocument(intro),
    takeaway: "Dôležitá veta",
    takeawayRichText: legacyRichTextToDocument("**Dôležitá** veta"),
    blocks: [
      { id: "t1", type: "text", content: "Pôvodný **odsek**", richText: legacyRichTextToDocument("Pôvodný **odsek**"), alignment: "center", future: ["retain"] },
      { id: "h2", type: "h2", text: "Nadpis" },
      { id: "img", type: "image", url: "/media/a.webp", imageKey: "original-key", alt: "Fotografia", caption: "Starý popis", credit: "Autor", size: "wide" },
      { id: "s1", type: "source", label: "Výskum", url: "https://example.org/1", accessedAt: "2026-11-22" },
      { id: "cta", type: "cta", text: "Pozrieť", buttonText: "Ponuka", url: "https://example.org/dognet", sponsored: true, newTab: true },
      { id: "s2", type: "source", label: "Výskum 2", url: "https://example.org/2" },
      { id: "gal", type: "gallery", images: [{ url: "/media/g.webp", imageKey: "gallery-original", alt: "G" }] },
      { id: "video", type: "embed", url: "https://youtu.be/2LQ2G9ZBzWc", title: "Video", caption: "Pôvodný popis" },
    ],
  };
}
function convert(document, original = fixture()) {
  return continuousDocumentToArticleFields(document, {
    originalIntro: { intro: original.intro, introRichText: original.introRichText },
  });
}

test("CONTINUOUS STEP 4: clean editor read returns exact original ArticleBlock objects and raw introduction", () => {
  const input = fixture();
  const before = JSON.stringify(input);
  const document = articleToCanonicalContinuousDocument(input);
  const result = convert(document, input, input.blocks.filter(b => !["text", "h2", "h3"].includes(b.type)).map(b => b.id));
  assert.equal(result.intro, input.intro);
  assert.deepEqual(result.introRichText, input.introRichText);
  assert.deepEqual(result.takeawayRichText, input.takeawayRichText);
  assert.equal(result.takeaway, input.takeaway);
  assert.deepEqual(result.blocks, input.blocks);
  assert.equal(JSON.stringify(input), before);
});

test("CONTINUOUS STEP 4: body text edit retains link/bold, alignment, original IDs and native media", () => {
  const original = fixture();
  const document = articleToCanonicalContinuousDocument(original);
  const paragraph = document.content.find(node => node.attrs?.sourceBlockId === "t1");
  paragraph.content[0].text = "Upravený ";
  const result = convert(document, original);
  assert.equal(result.blocks[0].id, "t1");
  assert.equal(result.blocks[0].type, "text");
  assert.equal(result.blocks[0].alignment, "center");
  assert.equal(result.blocks[0].future[0], "retain");
  assert.equal(result.blocks[0].content.includes("Upravený"), true);
  assert.equal(result.blocks[0].richText.content[0].content.some(n => n.marks?.some(m => m.type === "bold")), true);
  assert.deepEqual(result.blocks.slice(1), original.blocks.slice(1));
  assert.equal(result.intro, original.intro, "body-only edit must not rewrite raw Markdown intro");
});

test("CONTINUOUS STEP 4: native widget form can update image while keeping original imageKey and source order", () => {
  const input = fixture();
  const document = articleToCanonicalContinuousDocument(input);
  const image = document.content.find(node => node.attrs?.sourceBlockId === "img");
  image.attrs.block = { ...image.attrs.block, caption: "Nový popis" };
  const result = convert(document, input);
  assert.equal(result.blocks[2].caption, "Nový popis");
  assert.equal(result.blocks[2].imageKey, "original-key");
  assert.deepEqual(result.blocks.filter(b => b.type === "source").map(b => b.id), ["s1", "s2"]);
  assert.equal(result.blocks[4].url, "https://example.org/dognet");
  assert.equal(result.blocks[4].sponsored, true);
});

test("CONTINUOUS STEP 4: ProseMirror link defaults do not rewrite raw intro or untouched body Markdown", () => {
  const input = fixture();
  input.intro = "Úvod s **dôrazom** a [odkazom](https://psipedia.sk).";
  input.introRichText = legacyRichTextToDocument(input.intro);
  input.blocks[0].content = "Starý **text** a [odkaz](https://example.org/guide).";
  input.blocks[0].richText = legacyRichTextToDocument(input.blocks[0].content);
  const document = articleToCanonicalContinuousDocument(input);
  for (const node of document.content) {
    for (const inline of node.content ?? []) {
      for (const mark of inline.marks ?? []) {
        if (mark.type === "link") {
          mark.attrs.target = "_blank";
          mark.attrs.rel = "noopener noreferrer nofollow";
          mark.attrs.class = null;
        }
      }
    }
  }
  const image = document.content.find(node => node.attrs?.sourceBlockId === "img");
  image.attrs.block = { ...image.attrs.block, caption: "Upravený len obrázok" };
  const result = convert(document, input);
  assert.equal(result.intro, input.intro);
  assert.deepEqual(result.introRichText, input.introRichText);
  assert.equal(result.blocks[0].content, input.blocks[0].content);
  assert.deepEqual(result.blocks[0].richText, input.blocks[0].richText);
  assert.equal(result.blocks[2].caption, "Upravený len obrázok");
});

test("CONTINUOUS STEP 4: editor can append a new paragraph and new heading without touching original blocks", () => {
  const input = fixture();
  const document = articleToCanonicalContinuousDocument(input);
  document.content.push({ type: "paragraph", content: [{ type: "text", text: "Nová veta v článku." }] });
  document.content.push({ type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Nový podnadpis" }] });
  const result = convert(document, input);
  assert.deepEqual(result.blocks.slice(0, -2), input.blocks);
  assert.equal(result.blocks.at(-2).type, "text");
  assert.match(result.blocks.at(-2).content, /Nová veta/);
  assert.equal(result.blocks.at(-1).type, "h3");
  assert.equal(result.blocks.at(-1).text, "Nový podnadpis");
});

test("CONTINUOUS STEP 4: Enter after original H2 preserves heading and creates a new body block ID", () => {
  const original = fixture();
  const doc = articleToCanonicalContinuousDocument(original);
  const headingAt = doc.content.findIndex(node => node.attrs?.sourceBlockId === "h2");
  const heading = doc.content[headingAt];
  // ProseMirror's splitBlock copies the original heading attributes to the
  // next paragraph, so both carry the same origin even though one is new.
  doc.content.splice(headingAt + 1, 0, {
    type: "paragraph",
    attrs: structuredClone(heading.attrs),
    content: [{ type: "text", text: "Nový odsek po nadpise" }],
  });
  const result = convert(doc, original);
  assert.equal(result.blocks[1].type, "h2");
  assert.equal(result.blocks[1].text, "Nadpis");
  assert.equal(result.blocks[1].id, "h2");
  assert.equal(result.blocks[2].type, "text");
  assert.equal(result.blocks[2].content, "Nový odsek po nadpise");
  assert.notEqual(result.blocks[2].id, "h2");
  assert.deepEqual(result.blocks.slice(3), original.blocks.slice(2));
});

test("CONTINUOUS STEP 4: empty intro is editable and becomes intro without spilling into body", () => {
  const input = fixture();
  input.intro = "";
  input.introRichText = legacyRichTextToDocument("");
  const document = articleToCanonicalContinuousDocument(input);
  document.content[0].content = [{ type: "text", text: "Nový úvod pred telom." }];
  const result = convert(document, input);
  assert.equal(result.intro, "Nový úvod pred telom.");
  assert.deepEqual(result.blocks, input.blocks);
});

test("CONTINUOUS STEP 4: deleting takeaway, divider and native widgets is a valid edit", () => {
  const input = fixture();
  const doc = articleToCanonicalContinuousDocument(input);
  doc.content = doc.content.filter(node => node.attrs?.sourceBlockId !== "img"
    && node.attrs?.kind !== "boundary" && node.attrs?.kind !== "takeaway");
  const result = convert(doc, input);
  assert.equal(result.intro, input.intro);
  assert.equal(result.takeaway, "");
  assert.deepEqual(result.blocks, input.blocks.filter(block => block.id !== "img"));
  const blank = convert({ type: "doc", content: [{ type: "paragraph" }] }, input);
  assert.equal(blank.intro, "");
  assert.equal(blank.takeaway, "");
  assert.deepEqual(blank.blocks, []);
});

test("CONTINUOUS STEP 4: moved takeaway does not consume adjacent body text", () => {
  const input = fixture();
  const doc = articleToCanonicalContinuousDocument(input);
  const index = doc.content.findIndex(node => node.attrs?.kind === "takeaway");
  doc.content.push(...doc.content.splice(index, 1));
  assert.deepEqual(convert(doc, input).blocks, input.blocks);
  assert.equal(convert(doc, input).takeaway, input.takeaway);
});

test("CONTINUOUS STEP 4: unsupported content still rejects unsafe partial save", () => {
  const input = fixture();
  const full = articleToCanonicalContinuousDocument(input);
  const malformed = structuredClone(full);
  malformed.content.push({ type: "customFuture", text: "NEMAZAŤ TENTO TEXT" });
  assert.throws(() => convert(malformed, input), /Nepodporovaný uzol/);
  const unsafe = structuredClone(full);
  unsafe.content.find(node => node.attrs?.sourceBlockId === "t1").content[0].marks = [{ type: "unsupportedMark" }];
  assert.throws(() => convert(unsafe, input), /Unsupported Tiptap mark/);
});

test("CONTINUOUS STEP 4: one of two historical duplicate widgets can be removed", () => {
  const input = fixture();
  input.blocks.push({ ...structuredClone(input.blocks[2]), caption: "Separate source position" });
  const doc = articleToCanonicalContinuousDocument(input);
  doc.content = doc.content.filter(node => node.attrs?.sourceBlockIndex !== 8);
  assert.deepEqual(convert(doc, input).blocks, input.blocks.slice(0, -1));
});

test("CONTINUOUS STEPS 3–5: editable workspace exists without a new storage or Notion write path", () => {
  const ui = readFileSync("components/admin-article-continuous-editor.tsx", "utf8");
  const parent = readFileSync("components/admin-article-editor.tsx", "utf8");
  const roundtrip = readFileSync("lib/article-continuous-roundtrip.ts", "utf8");
  assert.match(ui, /data-article-continuous-editable/);
  assert.match(ui, /continuousDocumentToArticleFields/);
  assert.match(ui, /AdminArticleBlockEditor/);
  assert.match(parent, /<AdminArticleContinuousEditor/);
  assert.match(parent, /setIntro\(fields\.intro\)/);
  assert.match(parent, /setBlocks\(fields\.blocks\)/);
  assert.match(parent, /async function save\(nextStatus/);
  assert.doesNotMatch(ui + roundtrip, /fetch\(|saveManagedArticle|blocks_json\s*=|notion\.pages\.update/);
});


test("CONTINUOUS: empty paragraphs around native widgets do not create phantom blocks", () => {
  const input = fixture();
  const doc = articleToCanonicalContinuousDocument(input);
  const imageAt = doc.content.findIndex(node => node.attrs?.sourceBlockId === "img");
  doc.content.splice(imageAt, 0, { type: "paragraph" });
  doc.content.push({ type: "paragraph", content: [{ type: "text", text: "  " }] });
  doc.content.push({ type: "paragraph" });
  const positions = new Map();
  const result = continuousDocumentToArticleFields(doc, { onBlockPosition: (block, index) => positions.set(block.id, index) });
  assert.deepEqual(result.blocks, input.blocks);
  assert.equal(doc.content[positions.get("img")].attrs.sourceBlockId, "img");
});

test("CONTINUOUS: old empty paragraphs are removed but empty headings and actual widgets remain", () => {
  const input = fixture();
  input.blocks.push({ id: "old-empty", type: "text", content: "" });
  input.blocks.push({ id: "empty-heading", type: "h2", text: "" });
  input.blocks.push({ id: "empty-quote", type: "quote", content: "" });
  const result = convert(articleToCanonicalContinuousDocument(input), input, ["empty-quote"]);
  assert.deepEqual(result.blocks, input.blocks.filter(block => block.id !== "old-empty"));
});

test("CONTINUOUS: a new empty heading still maps to its precise editor node", () => {
  const input = fixture();
  const doc = articleToCanonicalContinuousDocument(input);
  doc.content.push({ type: "heading", attrs: { level: 2 } });
  const positions = new Map();
  const result = continuousDocumentToArticleFields(doc, { onBlockPosition: (block, index) => positions.set(block.id, index) });
  const last = result.blocks.at(-1);
  assert.equal(last.type, "h2");
  assert.equal(last.text, "");
  assert.equal(positions.get(last.id), doc.content.length - 1);
});

test("Word heading split preserves marked selection, order, native widget and unique IDs", () => {
  const input = fixture();
  const doc = articleToCanonicalContinuousDocument(input);
  const i = doc.content.findIndex(n=>n.attrs?.sourceBlockId==="t1");
  const original = doc.content[i];
  doc.content.splice(i,1,
    {...original,content:[{type:"text",text:"Before"}]},
    {type:"heading",attrs:{...original.attrs,level:2,textAlign:"center"},content:[{type:"text",text:"Selected",marks:[{type:"fontSize",attrs:{value:26}},{type:"bold"}]}]},
    {...original,content:[{type:"text",text:"After"}]});
  const result = convert(doc,input);
  assert.deepEqual(result.blocks.slice(0,3).map(b=>b.type),["text","h2","text"]);
  assert.equal(result.blocks[1].richText.content[0].content[0].marks[0].value,26);
  assert.equal(new Set(result.blocks.map(b=>b.id)).size,result.blocks.length);
  assert.deepEqual(result.blocks.slice(3),input.blocks.slice(1));
  assert.deepEqual(convert(articleToCanonicalContinuousDocument(result),result).blocks,result.blocks);
});


test("Word-style table cell paste extends the grid and preserves existing cells", async () => {
  const {pasteArticleTableCells,moveArticleTableRow,moveArticleTableColumn}=await import("../lib/article-table-edit.ts");
  const original={id:"table",type:"table",headers:["A","B"],rows:[["a","b"],["c","d"]]};
  const next=pasteArticleTableCells(original,0,1,"X\tY\nZ\tW");
  assert.deepEqual(next.headers,["A","B",""]);
  assert.deepEqual(next.rows,[["a","X","Y"],["c","Z","W"]]);
  assert.deepEqual(moveArticleTableRow(next,0,1).rows,[["c","Z","W"],["a","X","Y"]]);
  assert.deepEqual(moveArticleTableColumn(next,2,0).rows,[["Y","a","X"],["W","c","Z"]]);
  assert.deepEqual(original.rows,[["a","b"],["c","d"]]);
  assert.equal(pasteArticleTableCells(original,0,11,"a\tb"),null);
});
test("Word-style prose search respects exact document positions and literal punctuation",async()=>{
  const {findArticleTextRanges}=await import("../lib/article-editor-search.ts");
  const {Schema}=await import("@tiptap/pm/model");
  const schema=new Schema({nodes:{doc:{content:"paragraph+"},paragraph:{content:"text*",group:"block"},text:{}},marks:{bold:{}}});
  const doc=schema.nodeFromJSON({type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"A."},{type:"text",text:"bc",marks:[{type:"bold"}]},{type:"text",text:" a.bc"}]}]});
  assert.deepEqual(findArticleTextRanges(doc,"a.bc"),[{from:1,to:5},{from:6,to:10}]);
  assert.deepEqual(findArticleTextRanges(doc,"a.bc",true),[{from:6,to:10}]);
});
test("Image width and alignment are retained by the existing article JSON normalizer",async()=>{
  const {normalizeArticleBlocks}=await import("../lib/article-blocks.ts");
  const block={id:"image",type:"image",url:"/media/photo.webp",alt:"ALT",imageKey:"original",size:"normal",widthPercent:50,alignment:"right"};
  const [normalized]=normalizeArticleBlocks([block]);
  assert.equal(normalized.widthPercent,50);
  assert.equal(normalized.alignment,"right");
  assert.equal(normalized.imageKey,"original");
  assert.equal(normalizeArticleBlocks([{...block,widthPercent:1000,alignment:"bad"}])[0].widthPercent,undefined);
});

test("Writing statistics and recovery preserve version and per-article key", async () => {
  const {articleWritingKey,articleWritingStats,readArticleWritingRecovery}=await import("../lib/article-writing-recovery.ts");
  const input=fixture();
  const snapshot={...input,title:"Názov",slug:"nazov",slugEdited:true,excerpt:"Perex"};
  const recovery={version:1,base:"2026-11-30T00:00:00Z",savedAt:1,snapshot};
  assert.deepEqual(readArticleWritingRecovery(JSON.stringify(recovery)),recovery);
  assert.equal(readArticleWritingRecovery("{"),null);
  assert.notEqual(articleWritingKey(42,"clanky",null),articleWritingKey(43,"clanky",null));
  assert.notEqual(articleWritingKey(undefined,"clanky",null),articleWritingKey(undefined,"novinky",null));
  assert.deepEqual(articleWritingStats({intro:"Dve slová",takeaway:"",blocks:[]}),{words:2,characters:9,readingMinutes:1});
});

test("New prose and split headings keep editor-assigned identity across edits",()=>{
  const input=fixture();
  const doc=articleToCanonicalContinuousDocument(input);
  const id="c43f56ec-cc15-43b4-9cc9-7dd21e1ae044";
  doc.content.push({type:"heading",attrs:{level:2,editorNodeId:id},content:[{type:"text",text:"Nový"}]});
  assert.equal(convert(doc,input).blocks.at(-1).id,id);
  doc.content.at(-1).content[0].text="Upravený";
  assert.equal(convert(doc,input).blocks.at(-1).id,id);
});
