/**
 * Offline validation helpers for the dog voice / body-language model.
 *
 * Only media whose licence allows commercial reuse with at most attribution
 * may enter a validation or calibration sample: CC0, public domain and
 * CC BY (any version). CC BY-SA, CC BY-NC, CC BY-ND and Sampling+ are
 * deliberately excluded here even though some of them are usable in other
 * contexts, because derived calibration artefacts must stay unencumbered.
 */

const ALLOWED_LICENCE_PATTERNS = [
  /^cc0(\s+\d\.\d)?$/i,
  /^public domain$/i,
  /^cc by(\s+\d\.\d)?$/i,
  /creativecommons\.org\/publicdomain\/zero\//i,
  /creativecommons\.org\/licenses\/by\/\d\.\d\/?$/i,
];

/** True only for CC0 / public domain / CC BY licences (name or URL form). */
export function isCalibrationLicence(licence: string) {
  const value = licence.trim();
  return ALLOWED_LICENCE_PATTERNS.some((pattern) => pattern.test(value));
}

/**
 * Deterministic evenly spaced sample: sort by id, then take every
 * len/n-th item. Re-running on the same pool always yields the same
 * sample, so validation results stay comparable between runs.
 */
export function deterministicSample<T extends { id: string }>(items: readonly T[], count: number) {
  const sorted = [...items].sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  if (sorted.length <= count) return sorted;
  const step = sorted.length / count;
  return Array.from({ length: count }, (_, i) => sorted[Math.floor(i * step)]);
}

export type ValidationRecord = { expected: string; predicted: string };

function wilson(successes: number, total: number) {
  if (!total) return null;
  const z = 1.96;
  const p = successes / total;
  const denominator = 1 + (z * z) / total;
  const centre = (p + (z * z) / (2 * total)) / denominator;
  const margin = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total)) / denominator;
  return {
    low: Math.round(Math.max(0, centre - margin) * 1000) / 1000,
    high: Math.round(Math.min(1, centre + margin) * 1000) / 1000,
  };
}

/**
 * Per-class precision/recall with abstention support. A prediction equal
 * to `abstainLabel` counts as "no answer": it lowers coverage and recall
 * but is not counted as a false positive for any class, matching how the
 * product behaves when it refuses to guess.
 */
export function validationMetrics(records: readonly ValidationRecord[], abstainLabel = "neurčený") {
  const classes = [...new Set(records.map((record) => record.expected))].sort();
  const answered = records.filter((record) => record.predicted !== abstainLabel);
  const correct = records.filter((record) => record.predicted === record.expected).length;
  const perClass = Object.fromEntries(
    classes.map((name) => {
      const support = records.filter((record) => record.expected === name).length;
      const tp = records.filter(
        (record) => record.expected === name && record.predicted === name,
      ).length;
      const fp = records.filter(
        (record) => record.expected !== name && record.predicted === name,
      ).length;
      const fn = support - tp;
      const abstained = records.filter(
        (record) => record.expected === name && record.predicted === abstainLabel,
      ).length;
      return [
        name,
        {
          support,
          tp,
          fp,
          fn,
          abstained,
          precision: tp + fp ? Math.round((tp / (tp + fp)) * 1000) / 1000 : null,
          recall: support ? Math.round((tp / support) * 1000) / 1000 : null,
          recallInterval: wilson(tp, support),
        },
      ];
    }),
  );
  const confusion: Record<string, Record<string, number>> = {};
  for (const record of records) {
    confusion[record.expected] ??= {};
    confusion[record.expected][record.predicted] =
      (confusion[record.expected][record.predicted] ?? 0) + 1;
  }
  return {
    total: records.length,
    answered: answered.length,
    coverage: records.length ? Math.round((answered.length / records.length) * 1000) / 1000 : null,
    accuracy: records.length ? Math.round((correct / records.length) * 1000) / 1000 : null,
    accuracyInterval: wilson(correct, records.length),
    accuracyOnAnswered: answered.length
      ? Math.round(
          (answered.filter((record) => record.predicted === record.expected).length /
            answered.length) *
            1000,
        ) / 1000
      : null,
    perClass,
    confusion,
  };
}
