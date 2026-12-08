import {
  directoryCanonicalPublicAddress,
  directoryExactGeoCandidate,
  evaluateDirectoryServiceAddress,
  type DirectoryAddressFormat,
  type DirectoryServiceAddressConfirmation,
} from "@/lib/directory-service-address";

export const geoTargetTypes = ["DIRECTORY_PROFILE", "ORGANIZATION_LOCATION", "MANAGED_EVENT"] as const;
export type GeoTargetType = (typeof geoTargetTypes)[number];

export const geoPublicVisibilities = ["EXACT_PUBLIC", "APPROXIMATE_PUBLIC", "HIDDEN"] as const;
export type GeoPublicVisibility = (typeof geoPublicVisibilities)[number];

export const geoPublicPrecisions = ["EXACT", "NEIGHBORHOOD", "MUNICIPALITY", "SERVICE_AREA", "APPROXIMATE"] as const;
export type GeoPublicPrecision = (typeof geoPublicPrecisions)[number];

export const geoStatuses = ["PENDING", "RESOLVED", "NEEDS_REVIEW", "FAILED", "STALE", "SKIPPED"] as const;
export type GeoStatus = (typeof geoStatuses)[number];

export const geoResolutionMethods = ["GEOCODER", "LOCALITY", "MANUAL", "SOURCE_COORDINATES"] as const;
export type GeoResolutionMethod = (typeof geoResolutionMethods)[number];

export const geoErrorCodes = [
  "NO_MATCH",
  "AMBIGUOUS",
  "LOW_CONFIDENCE",
  "INVALID_INPUT",
  "RATE_LIMITED",
  "PROVIDER_ERROR",
  "PRIVATE_HIDDEN",
  "ONLINE_ONLY",
  "DISABLED",
  "SOURCE_INCOMPLETE",
  "CONFLICTING_GEO",
  "CONFLICTING_PUBLIC_PRIVATE_LOCATION",
  "PRIVACY_CLASSIFICATION_MISSING",
  "MANUAL_REVIEW",
] as const;
export type GeoErrorCode = (typeof geoErrorCodes)[number];

export type GeoSourceLocation = {
  targetType: GeoTargetType;
  targetId: number;
  label: string;
  organizationName?: string;
  organizationId?: number;
  category?: string;
  locationRole?: string;
  address?: string;
  venue?: string;
  city?: string;
  district?: string;
  region?: string;
  postalCode?: string;
  street?: string;
  houseNumber?: string;
  addressFormat?: DirectoryAddressFormat | "";
  serviceAddressConfirmation?: DirectoryServiceAddressConfirmation;
  countryCode?: string;
  online?: boolean;
  published?: boolean;
};

export type GeoClassification = {
  proposedVisibility: GeoPublicVisibility | null;
  proposedPrecision: GeoPublicPrecision | null;
  requiresReview: boolean;
  reasonCode: GeoErrorCode | null;
  explanation: string;
};

export type GeoFingerprintInput = {
  targetType: GeoTargetType;
  locationRole?: string | null;
  publicVisibility?: GeoPublicVisibility | null;
  publicPrecision?: GeoPublicPrecision | null;
  countryCode?: string | null;
  region?: string | null;
  district?: string | null;
  city?: string | null;
  postalCode?: string | null;
  sourceAddress?: string | null;
};

export function isGeoTargetType(value: string): value is GeoTargetType {
  return (geoTargetTypes as readonly string[]).includes(value);
}

export function isGeoPublicVisibility(value: unknown): value is GeoPublicVisibility {
  return typeof value === "string" && (geoPublicVisibilities as readonly string[]).includes(value);
}

export function isGeoPublicPrecision(value: unknown): value is GeoPublicPrecision {
  return typeof value === "string" && (geoPublicPrecisions as readonly string[]).includes(value);
}

export function normalizeGeoText(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("sk");
}

export function normalizeGeoCountryCode(value: string | null | undefined) {
  return (value?.trim() || "SK").toUpperCase();
}

function nonEmpty(...values: Array<string | null | undefined>) {
  return values.map((value) => value?.trim() ?? "").filter(Boolean);
}

