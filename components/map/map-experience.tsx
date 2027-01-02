"use client";
import dynamic from "next/dynamic";
import { MapConsentState } from "./map-consent-state";
import { PublicFilterPanel } from "@/components/public-filters";
import {
  PublicLoadingState,
  PublicNotice,
  PublicEmptyState,
} from "@/components/public-visual-system/public-result-states";

import {
  PublicSelect,
  PublicTextInput,
} from "@/components/public-visual-system/public-form-controls";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  type CSSProperties,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { SearchIcon } from "@/components/icons";
import { traceMapDebug } from "@/lib/map-debug";
import {
  MAP_RETURN_KEY,
  sheetStateAfterDrag,
  validMapReturnState,
  type MapSheetState,
} from "@/lib/map-mobile-ux";
import { directoryCategories } from "@/lib/directory";
import { eventTypes, slovakRegions } from "@/lib/events";
import type { MapCluster, MapItem, MapResponse } from "@/lib/map-contract";
import {
  EMPTY_MAP_FILTERS,
  MAP_DEFAULT_BBOX,
  MAP_DEFAULT_CENTER,
  MAP_DEFAULT_ZOOM,
  MAP_FETCH_DEBOUNCE_MS,
  MapRequestGate,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsPlaceUrl,
  buildMapApiUrl,
  isApproximateMapItem,
  mapDirectoryHref,
  mapFiltersForCategory,
  mapFiltersForDistrict,
  mapFiltersForRegion,
  mapFiltersFromSearchParams,
  mapClusterTarget,
  mapClusterTextViewport,
  mapItemTypeLabel,
  mapResultLabel,
  scheduleMapRequest,
  selectedMapItemAfterResponse,
  serializeMapUiFilters,
  type MapUiFilters,
  type MapViewport,
  type PublicMapType,
} from "@/lib/map-public-ui";
import {
  GOOGLE_MAPS_CONSENT_EVENT,
  GOOGLE_MAPS_CONSENT_KEY,
  hasGoogleMapsConsent,
  setGoogleMapsConsent,
} from "@/lib/google-maps-consent";
import type { MapRendererCommand, MapRendererStatus } from "./google-map-renderer";
import styles from "./map-public.module.css";

// Keep the no-consent HTML geometry identical without fetching the heavier
// renderer/markers bundle. The Google Maps script is still gated separately
// inside GoogleMapRenderer by explicit consent and renderer configuration.
function MapRendererPlaceholder() {
  return (
    <div className={styles.rendererShell} data-testid="google-map-renderer">
      <div
        className={styles.googleMapCanvas}
        role="region"
        aria-label="Interaktívna mapa Psipedie"
      />
    </div>
  );
}

const GoogleMapRenderer = dynamic(
  () => import("./google-map-renderer").then((module) => module.GoogleMapRenderer),
  { ssr: false, loading: () => <MapRendererPlaceholder /> },
);

type MapApiErrorKind = "validation" | "rate-limit" | "unavailable" | "network" | "server";

type MapApiError = {
  kind: MapApiErrorKind;
  message: string;
};

type Props = {
  googleApiKey: string;
  googleMapId: string;
  testRendererEnvironment?: boolean;
  rendererEnabled?: boolean;
};

type FilterPanelProps = {
  filters: MapUiFilters;
  onChange: (filters: MapUiFilters) => void;
};

function FilterFields({ filters, onChange }: FilterPanelProps) {
  const serviceCategory = filters.category === "services";
  const eventCategory = filters.category === "events";
  const regions = slovakRegions.filter((region) => region !== "Online");

  return (
    <>
      {serviceCategory ? (
        <label>
          <span>Typ služby</span>
          <PublicSelect
            appearance="context"
            value={filters.subcategory}
            onChange={(event) =>
              onChange({
                ...filters,
                subcategory: event.target.value,
                facets: {},
                canonicalService: "",
              })
            }
          >
            <option value="">Všetky služby</option>
            {directoryCategories.map((category) => (
              <option value={category.slug} key={category.slug}>
                {category.label}
              </option>
            ))}
          </PublicSelect>
        </label>
      ) : null}

      {serviceCategory && filters.canonicalService ? (
        <div data-services-v3-map-filter aria-label="Potvrdená služba">
          <p>
            Aktívny filter: potvrdená služba z katalógu Psipedia. Mapa zobrazuje iba profily s
            výslovne potvrdenou hodnotou Áno.
          </p>
          <button type="button" onClick={() => onChange({ ...filters, canonicalService: "" })}>
            Zrušiť filter služby
          </button>
        </div>
      ) : null}

      <label>
        <span>Kraj</span>
        <PublicSelect
          appearance="context"
          value={filters.region}
          onChange={(event) => onChange(mapFiltersForRegion(filters, event.target.value))}
        >
          <option value="">Všetky kraje</option>
          {regions.map((region) => (
            <option value={region} key={region}>
              {region}
            </option>
          ))}
        </PublicSelect>
      </label>

      <label>
        <span>Okres</span>
        <PublicTextInput
          appearance="context"
          value={filters.district}
          onChange={(event) => onChange(mapFiltersForDistrict(filters, event.target.value))}
          placeholder="Napr. Nitra"
          autoComplete="address-level2"
        />
      </label>

      <label>
        <span>Mesto / obec</span>
        <PublicTextInput
          appearance="context"
          value={filters.city}
          onChange={(event) => onChange({ ...filters, city: event.target.value })}
          placeholder="Napr. Trnava"
          autoComplete="address-level2"
        />
      </label>

      {eventCategory ? (
        <>
          <label>
            <span>Typ podujatia</span>
            <PublicSelect
              appearance="context"
              value={filters.eventType}
              onChange={(event) => onChange({ ...filters, eventType: event.target.value })}
            >
              <option value="">Všetky typy</option>
              {eventTypes.map((eventType) => (
                <option value={eventType} key={eventType}>
                  {eventType}
                </option>
              ))}
            </PublicSelect>
          </label>
          <label>
            <span>Termín</span>
            <PublicSelect
              appearance="context"
              value={filters.eventTiming}
              onChange={(event) =>
                onChange({
                  ...filters,
                  eventTiming: event.target.value as MapUiFilters["eventTiming"],
                })
              }
            >
              <option value="active">Aktuálne a najbližšie</option>
              <option value="current">Práve prebiehajú</option>
              <option value="upcoming">Budúce</option>
            </PublicSelect>
          </label>
        </>
      ) : null}

      {!serviceCategory && !eventCategory ? (
        <label>
          <span>Podkategória</span>
          <PublicTextInput
            appearance="context"
            value={filters.subcategory}
            onChange={(event) => onChange({ ...filters, subcategory: event.target.value })}
            placeholder={filters.category === "organizations" ? "Typ organizácie" : "Voliteľné"}
          />
        </label>
      ) : null}
    </>
  );
}

