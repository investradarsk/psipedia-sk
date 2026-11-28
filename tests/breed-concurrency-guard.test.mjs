import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import vm from "node:vm";
import { mergeManagedBreedEdit, mergeNotionBreedInput } from "../lib/breed-sync-preservation.ts";
import { reviewOnSaveStatements } from "../lib/admin-review-on-save.ts";
import { BREED_EVENT_SCALAR_COLUMNS } from "../lib/notion-breed-workcopy-field-sql.mjs";
import { breedSqlV2DirectFieldStatements, breedSqlV2CasGuard } from "../lib/breed-sql-v2-writer.mjs";
import { breedSqlPrimaryProjection } from "../lib/breed-sql-v2-primary-read.mjs";
import { BREED_ADDITIONAL_CANONICAL_SQL_FIELDS } from "../lib/breed-storage-decision.mjs";
import {breedSqlV2StructuredWritesEnabled,breedSqlV2PrimaryWriteEnabled,breedSqlV2FullSnapshotStatements}
  from "../lib/breed-sql-v2-writer.mjs";

// Execute the actual production SQL statement factory, including both kinds
// of relation replacement, on isolated real SQLite. This is not a production
// D1 call and does not substitute a mocked SQL string for the guarded UPDATE.
const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const store = read("lib/breed-store.ts");
const api = read("app/api/admin/breeds/[id]/route.ts");
const editor = read("components/admin-breed-editor.tsx");
const notion = read("lib/notion-breed-sync.ts");

function section(src, first, after) {
  const a = src.indexOf(first);
  const b = src.indexOf(after, a);
  assert.ok(a !== -1 && b > a, first);
  return src.slice(a, b);
}
const factories =
  section(store, "function values(", "export async function createNotionWorkOnlyBreedDraft(") +
  "\n" +
  section(store, "const select =", "export async function listManagedBreedSummaries(") +
  // Exercise the production SQL projection without any historic physical columns.
  "\nconst readSelect = breedSqlPrimaryProjection(select);\n" +
  section(
    store,
    "export function buildManagedBreedUpdateStatements(",
    "export async function updateManagedBreedInlineIntro(",
  ).replace(/^export /, "");
const { buildManagedBreedUpdateStatements } = vm.runInNewContext(
  stripTypeScriptTypes(factories + "\n({buildManagedBreedUpdateStatements})"),
  { JSON, Date, clean: (value) => value,
    env: {},breedSqlV2StructuredWritesEnabled,breedSqlV2PrimaryWriteEnabled,breedSqlV2FullSnapshotStatements,breedSqlPrimaryProjection },
);

const stamp = "2026-10-15T09:00:00.000Z";
const later = "2026-10-15T09:00:01.000Z";
const next = "2026-10-15T09:00:02.000Z";

