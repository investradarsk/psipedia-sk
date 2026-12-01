import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const snapshotUrl = new URL(
  "../docs/notion-profile-sync-v4-step-3-schema-snapshot.json",
  import.meta.url,
);
const api = "https://api.notion.com/v1/data_sources/";

// Read-only preparation for V4. No page content, schema changes, D1 access,
// synchronization or credentials are written to the output.
export async function readProfileSchemas({
  snapshot,
  tokens,
  fetcher = fetch,
}) {
  const sources = snapshot.agendas;
  const excluded = new Set(snapshot.emptySchemaSources.map((x) => x.dataSourceId));
  const ids = sources.map((x) => x.dataSourceId);
  if (
    sources.length !== 8 ||
    new Set(ids).size !== 8 ||
    ids.some((id) => !/^[0-9a-f-]{36}$/.test(id) || excluded.has(id))
  ) {
    throw new Error("INVALID_PROFILE_SOURCE_LIST");
  }
  const credentials = [...new Set(tokens.filter((x) => typeof x === "string" && x.trim()))];
  if (!credentials.length) throw new Error("NOTION_SCHEMA_TOKEN_MISSING");
  const agendas = [];
  const errors = [];
  for (const { agenda, dataSourceId } of sources) {
    let response;
    try {
      for (const token of credentials) {
        response = await fetcher(api + encodeURIComponent(dataSourceId), {
          method: "GET",
          headers: {
            Authorization: "Bearer " + token,
            "Notion-Version": "2025-09-03",
          },
          signal: AbortSignal.timeout(20000),
        });
        if (response.ok || ![403, 404].includes(response.status)) break;
      }
      if (!response?.ok) {
        errors.push({ agenda, error: "NOTION_HTTP_" + (response?.status ?? "UNKNOWN") });
        continue;
      }
      const schema = await response.json();
      if (schema.id !== dataSourceId || !schema.properties) {
        errors.push({ agenda, error: "WRONG_DATA_SOURCE_OR_SCHEMA" });
        continue;
      }
      const properties = Object.values(schema.properties).map((property) => {
        if (!property.id || !property.name || !property.type) {
          throw new Error("INVALID_PROPERTY_METADATA");
        }
        const options = property[property.type]?.options;
        return {
          id: property.id,
          name: property.name,
          type: property.type,
          ...(Array.isArray(options)
            ? { options: options.map(({ id, name }) => ({ id, name })) }
            : {}),
        };
      });
      if (
        new Set(properties.map((p) => p.id)).size !== properties.length ||
        properties.filter((p) => p.type === "title").length !== 1 ||
        !properties.some((p) => p.name === "Psipedia ID")
      ) {
        errors.push({ agenda, error: "INVALID_PROFILE_SCHEMA" });
        continue;
      }
      agendas.push({ agenda, dataSourceId, properties });
    } catch {
      errors.push({ agenda, error: "SCHEMA_READ_FAILED" });
    }
  }
  return {
    status: errors.length ? "partial" : "schema-only",
    checked: agendas.length,
    expected: sources.length,
    propertyCount: agendas.reduce((count, item) => count + item.properties.length, 0),
    agendas,
    errors,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const snapshot = JSON.parse(await readFile(snapshotUrl, "utf8"));
    const result = await readProfileSchemas({
      snapshot,
      tokens: [
        process.env.NOTION_SCHEMA_TOKEN || process.env.NOTION_API_TOKEN,
        process.env.NOTION_SCHEMA_FALLBACK_TOKEN || process.env.GEMINI_AGENT_NOTION_TOKEN,
      ],
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.errors.length || result.checked !== result.expected) process.exitCode = 1;
  } catch {
    console.error("Profile schema read failed; check authorized Notion credentials and snapshot.");
    process.exitCode = 1;
  }
}
