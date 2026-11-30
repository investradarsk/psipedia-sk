import { getGeminiCatalogItem } from "./gemini-automation-catalog.ts";
import { eventTypeFromPortalSlug } from "./events.ts";
import { adoptionSexes, adoptionSizes, adoptionActivityLevels, adoptionCompatibilityValues, adoptionVaccinationStatuses } from "./adoption.ts";
import { organizationPublicationTypes } from "./help-organization-publication.ts";
import { directoryPublicEditorFieldLabels, relationFields } from "./directory-public-facts.ts";
import { serviceFiltersForCategory, type ServiceFilterCategory } from "./directory-filter-contract.ts";
import { catalogEditorItems, eligibleProfileServiceItems } from "./service-catalog-admin-editor-view.ts";
import { listAdminCatalogOptions, ServiceCatalogSchemaError } from "./service-catalog-admin-store.ts";
import { listBuiltinCatalogOverrides } from "./service-catalog-builtin-overrides.ts";
import { directoryCategories } from "./directory.ts";
import { dogReportTypes, dogSexes, dogSizes, chipStates } from "./lost-found-dogs.ts";

export type Field = { type: "string" | "number" | "boolean" | "string[]" | "object"; options?: readonly string[]; description?: string; properties?: Fields; items?: Field };
export type Fields = Record<string, Field>;
const fields = (names: string, type: Field["type"] = "string"): Fields =>
  Object.fromEntries(names.split(" ").map(name => [name, { type }]));
const choice = (options: readonly string[]): Field => ({ type: "string", options });
const seo: Field = { type: "object", properties: fields("title focusKeyword description ogTitle ogDescription ogImage") };

// Native Admin input names, not Notion property labels. The server owns category,
// slug, publication status, editorial review, IDs and provenance.
const directoryFields: Fields = {
  ...fields("name excerpt description trainerServicesText city district region address postalCode street houseNumber priceNote websiteUrl publicPhone publicEmail facebookUrl instagramUrl imageUrl"),
  ...fields("services qualifications galleryUrls", "string[]"),
  addressFormat: choice(["STREET", "MUNICIPALITY_NUMBER"]),
  seo,
};
/** Use the same editable categories, fact labels and active Services V3
 * option IDs as the native Admin profile editor. Unknown values are omitted. */
async function directoryContentFields(db: Pick<D1Database, "prepare">, category: ServiceFilterCategory): Promise<Fields> {
  const [dynamic, overrides] = await Promise.all([
    listAdminCatalogOptions(db),
    listBuiltinCatalogOverrides(db).catch(error => {
      if (error instanceof ServiceCatalogSchemaError) return [];
      throw error;
    }),
  ]);
  const options = eligibleProfileServiceItems(catalogEditorItems(dynamic, overrides), category);
  const facts = directoryPublicEditorFieldLabels(category)
    .filter(label => ![...relationFields, "Klub"].some(relation => relation === label));
  const metadata = [...new Set(["Ordinačné hodiny", "Zdroj dát", "Zdroj obrázka", "Alt text obrázka", "Organizácia", "Zameranie", ...facts])];
  const filterValues = Object.fromEntries(serviceFiltersForCategory(category).map(filter => [
    filter.id, { ...choice(filter.allowedValues), description: filter.label },
  ]));
  const serviceChoices = Object.fromEntries(options.filter(option => option.valueKind === "tri_state").map(option => [
    option.id, { ...choice(["yes", "no"]), description: option.label + ": " + option.meaning },
  ]));
  return {
    ...directoryFields,
    additionalCategories: { type: "string[]", items: choice(directoryCategories.map(item => item.slug).filter(slug => slug !== category)) },
    pilotMetadataFields: { type: "object", properties: Object.fromEntries(metadata.map(label => [label, { type: "string" } as Field])) },
    filterValues: { type: "object", properties: filterValues },
    serviceChoices: { type: "object", properties: serviceChoices, description: "Only explicitly known choices; omit unknown." },
    ...(["chovatelske-kluby", "chovatelske-stanice"].includes(category)
      ? { breedNames: { type: "string[]" as const, description: "Names for existing canonical breed relations; never invent an ID." } } : {}),
    ...(category === "chovatelske-stanice"
      ? { clubNames: { type: "string[]" as const, description: "Names for existing canonical club relations." } } : {}),
  };
}
const eventFields: Fields = {
  ...fields("title excerpt startDate startTime endDate endTime venue city region address organizer description practicalInfo contactPhone contactEmail admissionFee websiteUrl registrationUrl imageUrl imageAlt"),
  seo,
};
const organizationFields: Fields = {
  ...fields("name legalName registrationNumber shortDescription description publicEmail publicPhone websiteUrl facebookUrl instagramUrl imageUrl sourceUrl address city district region"),
  type: choice(organizationPublicationTypes),
};
const adoptionFields: Fields = {
  ...fields("name birthDate breedName color region district city organizationName mainImage shortDescription description temperament healthNotes specialNeeds adoptionRequirements externalSourceUrl contactUrl"),
  ...fields("approximateAgeMonths weight", "number"),
  ...fields("breedMix apartmentSuitable beginnerSuitable needsExperiencedOwner chipped neutered", "boolean"),
  gallery: { type: "string[]" },
  sex: choice(adoptionSexes), size: choice(adoptionSizes),
  activityLevel: choice(adoptionActivityLevels),
  suitableForChildren: choice(adoptionCompatibilityValues),
  suitableForDogs: choice(adoptionCompatibilityValues),
  suitableForCats: choice(adoptionCompatibilityValues),
  suitableForOtherAnimals: choice(adoptionCompatibilityValues),
  vaccinationStatus: choice(adoptionVaccinationStatuses),
};
const lostFoundFields: Fields = {
  ...fields("dogName breed color approximateAge shortDescription description distinguishingMarks collarDescription mainImage eventDate lastSeenDateTime region district city locationDescription publicContactNote publicWebsiteUrl publicFacebookUrl publicInstagramUrl sourceUrl"),
  breedUnknown: { type: "boolean" }, gallery: { type: "string[]" },
  type: choice(dogReportTypes), sex: choice(dogSexes), size: choice(dogSizes), chipped: choice(chipStates),
};
const helpFields: Fields = {
  ...fields("title excerpt description organization dogName breed ageNote city region locationNote reportedDate deadlineDate actionLabel actionUrl contactNote imageUrl"),
  ...fields("goalAmount raisedAmount", "number"),
  urgent: { type: "boolean" }, seo,
};