function distinctGeoParts(...values: Array<string | null | undefined>) {
  const parts: string[] = [];
  const normalizedParts: string[] = [];
  for (const raw of values) {
    const value = raw?.trim() ?? "";
    if (!value) continue;
    const normalized = normalizeGeoText(value);
    const redundant = normalizedParts.some((existing) =>
      existing === normalized || existing.includes(normalized) || normalized.includes(existing),
    );
    if (redundant) continue;
    parts.push(value);
    normalizedParts.push(normalized);
  }
  return parts;
}

export function classifyGeoSource(source: GeoSourceLocation): GeoClassification {
  const city = source.city?.trim() ?? "";
  const address = source.address?.trim() ?? "";
  const venue = source.venue?.trim() ?? "";

  if (source.targetType === "MANAGED_EVENT") {
    if (source.online || normalizeGeoText(source.region) === "online" || normalizeGeoText(city) === "online" || normalizeGeoText(venue) === "online") {
      return { proposedVisibility: "HIDDEN", proposedPrecision: null, requiresReview: false, reasonCode: "ONLINE_ONLY", explanation: "Online podujatie nemá fyzický marker." };
    }
    if (address || venue) {
      return { proposedVisibility: "EXACT_PUBLIC", proposedPrecision: "EXACT", requiresReview: true, reasonCode: "PRIVACY_CLASSIFICATION_MISSING", explanation: "Verejné venue je exact kandidát, ale musí byť potvrdené pred geokódovaním." };
    }
    if (city) {
      return { proposedVisibility: "APPROXIMATE_PUBLIC", proposedPrecision: "MUNICIPALITY", requiresReview: false, reasonCode: null, explanation: "Podujatie má iba obec/mesto; používa sa približná verejná poloha." };
    }
    return { proposedVisibility: null, proposedPrecision: null, requiresReview: true, reasonCode: "SOURCE_INCOMPLETE", explanation: "Podujatie nemá dostatočný verejný location source." };
  }

  if (source.targetType === "ORGANIZATION_LOCATION") {
    if (source.locationRole === "SERVICE_AREA") {
      return city
        ? { proposedVisibility: "APPROXIMATE_PUBLIC", proposedPrecision: "SERVICE_AREA", requiresReview: false, reasonCode: null, explanation: "Service area sa zverejňuje iba približne." }
        : { proposedVisibility: null, proposedPrecision: null, requiresReview: true, reasonCode: "SOURCE_INCOMPLETE", explanation: "Service area nemá obec/mesto." };
    }
    if (source.locationRole === "LEGAL_SEAT") {
      return { proposedVisibility: null, proposedPrecision: null, requiresReview: true, reasonCode: "PRIVACY_CLASSIFICATION_MISSING", explanation: "Právne sídlo sa nikdy automaticky nepovažuje za verejnú prevádzku." };
    }
    if (source.locationRole === "UNSPECIFIED" || !source.locationRole) {
      return { proposedVisibility: null, proposedPrecision: null, requiresReview: true, reasonCode: "PRIVACY_CLASSIFICATION_MISSING", explanation: "Neurčená rola lokality vyžaduje manuálnu privacy klasifikáciu." };
    }
    if (source.locationRole === "SITE") {
      return address || city
        ? { proposedVisibility: "EXACT_PUBLIC", proposedPrecision: "EXACT", requiresReview: true, reasonCode: "PRIVACY_CLASSIFICATION_MISSING", explanation: "SITE je exact kandidát iba po potvrdení, že ide o verejne navštevované miesto." }
        : { proposedVisibility: null, proposedPrecision: null, requiresReview: true, reasonCode: "SOURCE_INCOMPLETE", explanation: "SITE nemá použiteľnú lokalitu." };
    }
  }

  if (source.targetType === "DIRECTORY_PROFILE") {
    const serviceAddress = {
      region: source.region ?? "",
      district: source.district ?? "",
      city: source.city ?? "",
      postalCode: source.postalCode ?? "",
      street: source.street ?? "",
      houseNumber: source.houseNumber ?? "",
      addressFormat: source.addressFormat ?? "",
      serviceAddressConfirmation: source.serviceAddressConfirmation ?? "LEGACY_UNCONFIRMED",
    };
    const evaluation = evaluateDirectoryServiceAddress(serviceAddress);
    const candidate = directoryExactGeoCandidate(serviceAddress);

    if (candidate) {
      return {
        proposedVisibility: "EXACT_PUBLIC",
        proposedPrecision: "EXACT",
        requiresReview: false,
        reasonCode: null,
        explanation: "Potvrdená kompletná adresa prevádzky je exact-only mapový kandidát.",
      };
    }
    if (evaluation.reason === "NUMBERLESS_PLACE") {
      return {
        proposedVisibility: "EXACT_PUBLIC",
        proposedPrecision: "EXACT",
        requiresReview: false,
        reasonCode: null,
        explanation: "Verejné miesto bez čísla domu je exact kandidát, ale súradnice smie potvrdiť iba konkrétny Google Place.",
      };
    }
    if (
      source.serviceAddressConfirmation === "CONFIRMED_SERVICE_LOCATION"
      && source.address?.trim()
    ) {
      return {
        proposedVisibility: "EXACT_PUBLIC",
        proposedPrecision: "EXACT",
        requiresReview: false,
        reasonCode: null,
        explanation: "Adresa a presný bod boli potvrdené konkrétnym Google Place.",
      };
    }
    if (evaluation.reason === "LEGACY_UNCONFIRMED") {
      return { proposedVisibility: null, proposedPrecision: null, requiresReview: true, reasonCode: "PRIVACY_CLASSIFICATION_MISSING", explanation: "Legacy adresa nie je potvrdená ako adresa prevádzky." };
    }
    if (evaluation.state === "NEEDS_REVIEW") {
      return { proposedVisibility: null, proposedPrecision: null, requiresReview: true, reasonCode: "CONFLICTING_GEO", explanation: "Structured adresa prevádzky je neplatná alebo konfliktná." };
    }
    return { proposedVisibility: null, proposedPrecision: null, requiresReview: true, reasonCode: "SOURCE_INCOMPLETE", explanation: "Directory profil nemá kompletnú structured adresu prevádzky." };
  }

  return { proposedVisibility: null, proposedPrecision: null, requiresReview: true, reasonCode: "SOURCE_INCOMPLETE", explanation: "Location source sa nedá bezpečne klasifikovať automaticky." };
}

