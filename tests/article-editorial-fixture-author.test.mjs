import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { editorialAuthorCells as cells, proveEditorialAuthor, readAdminEditorialAuthor, readNotionEditorialAuthor }
  from "../lib/article-editorial-fixture-author.ts";

const person = "Mária Testová";
const item = value => ({ type:"text", plain_text:value, text:{ content:value, link:null }, href:null });
const props = (id, name) => ({
  [cells.id]: { type:"number", number:id },
  [cells.byline]: { type:"rich_text", rich_text:[item(name)] },
  Autor:{ type:"people", people:[{ id:"not-a-byline" }] },
});

test("author selects an exact byline and ignores the private Notion people field", () => {
  const notion = props(3, person);
  assert.deepEqual(readNotionEditorialAuthor(notion), { profileId:3, byline:person });
  assert.deepEqual(readAdminEditorialAuthor({ authorProfileId:3, author:person }), readNotionEditorialAuthor(notion));
  assert.deepEqual(readNotionEditorialAuthor(props(null, person)), { profileId:null, byline:person });
  assert.equal(readNotionEditorialAuthor({Autor:notion.Autor}),undefined);
});

test("empty, absent, malformed and styled values cannot erase or reassign a byline", () => {
  for (const invalid of ["3",0,-1,1.5,undefined]) assert.equal(readNotionEditorialAuthor(props(invalid,person)),undefined);
  for (const invalid of ["", " " + person, person + "\n", person.normalize("NFD")])
    assert.equal(readNotionEditorialAuthor(props(3,invalid)),undefined);
  const partial = props(3,person); partial[cells.byline].has_more = true;
  assert.equal(readNotionEditorialAuthor(partial),undefined);
  const styled = props(3,person); styled[cells.byline].rich_text[0].annotations = {bold:true};
  assert.equal(readNotionEditorialAuthor(styled),undefined);
  const link = props(3,person); link[cells.byline].rich_text[0].text.link = {url:"https://psipedia.sk/"};
  assert.equal(readNotionEditorialAuthor(link),undefined);
  assert.equal(readAdminEditorialAuthor({author:person}),undefined);
});

test("active profile, exact byline, renamed/inactive/missing profile, and unlinked credited author", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec("CREATE TABLE editorial_author_profiles (id INTEGER PRIMARY KEY, display_name TEXT NOT NULL,is_active INTEGER NOT NULL)");
    sqlite.prepare("INSERT INTO editorial_author_profiles VALUES (?, ?, ?)").run(3,person,1);
    const db = { prepare(sql) {return {bind(id) { return {first:async () => sqlite.prepare(sql).get(id) ?? null}; }};} };
    const exact = { profileId:3, byline:person };
    assert.deepEqual(await proveEditorialAuthor(db,exact),exact);
    assert.equal(await proveEditorialAuthor(db,{...exact,byline:"Iné meno"}),undefined);
    assert.equal(await proveEditorialAuthor(db,{...exact,profileId:4}),undefined);
    sqlite.exec("UPDATE editorial_author_profiles SET is_active=0 WHERE id=3");
    assert.equal(await proveEditorialAuthor(db,exact),undefined);
    sqlite.exec("UPDATE editorial_author_profiles SET is_active=1, display_name='Nové meno' WHERE id=3");
    assert.equal(await proveEditorialAuthor(db,exact),undefined);
    assert.deepEqual(await proveEditorialAuthor(db,{...exact,profileId:null}),{...exact,profileId:null});
  } finally { sqlite.close(); }
});
