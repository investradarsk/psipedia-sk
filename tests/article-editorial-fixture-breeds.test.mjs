import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import test from "node:test";
import { readEditorialNotionBreedIds as parse, readEditorialAdminBreedIds, proveEditorialBreedLinks } from "../lib/article-editorial-fixture-breeds.ts";

const source = "e2222222-2222-4222-8222-222222222222";
const oldSource = source.replace(/^e/, "f");
const first = source.replace(/^e2/, "d3"), next = source.replace(/^e2/, "c4"), canonical = first.replace(/^d3/,"b5");
const leaf = (...ids) => ({ type:"relation", relation:ids.map(id => ({id})) });
const compact = value => value.replaceAll("-","");

test("exact relation, distinction between clear and missing, normalized UUIDs and duplicates", () => {
  assert.deepEqual(parse(leaf(first.toUpperCase(),next)),[compact(next),compact(first)]);
  assert.deepEqual(parse(leaf()),[]);
  assert.equal(parse(undefined),undefined);
  assert.equal(parse({...leaf(first),has_more:true}),undefined);
  assert.equal(parse(leaf(first,compact(first))),undefined);
  assert.equal(parse(leaf(first.replace("-", ""))),undefined);
  assert.equal(parse(leaf(...Array.from({length:25},(_,i) => i.toString(16).padStart(32,"0")))),undefined);
  assert.deepEqual(readEditorialAdminBreedIds([2,1]),[1,2]);
  assert.equal(readEditorialAdminBreedIds([7,7]),undefined);
  assert.equal(readEditorialAdminBreedIds(["7"]),undefined);
});

test("both directions use active mapped work copy, not original, wrong source, inactive or deleted breeds", async () => {
  const sql = new DatabaseSync(":memory:");
  try {
    sql.exec(`CREATE TABLE managed_breeds(id INTEGER PRIMARY KEY);
      CREATE TABLE breed_notion_workcopy_links(breed_id INTEGER,work_notion_page_id TEXT,work_data_source_id TEXT,status TEXT);
      INSERT INTO managed_breeds VALUES(1),(2);`);
    const insert = sql.prepare("INSERT INTO breed_notion_workcopy_links VALUES (?,?,?,?)");
    insert.run(1,first,source,"ACTIVE"); insert.run(2,next,source,"ACTIVE");
    const db = { prepare(query){ return {bind(...args){ return {all:async()=>({success:true,results:sql.prepare(query)
      .all(Object.fromEntries(args.map((a,i)=>["?"+(i+1),a])))})};}};} };
    const exact = [{breedId:1,pageId:compact(first)},{breedId:2,pageId:compact(next)}];
    assert.deepEqual(await proveEditorialBreedLinks(db,source,{notionIds:[next,first]}),exact);
    assert.deepEqual(await proveEditorialBreedLinks(db,source,{adminIds:[2,1]}),exact);
    assert.deepEqual(await proveEditorialBreedLinks(db,source,{notionIds:[]}),[]);
    assert.equal(await proveEditorialBreedLinks(db,undefined,{adminIds:[]}),undefined);
    assert.equal(await proveEditorialBreedLinks(db,oldSource,{adminIds:[1]}),undefined);
    assert.equal(await proveEditorialBreedLinks(db,source,{notionIds:[canonical]}),undefined);
    sql.exec("UPDATE breed_notion_workcopy_links SET status='VERIFIED' WHERE breed_id=2");
    assert.equal(await proveEditorialBreedLinks(db,source,{notionIds:[next,first]}),undefined);
    sql.exec("DELETE FROM managed_breeds WHERE id=1");
    assert.equal(await proveEditorialBreedLinks(db,source,{adminIds:[1]}),undefined);
  } finally { sql.close(); }
});

