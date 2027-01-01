"use client";

import { breedGroupHref } from "@/lib/breed-canonical";
import { PublicPageAffiliateBanner } from "@/components/public-page-affiliate-banner";
import { PublicFilterLayout, PublicFilterPanel } from "@/components/public-filters";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  PublicEmptyState,
  PublicFilterTag,
} from "@/components/public-visual-system/public-result-states";
import {
  PublicSelect,
  PublicTextInput,
} from "@/components/public-visual-system/public-form-controls";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Article, FciGroup } from "@/lib/content";
import { BreedArticleCollection } from "@/components/breed-article-collection";
import type { BreedAtlasCard } from "@/lib/breed-store";
import {
  indexBreedSearch,
  filterIndexedBreeds,
  groupVisibleBreeds,
} from "@/lib/breed-browser-search";
import {
  breedAtlasHref,
  listFciSectionOptions,
  parseBreedAtlasFilters,
  validFciSectionForGroup,
  type BreedAtlasFilters,
} from "@/lib/breed-atlas";
import { BreedCard } from "./breed-card";
import { SearchIcon } from "./icons";

function breedCountLabel(count: number) {
  if (count === 1) return "1 plemeno";
  if (count > 1 && count < 5) return `${count} plemená`;
  return `${count} plemien`;
}

const shortGroupLabels: Record<number, string> = {
  1: "Ovčiarske",
  2: "Pinče, bradáče a molosy",
  3: "Teriéry",
  4: "Jazvečíky",
  5: "Špice",
  6: "Duriče",
  7: "Stavače",
  8: "Retrievery",
  9: "Spoločenské",
  10: "Chrty",
};

const INITIAL_PER_GROUP = 3;

