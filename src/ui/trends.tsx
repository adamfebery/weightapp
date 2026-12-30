import { useMemo, useState } from 'preact/hooks';
import { addDays, daysBetween, formatDate, ukToday, weekStart } from '../core/dates';
import { completeDays, pace, plan, proteinGuide, readings, trend } from '../core/body';
import { entriesToCsv } from '../core/csv';
import { checkFitness, correction } from '../core/fitness';
import { byDate, pounds, totalsOf } from '../core/nutrition';
import type { Summary } from '../core/types';
import { store } from '../data/store';
import { Chart } from './chart';
import { matches } from './food';
import { useData } from './hooks';
import { Field } from './parts';
import { SummaryCard } from './today';

const RANGES = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: 'Year' },
  { days: 0, label: 'All' },
];
type Point = { date: string; value: number };

/** Weekly averages keep long ranges readable. */
function weekly(points: Point[], how: 'mean' | 'sum'): Point[] {
  const weeks = new Map<string, number[]>();
  for (const p of points) weeks.set(weekStart(p.date), [...(weeks.get(weekStart(p.date)) ?? []), p.value]);
  return [...weeks].sort().map(([date, v]) => {
    const sum = v.reduce((a, b) => a + b, 0);
    return { date, value: Math.round(how === 'sum' ? sum : sum / v.length) };
  });
}

const whole = (n: number) => Math.round(n).toLocaleString('en-GB');

