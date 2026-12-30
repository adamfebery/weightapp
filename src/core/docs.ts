import type { Dataset, DayNote, Entry, FitnessDay, Food, Profile, Rec, WeighIn } from './types';

export type Records = Record<string, Rec>;

export const PATHS = {
  profile: 'data/profile.json',
  foods: 'data/foods.json',
  meals: 'data/meals.json',
  weights: 'data/weights.json',
  days: 'data/days.json',
  push: 'data/push.json',
  config: 'data/config.json',
  log: (date: string) => `data/log/${date.slice(0, 7)}.json`,
  fitness: (date: string) => `data/fitness/${date.slice(0, 7)}.json`,
  summaries: (date: string) => `data/summaries/${date.slice(0, 7)}.json`,
};

/** Newest version of each record wins. Deletions are records too, so they carry across. */
export function mergeRecords(a: Records, b: Records): Records {
  const out = { ...a };
  for (const [id, rec] of Object.entries(b)) {
    const mine = out[id];
    if (!mine || rec.updated >= mine.updated) out[id] = rec;
  }
  return out;
}

export function parseDoc(text: string): Records {
  const body = JSON.parse(text);
  if (typeof body?.records !== 'object' || body.records === null) throw new Error('Unexpected file format');
  return body.records;
}

/** Sorted, one record per line, so the history in GitHub is readable. */
export function formatDoc(records: Records): string {
  const lines = Object.keys(records).sort().map((id) => `${JSON.stringify(id)}: ${JSON.stringify(records[id])}`);
  return `{"version": 1, "records": {\n${lines.join(',\n')}\n}}\n`;
}

export function live<T extends Rec>(records: Records | undefined): T[] {
  return Object.values(records ?? {}).filter((r) => !r.deleted) as T[];
}

export function datasetFrom(docs: Iterable<[string, Records]>): Dataset {
  const data: Dataset = { profile: null, foods: [], entries: [], weights: [], days: [], fitness: [] };
  for (const [path, records] of docs) {
    if (path === PATHS.profile) data.profile = live<Profile>(records)[0] ?? null;
    else if (path === PATHS.foods) data.foods = live<Food>(records);
    else if (path === PATHS.weights) data.weights = live<WeighIn>(records);
    else if (path === PATHS.days) data.days = live<DayNote>(records);
    else if (path.startsWith('data/log/')) data.entries.push(...live<Entry>(records));
    else if (path.startsWith('data/fitness/')) data.fitness.push(...live<FitnessDay>(records));
  }
  return data;
}
