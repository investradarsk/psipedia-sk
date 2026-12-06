import { breedComparisonValue, compactBreedDimension } from "@/lib/breed-comparison-values";

type BreedMeasurementKind = "height" | "weight" | "lifespan";

/** Reuse the comparison's human-readable measurement/explanation contract on breed profiles. */
export function BreedMeasurementFact({
  kind,
  value,
}: {
  kind: BreedMeasurementKind;
  value: string;
}) {
  const compact = kind === "lifespan" ? "" : compactBreedDimension(value, kind);
  const display = compact
    ? { summary: compact, explanation: compact === value.trim() ? "" : value }
    : breedComparisonValue(value, kind);
  return (
    <span data-breed-measurement-fact={kind}>
      <span>{display.summary}</span>
      {display.explanation ? (
        <details>
          <summary>Zobraziť celú poznámku</summary>
          <span
            style={{
              display: "block",
              marginTop: 6,
              fontWeight: 400,
              overflowWrap: "anywhere",
              whiteSpace: "normal",
            }}
          >
            {display.explanation}
          </span>
        </details>
      ) : null}
    </span>
  );
}
