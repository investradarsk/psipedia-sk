import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { buildArticleAdminListQuery } from "../lib/article-admin-query.ts";
import { facebookArticlePublishedRange } from "../lib/facebook-article-picker-date.ts";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Facebook article picker uses publication status and authenticated requests", () => {
  const route = read("app/api/admin/facebook-images/article-picker/route.ts");
  assert.match(route, /getAdminApiUser/);
  assert.match(route, /requireAdminMutation/);
  assert.match(route, /const status = drafts \? "draft" as const : "published" as const/);
  assert.match(route, /effectiveArticleStatus\(article\.status, article\.publishedAt\)/);
  assert.match(route, /articleHref\(article\)/);
  assert.match(route, /copyArticlePhoto/);
  assert.doesNotMatch(route, /saveFacebookImagePost\(/);
});

test("Facebook profile picker separates Services, Help and Events without legacy duplicate categories", () => {
  const route = read("app/api/admin/facebook-images/profile-picker/route.ts");
  assert.match(route, /directoryCategories\.map/);
  assert.doesNotMatch(route, /allDirectoryCategories\.map/);
  assert.match(route, /id: "directory", label: "Služby pre psov"/);
  assert.match(route, /id: "help", label: "Pomoc psom"/);
  assert.match(route, /id: "events", label: "Podujatia"/);
  assert.match(route, /category IN \('treneri', 'psie-skoly'\)/);
  assert.match(route, /"utulky"/);
  assert.match(route, /"adopcia"/);
  assert.match(route, /"stratene-psy"/);
  assert.match(route, /"najdene-psy"/);
  assert.match(route, /eventPortalCategory/);
  assert.match(route, /eventHref/);
  assert.match(route, /directoryProfileHref/);
  assert.match(route, /copyFacebookProfileImage/);
  assert.doesNotMatch(route, /saveFacebookImagePost\(/);
});

test("Facebook picker only reads publicly visible source records and revalidates on POST", () => {
  const route = read("app/api/admin/facebook-images/profile-picker/route.ts");
  assert.match(route, /requireAdminMutation\(request, \{ strictProvenance: true \}\)/);
  assert.match(route, /status = 'published'/);
  assert.match(route, /status = 'PUBLISHED' AND published_at IS NOT NULL AND archived_at IS NULL/);
  assert.match(route, /status IN \('ACTIVE','RESERVED'\)/);
  assert.match(route, /status = 'ACTIVE' AND published_at IS NOT NULL AND duplicate_of_id IS NULL/);
  assert.match(route, /cancelled = 0/);
  assert.match(route, /COALESCE\(end_date,start_date\) >= \?/);
  assert.match(route, /AND id = \? LIMIT 1/);
  assert.match(route, /scopeFrom\(scopeParams\)/);
});

test("Editor supports hierarchical article/profile selection, link, photo and no auto publishing", () => {
  const editor = read("components/admin-facebook-images.tsx");
  const graphic = read("components/admin-facebook-graphic-editor.tsx");
  assert.match(editor, /setPickerKind\(pickerKind==="article"/);
  assert.match(editor, /setPickerKind\(pickerKind==="profile"/);
  assert.match(editor, /pickerGroups\.find\(group=>group\.id===pickerGroup\)/);
  assert.match(editor, /pickerCategory/);
  assert.match(editor, /Celý článok/);
  assert.match(editor, /Viac informácií/);
  assert.match(editor, /initialPhotoUrl=\{photoKeys\[graphicIndex\]\?"\/media\/"\+photoKeys\[graphicIndex\]:form\.imageUrl\}/);
  assert.match(graphic, /fetch\(localUrl\.pathname \+ localUrl\.search/);
  assert.match(graphic, /setPhoto\(new File/);
  assert.match(editor, /Uložiť koncept/);
});

test("Selecting an article also stages its own photo for the Facebook graphic editor", () => {
  const picker = read("components/admin-facebook-images.tsx");
  const graphic = read("components/admin-facebook-graphic-editor.tsx");
  const api = read("app/api/admin/facebook-images/article-picker/route.ts");

  // The authenticated API normally copies the article hero to FB media.
  assert.match(api, /copyArticlePhoto\(article, null\)/);
  // For an older image with a missing/stale R2 key, the visible same-origin
  // article photo gets copied through the same authenticated upload flow.
  assert.match(picker, /if\(!selectedImage\?\.imageKey&&item\.imageUrl\)/);
  assert.match(picker, /source\.origin===window\.location\.origin/);
  assert.match(picker, /mime==="image\/avif"/);
  assert.match(picker, /uploadAdminImage\(file,"facebook-images"\)/);
  assert.match(picker, /"facebook-images"\)/);
  assert.match(picker, /imageUrl:selectedImage\?\.imageUrl\|\|""/);
  assert.match(picker, /imageKey:selectedImage\?\.imageKey\|\|""/);
  assert.match(picker, /initialPhotoUrl=\{photoKeys\[graphicIndex\]\?"\/media\/"\+photoKeys\[graphicIndex\]:form\.imageUrl\}/);
  // The editor must actually load the selected local photo, not silently
  // return to the empty green template because of an overly narrow URL guard.
  assert.match(graphic, /new URL\(photoUrl, window\.location\.origin\)/);
  assert.match(graphic, /fetch\(localUrl\.pathname \+ localUrl\.search/);
  assert.match(graphic, /setPhoto\(new File\(\[blob\]/);
  assert.match(graphic, /throw Error\("Fotografia musí byť dostupná/);
  // Selecting content never grants publication consent.
  assert.doesNotMatch(picker.slice(picker.indexOf("async function selectContent("),
    picker.indexOf("const queryKey=", picker.indexOf("async function selectContent("))),
    /save\("scheduled"\)|setApproval\(/);
});

test("Existing from-profile handoff reuses the media copy helper", () => {
  assert.match(read("app/api/admin/facebook-images/from-profile/route.ts"), /copyFacebookProfileImage/);
  assert.match(read("lib/facebook-profile-image.ts"), /facebook-images\//);
});

test("Graphic editor uses Konva for movable objects and the vector brand source", () => {
  const graphic = read("components/admin-facebook-graphic-editor.tsx");
  const stage = read("components/facebook-konva-canvas.tsx");
  const styles = read("components/admin-facebook-graphic-editor.module.css");
  assert.match(stage, /export type GraphicLogo = "pill" \| "wordmark" \| "mark"/);
  assert.match(graphic, /logoScale/);
  assert.match(graphic, /photoFit/);
  assert.match(graphic, /Vľavo hore/);
  assert.match(graphic, /Vpravo dole/);
  assert.match(stage, /new Konva.Stage/);
  assert.match(stage, /new Konva.Transformer/);
  assert.match(stage, /createVectorMark/);
  assert.match(stage, /public\/favicon.svg/);
  assert.match(stage, /on\("dragend"/);
  assert.match(stage, /stage.toCanvas\(\{pixelRatio:1\}\)/);
  assert.match(styles, /touch-action:none/);
});

test("Category changes clear previous results and send the canonical group to the server", () => {
  const editor = read("components/admin-facebook-images.tsx");
  assert.match(editor, /params\.set\("group",pickerGroup\)/);
  assert.match(editor, /profileId:item\.id,group:pickerGroup,category:pickerCategory/);
  assert.match(editor, /setPickerGroup\(e\.target\.value\);setPickerCategory\(e\.target\.value==="breeds"\?"all":""\);setPickerItems\(\[\]\)/);
});

test("Breed picker offers all canonical published FCI winners and deep links", () => {
  const route = read("app/api/admin/facebook-images/profile-picker/route.ts");
  assert.match(route, /id: "breeds", label: "Plemená"/);
  assert.match(route, /"Všetky plemená"/);
  assert.match(route, /fciGroups\.map/);
  assert.match(route, /canonicalBreedIdsForRead\(env\)/);
  assert.match(route, /fci_group = \?/);
  assert.match(route, /breedProfileHref\(row\.slug, row\.fci_group\)/);
  assert.match(route, /ownedBreedImage\(profile\.image_url\)/);
  assert.match(route, /scope\.group === "breeds"/);
  const client = read("components/admin-facebook-images.tsx");
  assert.match(client, /pickerGroup==="breeds"\?"Skupina FCI":"Kategória"/);
});

test("Facebook photo copier supports local Psipedia breed images without public network fetches", () => {
  const helper = read("lib/facebook-profile-image.ts");
  assert.match(helper, /validPublicAsset/);
  assert.match(helper, /ASSETS\?:/);
  assert.match(helper, /bindings\.ASSETS\.fetch/);
  assert.match(helper, /bytes = data/);
  assert.match(helper, /MAX_BYTES/);
});

test("All Facebook picker lists include durable manual already-posted markers", () => {
  const articles = read("app/api/admin/facebook-images/article-picker/route.ts");
  const profiles = read("app/api/admin/facebook-images/profile-picker/route.ts");
  for (const route of [articles, profiles]) {
    assert.match(route, /readFacebookShareMarkers/);
    assert.match(route, /sharedToFacebook: markers\.marked\.has/);
    assert.match(route, /markingAvailable: markers\.available/);
  }
  assert.match(profiles, /facebookShareMarkerType\(scope\.group, scope\.category\)/);
});

test("Facebook shared checkboxes remain separate from content selection and do not auto publish", () => {
  const ui = read("components/admin-facebook-images.tsx");
  assert.match(ui, /<div key=\{item\.id\} className=\{styles\.pickerResultRow\}>/);
  assert.match(ui, /type="checkbox" checked=\{Boolean\(item\.sharedToFacebook\)\}/);
  assert.match(ui, /onChange=\{e=>void markAlreadyShared\(item,e\.target\.checked\)\}/);
  assert.match(ui, /\/api\/admin\/facebook-images\/content-share-marker/);
  assert.match(ui, /setPickerItems\(old=>old\.map\(row=>row\.id===item\.id\?\{\.\.\.row,sharedToFacebook\}:row\)\)/);
  assert.doesNotMatch(read("app/api/admin/facebook-images/content-share-marker/route.ts"), /saveFacebookImagePost|facebookImagePublish|publishToFacebook|directPublishConsent/);
});

test("Manual FB ledger is scoped, authenticated and independent of Notion", () => {
  const route = read("app/api/admin/facebook-images/content-share-marker/route.ts");
  const storage = read("lib/facebook-content-share-marker.ts");
  const migration = read("drizzle/0154_facebook_content_share_markers.sql");
  assert.match(route, /requireAdminMutation\(request, \{ strictProvenance: true \}\)/);
  assert.match(route, /setFacebookShareMarker\(type, Number\(body\.entityId\), body\.sharedToFacebook, auth\.user\.email\)/);
  assert.match(storage, /if \(group === "article"\) return "article"/);
  assert.match(storage, /if \(group === "breeds"\) return "breeds"/);
  assert.match(storage, /if \(category === "utulky"\) return "organization"/);
  assert.match(storage, /if \(category === "adopcia"\) return "adoption"/);
  assert.match(storage, /return "lost_found"/);
  assert.match(migration, /PRIMARY KEY\(content_type, entity_id\)/);
  assert.match(storage, /DELETE FROM facebook_content_share_markers/);
  assert.match(storage, /ON CONFLICT\(content_type,entity_id\) DO UPDATE/);
  assert.match(storage, /no such table:/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS facebook_content_share_markers/);
  assert.doesNotMatch(route+storage, /notion/i);
});

test("Manual Facebook ledger migration accepts same-id records across different sources", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(read("drizzle/0154_facebook_content_share_markers.sql"));
    db.prepare("INSERT INTO facebook_content_share_markers(content_type,entity_id,marked_at,marked_by) VALUES(?,?,?,?)")
      .run("article",7,"2026-11-03T12:00:00Z","admin@example.test");
    db.prepare("INSERT INTO facebook_content_share_markers(content_type,entity_id,marked_at,marked_by) VALUES(?,?,?,?)")
      .run("breeds",7,"2026-11-03T12:01:00Z","admin@example.test");
    assert.equal(db.prepare("SELECT COUNT(*) AS total FROM facebook_content_share_markers").get().total,2);
    db.prepare("DELETE FROM facebook_content_share_markers WHERE content_type=? AND entity_id=?").run("article",7);
    assert.equal(db.prepare("SELECT COUNT(*) AS total FROM facebook_content_share_markers").get().total,1);
  } finally { db.close(); }
});


test("Graphic text effects and custom backgrounds are independent for headline and extra texts", () => {
  const ui=read("components/admin-facebook-graphic-editor.tsx");
  const canvas=read("components/facebook-konva-canvas.tsx");
  assert.match(ui,/function TextAppearanceControls/);
  assert.match(ui,/onChange=\{patch=>updateExtra\(extra.id,\{appearance:/);
  assert.match(ui,/onChange=\{patch=>set\("headlineAppearance"/);
  assert.match(canvas,/function addTextBackground/);
  assert.match(canvas,/addTextBackground\(group,a,maxWidth,totalH/);
  assert.match(canvas,/addTextBackground\(node,a,item.width,label.height\(\)/);
  assert.match(canvas,/\.\.\.settings.headlineAppearance/);
  assert.match(canvas,/\.\.\.item.appearance/);
  assert.match(canvas,/stage.toCanvas\(\{pixelRatio:1\}\)/);
});

test("Independent graphic shapes share layer ordering, history and the PNG scene",()=>{
  const ui=read("components/admin-facebook-graphic-editor.tsx");
  const canvas=read("components/facebook-konva-canvas.tsx");
  const css=read("components/admin-facebook-graphic-editor.module.css");
  assert.match(ui,/function addShape/);
  assert.match(ui,/function removeShape/);
  assert.match(ui,/changeSettings\(\{\.\.\.settings,shapes:/);
  assert.match(ui,/onChangeShape=\{updateShape\}/);
  assert.match(ui,/updateShape\(graphicShape.id,\{locked:!locked\}/);
  assert.match(canvas,/function shapeGroup/);
  assert.match(canvas,/transformer.rotateEnabled\(isShape\)/);
  assert.match(canvas,/onChangeShape\(item.id,patch\)/);
  assert.match(canvas,/for\(const part of settings.layerOrder\)nodes.get\(part\)\?\.moveToTop/);
  assert.match(css,/data-tool=shapes/);
});

test("Studio saves editable projects and reusable templates locally",()=>{
  const ui=read("components/admin-facebook-graphic-editor.tsx");
  const storage=read("components/facebook-studio-storage.ts");
  const gallery=read("components/admin-facebook-images.tsx");
  assert.match(storage,/indexedDB.open/);
  assert.match(storage,/localStorage.setItem/);
  assert.match(ui,/writeStudioProject\(projectKey,\{settings,photo\}\)/);
  assert.match(ui,/writeStudioProject\("image:\/media\/"\+saved/);
  assert.match(ui,/function applyTemplate/);
  assert.match(gallery,/function reorderPhoto/);
  assert.match(gallery,/onDrop=\{event=>\{/);
});

test("Article picker combines manual markers and rubric with search before pagination", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE managed_articles (
      id INTEGER PRIMARY KEY, title TEXT, slug TEXT, excerpt TEXT, category TEXT,
      portal_section TEXT, status TEXT, published_at TEXT, updated_at TEXT
    );`);
    db.exec(read("drizzle/0154_facebook_content_share_markers.sql"));
    const article = db.prepare("INSERT INTO managed_articles VALUES (?, ?, ?, '', '', ?, ?, ?, ?)");
    for (const [id, title, section, status, date] of [
      [1, "Pes A", "novinky", "published", "2026-12-01"],
      [2, "Pes B", "novinky", "scheduled", "2026-12-10"],
      [3, "Pes C", "novinky", "scheduled", "2027-01-10"],
      [4, "Pes D", "novinky", "draft", "2026-12-10"],
      [5, "Pes E", "steniatka", "published", "2026-12-10"],
      [6, "Mačka", "novinky", "published", "2026-12-10"],
      [7, "Pes F", "novinky", "published", "2026-12-10"],
    ]) article.run(id, title, "row-" + id, section, status, date, date);
    const mark = db.prepare("INSERT INTO facebook_content_share_markers VALUES (?, ?, '2026-12-12', 'fixture')");
    mark.run("article", 1);
    mark.run("article", 5);
    mark.run("breeds", 2);
    function ids(shared, page = 1, portalSection = "novinky") {
      const q = buildArticleAdminListQuery({
        query: "pes", portalSection, status: "published", page, pageSize: 1,
        sort: "title", direction: "asc",
      }, portalSection, "2026-12-12T10:00:00Z", shared);
      const total = db.prepare(`SELECT COUNT(*) AS n FROM managed_articles ${q.where}`).get(...q.bindings).n;
      const rows = db.prepare(`SELECT id FROM managed_articles ${q.where} ORDER BY ${q.orderBy} LIMIT ? OFFSET ?`)
        .all(...q.bindings, q.pageSize, q.offset);
      return [total, rows.map(row => row.id)];
    }
    assert.deepEqual(ids("marked"), [1, [1]]);
    assert.deepEqual(ids("unmarked"), [2, [2]]);
    assert.deepEqual(ids("unmarked", 2), [2, [7]]);
    assert.deepEqual(ids("marked", 1, "steniatka"), [1, [5]]);
    assert.deepEqual(ids(), [3, [1]]);
    mark.run("article", 2);
    assert.deepEqual(ids("unmarked"), [1, [7]]);
    assert.deepEqual(ids("marked", 2), [2, [2]]);
  } finally { db.close(); }
});

test("Filtered article picker tolerates a not-yet-deployed marker table without reporting unchecked records", () => {
  const route = read("app/api/admin/facebook-images/article-picker/route.ts");
  assert.match(route, /facebookShareFilter/);
  assert.match(route, /isFacebookShareMarkerMigrationMissing\(error\)/);
  assert.match(route, /filterAvailable = false/);
  assert.match(route, /return listManagedArticleSummaries\(options\)/);
  assert.match(route, /available: false, marked: new Set/);
  assert.match(read("lib/article-store.ts"), /!options\.facebookShareFilter/);
});

test("Facebook article date filters use inclusive Bratislava dates through daylight saving", () => {
  const jump = facebookArticlePublishedRange("2026-03-29", "2026-03-29");
  assert.deepEqual(jump, {
    publishedFrom: "2026-03-28T23:00:00.000Z",
    publishedBefore: "2026-03-29T22:00:00.000Z",
  });
  assert.deepEqual(facebookArticlePublishedRange("2026-10-25", "2026-10-25"), {
    publishedFrom: "2026-10-24T22:00:00.000Z",
    publishedBefore: "2026-10-25T23:00:00.000Z",
  });
  assert.equal(facebookArticlePublishedRange("", "2026-12-19").publishedBefore, "2026-12-19T23:00:00.000Z");
  assert.throws(() => facebookArticlePublishedRange("2026-02-30", ""));
  assert.throws(() => facebookArticlePublishedRange("2026-12-20", "2026-12-19"));
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE managed_articles (id INTEGER, status TEXT, published_at TEXT);
      INSERT INTO managed_articles VALUES
        (1,'published','2026-03-28T22:59:59Z'),(2,'published','2026-03-28T23:00:00Z'),
        (3,'published','2026-03-29T21:59:59Z'),(4,'published','2026-03-29T22:00:00Z'),
        (5,'draft','2026-03-29T15:00:00Z');`);
    const q = buildArticleAdminListQuery({
      ...jump, page: 1, pageSize: 12, status: "published", query: "",
      portalSection: "all", sort: "updated", direction: "desc",
    }, undefined, "2026-04-01T00:00:00.000Z");
    assert.deepEqual(db.prepare(`SELECT id FROM managed_articles ${q.where} ORDER BY id`)
      .all(...q.bindings).map(row => row.id), [2,3]);
  } finally { db.close(); }
});

test("Unpublished article rows expose the saved version for inline planning, never a public payload", () => {
  const route=read("app/api/admin/facebook-images/article-picker/route.ts");
  const picker=read("components/admin-facebook-images.tsx");
  assert.match(route,/url: drafts \? "" : "https:\/\/psipedia\.sk"/);
  assert.match(route,/draftVersion: article\.updatedAt/);
  assert.match(picker,/inline initialDateTime=/);
  assert.ok(route.includes('editHref: `/admin/clanky/${article.id}?facebookDraft=1#article-publish`'));
  assert.match(route,/effectiveArticleStatus\(article\.status, article\.publishedAt\)/);
  assert.match(picker,/if\(item\.editHref\|\|selectionBusy/);
});

test("Draft article picker returns and renders the same saved cover thumbnails without enabling publication", () => {
  const route=read("app/api/admin/facebook-images/article-picker/route.ts");
  const picker=read("components/admin-facebook-images.tsx");
  const css=read("components/admin-facebook-images.module.css");
  assert.match(route,/imageUrl: article\.image \|\| ""/);
  assert.doesNotMatch(route,/imageUrl: drafts/);
  assert.match(route,/url: drafts \? ""/);
  assert.match(route,/effectiveArticleStatus\(article\.status, article\.publishedAt\) !== "published"/);
  assert.match(picker,/function PickerThumbnail/);
  assert.match(picker,/item\.imageUrl\?<img src=\{item\.imageUrl\}/);
  assert.match(picker,/className=\{styles\.pickerEmpty\}>Bez foto/);
  assert.match(picker,/onClick=\{\(\)=>setDraftToSchedule\(item\)\}>\s*<PickerThumbnail item=\{item\}\/>/);
  assert.match(picker,/href=\{item\.editHref\} target="_blank" rel="noopener">\s*<PickerThumbnail item=\{item\}\/>/);
  assert.match(picker,/onClick=\{\(\)=>void selectContent\(item\)\}>\s*<PickerThumbnail item=\{item\}\/>/);
  assert.match(css,/\.pickerResult\{display:grid;grid-template-columns:48px minmax\(0,1fr\) auto/);
  assert.match(css,/\.pickerResult\{grid-template-columns:42px minmax\(0,1fr\)/);
  assert.doesNotMatch(css,/\.pickerResult\.pickerDraft\{grid-template-columns:/);
});

test("Website lead time remains exactly five minutes over the Bratislava clock change", async () => {
  const {facebookArticleScheduleTimes} = await import("../lib/facebook-article-web-schedule.ts");
  const now=Date.parse("2026-01-01T00:00:00Z");
  const spring=facebookArticleScheduleTimes("2026-03-29","03:02",undefined,now);
  assert.equal(spring.websiteWall.time,"01:57");
  assert.equal(Date.parse(spring.facebookAt)-Date.parse(spring.websiteAt),300_000);
  assert.throws(()=>facebookArticleScheduleTimes("2026-03-29","02:30",undefined,now));
  const later=facebookArticleScheduleTimes("2026-10-25","02:02","later",now);
  assert.equal(later.websiteAt,"2026-10-25T00:57:00.000Z");
  assert.throws(()=>facebookArticleScheduleTimes("2026-10-25","02:02",undefined,now));
  assert.throws(()=>facebookArticleScheduleTimes("2026-10-25","02:02","later",Date.parse(later.websiteAt)));
});

test("Draft authorizations prevent scheduling a nonapproved or outdated revision", async () => {
  const {articleDraftReviewAllowsSchedule}=await import("../lib/facebook-article-web-schedule.ts");
  const db=new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE managed_articles (id INTEGER PRIMARY KEY, updated_at TEXT);
      CREATE TABLE article_authorizations (id INTEGER PRIMARY KEY, article_id INTEGER, status TEXT, article_version TEXT);
      INSERT INTO managed_articles VALUES (1,'v1'),(2,'v2'),(3,'v3'),(4,'v4'),(5,'v5'),(6,'v6'),(7,'v7');
      INSERT INTO article_authorizations VALUES
        (1,2,'approved','v2'),(2,3,'approved','old'),(3,4,'changes_requested','v4'),
        (4,5,'pending','v5'),(5,6,'revoked','v6'),(6,7,'approved','v7'),(7,7,'pending','v7');`);
    assert.deepEqual(db.prepare(`SELECT id FROM managed_articles WHERE ${articleDraftReviewAllowsSchedule} ORDER BY id`)
      .all().map(row=>row.id),[1,2]);
  } finally { db.close(); }
});

test("Coupled-time scheduling atomically guards exact article and Facebook revisions", async () => {
  const {articleDraftFacebookScheduleQueries}=await import("../lib/facebook-article-web-schedule.ts");
  const db=new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE managed_articles (
       id INTEGER PRIMARY KEY,status TEXT,published_at TEXT,updated_at TEXT,updated_by TEXT,social_caption TEXT
     );
     CREATE TABLE article_authorizations (id INTEGER PRIMARY KEY,article_id INTEGER,status TEXT,article_version TEXT);
     CREATE TABLE facebook_image_posts (id TEXT,version INTEGER,article_id INTEGER,article_publication_required INTEGER,
       status TEXT,scheduled_at TEXT,deleted_at TEXT,approval_status TEXT,image_key TEXT,caption TEXT,
       article_include_link INTEGER,approved_at TEXT,approved_by TEXT,updated_at TEXT,updated_by TEXT);
     CREATE TABLE facebook_image_publish_attempts (post_id TEXT);
     CREATE TABLE facebook_image_publisher_settings (id INTEGER PRIMARY KEY,enabled INTEGER);
     INSERT INTO facebook_image_publisher_settings VALUES (1,1);
     INSERT INTO managed_articles VALUES (1,'draft',NULL,'v1','author','keep photo caption');
     INSERT INTO article_authorizations VALUES (1,1,'approved','v1');
     INSERT INTO facebook_image_posts VALUES
       ('fb',2,1,1,'draft',NULL,NULL,'UNREVIEWED','image','old caption',0,NULL,NULL,'v1','author');`);
    const publish=(version,postVersion=2)=> {
      const statements=articleDraftFacebookScheduleQueries({
        id:1,version,websiteAt:"2099-12-19T16:55:00.000Z",facebookAt:"2099-12-19T17:00:00.000Z",
        updatedAt:"v2",editor:"editor",postId:"fb",postVersion,caption:"Post + link",
      });
      db.exec("BEGIN");
      try {
        const results=statements.map(q=>db.prepare(q.sql).get(...q.bindings)?.id);
        db.exec("COMMIT");return results;
      } catch(error) {db.exec("ROLLBACK");throw error;}
    };
    assert.deepEqual(publish("stale"),[undefined,undefined]);
    assert.deepEqual(publish("v1",1),[undefined,undefined]);
    db.exec("INSERT INTO article_authorizations VALUES (2,1,'pending','v1')");
    assert.deepEqual(publish("v1"),[undefined,undefined]);
    db.exec("UPDATE article_authorizations SET status='approved' WHERE id=2");
    db.exec("INSERT INTO facebook_image_publish_attempts VALUES ('fb')");
    assert.deepEqual(publish("v1"),[undefined,undefined]);
    db.exec("DELETE FROM facebook_image_publish_attempts");
    db.exec("UPDATE facebook_image_publisher_settings SET enabled=0");
    assert.deepEqual(publish("v1"),[undefined,undefined]);
    db.exec("UPDATE facebook_image_publisher_settings SET enabled=1");
    db.exec(`CREATE TRIGGER reject_fb_schedule BEFORE UPDATE ON facebook_image_posts BEGIN SELECT RAISE(ABORT,'FAILED'); END;`);
    assert.throws(()=>publish("v1"),/FAILED/);
    assert.equal(db.prepare("SELECT status FROM managed_articles").get().status,"draft");
    db.exec("DROP TRIGGER reject_fb_schedule");
    assert.deepEqual(publish("v1"),[1,"fb"]);
    assert.deepEqual(Object.values(db.prepare("SELECT status,published_at,updated_at,social_caption FROM managed_articles").get()),
      ["scheduled","2099-12-19T16:55:00.000Z","v2","keep photo caption"]);
    assert.deepEqual(Object.values(db.prepare("SELECT status,scheduled_at,approval_status,version,caption,article_include_link FROM facebook_image_posts").get()),
      ["scheduled","2099-12-19T17:00:00.000Z","APPROVED",3,"Post + link",1]);
    assert.deepEqual(publish("v1"),[undefined,undefined]);
  } finally { db.close(); }
});

test('article hashtag suggestions prioritize Slovak title terms and use perex/rubric as supporting signals', async () => {
  const { suggestFacebookArticleHashtags } = await import('../lib/facebook-article-hashtags.ts');
  assert.deepEqual(suggestFacebookArticleHashtags({
    title: 'Postroj alebo obojok: čo je vhodné pre psa?',
    excerpt: 'Akú výbavu zvoliť na prechádzky a ako nastaviť vodidlo?',
    category: 'Výbava pre psa',
  }), ['#Psipedia', '#PostrojPrePsa', '#ObojokPrePsa', '#VybavaPrePsa', '#Vodidlo']);
  assert.ok(suggestFacebookArticleHashtags({title:'Šteniatko v psej škôlke',excerpt:'Pri prvých návštevách riešime socializáciu.'}).includes('#SocializaciaPsa'));
  assert.ok(suggestFacebookArticleHashtags({title:'Nové výsledky',category:'Zdravie'}).includes('#ZdraviePsa'));
  assert.deepEqual(suggestFacebookArticleHashtags({title:'Pozvánka',excerpt:'https://example.test/obojok'}), ['#Psipedia','#ZivotSoPsom','#Psy']);
});

test('article hashtags append without touching handwritten text/links and never duplicate or truncate', async () => {
  const { appendFacebookArticleHashtags } = await import('../lib/facebook-article-hashtags.ts');
  const original = 'Vlastný text, aj s medzerami.  \n\nCelý článok: https://psipedia.sk/recenzie/postroj\n\n#psipedia #OBÔJOKPREPSA';
  const next = appendFacebookArticleHashtags(original, ['#Psipedia','#ObojokPrePsa','#PostrojPrePsa']);
  assert.equal(next, original + '\n\n#PostrojPrePsa');
  assert.equal(appendFacebookArticleHashtags(next, ['#PostrojPrePsa']), next);
  assert.equal(appendFacebookArticleHashtags('ABCDE', ['#LongTag'], 10), 'ABCDE');
  assert.equal(appendFacebookArticleHashtags('', ['#Invalid tag', '#Psipedia']), '#Psipedia');
});
