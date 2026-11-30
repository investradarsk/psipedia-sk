
/** Only ordinary editable organization fields. Identity, lifecycle and location
 * have different canonical owners; never infer their edits from this row. */
export const ORGANIZATION_V2_COLUMNS = {
  "Názov": "name", "Právny názov": "legal_name",
  "IČO / registračné číslo": "registration_number", "Krátky popis": "short_description",
  "Popis": "description", "Verejný e-mail": "public_email", "Verejný telefón": "public_phone",
  "Web": "website_url", "Facebook": "facebook_url", "Instagram": "instagram_url",
  "Hlavný obrázok URL": "image_url", "Zdroj dát": "source_url",
} as const;
export const ORGANIZATION_LOCATION_V2_COLUMNS = { "Mesto":"city", "Okres":"district", "Kraj":"region" } as const;
export type OrganizationLocationV2Field = keyof typeof ORGANIZATION_LOCATION_V2_COLUMNS;
export function isOrganizationLocationV2Field(field:string):field is OrganizationLocationV2Field { return Object.hasOwn(ORGANIZATION_LOCATION_V2_COLUMNS,field); }
export type OrganizationV2Field = keyof typeof ORGANIZATION_V2_COLUMNS;
export function isOrganizationV2Field(field: string): field is OrganizationV2Field {
  return Object.hasOwn(ORGANIZATION_V2_COLUMNS, field);
}
