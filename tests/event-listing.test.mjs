import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { parseEventListing, eventListingSql, eventTypeSelectionRedirect, eventListingParams, eventListingPageHref, eventSearchSql, normalizeEventSearch } from '../lib/event-listing.ts';
const database = new DatabaseSync(':memory:');
database.exec(`CREATE TABLE managed_events(id INTEGER PRIMARY KEY,title TEXT,excerpt TEXT,event_type TEXT,venue TEXT,address TEXT,city TEXT,region TEXT,organizer TEXT,status TEXT,start_date TEXT,end_date TEXT,start_time TEXT,cancelled INTEGER,slug TEXT DEFAULT '',end_time TEXT DEFAULT '',image_url TEXT DEFAULT '',image_display TEXT DEFAULT '',thumbnail_display_json TEXT DEFAULT '')`);
const insert = database.prepare(`INSERT INTO managed_events (id,title,excerpt,event_type,venue,address,city,region,organizer,status,start_date,end_date,start_time,cancelled) VALUES (?,?,'','Výstava','Výstavisko','','Žilina','Žilinský kraj','Klub','published','2026-10-10','2026-10-12','09:00',0)`);
for (let id = 1; id <= 301; id++)
    insert.run(id, `ŽILINSKÁ výstava ${id}`);
function read(raw, type = 'Všetky') { const f = parseEventListing(raw, type); const q = eventListingSql(f, '2026-10-11'); return { f, q, total: database.prepare(`SELECT COUNT(*) AS total FROM managed_events WHERE ${q.where}`).get(...q.values).total, ids: database.prepare(`SELECT id FROM managed_events WHERE ${q.where} ORDER BY ${q.order} LIMIT 12 OFFSET ?`).all(...q.values, (f.page - 1) * 12).map(row => row.id) }; }
test('complete count exceeds 250, stable pages retain all rows and accent-insensitive matching', () => { const first = read({ q: 'zilinska', mesto: 'zilina', termin: 'vsetky' }); assert.equal(first.total, 301); assert.deepEqual(first.ids, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]); const last = read({ q: 'zilinska', strana: '26', termin: 'vsetky' }); assert.equal(last.total, 301); assert.deepEqual(last.ids, [301]); assert.deepEqual(read({ zoradenie: 'najnovsie', termin: 'vsetky' }).ids, [301, 300, 299, 298, 297, 296, 295, 294, 293, 292, 291, 290]); });
test('inclusive overlapping ranges, month intersections, location and type combine', () => { for (const raw of [{ od: '2026-10-11' }, { do: '2026-10-11' }, { od: '2026-10-11', do: '2026-10-11' }])
    assert.equal(read({ ...raw, termin: 'vsetky' }).total, 301); assert.equal(read({ od: '2026-10-13', termin: 'vsetky' }).total, 0); assert.equal(read({ mesiac: '2026-11', od: '2026-10-10', do: '2026-10-12', termin: 'vsetky' }).total, 0); assert.equal(read({ region: 'Nitriansky kraj', termin: 'vsetky' }).total, 0); assert.equal(read({ termin: 'vsetky' }, 'Preteky').total, 0); });
test('invalid dates and pages are safe; conflicting range gives feedback and no results', () => { for (const value of ['bad', '2026-02-31', '2026-13-01', '2026-00-00'])
    assert.equal(parseEventListing({ od: value }).from, ''); assert.equal(parseEventListing({ strana: '-2', region: 'bad', mesiac: 'bad' }).page, 1); const conflict = read({ od: '2026-10-12', do: '2026-10-10', termin: 'vsetky' }); assert.ok(conflict.f.error); assert.equal(conflict.total, 0); assert.equal(read({ q: "' OR 1=1 --", termin: 'vsetky' }).total, 0); });
test('canonical type submission preserves filters and resets pagination', () => { const url = new URL(eventTypeSelectionRedirect({ typ: 'Preteky', q: 'pes', od: '2026-10-11', mesto: 'Žilina', strana: '3' }), 'https://psipedia.sk'); assert.equal(url.pathname, '/podujatia/preteky'); assert.equal(url.searchParams.get('q'), 'pes'); assert.equal(url.searchParams.get('mesto'), 'Žilina'); assert.equal(url.searchParams.has('typ'), false); assert.equal(url.searchParams.has('strana'), false); assert.equal(eventListingParams(parseEventListing({ q: 'pes', strana: '2', od: '2026-10-11' })).has('strana'), false); });
test('clamped pagination keeps date, location, sort, type route and calendar URL state', () => {
  const raw = {
    region: 'Nitriansky kraj',
    mesto: 'Nitra',
    od: '2026-11-01',
    do: '2026-11-30',
    mesiac: '2026-11',
    kalendar: '2026-11',
    den: '2026-11-07',
    termin: 'vsetky',
    zoradenie: 'najnovsie',
    q: 'výstava',
    strana: '999',
  };
  const url = new URL(eventListingPageHref('/podujatia/vystavy', raw, 3), 'https://psipedia.sk');
  assert.equal(url.pathname, '/podujatia/vystavy');
  for (const [key, expected] of Object.entries({ ...raw, strana: '3' }))
    assert.equal(url.searchParams.get(key), expected, key);
  assert.equal(url.searchParams.has('typ'), false);
  assert.equal(
    new URL(eventListingPageHref('/podujatia', { region: 'Nitriansky kraj', strana: '9' }, 1), 'https://psipedia.sk').searchParams.get('strana'),
    null,
  );
});

