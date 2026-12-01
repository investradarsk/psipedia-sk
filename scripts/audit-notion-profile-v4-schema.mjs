// Read-only Notion REST schema audit for profile sync V4 step 3.
// Usage: NOTION_API_TOKEN=<existing integration token> node scripts/audit-notion-profile-v4-schema.mjs > notion-profile-v4-rest-schema.json
// No page content, no D1 connection, no Notion schema writes. Keep token in env; never print it.
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const VERSION = "2025-09-03";
const snapshotUrl = new URL("../docs/notion-profile-sync-v4-step-3-schema-snapshot.json", import.meta.url);

export async function auditNotionProfileSchemas({ snapshot, token, fetcher = fetch }) {
  if (typeof token !== "string" || !token.trim()) {
    throw new Error("Missing existing Notion integration token");
  }
  async function get(kind, id) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error("Invalid source or database ID");
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await fetcher("https://api.notion.com/v1/" + kind + "/" + id, {
        method: "GET",
        headers: { Authorization: "Bearer " + token.trim(), "Notion-Version": VERSION },
        redirect: "error",
      });
      if (response.status === 429 && attempt < 3) {
        const seconds = Number(response.headers.get("Retry-After") || 1);
        await new Promise(resolve => setTimeout(resolve, Math.max(1000, Math.min(30000, seconds * 1000 || 1000))));
        continue;
      }
      if (!response.ok) throw new Error("Notion GET " + kind + "/" + id + " returned HTTP " + response.status);
      return response.json();
    }
    throw new Error("Notion rate limit");
  }
  const normalized = value => String(value ?? "").replaceAll("-", "").toLowerCase();
  const result = [];
  for (const agenda of snapshot.agendas) {
    const database = await get("databases", agenda.databaseId);
    const source = await get("data_sources", agenda.dataSourceId);
    if (normalized(database.id) !== normalized(agenda.databaseId) ||
        normalized(source.id) !== normalized(agenda.dataSourceId) ||
        !Array.isArray(database.data_sources) ||
        !database.data_sources.some(s => normalized(s.id) === normalized(agenda.dataSourceId))) {
      throw new Error("Database/data-source identity mismatch for " + agenda.agenda);
    }
    if (!source.properties || typeof source.properties !== "object") {
      throw new Error("No REST properties for " + agenda.agenda);
    }
    const seen = new Set();
    const properties = Object.entries(source.properties).map(([name, p]) => {
      if (typeof p.id !== "string" || !p.id || typeof p.type !== "string") {
        throw new Error("Invalid property metadata for " + agenda.agenda + "/" + name);
      }
      let canonicalId;
      try { canonicalId = decodeURIComponent(p.id); } catch { canonicalId = p.id; }
      if (seen.has(canonicalId)) throw new Error("Duplicate property ID in " + agenda.agenda);
      seen.add(canonicalId);
      const config = p[p.type] ?? {};
      const prior = agenda.properties.find(old => old.name === name);
      return {
        name, propertyId: p.id, type: p.type,
        candidateMatches: prior?.propertyIdCandidate == null ? null : canonicalId === prior.propertyIdCandidate,
        ...(Array.isArray(config.options) ? { options: config.options.map(o => ({ id: o.id, name: o.name, color: o.color })) } : {}),
        ...(Array.isArray(config.groups) ? { groups: config.groups.map(g => ({ id: g.id, name: g.name, optionIds: g.option_ids })) } : {}),
        ...(p.type === "relation" ? { relation: { databaseId: config.database_id ?? null, dataSourceId: config.data_source_id ?? null } } : {}),
        ...(p.type === "number" ? { numberFormat: config.format ?? null } : {}),
      };
    });
    const identity = properties.find(p => p.name === agenda.identityPropertyName);
    if (!identity) throw new Error("Missing record identity property in " + agenda.agenda);
    const oldNames = new Set(agenda.properties.map(p => p.name));
    const newNames = new Set(properties.map(p => p.name));
    result.push({
      agenda: agenda.agenda, databaseId: database.id, dataSourceId: source.id,
      identityProperty: identity, propertyCount: properties.length, properties,
      addedSinceMcpSnapshot: properties.filter(p => !oldNames.has(p.name)).map(p => p.name),
      missingSinceMcpSnapshot: agenda.properties.filter(p => !newNames.has(p.name)).map(p => p.name),
      candidateMismatches: properties.filter(p => p.candidateMatches === false).map(p => p.name),
    });
  }
  return {
    status: "rest-schema-only-not-admin-mapping",
    notionVersion: VERSION,
    observedAt: new Date().toISOString(),
    agendas: result,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const snapshot = JSON.parse(await readFile(snapshotUrl, "utf8"));
    const token = process.env.NOTION_API_TOKEN || process.env.GEMINI_AGENT_NOTION_TOKEN;
    const result = await auditNotionProfileSchemas({ snapshot, token });
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } catch (error) {
    // No HTTP response bodies or headers: never disclose credential values.
    console.error("Schema audit failed: " + (error instanceof Error ? error.message : "unknown failure"));
    process.exitCode = 1;
  }
}
