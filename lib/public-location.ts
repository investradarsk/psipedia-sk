/** Public presentation guard for historical location placeholders.
 * A synthetic "Online" or "Slovensko" value is not a real Slovak locality.
 * Do not change the stored source or infer a city from an unrelated address.
 */
export type PublicLocationField = "city" | "district" | "region" | "other";

export function publicLocationValue(
  value: string | null | undefined,
  field: PublicLocationField = "other",
): string {
  const text = value?.trim() ?? "";
  if (/^(?:online|online podujatie)$/iu.test(text)) return "";
  if (field !== "other" && /^(?:slovensko|slovenská republika)$/iu.test(text)) return "";
  return text;
}

export function publicLocationLabel(
  values: Array<string | null | undefined>,
  separator = " · ",
): string {
  return [...new Set(values.map((value) => publicLocationValue(value)).filter(Boolean))].join(separator);
}

/** Help detail: fold a redundant city into the existing address, without
 * rewriting the displayed address or guessing from a partial match. */
export function publicHelpAddressLabel(
  address: string | null | undefined,
  cityValue: string | null | undefined,
  regionValue: string | null | undefined,
) {
  const cleanAddress = publicLocationValue(address);
  const city = publicLocationValue(cityValue, "city");
  const region = publicLocationValue(regionValue, "region");
  const key = (value: string) => value.trim().replace(/\.$/u, "").trim()
    .replace(/\s+/gu, " ").toLocaleLowerCase("sk");
  const cityKey = key(city);
  const addressAlreadyNamesCity = cityKey !== "" && cleanAddress.split(",")
    .some((component) => key(component) === cityKey);
  return publicLocationLabel([cleanAddress, addressAlreadyNamesCity ? "" : city, region]);
}

const eventLocationKey = (value: string) =>
  value.trim().replace(/\s+/g, " ").toLocaleLowerCase("sk");

/** Ignore a trailing labeled coordinate pair for comparisons, not display. */
const comparableEventAddress = (address: string) =>
  address.replace(/\s*\(GPS:\s*[+-]?\d{1,2}(?:\.\d+)?\s*,\s*[+-]?\d{1,3}(?:\.\d+)?\s*\)\s*$/iu, "");

export function publicEventAddressHasPart(address: string, value: string) {
  const part = eventLocationKey(value);
  if (!part) return false;
  return comparableEventAddress(address).split(",").some((component) => eventLocationKey(component) === part);
}

/** Only a city, not a venue, can match an address component prefixed with a postal code. */
export function publicEventAddressHasCity(address: string, city: string) {
  return publicEventAddressHasPart(address, city) || publicServiceAddressHasCity(comparableEventAddress(address), city);
}

/** Compare a full city component, optionally preceded by a Slovak postal code. */
export function publicServiceAddressHasCity(address: string, city: string) {
  const componentKey = (value: string) => eventLocationKey(value.trim().replace(/\.$/u, ""));
  const cityKey = componentKey(city);
  if (!cityKey) return false;
  return address.split(",").some((component) => {
    const withoutPostalCode = component.trim().replace(/^\d{3}\s?\d{2}\s+/u, "");
    return componentKey(withoutPostalCode) === cityKey;
  });
}

/** Event detail only: suppress a separately listed venue or city when the
 * full address already includes it as a complete comma-separated component. */
export function publicEventLocationLines(event: {
  venue?: string | null;
  address?: string | null;
  city?: string | null;
  region?: string | null;
}) {
  const venue = publicLocationValue(event.venue);
  const address = publicLocationValue(event.address);
  const city = publicLocationValue(event.city, "city");
  const region = publicLocationValue(event.region, "region");
  return [...new Set([
    publicEventAddressHasPart(address, venue) ? "" : venue,
    address,
    publicEventAddressHasCity(address, city) ? "" : city,
    region,
  ].filter(Boolean))];
}
