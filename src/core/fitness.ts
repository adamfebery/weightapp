import { addDays, daysBetween } from './dates';
import { measuredBurn, readings, restingBurn, trend } from './body';
import type { Dataset, FitnessDay } from './types';

const median = (list: number[]) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : null;
};

export interface CheckedDay {
  date: string;
  reliable: boolean;
  flags: string[];
}

/** Sense-checks each imported day. Never changes the data. */
export function checkFitness(data: Dataset): CheckedDay[] {
  const weight = trend(readings(data.weights, data.fitness)).at(-1)?.lb;
  const days = [...data.fitness].sort((a, b) => a.id.localeCompare(b.id));
  return days.map((d) => {
    const flags: string[] = [];
    let reliable = true;
    const before = days.filter((x) => x.id < d.id && daysBetween(x.id, d.id) <= 28);
    const usualTotal = before.length >= 7 ? median(before.flatMap((x) => x.totalKcal ?? [])) : null;

    if (d.totalKcal === null) {
      flags.push('No calorie data');
      reliable = false;
    } else {
      if (!d.steps) {
        flags.push('No steps recorded, so the burn is mostly a guess');
        reliable = false;
      } else if (d.watchTotalKcal === null || (d.watchSteps ?? 0) < d.steps * 0.6) {
        flags.push('Mostly phone-tracked, so the burn is partly a guess');
        reliable = false;
      }
      if (usualTotal && d.totalKcal > usualTotal * 1.5) {
        flags.push(`Burn is ${Math.round((d.totalKcal / usualTotal - 1) * 100)}% above your usual`);
      }
      if (data.profile && weight) {
        const resting = restingBurn(data.profile, weight, Number(d.id.slice(0, 4)));
        if (d.totalKcal < resting * 0.85 || d.totalKcal > resting * 3) {
          flags.push('Total burn is outside a believable range');
          reliable = false;
        }
      }
    }
    const perStep = (x: FitnessDay) =>
      x.activeKcal !== null && x.steps && x.steps > 1000 && x.exercises.length === 0 ? [x.activeKcal / x.steps] : [];
    const usualPerStep = median(before.flatMap(perStep));
    const thisPerStep = perStep(d)[0];
    if (before.length >= 7 && usualPerStep && thisPerStep && thisPerStep > usualPerStep * 2.5) {
      flags.push("Active calories are high for the steps, with no exercise recorded");
      reliable = false;
    }
    return { date: d.id, reliable, flags };
  });
}

export interface Correction {
  /** Real burn divided by Google's figure. Below 1 means Google is too high. */
  factor: number;
  googleAverage: number;
  measured: number;
  days: number;
}

/** Compares Google's burn with the measured one over the same dates. */
export function correction(data: Dataset, today: string): Correction | null {
  const measured = measuredBurn(data, today);
  if (measured.kcal === null) return null;
  const reliable = new Set(checkFitness(data).filter((d) => d.reliable).map((d) => d.date));
  const totals = data.fitness.flatMap((d) =>
    d.id >= measured.from && d.id <= addDays(today, -1) && reliable.has(d.id) && d.totalKcal ? [d.totalKcal] : [],
  );
  if (totals.length < 14) return null;
  const googleAverage = Math.round(totals.reduce((a, b) => a + b, 0) / totals.length);
  return {
    factor: Math.round((measured.kcal / googleAverage) * 100) / 100,
    googleAverage,
    measured: measured.kcal,
    days: totals.length,
  };
}
