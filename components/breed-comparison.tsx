"use client";
import { breedProfileHref } from "@/lib/breed-canonical";
import { breedComparisonValue } from "@/lib/breed-comparison-values";
import { BREED_SUMMARY_RATINGS, isPublicBreedRating } from "@/lib/breed-public-ratings";
import { PublicSelect } from "@/components/public-visual-system/public-form-controls";
import { BreedPhoto } from "@/components/breed-photo";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { BreedComparisonItem } from "@/lib/breed-store";
import { ArrowIcon } from "./icons";

function CompareRating({ value, label }: { value: number | undefined; label: string }) {
  if (!isPublicBreedRating(value)) return <div className="comparison-value" aria-label={`${label}: neuvedené`}>Neuvedené</div>;
  return (
    <div className="compare-rating" aria-label={`${label}: ${value} z 5`}>
      <span aria-hidden="true">
        {[1, 2, 3, 4, 5].map((dot) => (
          <i key={dot} className={dot <= value ? "is-on" : ""} />
        ))}
      </span>
      <strong>{value}/5</strong>
    </div>
  );
}

function ComparisonValue({
  value,
  kind,
  slug,
  fciGroup,
}: {
  value: string;
  kind?: "weight" | "lifespan";
  slug: string;
  fciGroup: number;
}) {
  const display = breedComparisonValue(value, kind);
  return (
    <div className="comparison-value">
      <span>{display.summary}</span>
      {display.explanation ? (
        <details key={slug + value}>
          <summary>Zobraziť poznámku</summary>
          <p>{display.explanation}</p>
          <Link href={breedProfileHref(slug, fciGroup)}>Profil a zdroje plemena</Link>
        </details>
      ) : null}
    </div>
  );
}

function BreedHeading({ breed }: { breed: BreedComparisonItem }) {
  return (
    <div className="compare-breed-heading compare-breed-heading--forest">
      <BreedPhoto
        className="compare-breed-image"
        src={breed.image}
        alt={`${breed.name} – fotografia plemena`}
        sizes="(max-width: 760px) 45vw, 320px"
        decoding="async"
      />
      <span>
        FCI {breed.fciGroup} · {breed.fciSection}
      </span>
      <h2>{breed.name}</h2>
      <small>{breed.origin}</small>
      <Link href={breedProfileHref(breed.slug, breed.fciGroup)}>
        Celý profil <ArrowIcon size={17} />
      </Link>
    </div>
  );
}

