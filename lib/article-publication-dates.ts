export function isIsoDay(value?: string): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function articleMetadataModifiedDate(published?: string, modified?: string): string | undefined {
  if (!isIsoDay(published) || !isIsoDay(modified) || modified < published) return undefined;
  return modified;
}
