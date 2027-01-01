import { eventFoldSource, eventFoldTarget, eventOtherFolds } from './event-search-unicode';
import { bratislavaDateKey, eventMonthFilterFromParam, eventRegionFilterFromParam, eventSearchQueryFromParam, eventTimeFilterFromParam, eventTimeFilterParam, eventTypes, eventTypePortalHref, type EventType } from './events';
import { calendarMonthBounds } from './event-calendar-view';
export const EVENT_PAGE_SIZE = 12;
export function normalizeEventSearch(value: string) { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('sk').trim(); }
export function parseEventListing(raw: Record<string, string | string[] | undefined>, type: EventType | 'Všetky' = 'Všetky') {
    const scalar = (key: string) => (Array.isArray(raw[key]) ? raw[key][0] : raw[key]) ?? '';
    const date = (key: string) => { const v = scalar(key); return /^20\d{2}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v + 'T12:00:00Z')) && new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) === v ? v : ''; };
    const from = date('od'), to = date('do');
    const page = /^\d{1,7}$/.test(scalar('strana')) ? Math.max(1, Number(scalar('strana'))) : 1;
    return { query: eventSearchQueryFromParam(raw.q), region: eventRegionFilterFromParam(raw.region), month: eventMonthFilterFromParam(raw.mesiac), time: eventTimeFilterFromParam(raw.termin), type, from, to, ...(date('den') ? { day: date('den') } : {}), city: scalar('mesto').trim().slice(0, 120), page, sort: ['najblizsie', 'najnovsie'].includes(scalar('zoradenie')) ? scalar('zoradenie') : '', error: from && to && from > to ? 'Dátum od musí byť pred dátumom do alebo rovnaký.' : '' };
}
export type EventListingFilters = ReturnType<typeof parseEventListing>;
export function eventListingParams(f: EventListingFilters) {
    const p = new URLSearchParams();
    for (const [key, value] of Object.entries({ q: f.query, region: f.region, mesiac: f.month, termin: eventTimeFilterParam(f.time), od: f.from, do: f.to, den: f.day, mesto: f.city, zoradenie: f.sort }))
        if (value)
            p.set(key, value);
    return p;
}
/** Clamp a listing page without dropping the active filters and calendar selection. */
export function eventListingPageHref(
    pathname: string,
    raw: Record<string, string | string[] | undefined>,
    page: number,
) {
    const params = eventListingParams(parseEventListing(raw));
    const calendarMonth = eventMonthFilterFromParam(raw.kalendar);
    const requestedDay = Array.isArray(raw.den) ? raw.den[0] : raw.den;
    if (calendarMonth) params.set('kalendar', calendarMonth);
    if (requestedDay && /^20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/.test(requestedDay)) {
        const parsed = new Date(requestedDay + 'T12:00:00Z');
        if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === requestedDay)
            params.set('den', requestedDay);
    }
    if (page > 1) params.set('strana', String(page));
    return pathname + (params.size ? '?' + params.toString() : '');
}

