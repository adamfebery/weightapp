import { describe, expect, it } from 'vitest';
import { isValidBarcode, normaliseBarcode } from './barcode';
import { addDays, dateRange, ukToday, weekStart } from './dates';
import { measuredBurn, pace, plan, readings, trend } from './body';
import { checkFitness, correction } from './fitness';
import { labelWarnings, portionOf, totalsOf } from './nutrition';
import { csvCell, entriesToCsv } from './csv';
import { formatDoc, mergeRecords, parseDoc } from './docs';
import { buildStats } from './stats';
import { suggest } from './suggest';
import type { Dataset, Entry, FitnessDay, Profile } from './types';

const profile: Profile = {
  id: 'profile', updated: 1, sex: 'male', birthYear: 1987, heightIn: 70, activity: 1.375, goalLb: 180, rate: 2, targetKcal: 1900,
};
const entry = (date: string, kcal: number, extra: Partial<Entry> = {}): Entry => ({
  id: `${date}-${kcal}-${extra.foodId ?? ''}-${extra.at ?? ''}`, updated: 1, date, at: '12:00', foodId: null, name: 'Food',
  amount: 100, basis: 'g', kcal, protein: 10, carbs: 10, fat: 10, cost: 100, ...extra,
});
const fit = (date: string, extra: Partial<FitnessDay> = {}): FitnessDay => ({
  id: date, updated: 1, steps: 8000, activeKcal: 600, totalKcal: 2900, watchSteps: 7800, watchTotalKcal: 2880, weightLb: null, exercises: [], ...extra,
});
const empty: Dataset = { profile, foods: [], entries: [], weights: [], days: [], fitness: [] };
const TODAY = '2027-03-01';

/** 40 days eating 2,000 kcal while losing 1 lb a week, so the real burn is 2,500. */
function steady(): Dataset {
  const dates = dateRange(addDays(TODAY, -40), addDays(TODAY, -1));
  return {
    ...empty,
    entries: dates.map((d) => entry(d, 2000)),
    weights: dates.map((d, i) => ({ id: d, updated: 1, lb: 220 - i / 7 })),
    fitness: dates.map((d) => fit(d)),
  };
}

describe('barcodes', () => {
  it('checks the check digit and length', () => {
    expect(isValidBarcode('5000157024671')).toBe(true);
    expect(isValidBarcode('036000291452')).toBe(true);
    expect(isValidBarcode('96385074')).toBe(true);
    expect(isValidBarcode('5000157024672')).toBe(false);
    expect(isValidBarcode('12345')).toBe(false);
    expect(normaliseBarcode('036000 291452')).toBe('0036000291452');
  });
});

describe('dates', () => {
  it('uses UK days across the clock change', () => {
    expect(ukToday(new Date('2027-06-30T23:30:00Z'))).toBe('2027-07-01');
    expect(ukToday(new Date('2027-01-31T23:30:00Z'))).toBe('2027-01-31');
    expect(dateRange('2027-03-27', '2027-03-30')).toHaveLength(4);
  });
  it('starts weeks on Monday', () => {
    expect(weekStart('2027-03-07')).toBe('2027-03-01');
    expect(weekStart('2027-03-01')).toBe('2027-03-01');
  });
});

describe('portions', () => {
  const food = { per100: { kcal: 362, protein: 12, carbs: 69, fat: null }, price: 300, packSize: 456 };
  it('scales nutrients and cost', () => {
    expect(portionOf(food, 38)).toEqual({ kcal: 138, protein: 4.6, carbs: 26.2, fat: null, cost: 25 });
  });
  it('leaves cost unknown without a pack size', () => {
    expect(portionOf({ ...food, packSize: null }, 38).cost).toBeNull();
    expect(totalsOf([entry('2027-01-01', 100, { cost: null })]).unpriced).toBe(1);
  });
});

describe('label checks', () => {
  it('catches the per-serving Weetabix entry', () => {
    const bad = { kcal: 68, protein: 2.3, carbs: 14, fat: 0.94 };
    expect(labelWarnings(bad, 'g', ['en:breakfast-cereals'])).toHaveLength(1);
    expect(labelWarnings({ kcal: 362, protein: 12, carbs: 69, fat: 2 }, 'g', ['en:breakfast-cereals'])).toEqual([]);
  });
  it('catches impossible figures', () => {
    expect(labelWarnings({ kcal: 1500, protein: 5, carbs: 80, fat: 5 }, 'g').length).toBeGreaterThan(0);
    expect(labelWarnings({ kcal: 400, protein: 40, carbs: 60, fat: 20 }, 'g').length).toBeGreaterThan(0);
    expect(labelWarnings({ kcal: null, protein: null, carbs: null, fat: null }, 'g')).toHaveLength(1);
  });
});

describe('suggestions', () => {
  it('prefers foods eaten at this time of day, with the usual amount', () => {
    const list = dateRange('2027-02-20', '2027-02-28').flatMap((d) => [
      entry(d, 140, { foodId: 'cereal', at: '07:30', amount: 38 }),
      entry(d, 600, { foodId: 'curry', at: '19:00', amount: 400 }),
    ]);
    expect(suggest(list, TODAY, '07:45')[0]).toMatchObject({ foodId: 'cereal', amount: 38 });
    expect(suggest(list, TODAY, '19:15')[0]).toMatchObject({ foodId: 'curry', amount: 400 });
  });
  it('drops anything just eaten', () => {
    const list = [entry(TODAY, 140, { foodId: 'cereal', at: '07:30' })];
    expect(suggest(list, TODAY, '08:00')).toEqual([]);
    expect(suggest(list, TODAY, '13:00')).toHaveLength(1);
  });
});