test('D1 search normalization preserves foreign accents, combining marks, case and empty-field boundaries', () => {
    for (const value of ['ŽILINSKÁ', 'Crème brûlée ÖÜ Ñ Ā Ǎ', 'Z\u030cilina', 'ΕΛΛΆΔΑ Москва', '한글', 'Košice – “výcvik” 🐕', 'ŁÓDŹ – tréning', 'A\u2000B', 'A\u2001B']) {
        const row = database.prepare(`SELECT ${eventSearchSql('?')} AS normalized`).get(value, value, value, value);
        assert.equal(row.normalized, normalizeEventSearch(value));
    }
    assert.equal(read({ q: 'Výstavisko Žilina', termin: 'vsetky' }).total, 301);
});
test('default order respects current/upcoming/cancelled ranks and newest completed dates', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(database.prepare("SELECT sql FROM sqlite_master WHERE name='managed_events'").get().sql);
  const insert = db.prepare("INSERT INTO managed_events(id,status,start_date,end_date,start_time,cancelled) VALUES (?,'published',?,?, '09:00',?)");
  for (const row of [[1,'2026-10-10','2026-10-12',0],[2,'2026-10-13',null,0],[3,'2026-10-10','2026-10-12',1],[4,'2026-10-13',null,1],[5,'2026-10-01','2026-10-02',0],[6,'2026-09-01',null,0],[7,'2026-10-05',null,1]]) insert.run(...row);
  const query = raw => {const sql = eventListingSql(parseEventListing(raw),'2026-10-11');return db.prepare(`SELECT id FROM managed_events WHERE ${sql.where} ORDER BY ${sql.order}`).all(...sql.values).map(row=>row.id);};
  assert.deepEqual(query({termin:'vsetky'}),[1,2,3,4,5,6,7]);
  assert.deepEqual(query({termin:'ukoncene'}),[5,6,7]);
  assert.deepEqual(query({termin:'prebiehajuce'}),[1,3]);
  db.close();
});
test('actual public D1 reads clamp pages and count all 601 events independently for the calendar', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-11T12:00:00Z') });
  const {env} = await import('cloudflare:workers');
  const db = new DatabaseSync(':memory:');
  db.exec(database.prepare("SELECT sql FROM sqlite_master WHERE name='managed_events'").get().sql);
  const insert = db.prepare("INSERT INTO managed_events (id,title,excerpt,event_type,venue,address,city,region,organizer,status,start_date,end_date,start_time,cancelled) VALUES (?,?,'','Výstava','Výstavisko','','Žilina','Žilinský kraj','Klub','published','2026-10-10','2026-10-12','09:00',0)");
  for (let id=1;id<=601;id++) insert.run(id,`ŽILINSKÁ výstava ${id}`);
  const previous = env.DB;
  env.DB = {prepare(sql) {const statement=db.prepare(sql);return {bind(...params){return {first:async()=>statement.get(...params),all:async()=>({results:statement.all(...params)})};}};}};
  try {
    const {getPublishedEventListing,getPublicEventCalendar} = await import('../lib/event-store.ts');
    // Pagination must not depend on whether the wall clock is before or after the fixture end date.
    // Default current/past ordering is covered separately with an explicit date above.
    const filters = parseEventListing({q:'zilinska',termin:'vsetky',zoradenie:'najblizsie',strana:'9999999'});
    for (const now of ['2026-10-11T12:00:00Z', '2026-10-13T12:00:00Z', '2027-01-01T12:00:00Z']) {
    t.mock.timers.setTime(Date.parse(now));
    const listing = await getPublishedEventListing(filters);
    assert.equal(listing.total,601);assert.equal(listing.page,51);assert.equal(listing.pages,51);assert.deepEqual(listing.events.map(event=>event.id),[601]);
    const calendar = await getPublicEventCalendar(filters,'2026-10','2026-10-11');
    assert.deepEqual(calendar.summaries.map(summary=>summary.count),[601,601,601]);assert.equal(calendar.events.length,12);assert.deepEqual(calendar.summaries[0].types,['Výstava']);
    assert.deepEqual(Object.keys(calendar.events[0]).sort(), ['id','slug','title','eventType','startDate','startTime','endDate','venue','city','cancelled','imageUrl'].sort());
    assert.equal(calendar.events[0].title, 'ŽILINSKÁ výstava 1');assert.equal(calendar.events[0].eventType,'Výstava');
    }
  } finally {env.DB=previous;db.close();}
});
test('public event listing reads only card fields and keeps complete event details on their own route', async () => {
  const { readFileSync } = await import('node:fs');
  const store = readFileSync('lib/event-store.ts', 'utf8');
  const start = store.indexOf('export async function getPublishedEventListing(');
  const end = store.indexOf('export async function getPublicEventCalendar(', start);
  assert.ok(start >= 0 && end > start);
  const listing = store.slice(start, end);
  assert.match(listing, /rowToPublicEventCard/);
  assert.match(listing, /thumbnail_display_json/);
  assert.doesNotMatch(listing, /SELECT \*|description|practical_info|seo_json|created_by|updated_by/);
  assert.match(store, /const getPublishedEventUncached = async/);
  assert.match(store, /SELECT \* FROM managed_events WHERE slug = \?/);
});