function payload(overrides = {}) {
  return {
    slug: "labrador-retriever",
    name: "Labrador retriever",
    status: "draft",
    image: "/media/breeds/main.webp",
    imageKey: "breeds/main.webp",
    gallery: [
      { imageUrl: "/media/breeds/gallery.webp", imageKey: "breeds/gallery.webp", alt: "Pri vode" },
    ],
    fciNumber: 122,
    fciGroup: 8,
    fciSection: "Retrievery",
    fciSectionNumber: "1",
    officialFciName: "LABRADOR RETRIEVER",
    validStandardDate: "2011-01-12",
    workingTrial: "Áno",
    importKey: "fci-122",
    fciStandard: { oci: "Hnedé", fci_standard_pdf: "https://www.fci.be/standard.pdf" },
    editorial: { overview: "Odborný text", healthTip: "Preventívne prehliadky" },
    sports: [{ key: "field-trials", label: "Field trials", rating: 5 }],
    relatedBreedIds: [3],
    relatedArticleIds: [10],
    directoryProfileIds: [20],
    searchText: "Labrador retriever",
    editorialComplete: true,
    origin: "Veľká Británia",
    group: "Retriever",
    size: "Stredný",
    weight: "25–36 kg",
    height: "54–57 cm",
    lifespan: "10–14 rokov",
    coat: "Krátka",
    energy: 5,
    trainability: 5,
    family: 5,
    children: 5,
    otherDogs: 4,
    apartment: 3,
    grooming: 2,
    shedding: 4,
    preyDrive: 3,
    intro: "Labrador",
    character: "Pôvodný charakter",
    needs: "Veľa práce",
    history: "História",
    exercise: "Každodenný pohyb",
    training: "Pravidelný výcvik",
    health: "Pôvodné zdravotné informácie",
    healthRisks: ["DBK"],
    goodFor: ["Aktívni ľudia"],
    consider: ["Čas"],
    sources: [{ label: "FCI", url: "https://www.fci.be/" }],
    accent: "forest",
    seo: { title: "Labrador", ogTitle: "Ručné OG", noindex: true },
    ...overrides,
  };
}
function adapter() {
  const sqlite = new DatabaseSync(":memory:");
  const dummy = {
    prepare(sql) {
      return {
        sql,
        bind(...args) {
          return { sql, args };
        },
      };
    },
  };
  const firstSql = buildManagedBreedUpdateStatements(dummy, 1, payload(), "admin", stamp, later)[0]
    .sql;
  const assignments = firstSql.match(
    /^UPDATE managed_breeds SET (.+) WHERE id=\? AND updated_at=\? RETURNING id$/,
  );
  assert.ok(assignments, "production UPDATE has expected CAS clause");
  const columns = [...assignments[1].matchAll(/(?:^|,)([a-z_]+)=/g)].map((match) => match[1]);
  assert.ok(columns.length >= 45, "full canonical columns are covered");
  sqlite.exec(
    "CREATE TABLE managed_breeds(id INTEGER PRIMARY KEY, created_at TEXT," +
      [...new Set(columns)].map((col) => col + " TEXT").join(",") +
      ")",
  );
  for (const column of BREED_ADDITIONAL_CANONICAL_SQL_FIELDS.managed_breeds) {
    if (!columns.includes(column) && !["id","created_at"].includes(column)) sqlite.exec("ALTER TABLE managed_breeds ADD COLUMN "+column+" TEXT");
  }
  sqlite.exec("CREATE TABLE breed_fci_standard(breed_id INTEGER PRIMARY KEY,"+BREED_ADDITIONAL_CANONICAL_SQL_FIELDS.breed_fci_standard.map(c=>c+" TEXT").join(",")+")");
  sqlite.exec("CREATE TABLE breed_editorial_text(breed_id INTEGER PRIMARY KEY,"+BREED_ADDITIONAL_CANONICAL_SQL_FIELDS.breed_editorial_text.map(c=>c+" TEXT").join(",")+")");
  sqlite.exec("CREATE TABLE breed_related_breeds(breed_id INTEGER, related_breed_id INTEGER, position INTEGER)");
  sqlite.exec("CREATE TABLE breed_public_facts(breed_id INTEGER PRIMARY KEY,origin_countries_json TEXT)");
  sqlite.exec("CREATE TABLE managed_articles(id INTEGER PRIMARY KEY)");
  sqlite.exec("CREATE TABLE directory_profiles(id INTEGER PRIMARY KEY,category TEXT)");
  sqlite.exec(
    "CREATE TABLE breed_article_relations(breed_id INTEGER,article_id INTEGER,created_at TEXT,created_by TEXT)",
  );
  sqlite.exec(
    "CREATE TABLE breed_directory_relations(breed_id INTEGER,profile_id INTEGER,relation_type TEXT,source TEXT,created_at TEXT,created_by TEXT)",
  );
  sqlite.exec("INSERT INTO managed_articles(id) VALUES (10),(11)");
  sqlite.exec(
    "INSERT INTO directory_profiles(id,category) VALUES (20,'chovatelske-stanice'),(21,'chovatelske-kluby')",
  );
  sqlite
    .prepare(
      "INSERT INTO managed_breeds(id,updated_at,status,slug,name) VALUES (1,?,'draft','labrador-retriever','Labrador retriever')",
    )
    .run(stamp);
  sqlite.exec("INSERT INTO breed_article_relations VALUES (1,10,'first','admin')");
  sqlite.exec(
    "INSERT INTO breed_directory_relations VALUES (1,20,'breeding-station','manual','first','admin')",
  );
  const db = {
    prepare: dummy.prepare,
    async batch(statements) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map(({ sql, args = [] }) => {
          const stmt = sqlite.prepare(sql);
          return /\bRETURNING\b/i.test(sql) || /^\s*SELECT\b/i.test(sql)
            ? { success:true,results: stmt.all(...args) }
            : { success:true,results: [], meta: stmt.run(...args) };
        });
        sqlite.exec("COMMIT");
        return results;
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
    },
  };
  const row = () => sqlite.prepare("SELECT * FROM managed_breeds WHERE id=1").get();
  const articleLinks = () =>
    sqlite
      .prepare("SELECT article_id FROM breed_article_relations ORDER BY article_id")
      .all()
      .map((x) => x.article_id);
  const directoryLinks = () =>
    sqlite
      .prepare("SELECT profile_id FROM breed_directory_relations ORDER BY profile_id")
      .all()
      .map((x) => x.profile_id);
  const write = (candidate, expectedVersion, nextVersion) =>
    db.batch(
      buildManagedBreedUpdateStatements(db, 1, candidate, "editor", expectedVersion, nextVersion),
    );
  return { sqlite, db, row, articleLinks, directoryLinks, write };
}

