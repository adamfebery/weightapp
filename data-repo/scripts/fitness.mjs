// Imports recent days from the Google Health API. Read-only.
import { pathToFileURL } from 'node:url';
import { addDays, daysBetween, PATHS, ukToday } from './core.mjs';
import { loadDataset, now, readRecords, writeRecords } from './lib.mjs';

const API = 'https://health.googleapis.com/v4/users/me/dataTypes';
const LB_PER_KG = 2.20462;
/** The API allows 14 days at a time for total calories. */
const CHUNK = 14;

const civil = (date) => {
  const [year, month, day] = date.split('-').map(Number);
  return { date: { year, month, day }, time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 } };
};
const fromCivil = ({ date: d }) => `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
/** Whole-number fields arrive as strings. */
const number = (v) => (v === undefined || v === null || !Number.isFinite(Number(v)) ? null : Number(v));

async function call(fetcher, url, init) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetcher(url, { ...init, signal: AbortSignal.timeout(30_000) });
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, attempt * 2000));
      continue;
    }
    const { error } = await res.json().catch(() => ({}));
    throw new Error(`Google returned ${res.status}: ${error?.message ?? error ?? 'no details'}`);
  }
}

export async function accessToken(fetcher, env) {
  const body = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: env.GOOGLE_REFRESH_TOKEN, grant_type: 'refresh_token',
  });
  return (await call(fetcher, 'https://oauth2.googleapis.com/token', { method: 'POST', body })).access_token;
}

/** Daily totals. dailyRollUp merges overlapping watch and phone records. */
async function daily(fetcher, token, type, family, from, to, read) {
  const out = new Map();
  let pageToken;
  do {
    const body = await call(fetcher, `${API}/${type}/dataPoints:dailyRollUp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        // The end is exclusive, so it's midnight after the last day.
        range: { start: civil(from), end: civil(addDays(to, 1)) },
        windowSizeDays: 1,
        dataSourceFamily: `users/me/dataSourceFamilies/${family}`,
        ...(pageToken ? { pageToken } : {}),
      }),
    });
    for (const p of body.rollupDataPoints ?? []) out.set(fromCivil(p.civilStartTime), number(read(p)));
    pageToken = body.nextPageToken;
  } while (pageToken);
  return out;
}

async function exercises(fetcher, token, from, to) {
  const out = new Map();
  let pageToken;
  do {
    const query = new URLSearchParams({
      filter: `exercise.interval.civil_start_time >= "${from}" AND exercise.interval.civil_start_time < "${addDays(to, 1)}"`,
      ...(pageToken ? { pageToken } : {}),
    });
    const body = await call(fetcher, `${API}/exercise/dataPoints:reconcile?${query}`, { headers: { Authorization: `Bearer ${token}` } });
    for (const { exercise } of body.dataPoints ?? []) {
      const { startTime, endTime, startUtcOffset } = exercise.interval;
      const local = new Date(Date.parse(startTime) + (parseFloat(startUtcOffset ?? '0') || 0) * 1000);
      const date = local.toISOString().slice(0, 10);
      const type = String(exercise.exerciseType ?? 'EXERCISE').toLowerCase().replaceAll('_', ' ');
      const minutes = Math.round((Date.parse(endTime) - Date.parse(startTime)) / 60_000);
      out.set(date, [...(out.get(date) ?? []), { type, minutes }]);
    }
    pageToken = body.nextPageToken;
  } while (pageToken);
  return out;
}

async function fetchDays(fetcher, token, from, to) {
  const get = (type, family, read) => daily(fetcher, token, type, family, from, to, read);
  const [steps, watchSteps, total, watchTotal, active, weight, sessions] = await Promise.all([
    get('steps', 'all-sources', (p) => p.steps?.countSum),
    get('steps', 'google-wearables', (p) => p.steps?.countSum),
    get('total-calories', 'all-sources', (p) => p.totalCalories?.kcalSum),
    get('total-calories', 'google-wearables', (p) => p.totalCalories?.kcalSum),
    get('active-energy-burned', 'all-sources', (p) => p.activeEnergyBurned?.kcalSum),
    get('weight', 'all-sources', (p) => p.weight?.weightGramsAvg),
    exercises(fetcher, token, from, to),
  ]);
  const round = (v) => (v === null || v === undefined ? null : Math.round(v));
  const days = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const grams = weight.get(date) ?? null;
    const day = {
      steps: round(steps.get(date)), activeKcal: round(active.get(date)), totalKcal: round(total.get(date)),
      watchSteps: round(watchSteps.get(date)), watchTotalKcal: round(watchTotal.get(date)),
      weightLb: grams ? Math.round((grams / 1000) * LB_PER_KG * 10) / 10 : null,
      exercises: sessions.get(date) ?? [],
    };
    if (Object.values(day).some((v) => (Array.isArray(v) ? v.length : v !== null))) days.push({ id: date, ...day });
  }
  return days;
}

/** Fetches the last week each time, because watches can sync late. */
export async function importFitness(fetcher, env) {
  const token = await accessToken(fetcher, env);
  const to = addDays(ukToday(now()), -1);
  const known = loadDataset().fitness.map((f) => f.id).sort().at(-1);
  const back = known ? Math.min(83, Math.max(6, daysBetween(known, to) + 3)) : 83;
  let changed = 0;
  for (let from = addDays(to, -back); from <= to; from = addDays(from, CHUNK)) {
    const end = [addDays(from, CHUNK - 1), to].sort()[0];
    for (const day of await fetchDays(fetcher, token, from, end)) {
      const path = PATHS.fitness(day.id);
      const records = readRecords(path);
      const { updated: _u, ...old } = records[day.id] ?? {};
      if (JSON.stringify(old) === JSON.stringify(day)) continue;
      writeRecords(path, { ...records, [day.id]: { ...day, updated: now().getTime() } });
      changed++;
    }
  }
  return changed;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.GOOGLE_REFRESH_TOKEN) console.log('Google Health is not connected yet. See README.md.');
  else console.log(`Updated ${await importFitness(fetch, process.env)} days`);
}
