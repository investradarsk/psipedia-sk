import { getDirectoryCategory } from "./directory.ts";
import { mapClusterGridSize } from "./map-grid.js";
import { directoryFilterRegistry } from "./directory-filter-contract.ts";
import {
  directoryPublicFacetQueryFields,
  parsePublicDirectoryFacets,
  type DirectoryPublicFacets,
} from "./directory-public-filters.ts";
import type {
  MapBbox,
  MapCategory,
  MapEventTiming,
  MapCluster,
  MapItem,
  MapQueryInput,
  MapResponse,
} from "./map-contract";

export const MAP_DEFAULT_CENTER = { lat: 48.669, lng: 19.699 } as const;
export const MAP_DEFAULT_ZOOM = 7;
export const MAP_DEFAULT_BBOX: MapBbox = {
  north: 49.62,
  south: 47.72,
  east: 22.57,
  west: 16.83,
};
export const MAP_FETCH_DEBOUNCE_MS = 280;

export type MapUiFilters = {
  category: MapCategory | "";
  subcategory: string;
  canonicalService?: string;
  region: string;
  district: string;
  city: string;
  search: string;
  eventType: string;
  eventTiming: MapEventTiming;
  facets?: DirectoryPublicFacets;
};

export type MapViewport = {
  bbox: MapBbox;
  zoom: number;
  center: { lat: number; lng: number };
};

export const EMPTY_MAP_FILTERS: MapUiFilters = {
  category: "",
  subcategory: "",
  canonicalService: "",
  region: "",
  district: "",
  city: "",
  search: "",
  eventType: "",
  eventTiming: "active",
  facets: {},
};

const shareableKeys = [
  "category",
  "subcategory",
  "region",
  "district",
  "city",
  "search",
  "eventType",
  "eventTiming",
] as const;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function validCategory(value: string): MapUiFilters["category"] {
  return value === "services" || value === "organizations" || value === "events" ? value : "";
}

function validTiming(value: string): MapEventTiming {
  return value === "current" || value === "upcoming" ? value : "active";
}

export function parseMapUiFilters(
  params: Record<string, string | string[] | undefined>,
): MapUiFilters {
  return {
    category: validCategory(first(params.category)),
    subcategory: first(params.subcategory).slice(0, 80),
    canonicalService:
      validCategory(first(params.category)) === "services" && first(params.subcategory)
        ? Array.isArray(params.svc)
          ? "__invalid__"
          : first(params.svc).slice(0, 101)
        : "",
    region: first(params.region).slice(0, 80),
    district: first(params.district).slice(0, 100),
    city: first(params.city).slice(0, 100),
    search: first(params.search).slice(0, 80),
    eventType: first(params.eventType).slice(0, 80),
    eventTiming: validTiming(first(params.eventTiming)),
    facets: parsePublicDirectoryFacets(
      params,
      validCategory(first(params.category)) === "services" ? first(params.subcategory) : "",
    ),
  };
}

export function serializeMapUiFilters(filters: MapUiFilters) {
  const params = new URLSearchParams();
  for (const key of shareableKeys) {
    const value = filters[key];
    if (!value) continue;
    if (key === "eventTiming" && value === "active") continue;
    params.set(key, value);
  }
  if (filters.category === "services" && filters.subcategory && filters.canonicalService)
    params.set("svc", filters.canonicalService);
  for (const field of directoryPublicFacetQueryFields(filters.facets))
    params.set(field.name, field.value);
  return params;
}

/** Preserve the service search even for profiles without a verified pin. */
export function mapDirectoryHref(filters: MapUiFilters) {
  if (filters.category && filters.category !== "services") return undefined;
  const category = filters.category === "services" && getDirectoryCategory(filters.subcategory);
  const path = category ? "/adresar/" + category.slug : "/adresar";
  const params = serializeMapUiFilters(filters);
  for (const key of ["category", "subcategory", "eventTiming", "eventType", "search"]) {
    params.delete(key);
  }
  if (filters.search.trim()) params.set("q", filters.search.trim());
  return params.size ? path + "?" + params.toString() : path;
}

