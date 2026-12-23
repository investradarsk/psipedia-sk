/** ECB reference rates are estimates only; never use for checkout or settlements. */
import type { UsdEurReferenceRate } from "@/lib/printify-price";

const DAILY_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
const MAX_AGE_DAYS = 7; // Weekends and TARGET closing days are not publication days.
const MAX_XML_CHARS = 32_768;
const DAY_MS = 86_400_000;

/** Recognize only the daily ECB envelope's single date and USD rate. No XML entities are expanded. */
export function parseEcbUsdRate(xml: string, now: Date): UsdEurReferenceRate | null {
  if (xml.length > MAX_XML_CHARS || /<!DOCTYPE|<!ENTITY|<!--|<\?[^x]/i.test(xml)) return null;
  // Match the complete published structure, not an arbitrary matching tag elsewhere in an error page.
  const body = xml.match(/^\uFEFF?\s*(?:<\?xml\s+version=(["'])1\.0\1\s+encoding=(["'])UTF-8\2\s*\?>\s*)?<gesmes:Envelope\s+xmlns:gesmes=(["'])http:\/\/www\.gesmes\.org\/xml\/2002-08-01\3\s+xmlns=(["'])http:\/\/www\.ecb\.int\/vocabulary\/2002-08-01\/eurofxref\4\s*>\s*<gesmes:subject>Reference rates<\/gesmes:subject>\s*<gesmes:Sender>\s*<gesmes:name>European Central Bank<\/gesmes:name>\s*<\/gesmes:Sender>\s*<Cube>\s*<Cube\s+time=(["'])(\d{4}-\d{2}-\d{2})\5\s*>([\s\S]*?)<\/Cube>\s*<\/Cube>\s*<\/gesmes:Envelope>\s*$/);
  if (!body) return null;
  const ratePattern = /<Cube\s+currency=(["'])([A-Z]{3})\1\s+rate=(["'])(\d{1,9}(?:\.\d{1,8})?)\3\s*\/>/g;
  const rates = [...body[7].matchAll(ratePattern)];
  if (body[7].replace(ratePattern, "").trim() || !rates.length || new Set(rates.map(rate => rate[2])).size !== rates.length) return null;
  const usd = rates.find(rate => rate[2] === "USD");
  if (!usd) return null;
  const date = body[6];
  const day = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(now.getTime())) return null;
  const current = Date.parse(now.toISOString().slice(0, 10) + "T00:00:00Z");
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0,10) !== date || day > current || current - day > MAX_AGE_DAYS * DAY_MS) return null;
  // The XML publishes foreign currency units per one euro, not EUR per USD.
  const usdPerEur = Number(usd[4]);
  if (!Number.isFinite(usdPerEur) || usdPerEur <= 0.1 || usdPerEur >= 10) return null;
  return { date, usdPerEur };
}

/** Fixed public endpoint, no credentials. Unavailable, stale or invalid values yield no estimate. */
export async function readEcbUsdRate(fetchImpl: typeof fetch = (input, init) => fetch(input, init), now = new Date()): Promise<UsdEurReferenceRate | null> {
  try {
    const response = await fetchImpl(DAILY_URL, {
      method: "GET", headers: { Accept: "application/xml, text/xml" },
      credentials: "omit", redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(4_000),
    });
    if (!response.ok || !/\b(?:application|text)\/(?:[a-z0-9.+-]+\+)?xml\b/i.test(response.headers.get("content-type") ?? "")) return null;
    const length = response.headers.get("content-length");
    if (length && Number(length) > MAX_XML_CHARS) return null;
    return parseEcbUsdRate(await response.text(), now);
  } catch { return null; }
}
