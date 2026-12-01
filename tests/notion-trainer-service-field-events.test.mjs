import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readTrainerServicesText, isDirectoryInternalMetadataKey,
  TRAINER_SERVICES_TEXT_METADATA_KEY, TRAINER_BREED_IDS_METADATA_KEY,
  TRAINER_CLUB_IDS_METADATA_KEY } from "../lib/directory-profile-metadata.ts";
import { getBreederRelationSelection } from "../lib/breeder-profile-relations.ts";


test("trainer free text is separate from Services V3 and persisted without touching services_json", async () => {
  assert.equal(readTrainerServicesText(undefined), "");
  assert.equal(readTrainerServicesText({ [TRAINER_SERVICES_TEXT_METADATA_KEY]: "Nosework\nSocializácia" }),
    "Nosework\nSocializácia");
  for (const key of [TRAINER_SERVICES_TEXT_METADATA_KEY, TRAINER_BREED_IDS_METADATA_KEY, TRAINER_CLUB_IDS_METADATA_KEY])
    assert.equal(isDirectoryInternalMetadataKey(key), true);

  const [store, editor, route] = await Promise.all([
    readFile(new URL("../lib/directory-store.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/admin-directory-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/admin/directory/[id]/route.ts", import.meta.url), "utf8"),
  ]);
  // Inbound Notion text writes only a trainer metadata key, not the service list.
  assert.match(store, /key === TRAINER_SERVICES_TEXT_METADATA_KEY \|\| !isDirectoryInternalMetadataKey\(key\)/);
  assert.match(store, /sourceData\[TRAINER_SERVICES_TEXT_METADATA_KEY\] = payload\.trainerServicesText/);
  assert.match(editor, /Služby – voľný text \(Notion\)/);
  assert.match(route, /services: before\.services/);
  assert.match(route, /trainerServicesText: fullProfileSave \|\| rawTrainerServicesEdited === true/);
});

test("trainer has no breeding relations; stations and clubs retain one SQL model", async () => {
  const fakeDb = {
    prepare(query) {
      assert.match(query, /FROM directory_profiles WHERE id=/);
      return {
        bind(id) {
          assert.equal(id, 543);
          return { async first() {
            return { id, category: "treneri", status: "published",
              source_data_json: JSON.stringify({
                [TRAINER_BREED_IDS_METADATA_KEY]: "[5,14]",
                [TRAINER_CLUB_IDS_METADATA_KEY]: "[18]",
              }),
            };
          } };
        },
      };
    },
  };
  assert.equal(await getBreederRelationSelection(fakeDb, 543), null);

  const [relations, page, detail, editor] = await Promise.all([
    readFile(new URL("../lib/breeder-profile-relations.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/adresar/[category]/[slug]/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/directory-profile-detail.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/admin-directory-editor.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(relations, /directory_breeder_club_relations/);
  assert.doesNotMatch(relations, /TRAINER_BREED_IDS_METADATA_KEY|TRAINER_CLUB_IDS_METADATA_KEY/);
  assert.match(page, /\["chovatelske-stanice", "chovatelske-kluby"\]\.includes\(profile\.category\)/);
  assert.match(detail, /const hasNamedLinks = isBreeder \|\| presentation\.category === "chovatelske-kluby"/);
  assert.match(editor, /\["chovatelske-stanice", "chovatelske-kluby"\]\.includes\(category\)/);
});
