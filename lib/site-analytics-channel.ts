/** Only these fixed labels ever leave the browser. The URL and referrer stay local. */
export const siteEntryChannels = ["google", "facebook", "facebook-tagged", "other", "direct-unknown"] as const;
export type SiteEntryChannel = (typeof siteEntryChannels)[number];

export function isSiteEntryChannel(value: unknown): value is SiteEntryChannel {
  return typeof value === "string" && (siteEntryChannels as readonly string[]).includes(value);
}

const facebookHosts = ["facebook.com", "fb.com", "fb.me"];
const googleSearchHosts = [
  "google.com", "google.sk", "google.cz", "google.at", "google.de", "google.pl",
  "google.hu", "google.co.uk", "google.fr", "google.it", "google.es", "google.ch",
];
const hostMatches = (host: string, domain: string) => host === domain || host.endsWith("." + domain);

export function classifySiteEntryChannel(input: {
  referrer: string;
  ownOrigin: string;
  search: string;
}): SiteEntryChannel | null {
  let referrer: URL | null = null;
  try {
    if (input.referrer) referrer = new URL(input.referrer);
  } catch {
    // Invalid browser metadata is equivalent to not having a referrer.
  }
  if (referrer && referrer.protocol !== "https:" && referrer.protocol !== "http:") referrer = null;
  const host = referrer?.hostname.toLowerCase() ?? "";
  if (referrer && (referrer.origin === input.ownOrigin || hostMatches(host, "psipedia.sk"))) return null;

  // Accept one exact public marker for our organic social posts; nothing from
  // utm_content, post IDs, ad IDs or other arbitrary parameter values is saved.
  const params = new URLSearchParams(input.search);
  if (params.getAll("utm_source").length === 1 && params.get("utm_source") === "facebook"
    && params.getAll("utm_medium").length === 1 && params.get("utm_medium") === "social"
    && params.getAll("utm_campaign").length === 1 && params.get("utm_campaign") === "psipedia") {
    return "facebook-tagged";
  }
  if (!host) return "direct-unknown";
  if (facebookHosts.some((domain) => hostMatches(host, domain))) return "facebook";
  // A Google website referrer is not proof of organic search (ads and Discover
  // can share origins). Recognize only known search hosts; show "Google".
  if (googleSearchHosts.some((domain) => host === domain || host === "www." + domain)) return "google";
  return "other";
}
