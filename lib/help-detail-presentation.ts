import type { HelpCase } from "@/lib/help";

const unavailableValue =
  /^(?:neoveren[eé]|nezisten[eé]|neuveden[eé]|nezn[aá]me|n\/a|nie je uveden[eé]|inform[aá]cia nie je k dispoz[ií]cii)$/i;
const negativeValue = /^(?:nie|nie je|nie sú|neposkytuje|neponúka)$/i;

const knownLabels = [
  "Prijímanie alebo záchrana psov",
  "Prijímanie a záchrana psov",
  "Dobrovoľnícka pomoc",
  "Materiálna pomoc",
  "Finančná pomoc",
  "Dočasná opatera",
  "Oblasť pôsobenia",
  "Posledná kontrola",
  "Typ organizácie",
  "Verejná adresa",
  "Prijímanie psov",
  "Dobrovoľníctvo",
  "Webstránka",
  "Instagram",
  "Facebook",
  "Telefón",
  "Telefon",
  "Mobil",
  "E-mail",
  "Email",
  "Adopcie",
  "Pokrytie",
  "Adresa",
  "Zdroj 1",
  "Zdroj 2",
  "Zdroj",
  "Web",
  "Popis",
] as const;

const labelAlternation = [...knownLabels]
  .sort((left, right) => right.length - left.length)
  .map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|");
const labelledValuePattern = new RegExp(`(?:^|\\s)(${labelAlternation}):\\s*`, "giu");

export type HelpPresentationField = { label: string; value: string };
export type HelpContact = { label: string; value: string; href: string | null; external?: boolean };

export function usefulHelpValue(value: string | null | undefined) {
  const clean = value?.trim().replace(/^[-–—]\s*/, "") || null;
  if (!clean || unavailableValue.test(clean)) return null;
  return clean;
}

function normalizedLabel(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Legacy text is still the storage source. Expose every parsed token with
 * its precise occurrence so Admin can edit it in place without inventing a
 * second data store or silently changing another field. */
export type HelpLabelledSourceField = {
  label: string;
  rawValue: string;
  occurrence: number;
};
function helpLabelledMatches(value: string) {
  return [...value.matchAll(labelledValuePattern)];
}
export function getHelpLabelledSourceFields(
  value: string | null | undefined,
): HelpLabelledSourceField[] {
  const text = value ?? "";
  const matches = helpLabelledMatches(text);
  return matches.map((match, occurrence) => {
    const start = (match.index ?? 0) + match[0].length;
    const end = occurrence + 1 < matches.length
      ? (matches[occurrence + 1].index ?? text.length) : text.length;
    return { label: match[1].trim(), rawValue: text.slice(start, end).trim()
      .replace(/[|;·]+$/, "").trim(), occurrence };
  });
}

/** Replace one labelled legacy value only, leaving every other source span
 * byte-for-byte intact. Empty edits keep the label visible until explicitly
 * removed by the separate delete action. */
export function replaceHelpLabelledSourceValue(
  text: string,
  occurrence: number,
  replacement: string,
): string {
  const matches = helpLabelledMatches(text);
  const match = matches[occurrence];
  if (!match || !Number.isSafeInteger(occurrence) || occurrence < 0) return text;
  const start = (match.index ?? 0) + match[0].length;
  const end = occurrence + 1 < matches.length
    ? (matches[occurrence + 1].index ?? text.length) : text.length;
  const existing = text.slice(start, end);
  // Preserve whitespace and separators around an import token; only its value
  // changes. The next token's label and surrounding prose are untouched.
  const prefix = existing.match(/^\s*/u)?.[0] ?? "";
  const suffix = existing.match(/[|;·]+\s*$/u)?.[0] ?? existing.match(/\s*$/u)?.[0] ?? "";
  // An empty value needs a non-letter token as a boundary: otherwise the
  // original legacy regex could consume the next label's leading whitespace.
  // The public parser ignores this separator, so no empty fact is published.
  const nextValue = replacement.trim() ? replacement : /[|;·]/u.test(suffix) ? "" : ";";
  return text.slice(0, start) + prefix + nextValue + suffix + text.slice(end);
}

export function removeHelpLabelledSourceField(text: string, occurrence: number): string {
  const matches = helpLabelledMatches(text);
  const match = matches[occurrence];
  if (!match || !Number.isSafeInteger(occurrence) || occurrence < 0) return text;
  const start = match.index ?? 0;
  const end = occurrence + 1 < matches.length
    ? (matches[occurrence + 1].index ?? text.length) : text.length;
  // Remove only the selected span. Leading/trailing prose whitespace belongs
  // to the original field and must not be normalized by this targeted edit.
  return text.slice(0, start) + text.slice(end);
}

export function parseHelpLabelledText(value: string | null | undefined) {
  const text = value?.trim() ?? "";
  if (!text) return { fields: [] as HelpPresentationField[], remainder: "" };

  const matches = helpLabelledMatches(text);
  if (!matches.length) return { fields: [] as HelpPresentationField[], remainder: text };

  const fields: HelpPresentationField[] = [];
  const prefix = text.slice(0, matches[0].index ?? 0).trim();
  for (const [index, match] of matches.entries()) {
    const start = (match.index ?? 0) + match[0].length;
    const end =
      index + 1 < matches.length ? (matches[index + 1].index ?? text.length) : text.length;
    const rawValue = text
      .slice(start, end)
      .trim()
      .replace(/[|;·]+$/, "")
      .trim();
    const clean = usefulHelpValue(rawValue);
    if (clean) fields.push({ label: match[1].trim(), value: clean });
  }
  return { fields, remainder: prefix };
}

function fieldValue(fields: HelpPresentationField[], ...labels: string[]) {
  const targets = new Set(labels.map(normalizedLabel));
  return fields.find((field) => targets.has(normalizedLabel(field.label)))?.value ?? null;
}

function publicUrl(value: string | null | undefined) {
  const clean = usefulHelpValue(value);
  if (!clean) return null;
  const candidate = /^https?:\/\//i.test(clean)
    ? clean
    : /^[\w.-]+\.[a-z]{2,}(?:\/|$)/i.test(clean)
      ? `https://${clean}`
      : null;
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function contactFromField(label: string, value: string | null): HelpContact | null {
  const clean = usefulHelpValue(value);
  if (!clean) return null;
  const normalized = normalizedLabel(label);
  if (["telefon", "mobil"].includes(normalized)) {
    const hrefNumber = clean.replace(/[^+\d]/g, "");
    return hrefNumber.length >= 9
      ? { label: "Telefón", value: clean, href: `tel:${hrefNumber}` }
      : null;
  }
  if (["e-mail", "email"].includes(normalized)) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)
      ? { label: "E-mail", value: clean, href: `mailto:${clean}` }
      : null;
  }
  if (
    ["web", "webstranka", "facebook", "instagram", "zdroj", "zdroj 1", "zdroj 2"].includes(
      normalized,
    )
  ) {
    const href = publicUrl(clean);
    if (!href) return null;
    const displayLabel = normalized.startsWith("zdroj")
      ? label
      : normalized === "webstranka"
        ? "Web"
        : label;
    return { label: displayLabel, value: clean, href, external: true };
  }
  if (["adresa", "verejna adresa"].includes(normalized))
    return { label: "Adresa", value: clean, href: null };
  return null;
}

