import { encryptPii } from "../lib/pii-crypto.ts";
import { randomBytes, createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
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

const key = randomBytes(32).toString("base64url");
writeFileSync("trainer-local.vars", "PII_ENCRYPTION_KEY=" + key + "\n", { mode: 0o600 });
const tokens = [];
for (let i = 0; i < 2; i++) {
  const id = crypto.randomUUID();
  const token = randomBytes(32).toString("base64url");
  tokens.push(token);
  const hash = createHash("sha256").update(token).digest("base64url");
  const encrypted = await encryptPii("trainer" + i + "@example.invalid", key);
  const expires = new Date(Date.now() + 3600000).toISOString();
  appendFileSync(
    "trainer-fixture.sql",
    `
INSERT INTO partner_accounts(id,email_ciphertext,email_hash,status,email_verified_at,created_at,updated_at) VALUES('${id}','${encrypted}','${id}','ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
INSERT INTO resource_management_sessions(id,resource_type,subject_id,session_hash,permissions_json,expires_at,created_at) VALUES('${crypto.randomUUID()}','PARTNER_ACCOUNT','${id}','${hash}','[]','${expires}',CURRENT_TIMESTAMP);
`,
  );
}
writeFileSync("trainer-local.sessions", JSON.stringify(tokens), { mode: 0o600 });
