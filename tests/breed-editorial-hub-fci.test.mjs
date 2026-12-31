import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { AUDITED_BREED_ARTICLE_IDENTITIES, effectiveBreedArticleCtes } from "../lib/audited-breed-article-relations.ts";

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const atlas = source("app/plemena/page.tsx");
const browser = source("components/breed-browser.tsx");
const store = source("lib/article-store.ts");
const detail = source("app/plemena/[slug]/page.tsx");
const archive = source("app/clanky/plemena/page.tsx");
const collection = source("components/breed-article-collection.tsx");

test("atlas previews three breed articles after the club banner in the results column", () => {
  assert.match(atlas, /category: "Plemená", limit: 3/);
  assert.match(atlas, /<BreedBrowser[\s\S]*groupArticles=\{groupArticles\}/);
  const banner = atlas.indexOf('eyebrow="Hľadáš klub svojho plemena?"');
  const section = atlas.indexOf('id="clanky-o-plemenach"');
  const browserEnd = atlas.indexOf('</BreedBrowser>');
  assert.ok(banner >= 0 && section > banner, "articles follow club banner");
  assert.match(atlas, /href="\/clanky\/plemena"/);
  assert.doesNotMatch(atlas.slice(atlas.indexOf('className="breed-atlas-footer"')), /id="clanky-o-plemenach"/);
});

