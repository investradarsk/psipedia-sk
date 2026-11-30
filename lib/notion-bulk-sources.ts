import { directoryServicesSqlExpression } from "./directory-presentation-sql-read.ts";
import { directory0173QualificationsSqlExpression, directory0173SeoSqlExpression } from "./directory-0173-editorial-sql-read.ts";
import { readDirectorySqlBackedContacts } from "./directory-sql-contacts.ts";
import { HELP_ADMIN_DOMAIN_SQL } from "./help-admin-query.ts";
import type { EditableSeo } from "./content-seo.ts";
import type { CanonicalSourceRecord, ReconciliationValue } from "./notion-bulk-reconciliation.ts";
import { notionSeoSourceProperties } from "./notion-seo-contract.ts";
import { notionGeoMirrorProperties, notionGeoMirrorFields } from "./notion-geo-mirror.ts";

const SITE_URL = "https://psipedia.sk";

function s(value: unknown) {
  return typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim();
}

function n(value: unknown) {
  // Number(null) and Number("") are both 0. Empty D1 numeric columns must
  // remain empty in Notion; a 0 coordinate or dog weight has real meaning.
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function b(value: unknown) {
  return value === true || value === 1 || value === "1";
}

function date(value: unknown) {
  const clean = s(value);
  return clean && Number.isFinite(Date.parse(clean)) ? clean : "";
}

function asset(value: unknown) {
  const clean = s(value);
  return clean.startsWith("/") ? `${SITE_URL}${clean}` : clean;
}

function jsonObject(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function list(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return [] as string[];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.map(s).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function directoryStatus(value: unknown) {
  const clean = s(value).toLowerCase();
  if (clean === "published") return "Publikované";
  if (clean === "archived") return "Archív";
  return "Koncept";
}

function editorialStatus(value: unknown) {
  const clean = s(value).toUpperCase();
  if (clean === "PUBLISHED" || clean === "ACTIVE") return "Publikované";
  if (clean === "RESERVED") return "Rezervované";
  if (clean === "ARCHIVED" || clean === "ADOPTED") return "Archív";
  if (s(value).toLowerCase() === "published") return "Publikované";
  return "Nápad";
}

function source(
  id: unknown,
  title: unknown,
  url: string,
  properties: Record<string, ReconciliationValue>,
  systemOwned: string[] = [],
): CanonicalSourceRecord {
  return {
    id: String(id),
    title: s(title) || `Psipedia #${String(id)}`,
    url,
    properties,
    ownership: Object.fromEntries(systemOwned.map((name) => [name, "system" as const])),
  };
}

async function rows(database: D1Database, sql: string, targetId?: number) {
  const query = database.prepare(sql);
  const result = await (targetId === undefined ? query : query.bind(targetId)).all<Record<string, unknown>>();
  return result.results ?? [];
}

export async function loadNotionBulkServices(database: D1Database) {
  const sourceRows = await rows(database, `SELECT id,slug,name,category,status,excerpt,description,${directoryServicesSqlExpression()} AS services_json,
    ${directory0173QualificationsSqlExpression()} AS qualifications_json,
    city,district,region,address,postal_code,street,house_number,address_format,service_address_confirmation,price_note,
    website_url,public_phone,public_email,facebook_url,instagram_url,internal_email,image_url,image_key,verified,featured,created_at,updated_at,published_at,archived_at,${directory0173SeoSqlExpression()} AS seo_json
    FROM directory_profiles WHERE COALESCE(created_by,'') NOT LIKE 'gemini-direct+%@psipedia.sk' ORDER BY id ASC`);

  return sourceRows.map((row) => {
    const contacts = readDirectorySqlBackedContacts(null, row);
    const seo = jsonObject(row.seo_json) ?? {};
    const url = `${SITE_URL}/adresar/${s(row.category)}/${s(row.slug)}`;
    return source(row.id, row.name, url, {
      "Názov": s(row.name),
      "Slug": s(row.slug),
      "Kategória": s(row.category),
      "Psipedia stav": directoryStatus(row.status),
      "Perex": s(row.excerpt),
      "Popis": s(row.description),
      "Služby": list(row.services_json).join("\n"),
      "Kvalifikácie": list(row.qualifications_json).join("\n"),
      "Kraj": s(row.region),
      "Okres": s(row.district),
      "Mesto": s(row.city),
      "Adresa": s(row.address),
      "PSČ": s(row.postal_code),
      "Ulica": s(row.street),
      "Číslo domu": s(row.house_number),
      "Formát adresy": s(row.address_format),
      "Potvrdená prevádzka": s(row.service_address_confirmation) === "CONFIRMED_SERVICE_LOCATION",
      "Cena / poznámka": s(row.price_note),
      "Web": s(contacts.website),
      "Telefón": s(contacts.phone),
      "E-mail": s(contacts.email),
      "Facebook": s(contacts.facebook),
      "Instagram": s(contacts.instagram),
      "Interný e-mail": s(row.internal_email),
      "Obrázok Psipedia": asset(row.image_url),
      "Obrázok key": s(row.image_key),
      "Overené": b(row.verified),
      "Odporúčané": b(row.featured),
      "SEO title": s(seo.title),
      "SEO popis": s(seo.description),
      "SEO kľúčové slovo": s(seo.focusKeyword),
      "Canonical URL": s(seo.canonicalUrl),
      "OG title": s(seo.ogTitle),
      "OG popis": s(seo.ogDescription),
      "OG obrázok": asset(seo.ogImage),
      "Noindex": seo.noindex === true || seo.noindex === 1,
      "Vytvorené Psipedia": date(row.created_at),
      "Aktualizované Psipedia": date(row.updated_at),
      "Publikované Psipedia": date(row.published_at),
      "Archivované Psipedia": date(row.archived_at),
    }, [
      "Slug", "Kategória", "Psipedia stav", "Vytvorené Psipedia",
      "Aktualizované Psipedia", "Publikované Psipedia", "Archivované Psipedia",
    ]);
  });
}

/** Avoid copying transient grounding redirects or untrusted schemes into Notion source metadata. */
function isUsableGeminiSource(value: string): boolean {
  if (!value || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password &&
      url.hostname.toLowerCase() !== "vertexaisearch.cloud.google.com";
  } catch { return false; }
}
export async function loadNotionBulkEvents(database: D1Database, targetId?: number) {
  const sourceRows = await rows(database, `SELECT id,slug,title,excerpt,event_type,status,start_date,start_time,end_date,end_time,venue,city,region,address,
    organizer,description,practical_info,contact_phone,contact_email,admission_fee,website_url,registration_url,image_url,image_alt,internal_notes,cancelled,seo_json,
    (SELECT c.primary_source_url FROM gemini_automation_concepts c
       WHERE c.canonical_entity_type = 'EVENT' AND c.canonical_entity_id = managed_events.id
         AND c.status IN ('DRAFT_CREATED','NOTION_CREATING','NOTION_LINKED')
       ORDER BY c.id DESC LIMIT 1) AS gemini_primary_source_url,
    geo.geo_point_id,geo.geo_status,geo.geo_public_visibility,geo.geo_public_precision,
    geo.geo_latitude,geo.geo_longitude,geo.geo_provider,geo.geo_google_place_id,
    geo.geo_source_fingerprint,geo.geo_google_place_source_fingerprint,
    (SELECT m.action FROM moderation_events m
       WHERE m.resource_type = 'GEO_POINT' AND m.subject_id = CAST(geo.geo_point_id AS TEXT)
         AND m.action IN ('GOOGLE_MAPS_NOT_REQUIRED', 'GOOGLE_MAPS_REQUIRED_AGAIN')
       ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS google_maps_action
    FROM managed_events
    LEFT JOIN (
      SELECT geo.id AS geo_point_id,
  geo.managed_event_id AS geo_target_id, geo.organization_location_id AS geo_org_target_id,
  geo.geocode_status AS geo_status, geo.public_visibility AS geo_public_visibility,
  geo.public_precision AS geo_public_precision,
  geo.latitude AS geo_latitude, geo.longitude AS geo_longitude,
  geo.provider AS geo_provider, geo.google_place_id AS geo_google_place_id,
  geo.source_fingerprint AS geo_source_fingerprint,
  geo.google_place_source_fingerprint AS geo_google_place_source_fingerprint
      FROM geo_points geo WHERE geo.target_type = 'MANAGED_EVENT'
    ) geo ON geo.geo_target_id = managed_events.id
    WHERE COALESCE(managed_events.created_by,'') NOT LIKE 'gemini-direct+%@psipedia.sk' ${targetId === undefined ? "" : "AND managed_events.id = ?"} ORDER BY managed_events.id ASC`, targetId);

  return sourceRows.map((row) => {
    const seo = (jsonObject(row.seo_json) ?? {}) as EditableSeo;
    const url = `${SITE_URL}/podujatia/${s(row.slug)}`;
    return source(row.id, row.title, url, {
      "Názov": s(row.title),
      "Slug": s(row.slug),
      "Stav": editorialStatus(row.status),
      "Typ podujatia": s(row.event_type),
      "Začiatok": date(row.start_date),
      "Čas začiatku": s(row.start_time),
      "Koniec": date(row.end_date),
      "Čas konca": s(row.end_time),
      "Miesto": s(row.venue),
      "Mesto": s(row.city),
      "Kraj": s(row.region),
      "Adresa": s(row.address),
      "Organizátor": s(row.organizer),
      "Perex": s(row.excerpt),
      "Popis": s(row.description),
      "Praktické info": s(row.practical_info),
      "Telefón organizátora": s(row.contact_phone),
      "E-mail organizátora": s(row.contact_email),
      "Vstupné": s(row.admission_fee),
      "Web": s(row.website_url),
      "Registrácia": s(row.registration_url),
      // Gemini evidence is an optional read-only audit field, not an editable sync baseline.
      ...(isUsableGeminiSource(s(row.gemini_primary_source_url))
        ? { "Zdroj dát": s(row.gemini_primary_source_url) } : {}),
      "Hlavný obrázok URL": asset(row.image_url),
      "Alt text obrázka": s(row.image_alt),
      "Poznámky": s(row.internal_notes),
      "Zrušené": b(row.cancelled),
      ...notionGeoMirrorProperties(row, {
        forceNotRequired: /\bonline\b/i.test(s(row.venue)) || /\bonline\b/i.test(s(row.event_type)),
      }),
      ...notionSeoSourceProperties("events", seo, asset(seo.ogImage)),
    }, ["Slug", ...notionGeoMirrorFields]);
  });
}

export async function loadNotionBulkOrganizations(database: D1Database, targetId?: number) {
  const sourceRows = await rows(database, `SELECT o.id,o.name,o.slug,o.legal_name,o.registration_number,o.type,o.status,o.short_description,o.description,
    o.public_email,o.public_phone,o.website_url,o.facebook_url,o.instagram_url,
    COALESCE(NULLIF(loc.city,''),o.city) AS city,
    COALESCE(NULLIF(loc.district,''),o.district) AS district,
    COALESCE(NULLIF(loc.region,''),o.region) AS region,
    o.image_url,o.source_url,
    CASE WHEN loc.role='SITE' AND geo.geo_status='RESOLVED' AND geo.geo_public_visibility='EXACT_PUBLIC'
      THEN loc.address ELSE '' END AS canonical_public_address,
    geo.geo_point_id,geo.geo_status,geo.geo_public_visibility,geo.geo_public_precision,
    geo.geo_latitude,geo.geo_longitude,geo.geo_provider,geo.geo_google_place_id,
    geo.geo_source_fingerprint,geo.geo_google_place_source_fingerprint,
    COALESCE(
      (SELECT m.action FROM moderation_events m
       WHERE m.resource_type='GEO_POINT' AND m.subject_id=CAST(geo.geo_point_id AS TEXT)
         AND m.action IN ('GOOGLE_MAPS_NOT_REQUIRED','GOOGLE_MAPS_REQUIRED_AGAIN')
       ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1),
      (SELECT m.action FROM moderation_events m
       WHERE m.resource_type='HELP_ORGANIZATION' AND m.subject_id=CAST(o.id AS TEXT)
         AND m.action IN ('GOOGLE_MAPS_NOT_REQUIRED','GOOGLE_MAPS_REQUIRED_AGAIN')
       ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1)
    ) AS google_maps_action
    FROM help_organizations o
    LEFT JOIN organization_locations loc ON loc.id = (
      SELECT l.id FROM organization_locations l WHERE l.organization_id=o.id
      ORDER BY CASE WHEN l.role='SITE' THEN 0 ELSE 1 END,
        l.is_primary DESC,l.sort_order ASC,l.id ASC LIMIT 1
    )
    LEFT JOIN (
      SELECT geo.id AS geo_point_id,
  geo.managed_event_id AS geo_target_id, geo.organization_location_id AS geo_org_target_id,
  geo.geocode_status AS geo_status, geo.public_visibility AS geo_public_visibility,
  geo.public_precision AS geo_public_precision,
  geo.latitude AS geo_latitude, geo.longitude AS geo_longitude,
  geo.provider AS geo_provider, geo.google_place_id AS geo_google_place_id,
  geo.source_fingerprint AS geo_source_fingerprint,
  geo.google_place_source_fingerprint AS geo_google_place_source_fingerprint
      FROM geo_points geo WHERE geo.target_type = 'ORGANIZATION_LOCATION'
    ) geo ON geo.geo_org_target_id = loc.id
    WHERE COALESCE(o.created_by,'') NOT LIKE 'gemini-direct+%@psipedia.sk' ${targetId === undefined ? "" : "AND o.id = ?"} ORDER BY o.id ASC`, targetId);

  return sourceRows.map((row) => {
    const url = `${SITE_URL}/organizacie/${s(row.slug)}`;
    return source(row.id, row.name, url, {
      "Názov": s(row.name),
      "Slug": s(row.slug),
      "Stav": editorialStatus(row.status),
      "Typ": s(row.type),
      "Právny názov": s(row.legal_name),
      "IČO / registračné číslo": s(row.registration_number),
      "Krátky popis": s(row.short_description),
      "Popis": s(row.description),
      "Verejný e-mail": s(row.public_email),
      "Verejný telefón": s(row.public_phone),
      "Web": s(row.website_url),
      "Facebook": s(row.facebook_url),
      "Instagram": s(row.instagram_url),
      "Mesto": s(row.city),
      "Okres": s(row.district),
      "Kraj": s(row.region),
      ...(s(row.canonical_public_address) ? { "Adresa": s(row.canonical_public_address) } : {}),
      ...notionGeoMirrorProperties(row),
      "Hlavný obrázok URL": asset(row.image_url),
      "Zdroj dát": s(row.source_url),
    }, ["Slug", ...notionGeoMirrorFields, "Adresa"]);
  });
}

export async function loadNotionBulkAdoptions(database: D1Database, targetId?: number) {
  const sourceRows = await rows(database, `SELECT id,name,slug,status,sex,birth_date,approximate_age_months,size,weight,breed_name,breed_mix,color,
    region,district,city,organization_name,main_image,short_description,description,temperament,activity_level,health_notes,special_needs,
    suitable_for_children,suitable_for_dogs,suitable_for_cats,suitable_for_other_animals,vaccination_status,adoption_requirements,
    contact_email,contact_phone,contact_url,
    external_source_url FROM adoption_dogs WHERE COALESCE(created_by,'') NOT LIKE 'gemini-direct+%@psipedia.sk' ${targetId === undefined ? "" : "AND id = ?"} ORDER BY id ASC`, targetId);

  return sourceRows.map((row) => {
    const url = `${SITE_URL}/pomoc-psom/adopcia/${s(row.slug)}`;
    return source(row.id, row.name, url, {
      "Meno": s(row.name),
      "Slug": s(row.slug),
      "Stav": editorialStatus(row.status),
      "Dátum narodenia": date(row.birth_date),
      "Vek mesiace": n(row.approximate_age_months),
      "Pohlavie": s(row.sex),
      "Veľkosť": s(row.size),
      "Hmotnosť": n(row.weight),
      "Plemeno": s(row.breed_name),
      "Kríženec": b(row.breed_mix),
      "Farba": s(row.color),
      "Mesto": s(row.city),
      "Okres": s(row.district),
      "Kraj": s(row.region),
      "Organizácia": s(row.organization_name),
      "Krátky popis": s(row.short_description),
      "Popis": s(row.description),
      "Povaha": s(row.temperament),
      "Aktivita": s(row.activity_level),
      "Zdravotné poznámky": s(row.health_notes),
      "Špeciálne potreby": s(row.special_needs),
      "Vhodný k deťom": s(row.suitable_for_children),
      "Vhodný k psom": s(row.suitable_for_dogs),
      "Vhodný k mačkám": s(row.suitable_for_cats),
      "Vhodný k iným zvieratám": s(row.suitable_for_other_animals),
      "Očkovanie": s(row.vaccination_status),
      "Podmienky adopcie": s(row.adoption_requirements),
      "Kontaktný e-mail": s(row.contact_email),
      "Kontaktný telefón": s(row.contact_phone),
      "Kontaktný odkaz": s(row.contact_url),
      "Hlavný obrázok URL": asset(row.main_image),
      "Zdroj dát": s(row.external_source_url),
    }, ["Slug"]);
  });
}

/** V2 must not export a stale denormalized relationship name when the
 * related canonical organization/breed has changed independently. Treat
 * disagreement as missing proof, isolate it from unrelated editorial fields;
 * catch-up of cross-record renames is handled in step 10. */
export async function loadNotionV2Adoptions(database:D1Database,targetId:number) {
  const records=await loadNotionBulkAdoptions(database,targetId);
  const relation=await database.prepare(
    "SELECT a.breed_id,a.organization_id,b.name AS breed_name,o.name AS organization_name "+
    "FROM adoption_dogs a LEFT JOIN managed_breeds b ON b.id=a.breed_id "+
    "LEFT JOIN help_organizations o ON o.id=a.organization_id AND o.archived_at IS NULL WHERE a.id=?"
  ).bind(targetId).first<{breed_id:number|null;organization_id:number|null;breed_name:string|null;organization_name:string|null}>();
  if(!relation)return [];
  for(const record of records){
    if(relation.breed_id!==null && (!relation.breed_name||s(relation.breed_name)!==record.properties["Plemeno"]))
      delete record.properties["Plemeno"];
    if(relation.organization_id!==null && (!relation.organization_name||s(relation.organization_name)!==record.properties["Organizácia"]))
      delete record.properties["Organizácia"];
  }
  return records;
}

export async function loadNotionBulkHelpCases(database: D1Database, targetId?: number) {
  const sourceRows = await rows(database, `SELECT id,slug,title,category,status,excerpt,description,organization,dog_name,breed,age_note,city,region,
    location_note,reported_date,deadline_date,action_label,action_url,contact_note,goal_amount,raised_amount,image_url,urgent,resolved,
    created_at,updated_at,published_at,seo_json
    FROM help_cases WHERE ${HELP_ADMIN_DOMAIN_SQL} AND COALESCE(created_by,'') NOT LIKE 'gemini-direct+%@psipedia.sk' ${targetId === undefined ? "" : "AND id = ?"} ORDER BY id ASC`, targetId);

  return sourceRows.map((row) => {
    const category = s(row.category);
    const seo = (jsonObject(row.seo_json) ?? {}) as EditableSeo;
    const url = `${SITE_URL}/pomoc-psom/${category}/${s(row.slug)}`;
    return source(row.id, row.title, url, {
      "Názov": s(row.title),
      "Slug": s(row.slug),
      "Kategória": category,
      "Psipedia stav": s(row.status),
      "Perex": s(row.excerpt),
      "Popis": s(row.description),
      "Organizácia": s(row.organization),
      "Pes": s(row.dog_name),
      "Plemeno": s(row.breed),
      "Vek": s(row.age_note),
      "Mesto": s(row.city),
      "Kraj": s(row.region),
      "Miesto": s(row.location_note),
      "Dátum hlásenia": date(row.reported_date),
      "Deadline": date(row.deadline_date),
      "CTA text": s(row.action_label),
      "CTA URL": s(row.action_url),
      "Kontakt": s(row.contact_note),
      "Cieľ": n(row.goal_amount),
      "Vyzbierané": n(row.raised_amount),
      "Obrázok": asset(row.image_url),
      "Urgentné": b(row.urgent),
      "Vyriešené": b(row.resolved),
      ...notionSeoSourceProperties("help-cases", seo, asset(seo.ogImage)),
      "Vytvorené": date(row.created_at),
      "Aktualizované": date(row.updated_at),
      "Publikované": date(row.published_at),
    }, ["Slug", "Kategória", "Psipedia stav", "Vytvorené", "Aktualizované", "Publikované"]);
  });
}

/** Never interpret a malformed legacy SEO document as a set of empty cells.
 * Only the V2 adapter needs this strict observation; ordinary exports remain
 * backwards-compatible. */
export async function loadNotionV2HelpCases(database:D1Database,targetId:number) {
  const records=await loadNotionBulkHelpCases(database,targetId);
  const row=await database.prepare("SELECT seo_json FROM help_cases WHERE id=? AND "+HELP_ADMIN_DOMAIN_SQL)
    .bind(targetId).first<{seo_json:string}>();
  if(!row)return [];
  const seo=jsonObject(row.seo_json);
  for(const record of records)if(!seo){
    for(const field of Object.keys(notionSeoSourceProperties("help-cases",{},"")))delete record.properties[field];
  }
  return records;
}

export async function loadNotionBulkLostFound(database: D1Database, targetId?: number) {
  const sourceRows = await rows(database, `SELECT id,type,status,slug,dog_name,sex,breed,color,approximate_age,size,short_description,description,distinguishing_marks,
    collar_description,chipped,main_image,event_date,last_seen_date_time,region,district,city,location_description,public_latitude,public_longitude,
    public_location_precision,public_contact_note,public_phone,public_email,public_website_url,public_facebook_url,public_instagram_url,source,source_url,updated_at,published_at,expires_at,resolved_at,duplicate_of_id,duplicate_reason
    FROM lost_found_dog_reports WHERE NOT EXISTS (SELECT 1 FROM lost_found_dog_private_details p WHERE p.report_id=lost_found_dog_reports.id AND p.created_by LIKE 'gemini-direct+%@psipedia.sk') ${targetId === undefined ? "" : "AND id = ?"} ORDER BY id ASC`, targetId);

  return sourceRows.map((row) => {
    const type = s(row.type);
    const base = type === "LOST" ? "stratene-psy" : "najdene-psy";
    const url = `${SITE_URL}/pomoc-psom/${base}/${s(row.slug)}`;
    const title = [type === "LOST" ? "Stratený" : "Nájdený", s(row.dog_name) || s(row.breed) || "pes", s(row.city)].filter(Boolean).join(" – ");
    return source(row.id, title, url, {
      "Názov": title,
      "Slug": s(row.slug),
      "Typ": type,
      "Psipedia stav": s(row.status),
      "Meno psa": s(row.dog_name),
      "Pohlavie": s(row.sex),
      "Plemeno": s(row.breed),
      "Farba": s(row.color),
      "Vek": s(row.approximate_age),
      "Veľkosť": s(row.size),
      "Krátky popis": s(row.short_description),
      "Popis": s(row.description),
      "Rozlišovacie znaky": s(row.distinguishing_marks),
      "Obojok": s(row.collar_description),
      "Čip": s(row.chipped),
      "Hlavný obrázok": asset(row.main_image),
      "Dátum udalosti": date(row.event_date),
      "Naposledy videný": date(row.last_seen_date_time),
      "Kraj": s(row.region),
      "Okres": s(row.district),
      "Mesto": s(row.city),
      "Miesto": s(row.location_description),
      "Latitude": n(row.public_latitude),
      "Longitude": n(row.public_longitude),
      "Presnosť lokality": s(row.public_location_precision),
      "Verejný kontakt": s(row.public_contact_note),
      "Verejný telefón": s(row.public_phone),
      "Verejný e-mail": s(row.public_email),
      "Verejný web": s(row.public_website_url),
      "Verejný Facebook": s(row.public_facebook_url),
      "Verejný Instagram": s(row.public_instagram_url),
      "Zdroj": s(row.source),
      "Zdroj URL": s(row.source_url),
      "Aktualizované": date(row.updated_at),
      "Publikované": date(row.published_at),
      "Expirácia": date(row.expires_at),
      "Vyriešené": date(row.resolved_at),
      "Duplicate of": n(row.duplicate_of_id),
      "Duplicate dôvod": s(row.duplicate_reason),
    }, ["Slug", "Typ", "Psipedia stav", "Aktualizované", "Publikované", "Expirácia", "Vyriešené", "Duplicate of"]);
  });
}

export async function loadNotionBulkRelatedHelpCounts(database: D1Database) {
  const [locations, fundraising] = await Promise.all([
    database.prepare("SELECT COUNT(*) AS count FROM organization_locations").first<{ count: number }>(),
    database.prepare("SELECT COUNT(*) AS count FROM organization_fundraising_methods").first<{ count: number }>(),
  ]);
  return {
    organizationLocations: Number(locations?.count ?? 0),
    organizationFundraisingMethods: Number(fundraising?.count ?? 0),
  };
}
