import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
const sql=readFileSync(new URL("../docs/proposals/article-full-snapshot-queue.sql",import.meta.url),"utf8");
const store=readFileSync(new URL("../lib/article-store.ts",import.meta.url),"utf8");
const sync=readFileSync(new URL("../lib/notion-article-sync.ts",import.meta.url),"utf8");
function fixture(){
  const db=new DatabaseSync(":memory:");
  const update=/AFTER UPDATE OF ([^\n]+) ON managed_articles/.exec(sql)[1].split(",");
  db.exec("CREATE TABLE managed_articles(id INTEGER PRIMARY KEY,"+update.map(c=>c+" TEXT").join(",")+")");
  db.exec("CREATE TABLE article_topic_assignments(article_id INTEGER,topic_id INTEGER);CREATE TABLE breed_article_relations(article_id INTEGER,breed_id INTEGER);");
  db.exec(sql);
  return db;
}
const count=db=>db.prepare("SELECT COUNT(*) AS n FROM article_full_snapshot_jobs").get().n;
test("migration installs inactive and captures no legacy writes",()=>{
  const db=fixture();
  db.exec("INSERT INTO managed_articles(id,title) VALUES(1,'A');UPDATE managed_articles SET title='B' WHERE id=1;");
  assert.equal(count(db),0);
  assert.equal(db.prepare("SELECT enabled FROM article_full_snapshot_control").get().enabled,0);
  db.close();
});
test("every persisted article field is an ID-only trigger; topic and breed clears also enqueue",()=>{
  const db=fixture();
  db.exec("UPDATE article_full_snapshot_control SET enabled=1;INSERT INTO managed_articles(id,title) VALUES(1,'A');");
  assert.equal(count(db),1);
  assert.equal(db.prepare("SELECT direction,article_id,notion_page_id FROM article_full_snapshot_jobs").get().article_id,1);
  db.exec("UPDATE article_full_snapshot_jobs SET state='done';UPDATE managed_articles SET title='A' WHERE id=1;");
  assert.equal(count(db),2); // same value, no history comparison
  db.exec("INSERT INTO article_topic_assignments VALUES(1,2);INSERT INTO breed_article_relations VALUES(1,3);");
  assert.equal(count(db),2); // one pending ID is enough
  db.exec("UPDATE article_full_snapshot_jobs SET state='done';DELETE FROM article_topic_assignments WHERE article_id=1;DELETE FROM breed_article_relations WHERE article_id=1;");
  assert.equal(count(db),3);
  db.close();
});
test("Notion-origin transaction skips row, topic and breed echoes; later Admin edit still enqueues",()=>{
  const db=fixture();
  db.exec("UPDATE article_full_snapshot_control SET enabled=1;BEGIN;INSERT INTO article_full_snapshot_inbound_context VALUES(1);INSERT INTO managed_articles(id,title) VALUES(1,'A');INSERT INTO article_topic_assignments VALUES(1,2);INSERT INTO breed_article_relations VALUES(1,3);DELETE FROM article_full_snapshot_inbound_context;COMMIT;");
  assert.equal(count(db),0);
  db.exec("UPDATE managed_articles SET title='B' WHERE id=1;");
  assert.equal(count(db),1);
  db.close();
});
test("failed inbound transaction cannot leave permanent loop suppression",()=>{
  const db=fixture();
  db.exec("UPDATE article_full_snapshot_control SET enabled=1;BEGIN;INSERT INTO article_full_snapshot_inbound_context VALUES(1);INSERT INTO managed_articles(id,title) VALUES(1,'A');ROLLBACK;");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM article_full_snapshot_inbound_context").get().n,0);
  db.exec("INSERT INTO managed_articles(id,title) VALUES(1,'B');");
  assert.equal(count(db),1);
  db.close();
});
test("new mode routes sweeps to the queue and skips all legacy writeback functions",()=>{
  for(const name of ["writeBackPublishedArticleToNotion","writeBackArticleBreedCategoryToNotion","writeBackArticleSeoToNotion","writeBackDraftArticleContentToNotion","ensureFirstArticleNotionCopy"]){
    const from=sync.indexOf("export async function "+name);
    assert.ok(from>=0);
    assert.match(sync.slice(from,from+1800),/NOTION_ARTICLE_EDITORIAL_MODE==="full-snapshot"/);
  }
  assert.match(sync,/return queue\.drainArticleSnapshotQueue/);
  assert.match(store,/INSERT INTO article_full_snapshot_inbound_context/);
  assert.match(store,/DELETE FROM article_full_snapshot_inbound_context/);
});

test("inbound snapshot CAS refuses a newer Admin row OR changed relationship set without any writes",()=>{
  const db=fixture();
  db.exec("ALTER TABLE managed_articles ADD COLUMN updated_at TEXT; INSERT INTO managed_articles(id,title,updated_at) VALUES(2663,'nový článok','v2'); INSERT INTO article_topic_assignments VALUES(2663,7); INSERT INTO breed_article_relations VALUES(2663,19);");
  const marker=store.match(/database\.prepare\("(INSERT INTO article_full_snapshot_inbound_context\(id\) SELECT CASE WHEN EXISTS[^"]+)"\)\.bind\(id,schedulingPrecondition/);
  assert.ok(marker,"production transaction guard must exist");
  const guard=db.prepare(marker[1]);
  for(const [revision,topics,breeds] of [["v1","7","19"],["v2","6","19"],["v2","7","20"]]){
    db.exec("BEGIN");
    assert.throws(()=>guard.run(2663,revision,2663,topics,2663,breeds),/CHECK constraint failed/);
    db.exec("ROLLBACK");
    assert.equal(db.prepare("SELECT title FROM managed_articles WHERE id=2663").get().title,"nový článok");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM article_full_snapshot_inbound_context").get().n,0);
  }
  db.exec("BEGIN");
  guard.run(2663,"v2",2663,"7",2663,"19");
  db.exec("DELETE FROM article_full_snapshot_inbound_context;COMMIT;");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM article_full_snapshot_inbound_context").get().n,0);
  db.close();
});
