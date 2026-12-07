import { env } from "cloudflare:workers";
import { parseBreedControlledValues } from "@/lib/breed-workcopy-controlled.mjs";

// Read canonical SQL columns only. No Notion requests or historical receipt fallback.
export async function readPublicBreedControlledValues(breedId:number) {
  const database=(env as unknown as { DB?: D1Database }).DB;
  if (!database || !Number.isSafeInteger(breedId) || breedId<=0) return null;
  try {
    const row=await database.prepare(
      "SELECT json_object('fciGroupSelect',CAST(b.fci_group AS TEXT),'fciSectionSelect',NULLIF(b.fci_section_number,''),'sizeSelect',NULLIF(b.size,'')," +
      "'heightMinCm',f.height_min_cm,'heightMaxCm',f.height_max_cm,'weightMinKg',f.weight_min_kg,'weightMaxKg',f.weight_max_kg,'lifespanMinYears',f.lifespan_min_years,'lifespanMaxYears',f.lifespan_max_years," +
      "'originCountries',json(COALESCE(f.origin_countries_json,'[]')),'coatTypes',json(COALESCE(f.coat_types_json,'[]')),'useTypes',json(COALESCE(f.use_types_json,'[]'))) AS values_json " +
      "FROM managed_breeds b LEFT JOIN breed_public_facts f ON f.breed_id=b.id WHERE b.id=? LIMIT 1",
    ).bind(breedId).first<{values_json:string}>();
    if (!row) return null;
    // A nonnumeric invalid select must not hide valid canonical numeric facts.
    const raw=JSON.parse(row.values_json);
    try { return parseBreedControlledValues(raw); }
    catch {
      return parseBreedControlledValues(Object.fromEntries(["heightMinCm","heightMaxCm","weightMinKg","weightMaxKg","lifespanMinYears","lifespanMaxYears"].map(key=>[key,raw[key]])));
    }
  } catch (error) {
    console.warn("breed_public_controlled_read_failed", {
      breedId, reason:error instanceof Error?error.name:"UNKNOWN",
    });
    return null;
  }
}