export function BreedBrowser({
  breeds,
  groups,
  initialFilters,
  groupArticles = {},
  actions,
  hidePrimarySearch = false,
}: {
  breeds: BreedAtlasCard[];
  groups: FciGroup[];
  initialFilters: BreedAtlasFilters;
  groupArticles?: Record<number, Article[]>;
  actions?: ReactNode;
  hidePrimarySearch?: boolean;
}) {
  const searchSignature = useSearchParams().toString();
  const lastObservedSearch = useRef(searchSignature);
  const lastWrittenSearch = useRef<string | null>(null);
  const [query, setQuery] = useState(initialFilters.query);
  const [expandedGroups, setExpandedGroups] = useState<Set<number>>(() =>
    initialFilters.fciGroup ? new Set([Number(initialFilters.fciGroup)]) : new Set(),
  );
  // The only visible query input now lives in the shared photographic hero.
  // Keep the existing instant atlas filtering and its URL synchronization.
  useEffect(() => {
    if (!hidePrimarySearch) return;
    const input = document.getElementById("breed-hero-search");
    if (!(input instanceof HTMLInputElement)) return;
    const sync = () => {
      setQuery(input.value);
      setExpandedGroups(new Set());
    };
    input.addEventListener("input", sync);
    return () => input.removeEventListener("input", sync);
  }, [hidePrimarySearch]);
  const [selectedGroup, setSelectedGroup] = useState(initialFilters.fciGroup || "all");
  const [selectedSection, setSelectedSection] = useState(() =>
    validFciSectionForGroup(breeds, initialFilters.fciGroup, initialFilters.fciSection),
  );
  const indexedBreeds = useMemo(() => indexBreedSearch(breeds), [breeds]);
  const origins = useMemo(
    () =>
      [...new Set(indexedBreeds.flatMap((entry) => entry.origins))].sort((a, b) =>
        a.localeCompare(b, "sk"),
      ),
    [indexedBreeds],
  );
  const [selectedOrigin, setSelectedOrigin] = useState(initialFilters.origin || "all");
  const legacyOrigin = selectedOrigin !== "all" && !origins.includes(selectedOrigin);
  const sectionOptions = useMemo(
    () => listFciSectionOptions(breeds, selectedGroup === "all" ? "" : selectedGroup),
    [breeds, selectedGroup],
  );

  // Instant filtering writes the browser URL without a server navigation.
  // A later Link navigation (including the header's Plemená link or reset)
  // can reuse this component's original server key, so its original props
  // are not enough. Observe the actual URL and restore the whole filter
  // state on external navigation; ignore our own instant-filter writes.
  useEffect(() => {
    if (lastObservedSearch.current === searchSignature) return;
    lastObservedSearch.current = searchSignature;
    if (lastWrittenSearch.current === searchSignature) {
      // Acknowledge this write once, so navigating back to the same filtered
      // URL later is treated as external navigation, not a stale own write.
      lastWrittenSearch.current = null;
      return;
    }
    const params = new URLSearchParams(searchSignature);
    const incoming = parseBreedAtlasFilters({
      q: params.get("q") ?? undefined,
      fciGroup: params.get("fciGroup") ?? undefined,
      fciSection: params.get("fciSection") ?? undefined,
      origin: params.get("origin") ?? undefined,
    });
    // The URL context can briefly lag during rapid instant-filter updates.
    // Apply only the current external location, after this navigation commit.
    queueMicrotask(() => {
      if (window.location.pathname !== "/plemena" ||
          new URLSearchParams(window.location.search).toString() !== searchSignature ||
          lastWrittenSearch.current === searchSignature) return;
      lastWrittenSearch.current = null;
      setQuery(incoming.query);
      setSelectedOrigin(incoming.origin || "all");
      setSelectedGroup(incoming.fciGroup || "all");
      setSelectedSection(validFciSectionForGroup(breeds, incoming.fciGroup, incoming.fciSection));
      setExpandedGroups(incoming.fciGroup ? new Set([Number(incoming.fciGroup)]) : new Set());
      if (hidePrimarySearch) {
        const input = document.getElementById("breed-hero-search");
        if (input instanceof HTMLInputElement) input.value = incoming.query;
      }
    });
  }, [searchSignature, breeds, hidePrimarySearch]);

  useEffect(() => {
    const href = breedAtlasHref({
      query,
      fciGroup: selectedGroup === "all" ? "" : selectedGroup,
      fciSection: selectedSection,
      origin: selectedOrigin === "all" ? "" : selectedOrigin,
    });
    const { pathname, search, hash } = window.location;
    if (href !== pathname + search) {
      lastWrittenSearch.current = new URLSearchParams(href.split("?")[1] ?? "").toString();
      window.history.replaceState(null, "", href + hash);
    }
    // Keep hero form facets in step with client-side FCI and origin changes.
    const form = document.querySelector<HTMLFormElement>('form[data-public-search-form="breeds"]');
    if (form) {
      for (const [name, value] of [
        ["fciGroup", selectedGroup === "all" ? "" : selectedGroup],
        ["fciSection", selectedSection],
        ["origin", selectedOrigin === "all" ? "" : selectedOrigin],
      ]) {
        let field = form.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`);
        if (!value) {
          field?.remove();
          continue;
        }
        if (!field) {
          field = document.createElement("input");
          field.type = "hidden";
          field.name = name;
          form.appendChild(field);
        }
        field.value = value;
      }
    }
  }, [query, selectedGroup, selectedSection, selectedOrigin]);

  const visible = useMemo(
    () =>
      filterIndexedBreeds(indexedBreeds, {
        query,
        group: selectedGroup,
        section: selectedSection,
        origin: selectedOrigin,
      }),
    [indexedBreeds, query, selectedGroup, selectedSection, selectedOrigin],
  );

  const currentFilters: BreedAtlasFilters = {
    query,
    fciGroup: selectedGroup === "all" ? "" : selectedGroup,
    fciSection: selectedSection,
    origin: selectedOrigin === "all" ? "" : selectedOrigin,
  };
  const activeSelections: Array<{ key: keyof BreedAtlasFilters; label: string; value: string }> = [
    { key: "query" as const, label: "Hľadanie", value: currentFilters.query },
    {
      key: "origin" as const,
      label: "Pôvod",
      value: legacyOrigin ? "Z uloženého odkazu" : currentFilters.origin,
    },
    { key: "fciGroup" as const, label: "FCI skupina", value: currentFilters.fciGroup },
    { key: "fciSection" as const, label: "FCI sekcia", value: currentFilters.fciSection },
  ].filter((entry) => Boolean(entry.value));
  const clearOneHref = (key: keyof BreedAtlasFilters) =>
    breedAtlasHref({
      ...currentFilters,
      [key]: "",
      ...(key === "fciGroup" ? { fciSection: "" } : {}),
    });

  // Each FCI group shows three real cards. Native links allow the complete
  // group-filtered server route to be discovered even without client JavaScript.
  const groupedBreeds = useMemo(() => groupVisibleBreeds(visible, groups), [groups, visible]);
  const isGroupExpanded = (number: number) =>
    selectedGroup === String(number) || expandedGroups.has(number);
  const toggleGroup = (number: number) => {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(number)) next.delete(number);
      else next.add(number);
      return next;
    });
  };

  return (
    <PublicFilterLayout>
      <PublicFilterPanel title="Filtrovať plemená" resetHref="/plemena">
        <div className="browser-toolbar breed-search-wrap">
          {!hidePrimarySearch && (
            <label className="inline-search breed-search-primary">
              <SearchIcon size={22} />
              <span className="sr-only">Hľadať plemeno podľa názvu, pôvodu alebo FCI skupiny</span>
              <PublicTextInput
                appearance="context"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setExpandedGroups(new Set());
                }}
                placeholder="Hľadať plemeno, krajinu alebo FCI skupinu"
              />
            </label>
          )}
          <label className="breed-origin-filter">
            <span className="sr-only">Krajina pôvodu</span>
            <PublicSelect
              appearance="context"
              value={selectedOrigin}
              onChange={(event) => {
                setSelectedOrigin(event.target.value);
                setExpandedGroups(new Set());
              }}
            >
              <option value="all">Všetky krajiny pôvodu</option>
              {legacyOrigin && <option value={selectedOrigin}>Pôvod z uloženého odkazu</option>}
              {origins.map((origin) => (
                <option value={origin} key={origin}>
                  {origin}
                </option>
              ))}
            </PublicSelect>
          </label>
        </div>
        {activeSelections.length > 0 && (
          <div aria-label="Aktívne filtre plemien" data-public-active-filters>
            <span data-public-active-filter-label>Aktívne filtre</span>
            {activeSelections.map(({ key, label, value }) => (
              <PublicFilterTag
                key={key}
                href={clearOneHref(key)}
                removeLabel={`Odstrániť filter ${label}: ${value}`}
              >
                <span>
                  {label}: {value}
                </span>
                <span aria-hidden="true">×</span>
              </PublicFilterTag>
            ))}
            <Link href="/plemena" data-public-filter-reset>
              Vymazať všetko
            </Link>
          </div>
        )}
        <div className="fci-filter-panel" aria-label="FCI skupiny">
          <div className="fci-filter-row" role="group" aria-label="Filtrovať podľa skupiny FCI">
            <button
              type="button"
              className={selectedGroup === "all" ? "is-active" : ""}
              aria-pressed={selectedGroup === "all"}
              onClick={() => {
                setSelectedGroup("all");
                setSelectedSection("");
                setExpandedGroups(new Set());
              }}
            >
              Všetky
            </button>
            {groups.map((group) => (
              <button
                type="button"
                key={group.number}
                className={selectedGroup === String(group.number) ? "is-active" : ""}
                aria-pressed={selectedGroup === String(group.number)}
                onClick={() => {
                  setSelectedGroup(String(group.number));
                  setSelectedSection("");
                  setExpandedGroups(new Set());
                }}
                aria-label={`FCI skupina ${group.number}: ${group.label}`}
                title={group.label}
              >
                <strong>{group.number}</strong> {shortGroupLabels[group.number]}
              </button>
            ))}
          </div>
          <label className="fci-section-filter">
            <span>FCI sekcia</span>
            <PublicSelect
              appearance="context"
              value={selectedSection}
              disabled={selectedGroup === "all" || sectionOptions.length === 0}
              onChange={(event) => {
                setSelectedSection(event.target.value);
                setExpandedGroups(new Set());
              }}
            >
              <option value="">
                {selectedGroup === "all"
                  ? "Najprv vyberte FCI skupinu"
                  : sectionOptions.length
                    ? "Všetky sekcie"
                    : "Skupina nemá členené sekcie"}
              </option>
              {sectionOptions.map((section) => (
                <option value={section.number} key={section.number}>
                  Sekcia {section.number}
                  {section.name ? ` · ${section.name}` : ""}
                </option>
              ))}
            </PublicSelect>
          </label>
        </div>
      </PublicFilterPanel>
      <div data-public-filter-results>
        {actions}
        <p className="result-count" aria-live="polite">
          {breedCountLabel(visible.length)}
        </p>
        {visible.length ? (
          <div className="fci-group-list">
            {groupedBreeds.map(({ group, breeds: groupBreeds }, index) => (
              <Fragment key={group.number}>
                <section className="fci-group-section" id={`fci-${group.number}`}>
                  <header className="fci-group-heading">
                    <div>
                      <span className="eyebrow">FCI skupina {group.number}</span>
                      <h2>{group.label}</h2>
                      <p>{group.description}</p>
                    </div>
                    <span className="fci-group-count">{breedCountLabel(groupBreeds.length)}</span>
                  </header>
                  <div className="breed-grid">
                    {groupBreeds
                      .slice(0, isGroupExpanded(group.number) ? undefined : INITIAL_PER_GROUP)
                      .map((breed) => (
                        <BreedCard breed={breed} key={breed.slug} />
                      ))}
                  </div>
                  <div className="breed-group-cta">
                    <Link href={breedGroupHref(group.number)}>Všetky plemená skupiny {group.number} <span aria-hidden="true">→</span></Link>
                  {groupBreeds.length > INITIAL_PER_GROUP && (
                      isGroupExpanded(group.number) && selectedGroup !== String(group.number) ? (
                        <button type="button" onClick={() => toggleGroup(group.number)}>
                          Zobraziť menej
                        </button>
                      ) : !isGroupExpanded(group.number) ? (
                        <Link
                          href={breedAtlasHref({
                            ...currentFilters,
                            fciGroup: String(group.number),
                            fciSection: "",
                          })}
                          onClick={(event) => {
                            if (
                              event.defaultPrevented ||
                              event.button !== 0 ||
                              event.ctrlKey ||
                              event.metaKey ||
                              event.shiftKey ||
                              event.altKey
                            )
                              return;
                            event.preventDefault();
                            toggleGroup(group.number);
                          }}
                        >
                          Rozbaliť v atlase <span aria-hidden="true">↓</span>
                        </Link>
                      ) : null
                  )}
                  </div>
                  <BreedArticleCollection
                    compact
                    id={`clanky-fci-${group.number}`}
                    title={`Články o plemenách – FCI skupina ${group.number}`}
                    articles={groupArticles[group.number] ?? []}
                    href={`/clanky/plemena?fciGroup=${group.number}`}
                    actionLabel={`Všetky články o plemenách – skupina ${group.number}`}
                    headingLevel={3}
                  />
                </section>
                {groupBreeds.length >= 2 && (groupedBreeds[index + 1]?.breeds.length ?? 0) >= 2 ? (
                  <PublicPageAffiliateBanner rotationSlot={group.number + 2} />
                ) : null}
              </Fragment>
            ))}
          </div>
        ) : (
          <PublicEmptyState
            variant="listing"
            icon="🐕"
            title="Také plemeno tu zatiaľ nemáme"
            description="Skús inú časť názvu alebo zruš filter."
          />
        )}
      </div>
    </PublicFilterLayout>
  );
}