export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function Trends() {
  const data = useData();
  const today = ukToday();
  const [range, setRange] = useState(30);
  const first = [data.entries.map((e) => e.date), data.weights.map((w) => w.id), data.fitness.map((f) => f.id)]
    .flat().reduce((min, d) => (d < min ? d : min), today);
  const from = range ? addDays(today, 1 - range) : first < addDays(today, -13) ? first : addDays(today, -13);
  const long = daysBetween(from, today) > 92;

  const view = useMemo(() => {
    const inRange = <T extends { date: string }>(list: T[]) => list.filter((p) => p.date >= from && p.date <= today);
    const all = readings(data.weights, data.fitness);
    const smooth = inRange(trend(all));
    const entries = inRange(data.entries).sort((a, b) => `${b.date}${b.at ?? ''}`.localeCompare(`${a.date}${a.at ?? ''}`));
    const complete = completeDays(data, from, today).sort((a, b) => a.date.localeCompare(b.date));
    const completeDates = new Set(complete.map((d) => d.date));
    const days = [...byDate(entries)].map(([date, list]) => ({ date, ...totalsOf(list) })).sort((a, b) => a.date.localeCompare(b.date));
    const macro = (key: 'protein' | 'carbs' | 'fat') => {
      const points = days.filter((d) => completeDates.has(d.date)).map((d) => ({ date: d.date, value: d[key] }));
      return long ? weekly(points, 'mean') : points;
    };
    const reliable = new Map(checkFitness(data).map((c) => [c.date, c]));
    const google = inRange(data.fitness.flatMap((f) => (f.totalKcal ? [{ date: f.id, value: Math.round(f.totalKcal) }] : []))).sort((a, b) => a.date.localeCompare(b.date));

    const foods = new Map<string, { name: string; times: number; kcal: number; cost: number }>();
    for (const e of entries) {
      const f = foods.get(e.foodId ?? e.name) ?? { name: e.name, times: 0, kcal: 0, cost: 0 };
      f.times++;
      f.kcal += e.kcal;
      f.cost += e.cost ?? 0;
      foods.set(e.foodId ?? e.name, f);
    }
    return {
      raw: inRange(all), smooth, entries, days, macro, complete,
      googleGood: google.filter((g) => reliable.get(g.date)?.reliable),
      googleWeak: google.filter((g) => !reliable.get(g.date)?.reliable),
      flags: [...reliable.values()].filter((c) => c.date >= from && c.flags.length > 0).reverse(),
      foods: [...foods.values()].sort((a, b) => b.cost - a.cost || b.kcal - a.kcal).slice(0, 10),
    };
  }, [data, from, today, long]);

  const { profile } = data;
  const p = plan(data, today);
  const change = pace(readings(data.weights, data.fitness), today);
  const fix = correction(data, today);
  const start = view.smooth[0];
  const end = view.smooth.at(-1);
  const spend = totalsOf(view.entries);
  const bars = (points: Point[], how: 'mean' | 'sum') => (long ? weekly(points, how) : points);
  const guide = profile && end ? proteinGuide(profile, end.lb) : null;

  return (
    <main class="wide">
      <h1>Trends</h1>
      <div class="chips" role="group" aria-label="Date range">
        {RANGES.map((r) => <button type="button" key={r.days} aria-pressed={range === r.days} onClick={() => setRange(r.days)}>{r.label}</button>)}
      </div>

      <dl class="tiles">
        <div><dt>Weight trend</dt><dd>{end ? `${end.lb} lb` : 'No data'}</dd></div>
        <div><dt>Weekly change</dt><dd>{change === null ? 'Not yet' : `${change > 0 ? '+' : ''}${change} lb`}{profile && change !== null && <small>goal -{profile.rate}</small>}</dd></div>
        <div><dt>Average eaten</dt><dd>{view.complete.length ? `${whole(view.complete.reduce((a, d) => a + d.kcal, 0) / view.complete.length)} kcal` : 'No data'}</dd></div>
        <div><dt>Spend</dt><dd>{pounds(spend.cost)}{spend.unpriced > 0 && <small>{spend.unpriced} items unpriced</small>}</dd></div>
      </dl>

      <div class="charts">
        <Chart
          title="Weight" from={from} to={today} format={(v) => `${Math.round(v * 10) / 10}`} empty="Add your weight a few times a week to see a trend."
          note="In lb. The line smooths out daily swings."
          series={[
            { name: 'Reading', kind: 'dots', color: '--quiet', points: view.raw.map((r) => ({ date: r.date, value: r.lb })) },
            { name: 'Trend', kind: 'line', color: '--series-1', points: view.smooth.map((r) => ({ date: r.date, value: r.lb })) },
            ...(profile && start && end && start.date !== end.date ? [{
              name: `${profile.rate} lb a week`, kind: 'dash' as const, color: '--muted',
              points: [start, { date: end.date, lb: start.lb - (profile.rate * daysBetween(start.date, end.date)) / 7 }].map((r) => ({ date: r.date, value: Math.round(r.lb * 10) / 10 })),
            }] : []),
          ]}
        />
        <Chart
          title="Calories eaten" from={from} to={today} format={whole} fromZero barDays={long ? 7 : 1} empty="Log some food to see your calories."
          note={long ? 'Average a day, by week. Incomplete days are left out.' : 'Incomplete days are left out.'}
          limit={profile ? { name: 'Target', value: profile.targetKcal } : undefined}
          series={[{ name: 'Eaten', kind: 'bars', color: '--series-1', points: bars(view.complete.map((d) => ({ date: d.date, value: d.kcal })), 'mean') }]}
        />
        <Chart
          title="Protein, carbs and fat" from={from} to={today} format={(v) => `${whole(v)}g`} fromZero empty="Log some food to see your macros."
          note={guide ? `Aim for about ${guide} g of protein a day.` : undefined}
          series={[
            { name: 'Protein', kind: 'line', color: '--series-1', points: view.macro('protein') },
            { name: 'Carbs', kind: 'line', color: '--series-2', points: view.macro('carbs') },
            { name: 'Fat', kind: 'line', color: '--series-3', points: view.macro('fat') },
          ]}
        />
        <Chart
          title="Calories burned" from={from} to={today} format={whole} empty="Google Health data appears here once the import is set up."
          note={fix
            ? `Google says ${whole(fix.googleAverage)} a day. Your results say ${whole(fix.measured)}, so Google is ${fix.factor === 1 ? 'about right' : `${Math.abs(Math.round((1 / fix.factor - 1) * 100))}% too ${fix.factor < 1 ? 'high' : 'low'}`}.`
            : p && !p.measured.ready ? `Your real burn needs about four weeks of data. So far: ${p.measured.loggedDays} of 21 full days and ${p.measured.weighIns} of 8 weigh-ins.` : undefined}
          limit={p?.burnSource === 'measured' ? { name: 'Your results', value: p.burn } : undefined}
          series={[
            { name: 'Google', kind: 'line', color: '--series-2', points: view.googleGood },
            { name: 'Google, less reliable', kind: 'dots', color: '--quiet', points: view.googleWeak },
          ]}
        />
        <Chart
          title="Spend by week" from={weekStart(from)} to={today} format={(v) => `£${whole(v)}`} fromZero barDays={7} empty="Add pack prices to see what your food costs."
          series={[{ name: 'Spend', kind: 'bars', color: '--series-1', points: spend.cost ? weekly(view.days.map((d) => ({ date: d.date, value: d.cost / 100 })), 'sum') : [] }]}
        />
        {view.foods.length > 0 && (
          <section class="chart">
            <h2>Where the money goes</h2>
            <table>
              <thead><tr><th>Food</th><th>Times</th><th>kcal</th><th>Spend</th></tr></thead>
              <tbody>{view.foods.map((f) => <tr key={f.name}><td>{f.name}</td><td>{f.times}</td><td>{whole(f.kcal)}</td><td>{f.cost ? pounds(f.cost) : 'no price'}</td></tr>)}</tbody>
            </table>
          </section>
        )}
        {view.flags.length > 0 && (
          <section class="chart">
            <h2>Google days to treat with care</h2>
            <ul>{view.flags.slice(0, 10).map((f) => <li key={f.date}>{formatDate(f.date)}: {f.flags.join('. ')}</li>)}</ul>
          </section>
        )}
      </div>

      <History />
      <Summaries />
    </main>
  );
}

