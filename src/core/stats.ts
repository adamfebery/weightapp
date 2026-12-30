import { addDays, dateRange, weekStart } from './dates';
import { completeDays, pace, plan, proteinGuide, readings, trend } from './body';
import { checkFitness, correction } from './fitness';
import { portionOf, totalsOf, type Totals } from './nutrition';
import type { Dataset } from './types';

const mean = (list: number[]) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null);

function period(data: Dataset, from: string, to: string) {
  const complete = completeDays(data, from, to);
  const dates = new Set(complete.map((d) => d.date));
  const perDay = [...dates].map((date) => totalsOf(data.entries.filter((e) => e.date === date)));
  const average = (key: keyof Totals) => mean(perDay.map((t) => t[key]));
  const all = totalsOf(data.entries.filter((e) => e.date >= from && e.date <= to));
  return {
    from,
    to,
    completeDays: complete.length,
    averageKcal: average('kcal'),
    averageProtein: average('protein'),
    averageCarbs: average('carbs'),
    averageFat: average('fat'),
    daysOverTarget: data.profile ? complete.filter((d) => d.kcal > data.profile!.targetKcal).length : null,
    spendPence: all.cost,
    itemsWithoutPrice: all.unpriced,
  };
}

/** Foods eaten often, so suggestions stick to things already liked. */
function regulars(data: Dataset, today: string) {
  const since = addDays(today, -30);
  const counts = new Map<string, number>();
  for (const e of data.entries) if (e.foodId && e.date >= since) counts.set(e.foodId, (counts.get(e.foodId) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .flatMap(([id, times]) => {
      const food = data.foods.find((f) => f.id === id);
      if (!food) return [];
      const p = portionOf(food, food.portion);
      return [{ name: food.name, times, usualPortion: `${food.portion} ${food.basis}`, kcal: p.kcal, protein: p.protein, costPence: p.cost }];
    });
}

/** Everything the summary needs, worked out in code so Claude only interprets it. */
export function buildStats(data: Dataset, today: string) {
  const yesterday = addDays(today, -1);
  const entries = data.entries.filter((e) => e.date === yesterday);
  const weights = readings(data.weights, data.fitness);
  const smoothed = trend(weights);
  const lastWeek = addDays(weekStart(today), -7);
  const checks = checkFitness(data);
  const fitness = data.fitness.find((f) => f.id === yesterday) ?? null;
  const p = plan(data, today);
  return {
    today,
    lastLogged: data.entries.reduce<string | null>((max, e) => (e.date < today && (!max || e.date > max) ? e.date : max), null),
    yesterday: {
      date: yesterday,
      logged: entries.length > 0,
      markedIncomplete: data.days.some((d) => d.id === yesterday && d.partial),
      totals: totalsOf(entries),
      items: entries.map((e) => ({ at: e.at, name: e.name, kcal: e.kcal, protein: e.protein, costPence: e.cost })),
    },
    target: data.profile && {
      kcal: data.profile.targetKcal,
      lossLbPerWeek: data.profile.rate,
      goalLb: data.profile.goalLb,
      proteinGuide: smoothed.length ? proteinGuide(data.profile, smoothed.at(-1)!.lb) : null,
    },
    weight: {
      latest: weights.at(-1) ?? null,
      trendLb: smoothed.at(-1)?.lb ?? null,
      changePerWeekLb: pace(weights, today),
      startLb: weights[0]?.lb ?? null,
    },
    last7Days: period(data, addDays(today, -7), yesterday),
    previous7Days: period(data, addDays(today, -14), addDays(today, -8)),
    lastWeek: period(data, lastWeek, addDays(lastWeek, 6)),
    weekBefore: period(data, addDays(lastWeek, -7), addDays(lastWeek, -1)),
    suggestedTarget: p && {
      kcal: p.target,
      expectedLossLbPerWeek: p.pace,
      slowedByMinimum: p.limited,
      minimumKcal: p.minimum,
      burnEstimate: p.burn,
      burnSource: p.burnSource,
      loggedDaysUsed: p.measured.loggedDays,
    },
    google: {
      yesterday: fitness && { steps: fitness.steps, activeKcal: fitness.activeKcal, totalKcal: fitness.totalKcal, exercises: fitness.exercises },
      correction: correction(data, today),
      flags: checks.filter((c) => c.date >= addDays(today, -7) && c.flags.length > 0),
      daysMissing: data.fitness.length
        ? dateRange(addDays(today, -7), yesterday).filter((d) => !data.fitness.some((f) => f.id === d)).length
        : null,
    },
    regularFoods: regulars(data, today),
  };
}

export type Stats = ReturnType<typeof buildStats>;