test("FCI group previews derive from persistent breed relation, not headline guesses", () => {
  assert.match(effectiveBreedArticleCtes, /FROM breed_article_relations r JOIN canonical_breeds b/);
  assert.match(effectiveBreedArticleCtes, /b\.status='published'/);
  assert.match(effectiveBreedArticleCtes, /NOT EXISTS \(SELECT 1 FROM explicit_breed_links/);
  assert.match(store, /PARTITION BY linked\.fci_group/);
  assert.match(store, /a\.category = 'Plemená'/);
  assert.match(browser, /articles=\{groupArticles\[group\.number\] \?\? \[\]\}/);
  assert.match(browser, /href=\{`\/clanky\/plemena\?fciGroup=\$\{group\.number\}`\}/);
  assert.match(collection, /if \(!articles\.length\) return null/);
  assert.match(collection, /limit=\{3\}/);
  assert.match(collection, /<EditorialTopicArticleGrid/);
});

test("SQLite ranks each FCI group separately, excludes drafts and de-duplicates relations", () => {
  const sql = store.match(/const rows = await database\.prepare\(`([\s\S]*?)`\)\.bind\(new Date\(\)\.toISOString\(\), safeLimit\)/)?.[1];
  assert.ok(sql, "group teaser query is inspectable");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      CREATE TABLE breed_article_relations (article_id INTEGER, breed_id INTEGER);
      CREATE TABLE managed_breeds (id INTEGER, fci_group INTEGER, status TEXT, slug TEXT, name TEXT, image_url TEXT, fci_number INTEGER, import_key TEXT, seo_noindex INTEGER, seo_canonical_url TEXT);
      CREATE TABLE managed_articles (id INTEGER, slug TEXT, category TEXT, portal_section TEXT, status TEXT, published_at TEXT);
    `);
    const breeds = db.prepare("INSERT INTO managed_breeds VALUES (?,?,?,?,?,?,?,?,?,?)");
    const addBreed = (id,group,status,slug=`breed-${id}`) => breeds.run(id,group,status,slug,slug,"",id,`fixture-${id}`,0,"");
    addBreed(1,1,"published"); addBreed(2,1,"published"); addBreed(3,8,"published"); addBreed(4,6,"draft");
    const article = db.prepare("INSERT INTO managed_articles VALUES (?,?,?,?,?,?)");
    for (let id=1;id<=5;id++) article.run(id,"article-"+id,"Plemená","clanky","published",`2026-11-0${id}T12:00:00Z`);
    article.run(6,"draft","Plemená","clanky","draft","2026-11-06T12:00:00Z");
    article.run(7,"general","Výcvik","clanky","published","2026-11-07T12:00:00Z");
    const link = db.prepare("INSERT INTO breed_article_relations VALUES (?,?)");
    link.run(1,1); link.run(1,2); link.run(2,1); link.run(3,1); link.run(4,1);
    link.run(5,3); link.run(6,1); link.run(7,1); link.run(5,4);
    const query = sql
      .replace("${effectiveBreedArticleCtes}", effectiveBreedArticleCtes)
      .replace("${PUBLIC_ARTICLE_SUMMARY_COLUMNS}","slug, category")
      .replace("${imageColumns}","id");
    const result = db.prepare(query).all("2026-11-23T00:00:00Z",3);
    assert.deepEqual(result.map(x=>[x.fci_group,x.slug]),[
      [1,"article-4"],[1,"article-3"],[1,"article-2"],[8,"article-5"],
    ]);
  } finally { db.close(); }
});

test("new breed editorial archive has search, FCI filter and true server pagination", () => {
  assert.match(archive, /const PATH = "\/clanky\/plemena"/);
  assert.match(archive, /path: PATH/);
  assert.match(archive, /getPublishedBreedArticleArchivePage/);
  assert.match(archive, /name="q"/);
  assert.match(archive, /fciGroups\.map/);
  assert.match(archive, /aria-current=\{fciGroup === group\.number/);
  assert.match(archive, /hasPrevious/);
  assert.match(archive, /hasNext/);
  assert.match(store, /SELECT COUNT\(\*\) AS count FROM managed_articles a/);
  assert.match(store, /FROM managed_articles a WHERE \$\{where\}/);
  assert.match(store, /LIMIT \? OFFSET \?/);
  assert.match(store, /g\.article_id = a\.id AND g\.fci_group = \?/);
});

test("breed detail has matching article cards after desktop and mobile facts, not as a full-width footer", () => {
  const desktop = detail.indexOf('{relatedArticleCard("desktop")}');
  const facts = detail.indexOf('className={styles.desktopFacts}');
  const promo = detail.indexOf('<ArticlePromo promoKey="veterinari"');
  const mobile = detail.indexOf('{relatedArticleCard("mobile")}');
  const mobileFacts = detail.indexOf('className={styles.mobileFacts}');
  const ratings = detail.indexOf('{ratings.length ? (');
  assert.ok(facts >= 0 && desktop > facts && promo > desktop);
  assert.ok(mobileFacts >= 0 && ratings > mobileFacts && mobile > ratings);
  assert.ok(detail.indexOf('id={`suvisiaci-obsah-${placement}`}') >= 0);
  assert.doesNotMatch(detail.slice(detail.indexOf('        </PublicHelpProfileDetailLayout>')), /relatedArticles\.map/);
});


test("all thirteen audited articles derive group membership and canonical profile links without guesses", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE breed_article_relations(article_id INTEGER, breed_id INTEGER);
      CREATE TABLE managed_breeds(id INTEGER, fci_group INTEGER, status TEXT, slug TEXT, name TEXT, image_url TEXT, fci_number INTEGER, import_key TEXT, seo_noindex INTEGER, seo_canonical_url TEXT);
      CREATE TABLE managed_articles(id INTEGER, slug TEXT, category TEXT, portal_section TEXT, status TEXT);`);
    const addBreed = db.prepare("INSERT INTO managed_breeds VALUES(?,?,?,?,?,?,?,?,?,?)");
    const addArticle = db.prepare("INSERT INTO managed_articles VALUES(?,?,?,?,?)");
    AUDITED_BREED_ARTICLE_IDENTITIES.forEach(([article,breed,group], i) => {
      addArticle.run(i+1,article,"Plemená","clanky","published");
      if (breed !== "lancashire-heeler") addBreed.run(i+1,group,"published",breed,breed,null,i+1,`key-${i}`,0,"");
    });
    addArticle.run(30,"portugalsky-vodny-pes-historia-rybari-copy","Plemená","clanky","published");
    assert.equal(db.prepare(`WITH ${effectiveBreedArticleCtes} SELECT COUNT(*) AS n FROM effective_breed_article_groups`).get().n,13);
    assert.equal(db.prepare(`WITH ${effectiveBreedArticleCtes} SELECT COUNT(*) AS n FROM effective_breed_article_links`).get().n,12);
    const rows = db.prepare(`WITH ${effectiveBreedArticleCtes} SELECT a.slug,g.fci_group,b.slug AS breed FROM effective_breed_article_groups g JOIN managed_articles a ON a.id=g.article_id LEFT JOIN effective_breed_article_links l ON l.article_id=a.id LEFT JOIN managed_breeds b ON b.id=l.breed_id ORDER BY a.id`).all();
    assert.deepEqual(rows.map(row=>[row.slug,row.breed,row.fci_group]), AUDITED_BREED_ARTICLE_IDENTITIES.map(([article,breed,group])=>[article,breed === "lancashire-heeler" ? null : breed,group]));
    // An explicit valid editor relationship always supersedes the read fallback.
    db.prepare("INSERT INTO breed_article_relations VALUES(?,?)").run(11,1);
    assert.equal(db.prepare(`WITH ${effectiveBreedArticleCtes} SELECT breed_id FROM effective_breed_article_links WHERE article_id=11`).get().breed_id,1);
    db.prepare("UPDATE managed_breeds SET seo_noindex=1 WHERE id=12").run();
    assert.equal(db.prepare(`WITH ${effectiveBreedArticleCtes} SELECT COUNT(*) AS n FROM effective_breed_article_links WHERE article_id=12`).get().n,0);
  } finally { db.close(); }
});