test("SQL-only full save excludes four obsolete object JSON columns and still includes canonical snapshot",()=>{
  const sqlMode=vm.runInNewContext(
    stripTypeScriptTypes(factories + "\n({buildManagedBreedUpdateStatements,values})"),
    {JSON,Date,clean:value=>value,
      env:{BREED_SQL_V2_WRITE_MODE:"sql",BREED_SQL_V2_READ_MODE:"sql"},
      breedSqlV2StructuredWritesEnabled,breedSqlV2PrimaryWriteEnabled,breedSqlV2FullSnapshotStatements,breedSqlPrimaryProjection},
  );
  const dummy={prepare(sql){return {sql,bind(...args){return {sql,args}}};}};
  const input=payload();
  const inserted=sqlMode.values(input);
  assert.equal(inserted.length,45);
  assert.notEqual(input.editorial.overview,"");
  const statements=sqlMode.buildManagedBreedUpdateStatements(dummy,1,input,"admin",stamp,later);
  const first=statements[0];
  for(const field of ["fci_standard_json","editorial_json","related_breeds_json","seo_json"])
    assert.equal(first.sql.includes(field+"="),false,field+" is legacy and must not be written");
  for(const field of ["gallery_json","sports_json","health_risks_json","good_for_json","sources_json"])
    assert.equal(first.sql.includes(field+"="),true,field+" is canonical list and must be written");
  assert.equal(first.sql.split("?").length-1,first.args.length,"SQL placeholders align with filtered values");
  assert.ok(statements.some(x=>x.sql?.includes("INSERT INTO breed_fci_standard")));
  assert.ok(statements.some(x=>x.sql?.includes("INSERT INTO breed_editorial_text")));
  assert.ok(statements.some(x=>x.sql?.includes("INSERT INTO breed_related_breeds")));
});

test("concurrent editor writes: first full update wins, stale save rolls back fields, FCI, gallery and links", async () => {
  const f = adapter();
  try {
    const first = payload({
      health: "Nové zdravotné informácie",
      gallery: [{ imageUrl: "/media/breeds/new.webp", alt: "Nová galéria" }],
      relatedArticleIds: [11],
      directoryProfileIds: [21],
    });
    const [result] = await f.write(first, stamp, later);
    assert.equal(result.results.length, 1);
    const winningRow = f.row();
    assert.equal(winningRow.updated_at, later);
    assert.equal(winningRow.health, "Nové zdravotné informácie");
    assert.deepEqual(f.articleLinks(), [11]);
    assert.deepEqual(f.directoryLinks(), [21]);
    const stale = payload({
      health: "ZASTARANÉ",
      gallery: [],
      relatedArticleIds: [10],
      directoryProfileIds: [20],
    });
    await assert.rejects(f.write(stale, stamp, next), /malformed JSON/);
    assert.deepEqual(f.row(), winningRow, "stale transaction must preserve every column");
    assert.deepEqual(f.articleLinks(), [11], "stale transaction must not change article links");
    assert.deepEqual(f.directoryLinks(), [21], "stale transaction must not change directory links");
  } finally {
    f.sqlite.close();
  }
});

test("delayed Notion import cannot overwrite a newer manual edit; current retry succeeds", async () => {
  const f = adapter();
  try {
    await f.write(payload({ training: "Editorovo nové tréningové usmernenie" }), stamp, later);
    const staleNotion = mergeNotionBreedInput(payload({ updatedAt: stamp }), {
      slug: "labrador-retriever",
      fciNumber: 122,
      training: "Starý Notion obsah",
      health: "",
    });
    await assert.rejects(f.write(staleNotion, stamp, next), /malformed JSON/);
    assert.equal(f.row().training, "Editorovo nové tréningové usmernenie");
    const refreshed = payload({ training: "Aktualizované po ručnom zosúladení" });
    await f.write(refreshed, later, next);
    assert.equal(f.row().training, "Aktualizované po ručnom zosúladení");
  } finally {
    f.sqlite.close();
  }
});