describe('weight and burn', () => {
  it('smooths the trend and measures pace', () => {
    const list = readings(steady().weights, []);
    expect(pace(list, TODAY)).toBe(-1);
    expect(trend([{ date: '2027-01-01', lb: 200 }, { date: '2027-01-02', lb: 205 }]).at(-1)!.lb).toBe(202.6);
    expect(trend(list).at(-1)!.lb).toBe(Math.round(list.at(-1)!.lb * 10) / 10);
    expect(pace(list.slice(0, 3), TODAY)).toBeNull();
  });
  it('prefers typed weights over Google ones', () => {
    const r = readings([{ id: '2027-01-01', updated: 1, lb: 200 }], [fit('2027-01-01', { weightLb: 210 }), fit('2027-01-02', { weightLb: 209 })]);
    expect(r.map((x) => x.lb)).toEqual([200, 209]);
  });
  it('works out the real burn from intake and weight change', () => {
    expect(measuredBurn(steady(), TODAY)).toMatchObject({ ready: true, kcal: 2500 });
  });
  it('ignores days marked incomplete', () => {
    const data = steady();
    const bad = addDays(TODAY, -5);
    data.entries = data.entries.map((e) => (e.date === bad ? { ...e, kcal: 1100 } : e));
    data.days = [{ id: bad, updated: 1, partial: true }];
    expect(measuredBurn(data, TODAY).kcal).toBe(2500);
  });
  it('waits for enough data', () => {
    const data = steady();
    data.entries = data.entries.slice(-10);
    expect(measuredBurn(data, TODAY)).toMatchObject({ ready: false, kcal: null });
  });
  it('sets the target from the burn and never goes below the minimum', () => {
    expect(plan(steady(), TODAY)).toMatchObject({ burnSource: 'measured', target: 1500, pace: 2, limited: false });
    const small = { ...steady(), profile: { ...profile, sex: 'female' as const, activity: 1.2 }, entries: [] };
    small.weights = [{ id: TODAY, updated: 1, lb: 130 }];
    const p = plan(small, TODAY)!;
    expect(p).toMatchObject({ target: 1200, limited: true, burnSource: 'formula' });
    expect(p.pace).toBeLessThan(2);
  });
  it('needs a profile and a weight', () => {
    expect(plan(empty, TODAY)).toBeNull();
    expect(plan({ ...steady(), profile: null }, TODAY)).toBeNull();
  });
});

describe('fitness checks', () => {
  it('shows how far out Google is', () => {
    expect(correction(steady(), TODAY)).toMatchObject({ factor: 0.86, measured: 2500, googleAverage: 2900 });
  });
  it('flags phone-only days, spikes and odd burn', () => {
    const data = steady();
    const set = (ago: number, extra: Partial<FitnessDay>) => {
      const id = addDays(TODAY, -ago);
      data.fitness = data.fitness.map((f) => (f.id === id ? fit(id, extra) : f));
    };
    set(3, { watchSteps: 500 });
    set(2, { totalKcal: 4800 });
    set(1, { activeKcal: 2200 });
    const [phone, spike, odd] = checkFitness(data).slice(-3);
    expect(phone).toMatchObject({ reliable: false });
    expect(spike!.flags[0]).toContain('above your usual');
    expect(odd!.flags[0]).toContain('high for the steps');
    expect(checkFitness(steady()).every((d) => d.reliable)).toBe(true);
  });
});

describe('files', () => {
  it('keeps the newest version and deletions', () => {
    const a = { x: { id: 'x', updated: 5 }, y: { id: 'y', updated: 1 } };
    const b = { x: { id: 'x', updated: 3 }, y: { id: 'y', updated: 2, deleted: true } };
    expect(mergeRecords(a, b)).toEqual({ x: a.x, y: b.y });
    expect(mergeRecords(b, a)).toEqual({ x: a.x, y: b.y });
  });
  it('round-trips and rejects other formats', () => {
    const r = { b: { id: 'b', updated: 1 }, a: { id: 'a', updated: 2 } };
    expect(parseDoc(formatDoc(r))).toEqual(r);
    expect(parseDoc(formatDoc({}))).toEqual({});
    expect(() => parseDoc('{"a":1}')).toThrow();
  });
});

describe('summary numbers', () => {
  it('covers yesterday, last week and the suggested target', () => {
    const s = buildStats(steady(), TODAY);
    expect(s.yesterday).toMatchObject({ date: '2027-02-28', logged: true });
    expect(s.lastWeek).toMatchObject({ from: '2027-02-22', to: '2027-02-28', averageKcal: 2000, completeDays: 7, spendPence: 700 });
    expect(s.weight.changePerWeekLb).toBe(-1);
    expect(s.suggestedTarget!.kcal).toBe(1500);
    expect(s.google.correction!.factor).toBe(0.86);
  });
  it('copes with no data at all', () => {
    const s = buildStats({ ...empty, profile: null }, TODAY);
    expect(s.yesterday.logged).toBe(false);
    expect(s.suggestedTarget).toBeNull();
  });
});

describe('CSV export', () => {
  it('quotes awkward names and stops formulas running', () => {
    expect(csvCell('Beans, "large"')).toBe('"Beans, ""large"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell(-1)).toBe('-1');
    expect(entriesToCsv([entry('2027-01-01', 250, { cost: 125 })]).split('\r\n')[1]).toBe('2027-01-01,12:00,Food,100,g,250,10,10,10,1.25');
  });
});
