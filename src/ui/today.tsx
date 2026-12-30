import { useState } from 'preact/hooks';
import { addDays, dayNumber, formatDate, ukTime, ukToday, weekStart } from '../core/dates';
import { plan, proteinGuide, readings, trend } from '../core/body';
import { portionOf, pounds, totalsOf } from '../core/nutrition';
import { suggest } from '../core/suggest';
import type { Summary } from '../core/types';
import { addEntries, entryFor, saveProfile, saveWeight, setPartial } from '../data/actions';
import { store } from '../data/store';
import { describeAmount } from './food';
import { asText, parseNum, toast, useData } from './hooks';
import { Field, Sheet } from './parts';
import type { OpenSheet } from './app';

export function Today({ date, setDate, open }: { date: string; setDate: (d: string) => void; open: OpenSheet }) {
  const data = useData();
  const today = ukToday();
  const foods = new Map(data.foods.map((f) => [f.id, f]));
  const entries = data.entries.filter((e) => e.date === date).sort((a, b) => (a.at ?? '').localeCompare(b.at ?? '') || a.updated - b.updated);
  const totals = totalsOf(entries);
  const target = data.profile?.targetKcal ?? null;
  const left = target === null ? null : target - totals.kcal;
  const weights = readings(data.weights, data.fitness);
  const smoothed = trend(weights).at(-1);
  const guide = data.profile && smoothed ? proteinGuide(data.profile, smoothed.lb) : null;
  const likely = date === today ? suggest(data.entries, today, ukTime()).flatMap((s) => {
    const food = foods.get(s.foodId);
    return food ? [{ food, amount: s.amount }] : [];
  }) : [];
  const partial = data.days.some((d) => d.id === date && d.partial);

  return (
    <main>
      <header class="day">
        <button type="button" class="quiet" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">‹</button>
        <h1>{date === today ? 'Today' : formatDate(date, 'long')}</h1>
        <button type="button" class="quiet" disabled={date >= today} onClick={() => setDate(addDays(date, 1))} aria-label="Next day">›</button>
      </header>

      <section class="balance" aria-label="Calories">
        {left === null ? (
          <p><strong>{totals.kcal.toLocaleString('en-GB')}</strong> kcal eaten. <a href="#settings">Set your target</a></p>
        ) : (
          <>
            <p><strong>{Math.abs(left).toLocaleString('en-GB')}</strong> kcal {left >= 0 ? 'left' : 'over'} of {target!.toLocaleString('en-GB')}</p>
            <div class={`meter ${left < 0 ? 'over' : ''}`}><i style={{ width: `${Math.min(100, (totals.kcal / target!) * 100)}%` }} /></div>
          </>
        )}
        <dl class="macros">
          <div><dt>Protein</dt><dd>{totals.protein} g{guide && <small> of {guide}</small>}</dd></div>
          <div><dt>Carbs</dt><dd>{totals.carbs} g</dd></div>
          <div><dt>Fat</dt><dd>{totals.fat} g</dd></div>
        </dl>
      </section>

      {likely.length > 0 && (
        <section>
          <h2>Likely now</h2>
          <div class="likely">
            {likely.map(({ food, amount }) => (
              <button type="button" key={food.id} onClick={() => addEntries([entryFor(food, amount, date)])} aria-label={`Add ${food.name}`}>
                <b>{food.name}</b>
                <small>{describeAmount({ foodId: food.id, amount, basis: food.basis }, foods)}, {portionOf(food, amount).kcal} kcal</small>
              </button>
            ))}
          </div>
        </section>
      )}

      <section class="receipt" aria-label="Food log">
        <div class="receipt-head"><span>{formatDate(date, 'long')}</span><span class="num">kcal</span><span class="num">cost</span></div>
        {entries.length === 0 && <p class="empty">Nothing logged yet. Scan a barcode to start.</p>}
        {entries.map((e) => {
          const food = foods.get(e.foodId ?? '');
          return (
            <button type="button" class="receipt-line" key={e.id} onClick={() => open(food ? { type: 'amount', food, entry: e } : { type: 'quick', entry: e })}>
              <span>{e.name}<small>{[e.at, describeAmount(e, foods)].filter(Boolean).join(', ')}</small></span>
              <span class="num">{e.kcal}</span>
              <span class="num">{e.cost === null ? 'no price' : pounds(e.cost)}</span>
            </button>
          );
        })}
        {entries.length > 0 && (
          <div class="receipt-total">
            <span>Total{totals.unpriced > 0 && <small>{totals.unpriced} without a price</small>}</span>
            <span class="num">{totals.kcal.toLocaleString('en-GB')}</span>
            <span class="num">{pounds(totals.cost)}</span>
          </div>
        )}
      </section>
      {entries.length > 0 && (
        <div class="after">
          <label class="check"><input type="checkbox" checked={partial} onChange={(e) => setPartial(date, e.currentTarget.checked)} /> I didn't log everything this day</label>
          <button type="button" class="quiet" onClick={() => open({ type: 'saveMeal' })}>Save as a meal</button>
        </div>
      )}

      <section class="weigh">
        <div>
          <h2>Weight</h2>
          <p>{smoothed ? <><strong>{smoothed.lb} lb</strong> trend. Last reading {weights.at(-1)!.lb} lb, {formatDate(weights.at(-1)!.date)}.</> : 'No readings yet.'}</p>
        </div>
        <button type="button" onClick={() => open({ type: 'weigh' })}>Add weight</button>
      </section>

      <TargetPrompt today={today} />
      <LatestSummary today={today} />
      <div class="actions">
        <button type="button" onClick={() => open({ type: 'add' })}>Add food</button>
        <button type="button" class="primary" onClick={() => open({ type: 'scan' })}>Scan</button>
      </div>
    </main>
  );
}