export function buildGeoQuery(
  source: GeoSourceLocation,
  visibility: GeoPublicVisibility,
  precision: GeoPublicPrecision | null,
) {
  if (visibility === "HIDDEN") return null;
  const country = normalizeGeoCountryCode(source.countryCode) === "SK" ? "Slovakia" : normalizeGeoCountryCode(source.countryCode);

  if (source.targetType === "DIRECTORY_PROFILE") {
    if (visibility !== "EXACT_PUBLIC" || precision !== "EXACT") return null;
    const candidate = directoryExactGeoCandidate({
      region: source.region ?? "",
      district: source.district ?? "",
      city: source.city ?? "",
      postalCode: source.postalCode ?? "",
      street: source.street ?? "",
      houseNumber: source.houseNumber ?? "",
      addressFormat: source.addressFormat ?? "",
      serviceAddressConfirmation: source.serviceAddressConfirmation ?? "LEGACY_UNCONFIRMED",
    });
    const confirmedAddress = candidate?.formattedAddress
      ?? (source.serviceAddressConfirmation === "CONFIRMED_SERVICE_LOCATION" ? source.address?.trim() || null : null);
    if (!confirmedAddress) return null;
    return distinctGeoParts(
      confirmedAddress.replace(/\n/g, ", "),
      source.district,
      source.region,
      country,
    ).join(", ") || null;
  }

  if (visibility === "APPROXIMATE_PUBLIC") {
    if (precision === "NEIGHBORHOOD") {
      return nonEmpty(source.venue, source.city, country).join(", ") || null;
    }
    return nonEmpty(source.city, source.district, source.region, country).join(", ") || null;
  }

  return distinctGeoParts(
    source.address || source.venue,
    source.city,
    source.district,
    source.region,
    country,
  ).join(", ") || null;
}

function fingerprintPayload(input: GeoFingerprintInput) {
  return JSON.stringify([
    "map-location:v1",
    input.targetType,
    normalizeGeoText(input.locationRole),
    input.publicVisibility ?? "",
    input.publicPrecision ?? "",
    normalizeGeoCountryCode(input.countryCode),
    normalizeGeoText(input.region),
    normalizeGeoText(input.district),
    normalizeGeoText(input.city),
    normalizeGeoText(input.postalCode),
    normalizeGeoText(input.sourceAddress),
  ]);
}

export async function sha256Hex(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((item) => item.toString(16).padStart(2, "0")).join("");
}