test("partial patch retains unrelated health, gallery, FCI, sports, SEO and relations", async () => {
  const f = adapter();
  try {
    const previous = payload();
    const edited = mergeManagedBreedEdit(previous, {
      character: "Zmenený charakter",
      seo: { description: "Nová metadáta" },
    });
    assert.equal(edited.health, previous.health);
    assert.deepEqual(edited.fciStandard, previous.fciStandard);
    assert.deepEqual(edited.gallery, previous.gallery);
    assert.deepEqual(edited.sports, previous.sports);
    assert.deepEqual(edited.relatedArticleIds, previous.relatedArticleIds);
    await f.write(edited, stamp, later);
    const row = f.row();
    assert.equal(row.character, "Zmenený charakter");
    assert.equal(row.health, previous.health);
    assert.equal(f.sqlite.prepare("SELECT fci_oci FROM breed_fci_standard WHERE breed_id=1").get().fci_oci, previous.fciStandard.oci);
    assert.equal(f.sqlite.prepare("SELECT fci_fci_standard_pdf FROM breed_fci_standard WHERE breed_id=1").get().fci_fci_standard_pdf, previous.fciStandard.fci_standard_pdf);
    assert.deepEqual(JSON.parse(row.gallery_json), previous.gallery);
    assert.deepEqual(JSON.parse(row.sports_json), previous.sports);
    assert.equal(row.seo_description, "Nová metadáta");
    assert.deepEqual(f.articleLinks(), [10]);
    assert.deepEqual(f.directoryLinks(), [20]);
  } finally {
    f.sqlite.close();
  }
});

test("same version can commit only once, including when the same payload is retried", async () => {
  const f = adapter();
  try {
    await f.write(payload(), stamp, later);
    const snapshot = f.row();
    await assert.rejects(f.write(payload(), stamp, next), /malformed JSON/);
    assert.deepEqual(f.row(), snapshot);
    assert.deepEqual(f.articleLinks(), [10]);
  } finally {
    f.sqlite.close();
  }
});