/** Offers a new target when results have moved it. Never changes it alone. */
function TargetPrompt({ today }: { today: string }) {
  const data = useData();
  const week = weekStart(today);
  const [hidden, setHidden] = useState(localStorage.getItem('targetPrompt') === week);
  const p = plan(data, today);
  const { profile } = data;
  if (!p || !profile || hidden || p.burnSource !== 'measured' || Math.abs(p.target - profile.targetKcal) < 50) return null;
  return (
    <section class="note">
      <h2>Your results suggest a new target</h2>
      <p>
        You're burning about {p.burn.toLocaleString('en-GB')} kcal a day. Eating {p.target.toLocaleString('en-GB')} should lose about {p.pace} lb a week.
        {p.limited && ` That's the lowest target the app sets, so it's slower than your ${profile.rate} lb goal.`}
      </p>
      <div class="row">
        <button type="button" onClick={() => { saveProfile({ ...profile, targetKcal: p.target }); toast(`Target is now ${p.target} kcal`); }}>Use {p.target.toLocaleString('en-GB')}</button>
        <button type="button" class="quiet" onClick={() => { localStorage.setItem('targetPrompt', week); setHidden(true); }}>Not this week</button>
      </div>
    </section>
  );
}

function LatestSummary({ today }: { today: string }) {
  useData();
  const latest = store.listAll<Summary>('data/summaries/').sort((a, b) => b.created.localeCompare(a.created))[0];
  if (!latest || dayNumber(today) - dayNumber(latest.date) > 2) return null;
  return <SummaryCard summary={latest} />;
}

export function SummaryCard({ summary: s }: { summary: Summary }) {
  return (
    <section class="note">
      <h2>{s.headline}</h2>
      {s.body.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}
      {s.suggestion && <p><b>Try this:</b> {s.suggestion}</p>}
      <small>{s.kind === 'week' ? 'Week from' : 'For'} {formatDate(s.date, 'long')}{s.source === 'numbers' && '. Written without Claude'}</small>
    </section>
  );
}

export function WeighSheet({ close }: { close: () => void }) {
  const data = useData();
  const today = ukToday();
  const [date, setDate] = useState(today);
  const last = readings(data.weights, data.fitness).at(-1);
  const [text, setText] = useState(asText(last?.lb));
  const lb = parseNum(text);
  const valid = lb !== null && lb >= 60 && lb <= 900;
  return (
    <Sheet title="Add weight" onClose={close}>
      <form onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        saveWeight({ id: date, lb: Math.round(lb * 10) / 10 });
        toast(`Saved ${lb} lb`);
        close();
      }}>
        <div class="pair">
          <Field label="Weight" numeric autoFocus value={text} onInput={setText} suffix="lb" />
          <label class="field"><span>Date</span><input type="date" value={date} max={today} onInput={(e) => e.currentTarget.value && setDate(e.currentTarget.value)} /></label>
        </div>
        <button class="primary" disabled={!valid}>Save weight</button>
      </form>
    </Sheet>
  );
}