// SQLite lower() is ASCII-only. Preserve the previous NFD/case folding in D1.
const foldSource = eventFoldSource.replaceAll("'", "''");
const foldTarget = eventFoldTarget.replaceAll("'", "''");
// Build a small GLOB character class from the exact generated fold tables.
// No ASCII GLOB metacharacters occur in these non-ASCII source characters.
// Compress contiguous runs to avoid growing the D1 SQL statement limit.
function unicodeFoldGlob() {
    const points = [...new Set([...eventFoldSource, ...eventOtherFolds.map(([key]) => key)]
        .map(char => char.codePointAt(0)!))].sort((a, b) => a - b);
    const runs: string[] = [];
    for (let i = 0; i < points.length;) {
        const first = points[i];
        let j = i + 1;
        while (j < points.length && points[j] === points[j - 1] + 1) j++;
        runs.push(j - i >= 3
            ? String.fromCodePoint(first) + '-' + String.fromCodePoint(points[j - 1])
            : String.fromCodePoint(...points.slice(i, j)));
        i = j;
    }
    // Combining marks and Hangul decomposition are handled arithmetically
    // by the fallback rather than table lookup.
    return (runs.join('') + '\u0300-\u036f\uac00-\ud7a3').replaceAll("'", "''");
}
const eventUnicodeFoldGlob = unicodeFoldGlob();
export function eventSearchSql(expression: string) {
    const char = 'substr(input, position, 1)';
    const code = `unicode(${char})`;
    const exceptional = eventOtherFolds.map(([key, value]) => `WHEN ${char} = '${key.replaceAll("'", "''")}' THEN '${value.replaceAll("'", "''")}'`).join(' ');
    const source = 'áäčďéíĺľňóôŕšťúýž';
    const replaceSlovak = (chars: string) => {
        let sql = 'input';
        for (const char of chars)
            sql = `replace(${sql}, '${char}', '${normalizeEventSearch(char)}')`;
        return sql;
    };
    const lowerAccents = replaceSlovak(source);
    const upperAccents = replaceSlovak(source.toUpperCase());
    // The full Unicode fallback is only necessary when a post-Slovak-fold
    // character can actually change under NFD+lowercase. Ordinary punctuation
    // (en/em dashes, typographic quotes, bullets), symbols and emoji otherwise
    // caused every long event excerpt to enter a per-character recursive query.
    const requiresUnicodeFold = eventUnicodeFoldGlob;
    const common = ' -~\n\r\t\u00a0\u200d\u2010-\u206f\u2600-\u27bf\u{1f300}-\u{1faff}\ufe0f·×°';
    // Uncommon characters still get full Unicode normalization. Skip runs
    // of ordinary characters in that fallback, rather than recursing for
    // every character of a long excerpt containing one foreign glyph.
    const chunk = 'substr(input, position, 64)';
    const plainChunk = `${chunk} NOT GLOB '*[^${common}]*'`;
    const full = `fold(input, input_length, position, result, source, target) AS (
 SELECT input, length(input), 1, '', '${foldSource}', '${foldTarget}' FROM slovak UNION ALL
 SELECT input, input_length, position + CASE WHEN ${plainChunk} THEN 64 ELSE 1 END, result || CASE
 WHEN ${plainChunk} THEN lower(${chunk})
 WHEN ${code} BETWEEN 768 AND 879 THEN ''
 WHEN ${code} BETWEEN 44032 AND 55203 THEN char(4352 + (${code} - 44032) / 588, 4449 + ((${code} - 44032) % 588) / 28) || CASE WHEN (${code} - 44032) % 28 = 0 THEN '' ELSE char(4519 + (${code} - 44032) % 28) END
 ${exceptional}
 WHEN instr(source, ${char}) > 0 THEN substr(target, instr(source, ${char}), 1)
 ELSE lower(${char}) END, source, target FROM fold WHERE position <= input_length
 )`;
    // D1 limits expression depth to 100. Materialize the short pipeline so
    // the query's concatenated fields and nested replace calls aren't inlined
    // into the recursive expression or the outer listing/calendar predicate.
    return `(WITH RECURSIVE original(input) AS MATERIALIZED (SELECT ${expression}),
      lower_accents(input) AS MATERIALIZED (SELECT ${lowerAccents} FROM original),
      slovak(input) AS MATERIALIZED (SELECT ${upperAccents} FROM lower_accents),
      ${full}
      SELECT CASE
        WHEN input NOT GLOB '*[^${common}]*' OR input NOT GLOB '*[${requiresUnicodeFold}]*' THEN lower(input)
        ELSE (SELECT result FROM fold WHERE position > input_length LIMIT 1)
      END FROM slovak)`;
}
function eventSearchFields(columns: string[]) {
    return `trim(${columns.map(column => `CASE WHEN COALESCE(${column}, '') <> '' THEN ${column} || ' ' ELSE '' END`).join(' || ')})`;
}
/** The default unfiltered overview cycles event categories in blocks of five. */
export function eventTypeBatchGroupingEnabled(f: EventListingFilters): boolean {
    return f.type === 'Všetky' && f.time === 'upcoming' && !f.sort &&
        !f.query && !f.region && !f.month && !f.from && !f.to && !f.day && !f.city;
}
export function eventListingSql(f: EventListingFilters, today = bratislavaDateKey()) {
    const clauses = ["status = 'published'"], values: string[] = [];
    const add = (sql: string, ...args: string[]) => { clauses.push(sql); values.push(...args); };
    const end = "COALESCE(NULLIF(end_date, ''), start_date)";
    if (f.error)
        add('0 = 1');
    if (f.type !== 'Všetky')
        add('event_type = ?', f.type);
    if (f.region)
        add('region = ?', f.region);
    if (f.from)
        add(`${end} >= ?`, f.from);
    if (f.to)
        add('start_date <= ?', f.to);
    if (f.day)
        add(`start_date <= ? AND ${end} >= ?`, f.day, f.day);
    if (f.month) {
        const bounds = calendarMonthBounds(f.month);
        add(`start_date <= ? AND ${end} >= ?`, bounds.end, bounds.start);
    }
    if (f.time === 'upcoming')
        add(`${end} >= ?`, today);
    if (f.time === 'current')
        add(`start_date <= ? AND ${end} >= ?`, today, today);
    if (f.time === 'past')
        add(`${end} < ?`, today);
    if (f.city)
        add(`instr(${eventSearchSql(eventSearchFields(['city', 'venue', 'address']))}, ?) > 0`, normalizeEventSearch(f.city));
    if (f.query)
        add(`instr(${eventSearchSql(eventSearchFields(['title', 'excerpt', 'event_type', 'venue', 'address', 'city', 'region', 'organizer']))}, ?) > 0`, normalizeEventSearch(f.query));
    const asc = 'start_date ASC, start_time ASC, id ASC';
    const order = f.sort === 'najblizsie' ? asc : f.sort === 'najnovsie' ? 'start_date DESC, start_time DESC, id DESC' : `CASE WHEN ${end} < '${today}' THEN CASE WHEN cancelled = 1 THEN 4 ELSE 3 END WHEN cancelled = 1 THEN 2 WHEN start_date <= '${today}' THEN 0 ELSE 1 END, CASE WHEN ${end} < '${today}' THEN ${end} END DESC, CASE WHEN ${end} < '${today}' THEN start_time END DESC, CASE WHEN ${end} < '${today}' THEN id END DESC, ${asc}`;
    // Only the unfiltered upcoming overview groups five records per type.
    // Explicit date sort and every filtered/category listing retain their usual order.
    const groupByType = eventTypeBatchGroupingEnabled(f);
    return { where: clauses.join(' AND '), values, order, groupByType };
}
export function eventTypeSelectionRedirect(raw: Record<string, string | string[] | undefined>) {
    const type = Array.isArray(raw.typ) ? raw.typ[0] : raw.typ;
    if (!type)
        return null;
    const p = new URLSearchParams();
    for (const [key, value] of Object.entries(raw)) {
        const scalar = Array.isArray(value) ? value[0] : value;
        if (scalar && key !== 'typ' && key !== 'strana')
            p.set(key, scalar);
    }
    const path = (eventTypes as readonly string[]).includes(type) ? eventTypePortalHref(type as EventType) : '/podujatia';
    return path + (p.size ? '?' + p.toString() : '');
}