test("admin and Notion call-sites must use the read version and return an actionable conflict", () => {
  assert.match(api, /expectedUpdatedAt.*request\s*\.json/);
  assert.match(api, /status:\s*428/);
  assert.match(api, /error\s*instanceof\s*BreedUpdateConflictError/);
  assert.match(api, /status:\s*409/);
  // The breeder-style Admin editor submits only changed fields.
  // Independent editorial changes are written through per-field CAS;
  // legacy structural saves still carry the current server-side version.
  assert.match(api, /breedAdminSparseEdit\(patch, dirty\)/);
  assert.match(api, /saveBreedNotionField\(/);
  // Each dirty field uses current D1 optimistic concurrency, even if another
  // field was edited between opening the form and saving.
  assert.match(api, /for \(const field of \[\.\.\.new Set\(ordered\)\]\)/);
  assert.match(api, /mergeManagedBreedEdit\(current,single\), user\.email,current\.updatedAt/);
  assert.match(api, /user\.email,expectedUpdatedAt/);
  assert.match(editor, /expectedUpdatedAt,changedFieldKeys/);
  assert.match(editor, /setExpectedUpdatedAt\(\s*data\s*\.breed\s*\.updatedAt\s*\)/);
  assert.match(
    notion,
    /updateManagedBreed\(\s*existing\s*\.id,\s*payload,\s*SYNC_ACTOR,\s*existing\s*\.updatedAt\s*\)/,
  );
  assert.match(notion, /if\s*\(\s*mapping\s*&&\s*receipt\s*\.hash\s*===\s*contentHash\s*\)/);
  assert.match(notion, /return\s*"unchanged"/);
  assert.match(
    store,
    /new\s*Date\(\s*Math\s*\.max\(\s*Date\s*\.now\(\s*\),\s*previous\s*\+\s*1\s*\)\s*\)\s*\.toISOString\(\s*\)/,
  );
  assert.match(
    store,
    /breeds\s*\.map\(\s*\(\s*breed\s*\)\s*=>\s*Date\s*\.parse\(\s*breed\s*\.updatedAt\s*\)\s*\+\s*1\s*\)/,
  );
  assert.match(store, /SELECT\s*CASE\s*WHEN\s*changes\(\s*\)\s*=\s*1/);
  assert.match(
    store,
    /const\s*\[\s*breedResult,\s*articleResult,\s*directoryResult\s*\]\s*=\s*results\s*\.slice\(\s*-3\s*\)/,
  );
  assert.ok(
    store.indexOf("breed_update_guard") <
      store.search(/\.\.\.breedRelationStatements\(database,\s*id,\s*value,\s*user\)/),
  );
});


test("staged combined breed editor rolls back canonical, controlled and review changes together",async()=>{
  const fixture=adapter(),{sqlite,db}=fixture;
  try{
    sqlite.exec(`
      CREATE TABLE admin_record_tombstones(kind TEXT,record_id INTEGER);
      CREATE TABLE notion_unified_manual_fence(agenda TEXT,entity_id TEXT);
      CREATE TABLE admin_entity_reviews(entity_type TEXT,entity_id INTEGER,reviewed_at TEXT,reviewed_by TEXT,PRIMARY KEY(entity_type,entity_id));
      CREATE TABLE breed_notion_workcopy_links(breed_id INTEGER PRIMARY KEY,work_last_error_code TEXT);
      CREATE TABLE breed_notion_controlled_values(breed_id INTEGER PRIMARY KEY,values_json TEXT,revision INTEGER);
      INSERT INTO breed_notion_controlled_values VALUES(1,'{"heightMin":20}',3);
      INSERT INTO breed_fci_standard(breed_id) VALUES(1);
      INSERT INTO breed_editorial_text(breed_id) VALUES(1);
    `);
    const code=section(store,"export async function saveManagedBreedCombined(","export async function deleteManagedBreed(").replace(/^export /,"");
    const combined=vm.runInNewContext(stripTypeScriptTypes(
      section(store,"function values(","function breedSqlOnlyUpdate(")+"\n"+
      code+"\n({saveManagedBreedCombined})"
    ),{JSON,Date,clean:v=>v,mergeManagedBreedEdit,reviewOnSaveStatements,
      BREED_EVENT_SCALAR_COLUMNS,breedSqlV2DirectFieldStatements,breedSqlV2CasGuard,
      nextBreedVersion:()=>next,BreedUpdateConflictError:Error,
      readSelect:"SELECT * FROM managed_breeds",fromRow:(row,relations)=>({row,relations})}).saveManagedBreedCombined;
    const before={...payload(),id:1,updatedAt:stamp};
    const attempt=expectedControl=>combined({database:db,before,patch:{intro:"Nový úvod",editorial:{overview:"Nový text"}},
      fields:["intro","editorial.overview"],actor:"owner",expectedRevision:stamp,reviewOnSave:true,
      controlledStatements:()=>[
        db.prepare("UPDATE breed_notion_controlled_values SET values_json=?,revision=revision+1 WHERE breed_id=1 AND revision=?").bind('{"heightMin":25}',expectedControl),
        breedSqlV2CasGuard(db),
      ]});
    await assert.rejects(attempt(2));
    assert.equal(fixture.row().updated_at,stamp);
    assert.equal(sqlite.prepare("SELECT count(*) n FROM admin_entity_reviews").get().n,0);
    assert.equal(sqlite.prepare("SELECT revision FROM breed_notion_controlled_values").get().revision,3);
    assert.deepEqual(fixture.articleLinks(),[10]);
    assert.deepEqual(fixture.directoryLinks(),[20]);
    await attempt(3);
    assert.equal(fixture.row().intro,"Nový úvod");
    assert.equal(fixture.row().updated_at,next);
    assert.equal(sqlite.prepare("SELECT revision FROM breed_notion_controlled_values").get().revision,4);
    assert.equal(sqlite.prepare("SELECT reviewed_by FROM admin_entity_reviews").get().reviewed_by,"owner");
    assert.equal(sqlite.prepare("SELECT created_at FROM breed_article_relations").get().created_at,"first");
    assert.equal(sqlite.prepare("SELECT created_at FROM breed_directory_relations").get().created_at,"first");
    await assert.rejects(attempt(4));
    assert.equal(sqlite.prepare("SELECT revision FROM breed_notion_controlled_values").get().revision,4);
  }finally{sqlite.close();}
});
