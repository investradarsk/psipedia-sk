import { drafts } from "../lib/trainer/catalog.ts";
import { program } from "../lib/trainer/model.ts";
import { writeFileSync } from "node:fs";
// Only the disposable SQLite database in the local browser test consumes this file.
if (process.env.TRAINER_DISPOSABLE_LOCAL !== "1") throw Error("Local test fixture only");
writeFileSync(
  "trainer-fixture.sql",
  drafts
    .map(
      (p) =>
        "INSERT INTO trainer_versions(slug,revision,state,payload,actor) VALUES('" +
        p.slug +
        "',1,'published','" +
        JSON.stringify(program.parse(p)).replaceAll("'", "''") +
        "','isolated-browser-test');",
    )
    .join("\n"),
);
