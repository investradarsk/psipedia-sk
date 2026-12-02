import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("0162 schema, Admin save and public detail share one independent optional short description", () => {
  const schema = read("db/lost-found-dogs-schema.ts");
  const store = read("lib/lost-found-dog-store.ts");
  const editor = read("components/admin-lost-found-editor.tsx");
  const detail = read("components/lost-found-dog-detail.tsx");
  assert.match(schema, /shortDescription: text\("short_description"\)\.notNull\(\)\.default\(""\)/);
  assert.match(editor, /shortDescription:state\.shortDescription,description:state\.description/);
  assert.match(store, /shortDescription: row\.short_description \?\? ""/);
  assert.match(store, /shortDescription = cleanText\(input\.shortDescription, 500\)/);
  assert.match(store, /"short_description"/);
  assert.match(store, /adminProfileAssignments\(/);
  assert.match(
    detail,
    /report\.shortDescription\?\.trim\(\) &&\s*\(\s*<p className=\{styles\.detailLead\}>/,
  );
  assert.match(
    detail,
    /const lead = report\.shortDescription\?\.trim\(\) \|\| report\.description/,
  );
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      "CREATE TABLE lost_found_dog_reports(id INTEGER PRIMARY KEY, short_description TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '')",
    );
    db.exec("INSERT INTO lost_found_dog_reports(id,description) VALUES (1,'Dlhý popis')");
    assert.deepEqual(
      {
        ...db
          .prepare("SELECT short_description, description FROM lost_found_dog_reports WHERE id=1")
          .get(),
      },
      { short_description: "", description: "Dlhý popis" },
    );
    db.prepare("UPDATE lost_found_dog_reports SET short_description=? WHERE id=1").run(
      "Stratil sa čierny pes",
    );
    assert.deepEqual(
      {
        ...db
          .prepare("SELECT short_description, description FROM lost_found_dog_reports WHERE id=1")
          .get(),
      },
      { short_description: "Stratil sa čierny pes", description: "Dlhý popis" },
    );
    db.prepare("UPDATE lost_found_dog_reports SET short_description=? WHERE id=1").run("");
    assert.equal(
      db.prepare("SELECT description FROM lost_found_dog_reports WHERE id=1").get().description,
      "Dlhý popis",
    );
  } finally {
    db.close();
  }
});

