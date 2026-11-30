import { getGeminiCatalogItem } from "./gemini-automation-catalog.ts";
import { eventTypeFromPortalSlug } from "./events.ts";
import { adoptionSexes, adoptionSizes, adoptionActivityLevels, adoptionCompatibilityValues, adoptionVaccinationStatuses } from "./adoption.ts";
import { organizationPublicationTypes } from "./help-organization-publication.ts";

type Field = { type: "string" | "number" | "boolean" | "string[]" | "object"; options?: readonly string[]; description?: string };
type Fields = Record<string, Field>;
const fields = (names: string, type: Field["type"] = "string"): Fields =>
  Object.fromEntries(names.split(" ").map(name => [name, { type }]));
const choice = (options: readonly string[]): Field => ({ type: "string", options });
const seo: Field = { type: "object", description: "title, focusKeyword, description, ogTitle, ogDescription, ogImage (strings)" };

// Native Admin input names, not Notion property labels. The server owns category,
// slug, publication status, editorial review, IDs and provenance.
const directoryFields: Fields = {
  ...fields("name excerpt description trainerServicesText city district region address postalCode street houseNumber priceNote websiteUrl publicPhone publicEmail facebookUrl instagramUrl imageUrl"),
  ...fields("services qualifications galleryUrls", "string[]"),
  addressFormat: choice(["STREET", "MUNICIPALITY_NUMBER"]),
  seo,
};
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
  ...fields("dogName sex breed color approximateAge size shortDescription description distinguishingMarks collarDescription chipped mainImage eventDate lastSeenDateTime region district city locationDescription publicContactNote publicWebsiteUrl publicFacebookUrl publicInstagramUrl sourceUrl"),
  breedUnknown: { type: "boolean" }, gallery: { type: "string[]" },
  type: choice(["LOST", "FOUND"]),
};
const helpFields: Fields = {
  ...fields("title excerpt description organization dogName breed ageNote city region locationNote reportedDate deadlineDate actionLabel actionUrl contactNote imageUrl"),
  ...fields("goalAmount raisedAmount", "number"),
  urgent: { type: "boolean" }, seo,
};

/** One category-scoped read from the canonical tables; no status filter,
 * Notion lookup, duplicate decision, private contacts or publication metadata. */
export async function loadGeminiDirectContext(db: Pick<D1Database, "prepare">, stableKey: string) {
  const item = getGeminiCatalogItem(stableKey);
  if (!item) throw Error("GEMINI_CATEGORY_UNKNOWN");
  let agenda: string, schema: Fields, sql: string, args: string[] = [];
  if (item.section === "directory") {
    agenda = "directory"; schema = directoryFields;
    sql = `SELECT p.name, trim(coalesce(nullif(p.address,''), trim(p.street || ' ' || p.house_number)) || ' ' || p.city || ' ' || p.postal_code) AS address
      FROM directory_profiles p WHERE p.category=? OR EXISTS
      (SELECT 1 FROM directory_profile_additional_categories c WHERE c.profile_id=p.id AND c.category=?) ORDER BY p.id`;
    args = [item.subcategory, item.subcategory];
  } else if (item.section === "events") {
    agenda = "events"; schema = eventFields;
    const eventType = eventTypeFromPortalSlug(item.subcategory);
    if (!eventType) throw Error("GEMINI_CATEGORY_UNKNOWN");
    sql = "SELECT title AS name,start_date AS date FROM managed_events WHERE event_type=? ORDER BY id";
    args = [eventType];
  } else if (item.subcategory === "utulky") {
    agenda = "organizations"; schema = organizationFields;
    sql = `SELECT o.name, trim(coalesce(l.address,'') || ' ' || coalesce(nullif(l.city,''),o.city,'')) AS address
      FROM help_organizations o LEFT JOIN organization_locations l ON l.organization_id=o.id ORDER BY o.id,l.id`;
  } else if (item.subcategory === "adopcia") {
    agenda = "adoptions"; schema = adoptionFields;
    sql = "SELECT name,external_source_url AS source FROM adoption_dogs ORDER BY id";
  } else if (item.subcategory === "stratene-a-najdene") {
    agenda = "lost-found"; schema = lostFoundFields;
    sql = "SELECT city AS place,event_date AS date,source_url AS source FROM lost_found_dog_reports ORDER BY id";
  } else {
    agenda = "help-cases"; schema = helpFields;
    // The existing Other Help editor has actionUrl, not a separate sourceUrl.
    sql = "SELECT title AS name,action_url AS source FROM help_cases WHERE category=? ORDER BY id";
    args = [item.subcategory];
  }
  const query = db.prepare(sql);
  const records = (await (args.length ? query.bind(...args) : query).all<Record<string, string | null>>()).results ?? [];
  return { agenda, stableKey, fields: schema, records };
}
