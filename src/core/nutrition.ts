import type { Basis, Entry, Food, Nutrients } from './types';

const round1 = (n: number) => Math.round(n * 10) / 10;

export interface Portion extends Nutrients {
  kcal: number;
  cost: number | null;
}

/** Works out one portion. Cost is in pence. */
export function portionOf(food: Pick<Food, 'per100' | 'price' | 'packSize'>, amount: number): Portion {
  const scale = (value: number | null) => (value === null ? null : round1((value * amount) / 100));
  const { kcal, protein, carbs, fat } = food.per100;
  return {
    kcal: Math.round(((kcal ?? 0) * amount) / 100),
    protein: scale(protein),
    carbs: scale(carbs),
    fat: scale(fat),
    cost: food.price !== null && food.packSize ? round1((food.price * amount) / food.packSize) : null,
  };
}

export interface Totals {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  cost: number;
  /** Entries with no price, so the spend is a minimum. */
  unpriced: number;
}

export function totalsOf(entries: Entry[]): Totals {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0, cost: 0, unpriced: 0 };
  for (const e of entries) {
    t.kcal += e.kcal;
    t.protein += e.protein ?? 0;
    t.carbs += e.carbs ?? 0;
    t.fat += e.fat ?? 0;
    t.cost += e.cost ?? 0;
    if (e.cost === null) t.unpriced++;
  }
  return { ...t, protein: Math.round(t.protein), carbs: Math.round(t.carbs), fat: Math.round(t.fat), cost: Math.round(t.cost) };
}

export function byDate(entries: Entry[]): Map<string, Entry[]> {
  const map = new Map<string, Entry[]>();
  for (const e of entries) {
    const list = map.get(e.date);
    if (list) list.push(e);
    else map.set(e.date, [e]);
  }
  return map;
}

/** Dry foods that are never this low in calories per 100 g. */
const DRY = ['breakfast-cereals', 'biscuits', 'crisps', 'chocolates', 'nuts', 'cereal-bars', 'crackers', 'candies'];

/** Spots label data that is probably wrong. Returns plain-English prompts. */
export function labelWarnings(per100: Nutrients, basis: Basis, categories: string[] = []): string[] {
  const { kcal, protein, carbs, fat } = per100;
  const out: string[] = [];
  if (kcal === null) return ['There are no calories listed. Copy them from the label.'];
  if (kcal > 905) out.push(`${kcal} kcal per 100 ${basis} is more than pure fat. Check the label.`);
  if (protein !== null && carbs !== null && fat !== null) {
    if (protein + carbs + fat > 105) out.push(`Protein, carbs and fat add up to more than 100 ${basis}. Check the label.`);
    const expected = protein * 4 + carbs * 4 + fat * 9;
    if (Math.abs(expected - kcal) > Math.max(30, kcal * 0.25)) {
      out.push(`The macros suggest about ${Math.round(expected)} kcal, not ${kcal}. Check the label.`);
    }
  }
  if (kcal < 250 && categories.some((c) => DRY.includes(c.replace(/^\w\w:/, '')))) {
    out.push(`${kcal} kcal is low for this type of food. It may be per serving, not per 100 ${basis}.`);
  }
  return out;
}

export const pounds = (pence: number) =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(pence / 100);