export function mapFiltersFromSearchParams(searchParams: URLSearchParams) {
  const raw: Record<string, string> = {};
  for (const key of shareableKeys) {
    const value = searchParams.get(key);
    if (value) raw[key] = value;
  }
  const svc = searchParams.getAll("svc");
  if (svc.length) raw.svc = svc.length === 1 ? svc[0] : "__invalid__";
  for (const definition of directoryFilterRegistry) {
    const key = "f." + definition.id;
    const values = searchParams.getAll(key);
    if (values.length) raw[key] = values.length === 1 ? values[0] : "";
  }
  return parseMapUiFilters(raw);
}

export function mapFiltersForCategory(filters: MapUiFilters, category: MapUiFilters["category"]) {
  return {
    ...filters,
    category,
    subcategory: category === "services" ? filters.subcategory : "",
    canonicalService: category === "services" ? filters.canonicalService : "",
    facets: category === "services" ? filters.facets : {},
    eventType: category === "events" ? filters.eventType : "",
    eventTiming: category === "events" ? filters.eventTiming : "active",
  } satisfies MapUiFilters;
}

export function mapFiltersForRegion(filters: MapUiFilters, region: string) {
  return { ...filters, region, district: "", city: "" };
}

export function mapFiltersForDistrict(filters: MapUiFilters, district: string) {
  return { ...filters, district, city: "" };
}

export function buildMapApiUrl(
  viewport: Pick<MapViewport, "bbox" | "zoom">,
  filters: MapUiFilters,
) {
  const params = new URLSearchParams({
    north: String(viewport.bbox.north),
    south: String(viewport.bbox.south),
    east: String(viewport.bbox.east),
    west: String(viewport.bbox.west),
    zoom: String(viewport.zoom),
  });
  if (filters.category) params.set("category", filters.category);
  if (filters.subcategory) params.set("subcategory", filters.subcategory);
  if (filters.category === "services" && filters.subcategory && filters.canonicalService)
    params.set("svc", filters.canonicalService);
  if (filters.region) params.set("region", filters.region);
  if (filters.district) params.set("district", filters.district);
  if (filters.city) params.set("city", filters.city);
  if (filters.search.trim().length >= 2) params.set("search", filters.search.trim());
  if (filters.eventType) params.set("eventType", filters.eventType);
  if (filters.eventTiming !== "active") params.set("eventTiming", filters.eventTiming);
  for (const field of directoryPublicFacetQueryFields(filters.facets))
    params.set(field.name, field.value);
  return `/api/map?${params.toString()}`;
}

export type PublicMapType = "roadmap" | "hybrid";

function validGoogleMapsCoordinate(latitude: number, longitude: number) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

function googleMapsCoordinateQuery(latitude: number, longitude: number) {
  if (!validGoogleMapsCoordinate(latitude, longitude)) return null;
  return `${latitude},${longitude}`;
}

