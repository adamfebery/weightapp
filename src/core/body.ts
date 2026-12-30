import { addDays, dayNumber, daysBetween } from './dates';
import { byDate } from './nutrition';
import type { Dataset, FitnessDay, Profile, WeighIn } from './types';

export const KCAL_PER_LB = 3500;
const LB_PER_KG = 2.20462;
const CM_PER_IN = 2.54;

export const ACTIVITY = [
  { value: 1.2, label: 'Mostly sitting' },
  { value: 1.375, label: 'Lightly active' },
  { value: 1.55, label: 'Active most days' },
  { value: 1.725, label: 'Very active' },
];

export interface Reading {
  date: string;
  lb: number;
}

/** Weigh-ins typed into the app win; Google's fill the gaps. Oldest first. */
export function readings(weights: WeighIn[], fitness: FitnessDay[]): Reading[] {
  const map = new Map<string, number>();
  for (const f of fitness) if (f.weightLb) map.set(f.id, f.weightLb);
  for (const w of weights) map.set(w.id, w.lb);
  return [...map].map(([date, lb]) => ({ date, lb })).sort((a, b) => a.date.localeCompare(b.date));
}

const FADE = 0.93;

/**
 * Smoothed weight, so one salty dinner doesn't look like a setback.
 * Fits a line through recent readings, favouring the newest. Unlike a plain
 * moving average, it doesn't lag behind steady loss.
 */
export function trend(list: Reading[]): Reading[] {
  return list.map((r, i) => {
    let w = 0, x = 0, y = 0, xx = 0, xy = 0, n = 0;
    let oldest = 0;
    for (let j = i; j >= 0; j--) {
      const age = daysBetween(list[j]!.date, r.date);
      if (age > 60) break;
      const weight = FADE ** age;
      oldest = age;
      n++;
      w += weight;
      x -= weight * age;
      y += weight * list[j]!.lb;
      xx += weight * age * age;
      xy -= weight * age * list[j]!.lb;
    }
    const spread = w * xx - x * x;
    // With little history a line would chase noise, so use the average.
    const value = n < 5 || oldest < 10 || spread === 0 ? y / w : (y * xx - x * xy) / spread;
    return { date: r.date, lb: Math.round(value * 10) / 10 };
  });
}

/** Best-fit change in lb per day. */
function slope(list: Reading[]): number {
  const xs = list.map((r) => dayNumber(r.date));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = list.reduce((a, r) => a + r.lb, 0) / list.length;
  let top = 0;
  let bottom = 0;
  list.forEach((r, i) => {
    top += (xs[i]! - mx) * (r.lb - my);
    bottom += (xs[i]! - mx) ** 2;
  });
  return bottom === 0 ? 0 : top / bottom;
}

/** Change in lb a week over the last 28 days, or null if there's too little data. */
export function pace(list: Reading[], today: string): number | null {
  const recent = list.filter((r) => daysBetween(r.date, today) <= 28 && r.date <= today);
  if (recent.length < 4 || daysBetween(recent[0]!.date, recent.at(-1)!.date) < 10) return null;
  return Math.round(slope(recent) * 70) / 10;
}

/** Resting burn (Mifflin-St Jeor). */
export function restingBurn(p: Profile, lb: number, year: number): number {
  const base = (10 * lb) / LB_PER_KG + 6.25 * p.heightIn * CM_PER_IN - 5 * (year - p.birthYear);
  return Math.round(base + (p.sex === 'male' ? 5 : -161));
}

/** Days with food logged that look complete. */
export function completeDays(data: Dataset, from: string, to: string): { date: string; kcal: number }[] {
  const partial = new Set(data.days.filter((d) => d.partial).map((d) => d.id));
  const days = [...byDate(data.entries)]
    .filter(([date]) => date >= from && date <= to && !partial.has(date))
    .map(([date, list]) => ({ date, kcal: list.reduce((sum, e) => sum + e.kcal, 0) }));
  if (days.length === 0) return [];
  const sorted = days.map((d) => d.kcal).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  return days.filter((d) => d.kcal >= median / 2);
}

export interface Measured {
  ready: boolean;
  kcal: number | null;
  loggedDays: number;
  weighIns: number;
  from: string;
  to: string;
}

const NEED_DAYS = 21;
const NEED_WEIGH_INS = 8;

/**
 * Real calories burned, from what was eaten and how weight changed.
 * Skips the first week, when most of the loss is water.
 */
export function measuredBurn(data: Dataset, today: string): Measured {
  const to = addDays(today, -1);
  const first = data.entries.reduce((min, e) => (e.date < min ? e.date : min), today);
  const from = [addDays(today, -28), addDays(first, 7)].sort().at(-1)!;
  const days = completeDays(data, from, to);
  const weights = readings(data.weights, data.fitness).filter((r) => r.date >= from && r.date <= today);
  const span = weights.length ? daysBetween(weights[0]!.date, weights.at(-1)!.date) : 0;
  const ready = days.length >= NEED_DAYS && weights.length >= NEED_WEIGH_INS && span >= 18;
  const base = { loggedDays: days.length, weighIns: weights.length, from, to };
  if (!ready) return { ready, kcal: null, ...base };
  const eaten = days.reduce((sum, d) => sum + d.kcal, 0) / days.length;
  return { ready, kcal: Math.round(eaten - slope(weights) * KCAL_PER_LB), ...base };
}

export interface Plan {
  burn: number;
  burnSource: 'measured' | 'formula';
  target: number;
  /** Expected loss in lb a week at this target. */
  pace: number;
  /** True when the minimum calorie level slowed the pace. */
  limited: boolean;
  minimum: number;
  measured: Measured;
}

export const minimumKcal = (sex: Profile['sex']) => (sex === 'male' ? 1500 : 1200);

export function plan(data: Dataset, today: string): Plan | null {
  const { profile } = data;
  const latest = trend(readings(data.weights, data.fitness)).at(-1);
  if (!profile || !latest) return null;
  const formula = restingBurn(profile, latest.lb, Number(today.slice(0, 4))) * profile.activity;
  const measured = measuredBurn(data, today);
  // A result far from the formula usually means missed food, so it's capped.
  const burn = Math.round(
    measured.kcal === null ? formula : Math.min(Math.max(measured.kcal, formula * 0.7), formula * 1.4),
  );
  const minimum = minimumKcal(profile.sex);
  const ideal = Math.round((burn - (profile.rate * KCAL_PER_LB) / 7) / 10) * 10;
  const target = Math.max(ideal, minimum);
  return {
    burn,
    burnSource: measured.kcal === null ? 'formula' : 'measured',
    target,
    pace: Math.max(0, Math.round(((burn - target) * 70) / KCAL_PER_LB) / 10),
    limited: ideal < minimum,
    minimum,
    measured,
  };
}

/** 1.6 g per kg of goal weight, or current weight without a goal. */
export function proteinGuide(profile: Profile, currentLb: number): number {
  return Math.round((((profile.goalLb ?? currentLb) / LB_PER_KG) * 1.6) / 5) * 5;
}

/** Lowest weight in the healthy BMI range, in lb. */
export const healthyMinimumLb = (heightIn: number) =>
  Math.ceil(18.5 * ((heightIn * CM_PER_IN) / 100) ** 2 * LB_PER_KG);