export function BreedComparison({
  breeds,
  first: requestedFirst,
  second: requestedSecond,
}: {
  breeds: BreedComparisonItem[];
  first?: string;
  second?: string;
}) {
  const [[firstSlug, secondSlug], setSlugs] = useState<[string, string]>(() => {
    const linkedFirst = breeds.find((breed) => breed.slug === requestedFirst);
    const linkedSecond = breeds.find((breed) => breed.slug === requestedSecond);
    const first = linkedFirst ?? breeds.find((breed) => breed !== linkedSecond) ?? breeds[0];
    const second = [linkedSecond, breeds[2], breeds[1], breeds[0]].find(
      (breed) => breed && breed !== first,
    ) ?? first;
    return [first?.slug ?? "", second?.slug ?? ""];
  });

  const first = useMemo(
    () => breeds.find((breed) => breed.slug === firstSlug) ?? breeds[0],
    [breeds, firstSlug],
  );
  const second = useMemo(
    () => breeds.find((breed) => breed.slug === secondSlug) ?? breeds[1] ?? breeds[0],
    [breeds, secondSlug],
  );

  if (!first || !second) return null;

  const facts = [
    {
      label: "FCI skupina",
      first: `${first.fciGroup} – ${first.fciSection}`,
      second: `${second.fciGroup} – ${second.fciSection}`,
    },
    { label: "Veľkosť", first: first.size, second: second.size },
    { label: "Hmotnosť", kind: "weight" as const, first: first.weight, second: second.weight },
    {
      label: "Dĺžka života",
      kind: "lifespan" as const,
      first: first.lifespan,
      second: second.lifespan,
    },
    { label: "Srsť", first: first.coat, second: second.coat },
  ];

  function selectBreeds(nextFirst: string, nextSecond: string) {
    if (
      nextFirst === nextSecond ||
      !breeds.some((breed) => breed.slug === nextFirst) ||
      !breeds.some((breed) => breed.slug === nextSecond)
    ) return;

    setSlugs([nextFirst, nextSecond]);
    const url = new URL(window.location.href);
    url.searchParams.set("prve", nextFirst);
    url.searchParams.set("druhe", nextSecond);
    window.history.replaceState(window.history.state, "", url);
  }

  return (
    <div className="breed-compare">
      <div className="compare-picker" aria-label="Výber plemien na porovnanie">
        <label>
          <span>Prvé plemeno</span>
          <PublicSelect
            appearance="context"
            value={firstSlug}
            aria-describedby="compare-distinct-hint"
            onChange={(event) => selectBreeds(event.target.value, secondSlug)}
          >
            {breeds.filter((breed) => breed.slug !== secondSlug).map((breed) => (
              <option key={breed.slug} value={breed.slug}>
                {breed.name}
              </option>
            ))}
          </PublicSelect>
        </label>
        <button
          type="button"
          className="compare-swap"
          onClick={() => selectBreeds(secondSlug, firstSlug)}
          aria-label="Vymeniť poradie plemien"
          title="Vymeniť poradie"
        >
          <span aria-hidden="true">⇄</span>
        </button>
        <label>
          <span>Druhé plemeno</span>
          <PublicSelect
            appearance="context"
            value={secondSlug}
            aria-describedby="compare-distinct-hint"
            onChange={(event) => selectBreeds(firstSlug, event.target.value)}
          >
            {breeds.filter((breed) => breed.slug !== firstSlug).map((breed) => (
              <option key={breed.slug} value={breed.slug}>
                {breed.name}
              </option>
            ))}
          </PublicSelect>
        </label>
      </div>
      <p className="compare-note" id="compare-distinct-hint">Vyber dve rozdielne plemená. Plemeno zvolené v jednom zozname sa v druhom neponúka.</p>

      <div className="comparison-table" aria-live="polite">
        <div className="comparison-row comparison-row--head">
          <div className="comparison-label">Porovnávame</div>
          <BreedHeading breed={first} />
          <BreedHeading breed={second} />
        </div>

        <div className="comparison-row comparison-sticky-head" aria-hidden="true">
          <span className="comparison-sticky-label">Vlastnosť</span>
          <strong>{first.name}</strong>
          <strong>{second.name}</strong>
        </div>

        {facts.map((fact) => (
          <div className="comparison-row" key={fact.label}>
            <div className="comparison-label">{fact.label}</div>
            <ComparisonValue
              value={fact.first}
              kind={"kind" in fact ? fact.kind : undefined}
              slug={first.slug}
              fciGroup={first.fciGroup}
            />
            <ComparisonValue
              value={fact.second}
              kind={"kind" in fact ? fact.kind : undefined}
              slug={second.slug}
              fciGroup={second.fciGroup}
            />
          </div>
        ))}

        {BREED_SUMMARY_RATINGS.filter(([key]) => isPublicBreedRating(first[key]) || isPublicBreedRating(second[key])).map(([key, label]) => (
          <div className="comparison-row" key={key}>
            <div className="comparison-label">{label}</div>
            <CompareRating value={first[key]} label={`${first.name} – ${label}`} />
            <CompareRating value={second[key]} label={`${second.name} – ${label}`} />
          </div>
        ))}
      </div>

      <div className="comparison-summary">
        {[first, second].map((breed) => (
          <article key={breed.slug}>
            <span className="eyebrow">{breed.name} v skratke</span>
            <p className="comparison-intro">{breed.intro}</p>
            <h3>Komu môže plemeno vyhovovať?</h3>
            <ul className="comparison-good">
              {breed.goodFor.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <h3>Pred rozhodnutím zváž</h3>
            <ul className="comparison-consider">
              {breed.consider.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      <p className="compare-note">
        Hodnotenie opisuje typické vlohy plemena, nie záruku povahy konkrétneho psa. Rozhoduje aj
        línia, zdravie, skoré skúsenosti a každodenné vedenie.
      </p>
    </div>
  );
}
