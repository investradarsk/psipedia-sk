// Only use an explicit online deadline. A date for on-site registration,
// an early-bird price or an ambiguous list of deadlines must not close the form.
const months =
  "januára februára marca apríla mája júna júla augusta septembra októbra novembra decembra".split(
    " ",
  );
const localTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Bratislava",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function onlineRegistrationClosed(text: string, now = new Date()) {
  const pattern =
    /\bonline\s+(?:prihlášky|registrácia)\s+(?:(?:sú|je)\s+(?:podľa propozícií\s+)?(?:otvorené|otvorená|možná)\s+)?do\s+(\d{1,2})\.\s*([\p{L}]+|\d{1,2}\.)\s*(\d{4})\s*(?:do|o|,)?\s*(\d{1,2}):(\d{2})(?!\d)/giu;
  const matches = [...text.matchAll(pattern)];
  if (matches.length !== 1) return false;
  const [, day, rawMonth, year, hour, minute] = matches[0];
  const month = rawMonth.endsWith(".")
    ? parseInt(rawMonth, 10)
    : months.indexOf(rawMonth.toLowerCase()) + 1;
  if (
    !month ||
    month > 12 ||
    +day < 1 ||
    +day > new Date(Date.UTC(+year, month, 0)).getUTCDate() ||
    +hour > 23 ||
    +minute > 59
  )
    return false;
  const deadline = [year, month, day, hour, minute]
    .map((value) => String(value).padStart(2, "0"))
    .join("");
  return localTime.format(now).replace(/\D/g, "") > deadline;
}