/** Only standalone contact tokens are promoted; prose may negate or qualify a contact. */
function standaloneContact(token: string): HelpContact | null {
  if (/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+$/i.test(token)) {
    return contactFromField("E-mail", token);
  }
  if (/^\+?\d[\d ()-]*\d$/.test(token)) {
    const digits = token.replace(/\D/g, "");
    if (digits.length >= 9 && digits.length <= 15) return contactFromField("Telefón", token);
  }
  return null;
}

function unlabelledContacts(value: string | null) {
  const contacts: HelpContact[] = [];
  const notes: string[] = [];
  for (const part of value?.split(/[;\n]+/) ?? []) {
    const token = part.trim();
    if (!token) continue;
    // Comma-separated lists are promoted only if EVERY part is a standalone
    // contact. Never extract a number from a sentence or a negated instruction.
    const candidates = token.split(",").map((entry) => standaloneContact(entry.trim()));
    if (candidates.every((candidate): candidate is HelpContact => candidate !== null)) {
      contacts.push(...candidates);
    } else {
      notes.push(token);
    }
  }
  return { contacts, note: notes.length ? notes.join("\n") : null };
}

export function getHelpPresentation(item: Pick<HelpCase, "description" | "contactNote">) {
  const description = parseHelpLabelledText(item.description);
  const contact = parseHelpLabelledText(item.contactNote);
  const fields = [...description.fields, ...contact.fields];
  const descriptionText =
    usefulHelpValue(fieldValue(fields, "Popis")) ??
    usefulHelpValue(description.remainder) ??
    usefulHelpValue(item.description);
  const contactRemainder = usefulHelpValue(contact.remainder);
  const unlabelled = unlabelledContacts(contactRemainder);

  const contactLabels = [
    "Telefón",
    "Telefon",
    "Mobil",
    "E-mail",
    "Email",
    "Web",
    "Webstránka",
    "Facebook",
    "Instagram",
    "Adresa",
    "Verejná adresa",
  ];
  const contacts = contactLabels.flatMap((label) => {
    const value = fieldValue(fields, label);
    const parsed = contactFromField(label, value);
    return parsed ? [parsed] : [];
  });
  const allContacts = [...contacts, ...unlabelled.contacts];
  const deduplicatedContacts = allContacts.filter(
    (candidate, index) =>
      allContacts.findIndex(
        (other) =>
          other.label === candidate.label &&
          (other.href ?? other.value) === (candidate.href ?? candidate.value),
      ) === index,
  );

  const helpOptions = [
    ["Adopcie", fieldValue(fields, "Adopcie")],
    ["Dočasná opatera", fieldValue(fields, "Dočasná opatera")],
    ["Dobrovoľníctvo", fieldValue(fields, "Dobrovoľníctvo", "Dobrovoľnícka pomoc")],
    ["Materiálna pomoc", fieldValue(fields, "Materiálna pomoc")],
    ["Finančná pomoc", fieldValue(fields, "Finančná pomoc")],
    [
      "Prijímanie / záchrana psov",
      fieldValue(
        fields,
        "Prijímanie alebo záchrana psov",
        "Prijímanie a záchrana psov",
        "Prijímanie psov",
      ),
    ],
  ] as const;

  const sourceValues = [
    fieldValue(fields, "Zdroj"),
    fieldValue(fields, "Zdroj 1"),
    fieldValue(fields, "Zdroj 2"),
  ]
    .map((value) => usefulHelpValue(value))
    .filter((value): value is string => Boolean(value));

  return {
    description: descriptionText,
    contactNote: unlabelled.contacts.length ? unlabelled.note : contactRemainder,
    helpOptions: helpOptions.flatMap(([label, value]) => {
      const clean = usefulHelpValue(value);
      return clean && !negativeValue.test(clean) ? [{ label, value: clean }] : [];
    }),
    contacts: deduplicatedContacts,
    sources: [...new Set(sourceValues)].map((value, index) => {
      const href = publicUrl(value);
      return { label: sourceValues.length > 1 ? `Zdroj ${index + 1}` : "Zdroj", value, href };
    }),
    lastChecked: usefulHelpValue(fieldValue(fields, "Posledná kontrola")),
  };
}