function activeFilterCount(filters: MapUiFilters) {
  return [
    filters.category,
    filters.subcategory,
    filters.canonicalService ?? "",
    filters.region,
    filters.district,
    filters.city,
    filters.eventType,
    filters.eventTiming !== "active" ? filters.eventTiming : "",
  ].filter(Boolean).length;
}

function formatEventDate(value?: string, endValue?: string) {
  if (!value) return "";
  try {
    const formatter = new Intl.DateTimeFormat("sk-SK", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Europe/Bratislava",
    });
    const start = new Date(value);
    const startLabel = formatter.format(start);
    if (!endValue) return startLabel;
    const end = new Date(endValue);
    if (!Number.isFinite(end.getTime()) || end < start || formatter.format(end) === startLabel) {
      return startLabel;
    }
    return formatter.formatRange(start, end);
  } catch {
    return "";
  }
}

function isMapResponse(value: unknown): value is MapResponse {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<MapResponse>;
  if (candidate.mode === "items") return Array.isArray(candidate.items) && Boolean(candidate.meta);
  if (candidate.mode === "clusters")
    return Array.isArray(candidate.clusters) && Boolean(candidate.meta);
  return false;
}

function responseItems(response: MapResponse | null) {
  if (response?.mode === "items") return response.items;
  if (response?.mode !== "clusters") return [];
  return response.clusters.flatMap((cluster) =>
    cluster.count === 1 && cluster.singletonItem ? [cluster.singletonItem] : [],
  );
}

function responseClusters(response: MapResponse | null) {
  if (response?.mode !== "clusters") return [];
  return response.clusters.filter((cluster) => cluster.count !== 1 || !cluster.singletonItem);
}

function mapAreaLabel(count: number) {
  if (count === 1) return "1 oblasť";
  if (count >= 2 && count <= 4) return `${count} oblasti`;
  return `${count} oblastí`;
}

function isInteractiveSheetTarget(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest("button, a, input, select, textarea"));
}