export async function sourceGeoFingerprint(input: GeoFingerprintInput) {
  return sha256Hex(fingerprintPayload(input));
}

export async function geoQueryFingerprint(query: string | null) {
  return query ? sha256Hex(normalizeGeoText(query)) : null;
}

export function geoFingerprintInput(
  source: GeoSourceLocation,
  visibility: GeoPublicVisibility | null,
  precision: GeoPublicPrecision | null,
): GeoFingerprintInput {
  const includeStreet = visibility === "EXACT_PUBLIC";
  return {
    targetType: source.targetType,
    locationRole: source.locationRole,
    publicVisibility: visibility,
    publicPrecision: precision,
    countryCode: source.countryCode,
    region: source.region,
    district: source.district,
    city: source.city,
    postalCode: source.postalCode,
    sourceAddress: includeStreet
      ? (source.targetType === "DIRECTORY_PROFILE"
          ? directoryCanonicalPublicAddress({
              region: source.region ?? "",
              district: source.district ?? "",
              city: source.city ?? "",
              postalCode: source.postalCode ?? "",
              street: source.street ?? "",
              houseNumber: source.houseNumber ?? "",
              addressFormat: source.addressFormat ?? "",
              serviceAddressConfirmation: source.serviceAddressConfirmation ?? "LEGACY_UNCONFIRMED",
            }) ?? (source.serviceAddressConfirmation === "CONFIRMED_SERVICE_LOCATION" ? source.address || null : null)
          : (source.address || source.venue))
      : null,
  };
}

export function isGeoRecordStale(sourceFingerprint: string, resolvedSourceFingerprint: string | null | undefined) {
  return Boolean(resolvedSourceFingerprint) && sourceFingerprint !== resolvedSourceFingerprint;
}

export function isRetryableGeoError(code: GeoErrorCode | null | undefined) {
  return code === "RATE_LIMITED" || code === "PROVIDER_ERROR";
}

export function safeGeoErrorStatus(code: GeoErrorCode, attemptCount: number, maxAttempts = 3): GeoStatus {
  if (code === "NO_MATCH" || code === "AMBIGUOUS" || code === "LOW_CONFIDENCE" || code === "SOURCE_INCOMPLETE" || code === "PRIVACY_CLASSIFICATION_MISSING" || code === "CONFLICTING_GEO" || code === "CONFLICTING_PUBLIC_PRIVATE_LOCATION" || code === "MANUAL_REVIEW") {
    return "NEEDS_REVIEW";
  }
  if (code === "PRIVATE_HIDDEN" || code === "ONLINE_ONLY" || code === "DISABLED") return "SKIPPED";
  return isRetryableGeoError(code) && attemptCount < maxAttempts ? "PENDING" : "FAILED";
}

export function geoSensitiveDirectoryCategory(category: string | null | undefined) {
  return ["chovatelske-stanice", "chovatelske-kluby", "treneri", "vencenie", "kynologicke-kluby"].includes(category ?? "");
}

/** A previously confirmed public event venue stays confirmed only for the same location. */
export async function canPreserveConfirmedEventGeo(source: GeoSourceLocation, point: {
  provider: string | null;
  publicVisibility: GeoPublicVisibility | null;
  publicPrecision: GeoPublicPrecision | null;
  geocodeStatus: GeoStatus;
  sourceFingerprint: string;
  resolvedSourceFingerprint: string | null;
  latitude: number | null;
  longitude: number | null;
  manualOverride: boolean;
}) {
  if (source.targetType !== "MANAGED_EVENT" || point.manualOverride
    || point.provider !== "google_places" || point.geocodeStatus !== "RESOLVED"
    || point.publicVisibility !== "EXACT_PUBLIC" || point.publicPrecision !== "EXACT"
    || !point.resolvedSourceFingerprint || point.resolvedSourceFingerprint !== point.sourceFingerprint
    || point.latitude === null || !Number.isFinite(point.latitude) || Math.abs(point.latitude) > 90
    || point.longitude === null || !Number.isFinite(point.longitude) || Math.abs(point.longitude) > 180) return false;
  const classification = classifyGeoSource(source);
  if (classification.proposedVisibility !== "EXACT_PUBLIC" || classification.proposedPrecision !== "EXACT") return false;
  return point.sourceFingerprint === await sourceGeoFingerprint(geoFingerprintInput(source, "EXACT_PUBLIC", "EXACT"));
}