function History() {
  const data = useData();
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(25);
  const sorted = useMemo(() => [...data.entries].sort((a, b) => `${b.date}${b.at ?? ''}`.localeCompare(`${a.date}${a.at ?? ''}`)), [data]);
  const found = useMemo(() => {
    if (!query.trim()) return sorted;
    const hits = new Set(matches(sorted, query, (e) => e.name, Infinity));
    return sorted.filter((e) => hits.has(e));
  }, [sorted, query]);
  if (sorted.length === 0) return null;
  return (
    <section class="chart">
      <h2>Food history</h2>
      <div class="search">
        <Field label="Search" value={query} onInput={(q) => { setQuery(q); setCount(25); }} />
        <button type="button" onClick={() => download(`food-${ukToday()}.csv`, '\ufeff' + entriesToCsv(found), 'text/csv')}>Export CSV</button>
      </div>
      <p>{found.length.toLocaleString('en-GB')} {found.length === 1 ? 'entry' : 'entries'}</p>
      <div class="scroll">
        <table>
          <thead><tr><th>Date</th><th>Food</th><th>kcal</th><th>Cost</th></tr></thead>
          <tbody>{found.slice(0, count).map((e) => <tr key={e.id}><td>{formatDate(e.date)}</td><td>{e.name}</td><td>{e.kcal}</td><td>{e.cost === null ? '' : pounds(e.cost)}</td></tr>)}</tbody>
        </table>
      </div>
      {found.length > count && <button type="button" onClick={() => setCount(count + 50)}>Show more</button>}
    </section>
  );
}

function Summaries() {
  useData();
  const list = store.listAll<Summary>('data/summaries/').sort((a, b) => b.created.localeCompare(a.created));
  const [count, setCount] = useState(5);
  if (list.length === 0) return null;
  return (
    <>
      <h2>Summaries</h2>
      {list.slice(0, count).map((s) => <SummaryCard key={s.id} summary={s} />)}
      {list.length > count && <button type="button" onClick={() => setCount(count + 10)}>Show more</button>}
    </>
  );
}