function MapResultCard({
  item,
  selected,
  onSelect,
  onNavigateToProfile,
  cardRef,
}: {
  item: MapItem;
  selected: boolean;
  onSelect: () => void;
  onNavigateToProfile: (itemId: string) => void;
  cardRef: (element: HTMLElement | null) => void;
}) {
  const approximate = isApproximateMapItem(item);
  const eventDate = item.entityType === "event" ? formatEventDate(item.eventStart, item.eventEnd) : "";
  const linkLabel = item.entityType === "event" ? "Detail podujatia" : "Zobraziť profil";
  const googleMapsUrl = buildGoogleMapsPlaceUrl(item.latitude, item.longitude, item.googlePlaceId);
  const directionsUrl = approximate
    ? null
    : buildGoogleMapsDirectionsUrl(item.latitude, item.longitude, item.googlePlaceId);

  return (
    <article
      className={styles.resultCard}
      data-selected={selected ? "true" : "false"}
      data-testid={`map-card-${item.id}`}
      ref={cardRef}
    >
      <button
        type="button"
        className={styles.resultSelect}
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Zobraziť ${item.name} na mape`}
      >
        <span className={styles.cardMeta}>
          <span className={styles.typeBadge}>{mapItemTypeLabel(item)}</span>
          {approximate ? <span className={styles.approximateBadge}>Približná poloha</span> : null}
        </span>
        <strong>{item.name}</strong>
        {eventDate ? <p className={styles.eventDate}>{eventDate}</p> : null}
        <p>{item.displayLocation || item.city || item.region || "Lokalita nie je uvedená"}</p>
      </button>
      <div className={styles.cardFooter}>
        <Link
          className={styles.resultLink}
          href={item.href}
          onClick={() => onNavigateToProfile(item.id)}
        >
          {linkLabel}
        </Link>
        {googleMapsUrl && !directionsUrl ? (
          <a
            className={styles.externalMapLink}
            href={googleMapsUrl}
            target="_blank"
            rel="noreferrer"
          >
            {approximate ? "Otvoriť približnú polohu v Google Maps" : "Otvoriť v Google Maps"}
          </a>
        ) : null}
        {directionsUrl ? (
          <a
            className={styles.navigationLink}
            href={directionsUrl}
            target="_blank"
            rel="noreferrer"
          >
            Navigovať
          </a>
        ) : null}
      </div>
    </article>
  );
}

function MapResults({
  response,
  loading,
  error,
  selectedItemId,
  onSelectItem,
  onRetry,
  onClearFilters,
  directoryHref,
  viewportZoom,
  onSelectArea,
  onResetArea,
  sheetState,
  onToggleSheet,
  onSheetStateChange,
  onCloseSelection,
  onNavigateToProfile,
  cardRefs,
}: {
  response: MapResponse | null;
  loading: boolean;
  error: MapApiError | null;
  selectedItemId: string | null;
  onSelectItem: (item: MapItem) => void;
  onRetry: () => void;
  onClearFilters: () => void;
  directoryHref?: string;
  viewportZoom: number;
  onSelectArea: (cluster: MapCluster) => void;
  onResetArea: () => void;
  sheetState: MapSheetState;
  onToggleSheet: () => void;
  onSheetStateChange: (state: MapSheetState) => void;
  onCloseSelection: () => void;
  onNavigateToProfile: (itemId: string) => void;
  cardRefs: MutableRefObject<Map<string, HTMLElement>>;
}) {
  // Markers and cluster payloads only change with the API response, not
  // with every sheet drag, selection, filter-dialog toggle or map gesture.
  const items = useMemo(() => responseItems(response), [response]);
  const clusters = useMemo(() => responseClusters(response), [response]);
  const hasSelectedItem = Boolean(
    selectedItemId && items.some((item) => item.id === selectedItemId),
  );
  const hasGroupedClusters = response?.mode === "clusters" && clusters.length > 0;
  const countLabel = response
    ? response.mode === "items"
      ? mapResultLabel(response.meta.count)
      : `${mapAreaLabel(response.meta.count)} · ${mapResultLabel(response.meta.matched)}`
    : "Výsledky";
  const resultsGuidance = hasSelectedItem
    ? "Vybraný výsledok nájdeš nižšie."
    : hasGroupedClusters
      ? viewportZoom >= 20
        ? "Na tomto priblížení zostávajú husté zhluky. Spresni filtre alebo vyhľadávanie."
        : "Vyber oblasť v zozname alebo na mape, aby sa zobrazili jednotlivé miesta."
      : items.length > 0
        ? "Vyber výsledok na mape alebo v zozname."
        : "Výsledky sa zobrazia podľa aktuálnej oblasti a filtrov.";

  const panelRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startTime: number;
    startState: MapSheetState;
    maxTravel: number;
  } | null>(null);
  const pointerCleanupRef = useRef<(() => void) | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  const [dragging, setDragging] = useState(false);

  const clearPointerListeners = () => {
    pointerCleanupRef.current?.();
    pointerCleanupRef.current = null;
  };

  const resetSheetDrag = () => {
    clearPointerListeners();
    dragRef.current = null;
    setDragOffset(0);
    setDragging(false);
  };

  const moveSheetDrag = (event: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const delta = event.clientY - drag.startY;
    event.preventDefault();
    const nextOffset =
      drag.startState === "peek"
        ? Math.max(-drag.maxTravel, Math.min(0, delta))
        : drag.startState === "expanded"
          ? Math.min(drag.maxTravel, Math.max(0, delta))
          : Math.max(-drag.maxTravel, Math.min(drag.maxTravel, delta));
    setDragOffset(nextOffset);
  };

  const endSheetDrag = (event: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const delta = event.clientY - drag.startY;
    const elapsed = Math.max(1, event.timeStamp - drag.startTime);
    const velocity = delta / elapsed;
    onSheetStateChange(sheetStateAfterDrag(drag.startState, delta, velocity, drag.maxTravel));
    resetSheetDrag();
  };

  const beginSheetDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (typeof window === "undefined" || !window.matchMedia("(max-width: 760px)").matches) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.pointerType === "touch" && !event.isPrimary) return;
    // The header is the drag handle. Result cards and links must remain clickable,
    // while touch/mouse gestures on the list retain native scroll behavior.
    if (isInteractiveSheetTarget(event.target)) return;

    clearPointerListeners();
    const panelHeight = panelRef.current?.getBoundingClientRect().height ?? 0;
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startTime: event.timeStamp,
      startState: sheetState,
      maxTravel: Math.max(0, panelHeight - 132),
    };

    setDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Window listeners below keep the gesture robust if capture is unavailable.
    }
    const onMove = (nativeEvent: PointerEvent) => moveSheetDrag(nativeEvent);
    const onUp = (nativeEvent: PointerEvent) => endSheetDrag(nativeEvent);
    const onCancel = (nativeEvent: PointerEvent) => {
      if (dragRef.current?.pointerId === nativeEvent.pointerId) resetSheetDrag();
    };
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    pointerCleanupRef.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  };

  useEffect(
    () => () => {
      pointerCleanupRef.current?.();
      pointerCleanupRef.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!selectedItemId || sheetState === "peek") return;
    const container = scrollRef.current;
    const card = cardRefs.current.get(selectedItemId);
    if (!container || !card) return;
    // Avoid scrollIntoView: it may scroll the whole document and hide the map.
    container.scrollTop +=
      card.getBoundingClientRect().top - container.getBoundingClientRect().top - 8;
  }, [selectedItemId, sheetState, items.length, cardRefs]);

  const sheetStyle = { "--map-sheet-drag-y": `${dragOffset}px` } as CSSProperties;

  return (
    <aside
      ref={panelRef}
      className={styles.resultsPanel}
      data-sheet-state={sheetState}
      data-sheet-dragging={dragging ? "true" : "false"}
      aria-label="Výsledky mapy"
      data-testid="map-results-panel"
      style={sheetStyle}
    >
      <header
        className={styles.resultsHead}
        data-testid="map-sheet-header"
        onPointerDown={beginSheetDrag}
      >
        <span className={styles.sheetHandle} data-testid="map-sheet-handle" aria-hidden="true" />
        <div className={styles.resultsHeadTop}>
          <h2>{countLabel}</h2>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {loading ? (
              <PublicLoadingState
                as="span"
                appearance="context"
                className={styles.loadingDot}
                role="status"
                aria-label="Načítavam výsledky"
              />
            ) : null}
            {hasSelectedItem ? (
              <button
                type="button"
                className={styles.sheetClose}
                onClick={onCloseSelection}
                aria-label="Zavrieť detail vybraného miesta"
                data-testid="map-close-selection"
              >
                ×
              </button>
            ) : null}
            <button
              type="button"
              className={styles.sheetToggle}
              onClick={onToggleSheet}
              aria-expanded={sheetState === "expanded"}
              aria-controls="map-result-scroll"
            >
              {sheetState === "expanded"
                ? "Zmenšiť"
                : sheetState === "preview"
                  ? "Viac výsledkov"
                  : "Výsledky"}
            </button>
          </div>
        </div>
        <nav
          className={styles.sheetSnapControls}
          aria-label="Zobrazenie výsledkov na mobile"
          data-testid="map-sheet-snap-controls"
        >
          {(
            [
              ["peek", "Mapa"],
              ["preview", "Náhľad"],
              ["expanded", "Zoznam"],
            ] as const
          ).map(([state, label]) => (
            <button
              key={state}
              type="button"
              onClick={() => onSheetStateChange(state)}
              aria-pressed={sheetState === state}
              data-sheet-snap={state}
            >
              {label}
            </button>
          ))}
        </nav>
        <p aria-live="polite" data-testid="map-results-guidance">
          {resultsGuidance}
        </p>
      </header>

      <div
        ref={scrollRef}
        className={styles.resultsScroll}
        id="map-result-scroll"
        data-testid="map-results-scroll"
      >
        {error ? (
          <PublicNotice
            as="div"
            appearance="context"
            tone="error"
            className={styles.stateCard}
            role="alert"
            data-testid="map-api-error"
          >
            <strong>{error.message}</strong>
            <span>
              {error.kind === "validation"
                ? "Skús zrušiť filtre a načítať mapu znova."
                : "Mapa zostáva na stránke; požiadavku môžeš zopakovať."}
            </span>
            <button type="button" className={styles.statusAction} onClick={onRetry}>
              Skúsiť znova
            </button>
          </PublicNotice>
        ) : null}

        {!error && !response && loading ? (
          <PublicLoadingState appearance="context" className={styles.stateCard} role="status">
            <strong>Načítavam mapu Psipedie…</strong>
            <span>Pripravujeme záznamy pre aktuálnu oblasť.</span>
          </PublicLoadingState>
        ) : null}

        {!error && response && directoryHref && (
          <p>
            Mapa zobrazuje iba služby s potvrdenou polohou.{" "}
            <a href={directoryHref}>Hľadať aj v adresári služieb</a>
          </p>
        )}
        {!error && response?.mode === "items" && response.meta.count === 0 ? (
          <PublicEmptyState
            variant="context"
            className={styles.stateCard}
            data-testid="map-empty-state"
          >
            <strong>V tejto oblasti sme nenašli záznamy pre zvolené filtre.</strong>
            <span>Skús zrušiť filtre alebo oddialiť mapu.</span>
            <button type="button" className={styles.statusAction} onClick={onClearFilters}>
              Zrušiť filtre
            </button>
          </PublicEmptyState>
        ) : null}

        {!error && response?.mode === "clusters" && clusters.length === 0 && items.length === 0 ? (
          <PublicEmptyState
            variant="context"
            className={styles.stateCard}
            data-testid="map-empty-state"
          >
            <strong>V tejto oblasti sme nenašli záznamy pre zvolené filtre.</strong>
            <span>Skús zrušiť filtre alebo zmeniť oblasť mapy.</span>
            <button type="button" className={styles.statusAction} onClick={onClearFilters}>
              Zrušiť filtre
            </button>
          </PublicEmptyState>
        ) : null}

        {!error && response?.mode === "clusters" && hasGroupedClusters && !hasSelectedItem ? (
          <PublicNotice
            as="div"
            appearance="context"
            className={styles.stateCard}
            role={null}
            data-testid="map-cluster-summary"
          >
            <strong>Mapa je zatiaľ v súhrnnom pohľade.</strong>
            <span>
              {mapAreaLabel(response.meta.count)} · {mapResultLabel(response.meta.matched)}.
              Vyber oblasť nižšie; Google mapu nemusíš povoliť.
            </span>
          </PublicNotice>
        ) : null}

        {!error &&
        response?.mode === "clusters" &&
        clusters.some((cluster) => cluster.count > 1) ? (
          <div
            className={styles.resultList}
            role="group"
            aria-label="Výber oblasti bez mapy"
            data-testid="map-text-areas"
          >
            {clusters
              .filter((cluster) => cluster.count > 1)
              .map((cluster, index) => (
                <button
                  className={styles.areaSelect}
                  type="button"
                  key={cluster.id}
                  disabled={loading}
                  onClick={() => onSelectArea(cluster)}
                >
                  <strong>
                    {cluster.label ||
                      `Oblasť ${index + 1} (${cluster.latitude.toFixed(2)}°, ${cluster.longitude.toFixed(2)}°)`}
                  </strong>
                  <span>{mapResultLabel(cluster.count)} · Zobraziť zoznam</span>
                </button>
              ))}
          </div>
        ) : null}
        {viewportZoom > MAP_DEFAULT_ZOOM ? (
          <button type="button" className={styles.statusAction} onClick={onResetArea}>
            Všetky oblasti Slovenska
          </button>
        ) : null}

        {!error && items.length > 0 ? (
          <div className={styles.resultList}>
            {items.map((item) => (
              <MapResultCard
                item={item}
                selected={selectedItemId === item.id}
                key={item.id}
                onSelect={() => onSelectItem(item)}
                onNavigateToProfile={onNavigateToProfile}
                cardRef={(element) => {
                  if (element) cardRefs.current.set(item.id, element);
                  else cardRefs.current.delete(item.id);
                }}
              />
            ))}
          </div>
        ) : null}
      </div>

      <div>
        {response?.meta.truncated ? (
          <div className={styles.truncatedNotice} data-testid="map-truncated-state">
            Zobrazuje sa iba časť výsledkov. Priblíž mapu alebo spresni filtre.
          </div>
        ) : null}
        {response?.meta.attribution?.length ? (
          <div className={styles.attribution} aria-label="Zdroj lokalizačných údajov">
            {response.meta.attribution.map((item, index) =>
              item.url ? (
                <a href={item.url} target="_blank" rel="noreferrer" key={`${item.label}-${index}`}>
                  {item.label}
                </a>
              ) : (
                <span key={`${item.label}-${index}`}>{item.label}</span>
              ),
            )}
          </div>
        ) : null}
      </div>
    </aside>
  );
}

export function MapExperience({
  googleApiKey,
  googleMapId,
  testRendererEnvironment = false,
  rendererEnabled = false,
}: Props) {
  const searchParams = useSearchParams();
  const rendererQueryMode = testRendererEnvironment ? searchParams.get("__mapRenderer") : null;
  const missingConfigQuery = testRendererEnvironment ? searchParams.get("__mapConfig") : null;
  const testRenderer = testRendererEnvironment && rendererQueryMode !== "real";
  const testMissingConfig = testRendererEnvironment && missingConfigQuery === "missing";
  const effectiveGoogleApiKey = testMissingConfig ? "" : googleApiKey;
  const effectiveGoogleMapId = testMissingConfig ? "" : googleMapId;
  const effectiveRendererEnabled = !testMissingConfig && rendererEnabled;

  const [filters, setFilters] = useState<MapUiFilters>(() =>
    mapFiltersFromSearchParams(new URLSearchParams(searchParams.toString())),
  );
  const [viewport, setViewport] = useState<MapViewport>({
    bbox: MAP_DEFAULT_BBOX,
    center: MAP_DEFAULT_CENTER,
    zoom: MAP_DEFAULT_ZOOM,
  });
  const [response, setResponse] = useState<MapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<MapApiError | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [rendererStatus, setRendererStatus] = useState<MapRendererStatus>(
    testRenderer
      ? "ready"
      : !effectiveGoogleApiKey || !effectiveGoogleMapId
        ? "missing-config"
        : "loading",
  );
  const [rendererCommand, setRendererCommand] = useState<MapRendererCommand | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [sheetState, setSheetState] = useState<MapSheetState>("peek");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [desktopFiltersOpen, setDesktopFiltersOpen] = useState(false);
  const [googleMapsConsent, setGoogleMapsConsentState] = useState(false);
  const [mapActivated, setMapActivated] = useState(false);
  const [mapType, setMapType] = useState<PublicMapType>("roadmap");
  const requestGateRef = useRef(new MapRequestGate());
  const cardRefs = useRef(new Map<string, HTMLElement>());
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const filterDialogRef = useRef<HTMLDivElement>(null);

  const apiUrl = useMemo(() => buildMapApiUrl(viewport, filters), [filters, viewport]);
  // Markers and cluster payloads only change with the API response, not
  // with every sheet drag, selection, filter-dialog toggle or map gesture.
  const items = useMemo(() => responseItems(response), [response]);
  const clusters = useMemo(() => responseClusters(response), [response]);
  const filterCount = activeFilterCount(filters);

  const handleViewportChange = useCallback((next: MapViewport) => {
    setViewport((current) => {
      traceMapDebug("experience:viewport-set", {
        current,
        next,
        changed: JSON.stringify(current) !== JSON.stringify(next),
      });
      return next;
    });
  }, []);

  const resetAreaForFilters = useCallback((nextFilters: MapUiFilters) => {
    const next = { center: MAP_DEFAULT_CENTER, bbox: MAP_DEFAULT_BBOX, zoom: MAP_DEFAULT_ZOOM };
    const nextUrl = buildMapApiUrl(next, nextFilters);
    // Scope changes must not temporarily keep cards from a previous viewport.
    if (apiUrl !== nextUrl) {
      requestGateRef.current.cancel();
      setResponse(null);
      setLoading(true);
      setError(null);
    }
    if (buildMapApiUrl(viewport, nextFilters) !== nextUrl) {
      setViewport(next);
      setRendererCommand((current) => ({
        key: (current?.key ?? 0) + 1,
        type: "fit",
        bounds: MAP_DEFAULT_BBOX,
        padding: 24,
        maxZoom: MAP_DEFAULT_ZOOM,
      }));
    }
    setSelectedItemId(null);
    setSheetState("expanded");
  }, [apiUrl, viewport]);

  const updateFilters = useCallback((next: MapUiFilters) => {
    const locationChanged = next.region !== filters.region ||
      next.district !== filters.district || next.city !== filters.city;
    if (locationChanged) {
      // An explicitly chosen geographic scope replaces an older zoomed area;
      // category/type changes intentionally retain the current map viewport.
      resetAreaForFilters(next);
    }
    setFilters(next);
    setSelectedItemId(null);
  }, [filters.region, filters.district, filters.city, resetAreaForFilters]);

  const clearFilters = useCallback(() => {
    const next = { center: MAP_DEFAULT_CENTER, bbox: MAP_DEFAULT_BBOX, zoom: MAP_DEFAULT_ZOOM };
    if (apiUrl !== buildMapApiUrl(next, EMPTY_MAP_FILTERS)) {
      requestGateRef.current.cancel();
      setResponse(null);
      setLoading(true);
      setError(null);
    }
    setFilters(EMPTY_MAP_FILTERS);
    setViewport(next);
    setSelectedItemId(null);
    setSheetState("expanded");
    setRendererCommand((current) => ({
      key: (current?.key ?? 0) + 1,
      type: "fit",
      bounds: MAP_DEFAULT_BBOX,
      padding: 24,
      maxZoom: MAP_DEFAULT_ZOOM,
    }));
  }, [apiUrl]);

  useEffect(() => {
    const read = () => {
      const granted = hasGoogleMapsConsent(window.localStorage.getItem(GOOGLE_MAPS_CONSENT_KEY));
      setGoogleMapsConsentState(granted);
      if (!granted) setMapActivated(false);
    };
    read();
    window.addEventListener(GOOGLE_MAPS_CONSENT_EVENT, read);
    return () => window.removeEventListener(GOOGLE_MAPS_CONSENT_EVENT, read);
  }, []);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(MAP_RETURN_KEY);
      if (!raw) return;
      window.sessionStorage.removeItem(MAP_RETURN_KEY);
      const filterKey = serializeMapUiFilters(
        mapFiltersFromSearchParams(new URLSearchParams(window.location.search)),
      ).toString();
      const saved = validMapReturnState(raw, filterKey);
      if (!saved) return;
      // Deferring state updates to the next frame avoids cascading renders
      // during hydration while preserving one-time, validated restoration.
      const frame = window.requestAnimationFrame(() => {
        setViewport(saved.viewport);
        // Updating viewport state alone does not move an existing Google map.
        setRendererCommand((current) => ({
          key: (current?.key ?? 0) + 1,
          type: "item",
          id: saved.selectedItemId ?? "map-return-camera",
          latitude: saved.viewport.center.lat,
          longitude: saved.viewport.center.lng,
          zoom: saved.viewport.zoom,
        }));
        setSelectedItemId(saved.selectedItemId);
        setSheetState(saved.selectedItemId ? "preview" : "peek");
      });
      return () => window.cancelAnimationFrame(frame);
    } catch {
      /* Private browsing may disable sessionStorage. */
    }
  }, []);

  useEffect(() => {
    const params = serializeMapUiFilters(filters);
    if (rendererQueryMode) params.set("__mapRenderer", rendererQueryMode);
    if (missingConfigQuery) params.set("__mapConfig", missingConfigQuery);
    const query = params.toString();
    const nextUrl = query ? `/mapa?${query}` : "/mapa";
    window.history.replaceState(window.history.state, "", nextUrl);
  }, [filters, missingConfigQuery, rendererQueryMode]);

  useEffect(() => {
    const gate = requestGateRef.current;
    traceMapDebug("experience:fetch-effect", {
      apiUrl,
      retryNonce,
    });
    gate.cancel();
    const scheduled = scheduleMapRequest(async () => {
      const request = gate.begin();
      traceMapDebug("experience:fetch-start", {
        apiUrl,
        retryNonce,
      });
      setLoading(true);
      setError(null);
      try {
        const result = await fetch(apiUrl, {
          signal: request.signal,
          headers: { Accept: "application/json" },
        });
        traceMapDebug("experience:fetch-response", {
          apiUrl,
          status: result.status,
          current: request.isCurrent(),
        });
        const payload: unknown = await result.json().catch(() => null);
        if (!request.isCurrent()) return;

        if (!result.ok) {
          if (result.status === 400)
            throw {
              kind: "validation",
              message: "Filtre sa nepodarilo spracovať.",
            } satisfies MapApiError;
          if (result.status === 429)
            throw {
              kind: "rate-limit",
              message: "Mapa dostala priveľa požiadaviek. Skús to o chvíľu znova.",
            } satisfies MapApiError;
          if (result.status === 503)
            throw {
              kind: "unavailable",
              message: "Mapové dáta sú dočasne nedostupné.",
            } satisfies MapApiError;
          throw {
            kind: "server",
            message: "Mapové výsledky sa nepodarilo načítať.",
          } satisfies MapApiError;
        }
        if (!isMapResponse(payload)) {
          throw {
            kind: "server",
            message: "Mapové výsledky majú neočakávaný formát.",
          } satisfies MapApiError;
        }

        setResponse(payload);
        setSelectedItemId((current) => selectedMapItemAfterResponse(current, payload));
      } catch (caught) {
        if (!request.isCurrent()) return;
        const next =
          caught && typeof caught === "object" && "kind" in caught
            ? (caught as MapApiError)
            : ({
                kind: "network",
                message: "Spojenie s mapou sa prerušilo.",
              } satisfies MapApiError);
        setError(next);
      } finally {
        if (request.isCurrent()) setLoading(false);
      }
    }, MAP_FETCH_DEBOUNCE_MS);

    return () => {
      scheduled.cancel();
      gate.cancel();
    };
  }, [apiUrl, retryNonce]);

  useEffect(() => {
    if (!mobileFiltersOpen) return;
    const trigger = filterTriggerRef.current;
    const dialog = filterDialogRef.current;
    if (!dialog) return;

    const first = dialog.querySelector<HTMLElement>("button, input, select");
    first?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileFiltersOpen(false);
        window.setTimeout(() => trigger?.focus(), 0);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialog!.querySelectorAll<HTMLElement>(
          "button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]",
        ),
      ).filter((element) => element.offsetParent !== null);
      if (!focusable.length) return;
      const firstElement = focusable[0];
      const lastElement = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    }

    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = oldOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileFiltersOpen]);

  const selectItem = useCallback(
    (item: MapItem, focusMap = true, nextSheet: MapSheetState = "expanded") => {
      setSelectedItemId(item.id);
      setSheetState(nextSheet);
      if (focusMap) {
        setRendererCommand((current) => ({
          key: (current?.key ?? 0) + 1,
          type: "item",
          id: item.id,
          latitude: item.latitude,
          longitude: item.longitude,
          zoom: Math.max(viewport.zoom, 13),
        }));
      }
    },
    [viewport.zoom],
  );

  const selectItemById = useCallback(
    (id: string) => {
      const item = items.find((candidate) => candidate.id === id);
      if (!item) return;
      const singletonClusterItem =
        response?.mode === "clusters" &&
        response.clusters.some(
          (cluster) => cluster.count === 1 && cluster.singletonItem?.id === id,
        );
      selectItem(item, !singletonClusterItem, "preview");
    },
    [items, response, selectItem],
  );

  const selectCluster = useCallback(
    (cluster: MapCluster) => {
      setSelectedItemId(null);
      // At the maximum zoom clusters can still overlap. Offer actionable guidance
      // rather than repeatedly issuing the same no-op camera command.
      if (viewport.zoom >= 20) {
        setSheetState("expanded");
        return;
      }
      setSheetState("peek");
      const target = mapClusterTarget(cluster, viewport.zoom);
      setRendererCommand((current) => ({
        key: (current?.key ?? 0) + 1,
        type: "cluster",
        id: cluster.id,
        latitude: target.latitude,
        longitude: target.longitude,
        zoom: target.zoom,
      }));
    },
    [viewport.zoom],
  );

  const selectTextArea = useCallback(
    (cluster: MapCluster) => {
      const next = mapClusterTextViewport(cluster, response?.meta.zoom ?? viewport.zoom);
      setViewport(next);
      setSelectedItemId(null);
      setSheetState("expanded");
      setRendererCommand((current) => ({
        key: (current?.key ?? 0) + 1,
        type: "cluster",
        id: cluster.id,
        latitude: next.center.lat,
        longitude: next.center.lng,
        zoom: next.zoom,
      }));
    },
    [response, viewport.zoom],
  );

  const resetTextArea = useCallback(() => {
    resetAreaForFilters(filters);
  }, [filters, resetAreaForFilters]);

  const saveMapReturnContext = useCallback(
    (itemId: string) => {
      try {
        window.sessionStorage.setItem(
          MAP_RETURN_KEY,
          JSON.stringify({
            filtersKey: serializeMapUiFilters(filters).toString(),
            viewport,
            selectedItemId: itemId,
            savedAt: Date.now(),
          }),
        );
      } catch {
        /* The link remains usable without storage. */
      }
    },
    [filters, viewport],
  );

  useEffect(() => {
    if (mobileFiltersOpen || !selectedItemId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedItemId(null);
        setSheetState("peek");
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileFiltersOpen, selectedItemId]);

  useEffect(() => {
    if (loading || (!error && (!response || response.meta.count !== 0))) return;
    // Show actionable empty/error feedback in preview without blocking map gestures.
    const frame = window.requestAnimationFrame(() => {
      setSheetState((state) => (state === "peek" ? "preview" : state));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loading, error, response]);

  const rendererStatusLabel =
    !effectiveRendererEnabled && !testRenderer
      ? "Google Maps nie je nakonfigurovaný"
      : effectiveRendererEnabled && !googleMapsConsent && !testRenderer
        ? "Google Maps čaká na tvoje povolenie"
        : rendererStatus === "ready"
          ? "Mapa pripravená"
          : rendererStatus === "loading"
            ? "Načítavam mapu"
            : rendererStatus === "missing-config"
              ? "Google Maps nie je nakonfigurovaný"
              : "Mapový podklad nie je dostupný";
  const showProviderDisclosure = googleMapsConsent && rendererStatus !== "ready";

  return (
    <>
      <section
        className={`shell public-shell ${styles.experience}`}
        aria-label="Interaktívna mapa Psipedie"
      >
        <PublicFilterPanel title="Filtrovať mapu" className={styles.toolbar}>
          <div className={styles.primaryRow}>
            <form
              className={styles.mapSearchForm}
              role="search"
              aria-label="Hľadať na mape"
              onSubmit={(event) => {
                event.preventDefault();
                event.currentTarget.querySelector("input")?.blur();
                // Typing can refine the visible area; submitting an explicit
                // search checks all areas while preserving the chosen filters.
                if (filters.search.trim()) resetAreaForFilters(filters);
              }}
            >
              <label className={styles.searchField}>
                <SearchIcon size={19} />
                <PublicTextInput
                  appearance="context"
                  name="q"
                  value={filters.search}
                  onChange={(event) => updateFilters({ ...filters, search: event.target.value })}
                  placeholder="Hľadať názov, službu alebo lokalitu"
                  aria-label="Vyhľadávanie v mape"
                  enterKeyHint="search"
                />
              </label>
              <button className={styles.mapSearchSubmit} type="submit">
                Hľadať
              </button>
            </form>

            <div className={styles.categoryChips} aria-label="Typ obsahu">
              {[
                ["", "Všetko"],
                ["services", "Služby"],
                ["organizations", "Organizácie"],
                ["events", "Podujatia"],
              ].map(([value, label]) => (
                <button
                  type="button"
                  className={styles.chip}
                  aria-pressed={filters.category === value}
                  key={value || "all"}
                  onClick={() =>
                    updateFilters(mapFiltersForCategory(filters, value as MapUiFilters["category"]))
                  }
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              ref={filterTriggerRef}
              className={styles.filterButton}
              type="button"
              onClick={() => setMobileFiltersOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={mobileFiltersOpen}
            >
              <span>Filtre</span>
              {filterCount ? <span className={styles.filterCount}>{filterCount}</span> : null}
            </button>
          </div>

          <div className={styles.desktopFilterDisclosure}>
            <button
              type="button"
              className={styles.desktopFilterToggle}
              onClick={() => setDesktopFiltersOpen((open) => !open)}
              aria-expanded={desktopFiltersOpen}
              aria-controls="map-desktop-filter-fields"
            >
              Ďalšie filtre{filterCount ? ` (${filterCount})` : ""}
              <span aria-hidden="true">{desktopFiltersOpen ? "−" : "+"}</span>
            </button>
            {desktopFiltersOpen ? (
              <div
                id="map-desktop-filter-fields"
                className={styles.secondaryFilters}
                data-testid="map-desktop-filters"
              >
                <FilterFields filters={filters} onChange={updateFilters} />
                <button type="button" className={styles.clearFilters} onClick={clearFilters}>
                  Zrušiť filtre
                </button>
              </div>
            ) : null}
          </div>
        </PublicFilterPanel>

        <div
          className={styles.workspace}
          data-map-activated={testRenderer || (effectiveRendererEnabled && googleMapsConsent && mapActivated) ? "true" : "false"}
        >
          <MapResults
            response={response}
            loading={loading}
            error={error}
            selectedItemId={selectedItemId}
            onSelectItem={selectItem}
            onRetry={() => setRetryNonce((value) => value + 1)}
            onClearFilters={clearFilters}
            directoryHref={mapDirectoryHref(filters)}
            viewportZoom={viewport.zoom}
            onSelectArea={selectTextArea}
            onResetArea={resetTextArea}
            sheetState={sheetState}
            onToggleSheet={() =>
              setSheetState((value) => (value === "expanded" ? "preview" : "expanded"))
            }
            onSheetStateChange={setSheetState}
            onCloseSelection={() => {
              setSelectedItemId(null);
              setSheetState("peek");
            }}
            onNavigateToProfile={saveMapReturnContext}
            cardRefs={cardRefs}
          />

          <div className={styles.mapPanel}>
            {testRenderer || (effectiveRendererEnabled && googleMapsConsent && mapActivated) ? (
            <GoogleMapRenderer
              apiKey={effectiveGoogleApiKey}
              mapId={effectiveGoogleMapId}
              testMode={testRenderer}
              rendererEnabled={effectiveRendererEnabled}
              consentGranted={googleMapsConsent}
              items={items}
              clusters={clusters}
              selectedItemId={selectedItemId}
              viewport={viewport}
              mapType={mapType}
              command={rendererCommand}
              onViewportChange={handleViewportChange}
              onSelectItem={selectItemById}
              onClusterClick={selectCluster}
              onStatusChange={setRendererStatus}
            />
            ) : (
              <MapRendererPlaceholder />
            )}
            {testRenderer || (effectiveRendererEnabled && googleMapsConsent && mapActivated) ? (
              <div
                className={styles.mapTypeControl}
                role="group"
                aria-label="Typ mapového podkladu"
              >
                <button
                  type="button"
                  aria-pressed={mapType === "roadmap"}
                  onClick={() => {
                    traceMapDebug("experience:map-type-click", {
                      nextMapType: "roadmap",
                      currentMapType: mapType,
                    });
                    setMapType("roadmap");
                  }}
                >
                  Mapa
                </button>
                <button
                  type="button"
                  aria-pressed={mapType === "hybrid"}
                  onClick={() => {
                    traceMapDebug("experience:map-type-click", {
                      nextMapType: "hybrid",
                      currentMapType: mapType,
                    });
                    setMapType("hybrid");
                  }}
                >
                  Satelit
                </button>
              </div>
            ) : null}
            {effectiveRendererEnabled && !mapActivated && !testRenderer ? (
              <MapConsentState
                testId="map-consent-gate"
                alternative="Textové výsledky a výber oblastí fungujú aj bez nej."
                alreadyGranted={googleMapsConsent}
                onGrant={() => {
                  if (!googleMapsConsent) setGoogleMapsConsent(true);
                  setGoogleMapsConsentState(true);
                  setMapActivated(true);
                }}
              />
            ) : null}
            {(googleMapsConsent && mapActivated) || testRenderer || !effectiveRendererEnabled ? (
              <PublicNotice
                as="div"
                appearance="context"
                className={styles.mapStatusPill}
                role="status"
                data-testid="map-renderer-status"
              >
                <span>{rendererStatusLabel}</span>
              </PublicNotice>
            ) : null}
          </div>
        </div>

        {mobileFiltersOpen ? (
          <>
            <button
              type="button"
              className={styles.mobileBackdrop}
              data-testid="map-filter-backdrop"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => {
                setMobileFiltersOpen(false);
                window.setTimeout(() => filterTriggerRef.current?.focus(), 0);
              }}
              aria-label="Zavrieť filtre"
            />
            <div
              ref={filterDialogRef}
              className={styles.mobileFilterDialog}
              role="dialog"
              aria-modal="true"
              aria-labelledby="map-filter-dialog-title"
              data-testid="map-filter-dialog"
            >
              <header className={styles.mobileFilterHead}>
                <h2 id="map-filter-dialog-title">Filtre mapy</h2>
                <button
                  type="button"
                  aria-label="Zavrieť filtre"
                  onClick={() => {
                    setMobileFiltersOpen(false);
                    window.setTimeout(() => filterTriggerRef.current?.focus(), 0);
                  }}
                >
                  ×
                </button>
              </header>
              <div className={styles.mobileFilterBody}>
                <FilterFields filters={filters} onChange={updateFilters} />
              </div>
              <footer className={styles.mobileFilterActions}>
                <button type="button" onClick={clearFilters}>
                  Zrušiť filtre
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileFiltersOpen(false);
                    window.setTimeout(() => filterTriggerRef.current?.focus(), 0);
                  }}
                >
                  Použiť filtre
                </button>
              </footer>
            </div>
          </>
        ) : null}

        {rendererStatus === "load-error" || rendererStatus === "missing-config" ? (
          <p className="sr-only" aria-live="polite">
            {rendererStatusLabel}. Textový zoznam výsledkov zostáva dostupný.
          </p>
        ) : null}

        {clusters.length > 0 ? (
          <span className="sr-only" aria-live="polite">
            Mapa zobrazuje {mapAreaLabel(clusters.length)} so zoskupenými výsledkami.
          </span>
        ) : null}
      </section>

      {showProviderDisclosure ? (
        <aside
          className={`shell public-shell ${styles.providerDisclosure}`}
          aria-label="Informácie o mapovom podklade"
          data-testid="map-provider-disclosure"
        >
          Mapový podklad poskytuje Google Maps. Jeho používanie podlieha{" "}
          <a href="https://maps.google.com/help/terms_maps/" target="_blank" rel="noreferrer">
            podmienkam Google Maps
          </a>{" "}
          a{" "}
          <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
            zásadám ochrany súkromia Google
          </a>
          .
        </aside>
      ) : null}
    </>
  );
}
