export function zonedMidnightUtc(now: Date, timeZone = "Europe/Bratislava") {
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) =>
    Number(ymd.find((part) => part.type === type)?.value ?? 0);
  const year = get("year");
  const month = get("month");
  const day = get("day");
  const guess = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  const local = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(guess);
  const localGet = (type: string) =>
    Number(local.find((part) => part.type === type)?.value ?? 0);
  const representedAsUtc = Date.UTC(
    localGet("year"),
    localGet("month") - 1,
    localGet("day"),
    localGet("hour"),
    localGet("minute"),
    localGet("second"),
  );
  const offsetMs = representedAsUtc - guess.getTime();
  return new Date(guess.getTime() - offsetMs);
}