export async function geminiDirectFields(db: Pick<D1Database,"prepare">, stableKey: string): Promise<Fields> {
  const item = getGeminiCatalogItem(stableKey);
  if (!item) throw Error("GEMINI_CATEGORY_UNKNOWN");
  if (item.section === "directory") return directoryContentFields(db,item.subcategory as ServiceFilterCategory);
  if (item.section === "events") return eventFields;
  if (item.subcategory === "utulky") return organizationFields;
  if (item.subcategory === "adopcia") return adoptionFields;
  if (item.subcategory === "stratene-a-najdene") return lostFoundFields;
  return helpFields;
}

/** Category-scoped read from the canonical tables; no status filter,
 * Notion lookup, duplicate decision, private contacts or publication metadata. */
export async function loadGeminiDirectContext(db: Pick<D1Database, "prepare">, stableKey: string) {
  const item = getGeminiCatalogItem(stableKey);
  if (!item) throw Error("GEMINI_CATEGORY_UNKNOWN");
  let agenda: string, sql: string, args: string[] = [];
  const schema = await geminiDirectFields(db,stableKey);
  if (item.section === "directory") {
    agenda = "directory";
    sql = `SELECT p.name, trim(coalesce(nullif(p.address,''), trim(p.street || ' ' || p.house_number)) || ' ' || p.city || ' ' || p.postal_code) AS address
      FROM directory_profiles p WHERE p.category=? OR EXISTS
      (SELECT 1 FROM directory_profile_additional_categories c WHERE c.profile_id=p.id AND c.category=?) ORDER BY p.id`;
    args = [item.subcategory, item.subcategory];
  } else if (item.section === "events") {
    agenda = "events";
    const eventType = eventTypeFromPortalSlug(item.subcategory);
    if (!eventType) throw Error("GEMINI_CATEGORY_UNKNOWN");
    sql = "SELECT title AS name,start_date AS date FROM managed_events WHERE event_type=? ORDER BY id";
    args = [eventType];
  } else if (item.subcategory === "utulky") {
    agenda = "organizations";
    sql = `SELECT o.name, trim(coalesce(l.address,'') || ' ' || coalesce(nullif(l.city,''),o.city,'')) AS address
      FROM help_organizations o LEFT JOIN organization_locations l ON l.organization_id=o.id ORDER BY o.id,l.id`;
  } else if (item.subcategory === "adopcia") {
    agenda = "adoptions";
    sql = "SELECT name,external_source_url AS source FROM adoption_dogs ORDER BY id";
  } else if (item.subcategory === "stratene-a-najdene") {
    agenda = "lost-found";
    sql = "SELECT city AS place,event_date AS date,source_url AS source FROM lost_found_dog_reports ORDER BY id";
  } else {
    agenda = "help-cases";
    // The existing Other Help editor has actionUrl, not a separate sourceUrl.
    sql = "SELECT title AS name,action_url AS source FROM help_cases WHERE category=? ORDER BY id";
    args = [item.subcategory];
  }
  const query = db.prepare(sql);
  const records = (await (args.length ? query.bind(...args) : query).all<Record<string, string | null>>()).results ?? [];
  return { agenda, stableKey, fields: schema, records };
}