test('selected-day calendar reads only essential preview fields, not full event bodies', async () => {
  const { readFileSync } = await import('node:fs');
  const store = readFileSync('lib/event-store.ts', 'utf8');
  const dayStart = store.indexOf('export async function getPublicEventDayPreview(');
  const monthStart = store.indexOf('export async function getPublicEventCalendar(', dayStart);
  const end = store.indexOf('export async function getPublishedEvents(', monthStart);
  assert.ok(dayStart >= 0 && monthStart > dayStart && end > monthStart);
  const dayPreview = store.slice(dayStart, monthStart);
  const calendar = store.slice(monthStart, end);
  // Month summaries delegate selected-day reads to one bounded preview query.
  assert.ok(calendar.includes('validDay ? getPublicEventDayPreview(filters, day)'));
  assert.ok(dayPreview.includes('rowToPublicEventDayPreview'));
  assert.ok(dayPreview.includes('all<PublicEventDayRow>()'));
  assert.doesNotMatch(dayPreview, /SELECT \*|description|practical_info|seo_json|image_key|contact_note/);
  assert.ok(dayPreview.includes("COALESCE(NULLIF(end_date,''),start_date) >= ?"));
  assert.ok(dayPreview.includes('ORDER BY ${sql.order} LIMIT 12'));
  assert.match(store, /const getPublishedEventUncached = async/);
  assert.match(store, /SELECT \* FROM managed_events WHERE slug = \?/);
});

test('combined search stays below the D1 SQL statement size limit', () => {
  const filters = parseEventListing({q:'pes',mesto:'zilina',region:'Žilinský kraj',mesiac:'2026-10',od:'2026-10-01',do:'2026-10-31'},'Výstava');
  const sql = eventListingSql(filters,'2026-10-11');
  assert.ok(Buffer.byteLength(sql.where + sql.order) < 99000);
});

test('195 realistic event excerpts with punctuation stay fast and preserve complete accented search', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(database.prepare("SELECT sql FROM sqlite_master WHERE name='managed_events'").get().sql);
  const put = db.prepare(`INSERT INTO managed_events
    (id,title,excerpt,event_type,venue,address,city,region,organizer,status,start_date,start_time,cancelled)
    VALUES(?, 'Seminár – praktický výcvik', ?, 'Seminár', 'Klubové cvičisko', 'Hlavná ulica', ?, 'Košický kraj', 'Psí klub', 'published', '2027-01-03', '09:00', 0)`);
  const common = 'Odborné podujatie – počas tréningu sa účastníci naučia dôležité zásady. „Bezpečný výcvik“ 🐕. '.repeat(15);
  for (let id = 1; id <= 195; id++) put.run(id, common + (id === 1 ? ' ŁÓDŹ' : ''), 'Košice');
  put.run(196, common, 'Žilina');
  const read = query => {
    const sql = eventListingSql(parseEventListing({ q: query, termin: 'vsetky' }), '2027-01-01');
    return db.prepare(`SELECT COUNT(*) AS count FROM managed_events WHERE ${sql.where}`).get(...sql.values).count;
  };
  // Regression guard with a generous margin: the old recursive scan took
  // ~46 seconds for this corpus even when no true Unicode fallback was needed.
  const started = performance.now();
  assert.equal(read('Košice'), 195);
  assert.equal(read('kosice'), 195);
  assert.equal(read('KOŠICE'), 195);
  assert.equal(read('Łódź'), 1);
  assert.equal(read('%'), 0);
  assert.ok(performance.now() - started < 9000, 'common punctuation must not trigger per-character recursion across all long rows');
  db.close();
});