export function buildGoogleMapsPlaceUrl(
  latitude: number,
  longitude: number,
  googlePlaceId?: string,
) {
  const query = googleMapsCoordinateQuery(latitude, longitude);
  if (!query) return null;
  const params = new URLSearchParams({ api: "1", query });
  const placeId = googlePlaceId?.trim();
  if (placeId) params.set("query_place_id", placeId);
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

export function buildGoogleMapsDirectionsUrl(
  latitude: number,
  longitude: number,
  googlePlaceId?: string,
) {
  const destination = googleMapsCoordinateQuery(latitude, longitude);
  if (!destination) return null;
  const params = new URLSearchParams({ api: "1", destination });
  const placeId = googlePlaceId?.trim();
  if (placeId) params.set("destination_place_id", placeId);
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function isApproximateMapItem(item: Pick<MapItem, "precision">) {
  return item.precision !== "EXACT";
}

export function detailMapCommandForItems(
  items: Pick<MapItem, "id" | "latitude" | "longitude">[],
  key: number,
) {
  if (!items.length) return null;
  if (items.length === 1) {
    const item = items[0];
    return {
      key,
      type: "item" as const,
      id: item.id,
      latitude: item.latitude,
      longitude: item.longitude,
      zoom: 15,
    };
  }
  const latitudes = items.map((item) => item.latitude);
  const longitudes = items.map((item) => item.longitude);
  return {
    key,
    type: "fit" as const,
    bounds: {
      north: Math.max(...latitudes),
      south: Math.min(...latitudes),
      east: Math.max(...longitudes),
      west: Math.min(...longitudes),
    },
    padding: 48,
    maxZoom: 15,
  };
}

export function mapItemTypeLabel(item: Pick<MapItem, "entityType" | "subcategory">) {
  if (item.entityType === "event") return item.subcategory || "Podujatie";
  if (item.entityType === "organization") return "Organizácia";
  return (item.subcategory ? getDirectoryCategory(item.subcategory)?.label : undefined) || "Služba";
}

export function mapResultLabel(count: number) {
  if (count === 1) return "1 výsledok";
  if (count >= 2 && count <= 4) return `${count} výsledky`;
  return `${count} výsledkov`;
}

export function normalizeMapViewport(input: Partial<MapViewport>): MapViewport {
  const zoom = Number.isFinite(input.zoom)
    ? Math.max(3, Math.min(20, Math.round(input.zoom!)))
    : MAP_DEFAULT_ZOOM;
  const center =
    input.center && Number.isFinite(input.center.lat) && Number.isFinite(input.center.lng)
      ? input.center
      : MAP_DEFAULT_CENTER;
  const bbox =
    input.bbox &&
    [input.bbox.north, input.bbox.south, input.bbox.east, input.bbox.west].every(Number.isFinite)
      ? input.bbox
      : MAP_DEFAULT_BBOX;
  return { zoom, center, bbox };
}

export function mapRequestSignature(
  viewport: Pick<MapViewport, "bbox" | "zoom">,
  filters: MapUiFilters,
) {
  return buildMapApiUrl(viewport, filters);
}

export function mapQueryInputPreview(
  viewport: Pick<MapViewport, "bbox" | "zoom">,
  filters: MapUiFilters,
): Partial<MapQueryInput> {
  return {
    bbox: viewport.bbox,
    zoom: viewport.zoom,
    category: filters.category || undefined,
    subcategory: filters.subcategory || undefined,
    canonicalService: filters.canonicalService || undefined,
    region: filters.region || undefined,
    district: filters.district || undefined,
    city: filters.city || undefined,
    search: filters.search.trim().length >= 2 ? filters.search.trim() : undefined,
    eventType: filters.eventType ? (filters.eventType as MapQueryInput["eventType"]) : undefined,
    eventTiming: filters.eventTiming,
    facets: filters.facets,
  };
}

export class MapRequestGate {
  private sequence = 0;
  private controller: AbortController | null = null;

  cancel() {
    this.sequence += 1;
    this.controller?.abort();
    this.controller = null;
  }

  begin() {
    this.cancel();
    const id = this.sequence;
    const controller = new AbortController();
    this.controller = controller;
    return {
      id,
      signal: controller.signal,
      isCurrent: () => this.sequence === id && !controller.signal.aborted,
    };
  }
}

export function scheduleMapRequest(callback: () => void, delay = MAP_FETCH_DEBOUNCE_MS) {
  const timer = setTimeout(callback, delay);
  return {
    cancel: () => clearTimeout(timer),
  };
}

export function selectedMapItemAfterResponse(current: string | null, response: MapResponse) {
  if (!current || response.mode !== "items") return null;
  return response.items.some((item) => item.id === current) ? current : null;
}

export function mapClusterTarget(
  cluster: Pick<MapCluster, "latitude" | "longitude">,
  currentZoom: number,
) {
  return {
    latitude: cluster.latitude,
    longitude: cluster.longitude,
    zoom: Math.min(20, Math.max(currentZoom + 2, 9)),
  };
}

/** Drill into the same server grid cell without depending on Google map events. */
export function mapClusterTextViewport(
  cluster: Pick<MapCluster, "latitude" | "longitude">,
  currentZoom: number,
): MapViewport {
  const grid = mapClusterGridSize(currentZoom);
  const south = Math.floor((cluster.latitude + 90) / grid) * grid - 90;
  const west = Math.floor((cluster.longitude + 180) / grid) * grid - 180;
  return {
    center: { lat: cluster.latitude, lng: cluster.longitude },
    bbox: { north: Math.min(90, south + grid), south, east: Math.min(180, west + grid), west },
    zoom: Math.min(20, Math.max(11, currentZoom + 2)),
  };
}