test("guarded draft write adds, removes and clears only this article's relations; races do not mutate them", async () => {
  const { replaceFixtureArticleBreeds, readEditorialBreedAssignments } = await import("../lib/article-editorial-fixture-breeds.ts");
  const sql = new DatabaseSync(":memory:");
  try {
    sql.exec(`
      CREATE TABLE managed_articles(id INTEGER PRIMARY KEY, status TEXT, published_at TEXT, updated_at TEXT, updated_by TEXT);
      CREATE TABLE article_notion_sync(article_id INTEGER, notion_page_id TEXT, content_hash TEXT);
      CREATE TABLE article_notion_editorial_outbox(article_id INTEGER, notion_page_id TEXT);
      CREATE TABLE managed_breeds(id INTEGER PRIMARY KEY);
      CREATE TABLE breed_notion_workcopy_links(breed_id INTEGER,work_notion_page_id TEXT,work_data_source_id TEXT,status TEXT);
      CREATE TABLE breed_article_relations(article_id INTEGER,breed_id INTEGER,created_at TEXT,created_by TEXT,PRIMARY KEY(article_id,breed_id));
      INSERT INTO managed_articles VALUES(5,'draft',NULL,'2026-01-01T00:00:00.000Z','editor'),(6,'published','old','old','external');
      INSERT INTO article_notion_sync VALUES(5,'notion-page','witness');
      INSERT INTO managed_breeds VALUES(1),(2);
      INSERT INTO breed_article_relations VALUES(5,1,'original','first-editor'),(6,1,'original','other-editor');
    `);
    const insert = sql.prepare("INSERT INTO breed_notion_workcopy_links VALUES (?,?,?,?)");
    insert.run(1,first,source,"ACTIVE"); insert.run(2,next,source,"ACTIVE");
    let race = null;
    const db = { prepare(query) { return {bind(...args){
      const params = query.includes("?1") ? [Object.fromEntries(args.map((a,i)=>["?"+(i+1),a]))] : args;
      return {all:async()=>({success:true,results:sql.prepare(query).all(...params)}),
        async run() { return {success:true, meta:{changes:Number(sql.prepare(query).run(...params).changes)}}; }};
    }};}, async batch(statements){
      if(race) { sql.exec(race); race=null; }
      sql.exec("BEGIN");
      try {const result=[];for(const stmt of statements) result.push(await stmt.run());sql.exec("COMMIT");return result;}
      catch(error){sql.exec("ROLLBACK");throw error;}
    }};
    const one = {breedId:1,pageId:compact(first)}, two = {breedId:2,pageId:compact(next)};
    let updatedAt = "2026-01-01T00:00:00.000Z";
    const apply = (previous,desired) => replaceFixtureArticleBreeds(db,5,"sync",{
      previous,desired,sourceId:source,updatedAt,notionPageId:"notion-page",contentHash:"witness",
    });
    updatedAt = await apply([one],[one,two]);
    assert.deepEqual(await readEditorialBreedAssignments(db,5),[1,2]);
    assert.equal(sql.prepare("SELECT created_by FROM breed_article_relations WHERE article_id=5 AND breed_id=1").get().created_by,"first-editor");
    updatedAt = await apply([one,two],[two]);
    assert.deepEqual(await readEditorialBreedAssignments(db,5),[2]);
    race = "UPDATE breed_notion_workcopy_links SET status='ROLLED_BACK' WHERE breed_id=2";
    await assert.rejects(() => apply([two],[]),/WRITE_CONFLICT/);
    assert.deepEqual(await readEditorialBreedAssignments(db,5),[2]);
    sql.exec("UPDATE breed_notion_workcopy_links SET status='ACTIVE' WHERE breed_id=2");
    race = "INSERT INTO article_notion_editorial_outbox VALUES(5,'notion-page')";
    await assert.rejects(() => apply([two],[]),/WRITE_CONFLICT/);
    assert.deepEqual(await readEditorialBreedAssignments(db,5),[2]);
    sql.exec("DELETE FROM article_notion_editorial_outbox");
    updatedAt = await apply([two],[]);
    assert.deepEqual(await readEditorialBreedAssignments(db,5),[]);
    assert.deepEqual(await readEditorialBreedAssignments(db,6),[1]);
    assert.equal(sql.prepare("SELECT updated_by FROM managed_articles WHERE id=5").get().updated_by,"sync");
  } finally { sql.close(); }
});
