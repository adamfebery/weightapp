import { daysBetween } from './dates';
import type { Entry } from './types';

export interface Suggestion {
  foodId: string;
  amount: number;
  score: number;
}

const minutes = (at: string) => Number(at.slice(0, 2)) * 60 + Number(at.slice(3, 5));

/**
 * Ranks foods by how often, how recently and at what time of day they're eaten.
 * Anything logged in the last three hours is left out.
 */
export function suggest(entries: Entry[], today: string, now: string, limit = 6): Suggestion[] {
  const nowMin = minutes(now);
  const foods = new Map<string, { score: number; amounts: Map<number, number> }>();
  const justEaten = new Set<string>();

  for (const e of entries) {
    if (!e.foodId || !e.amount) continue;
    const age = daysBetween(e.date, today);
    if (age < 0 || age > 90) continue;
    if (age === 0 && e.at && Math.abs(nowMin - minutes(e.at)) < 180) justEaten.add(e.foodId);

    let timeMatch = 0;
    if (e.at) {
      const diff = Math.abs(nowMin - minutes(e.at));
      const hours = Math.min(diff, 1440 - diff) / 60;
      timeMatch = Math.exp(-(hours * hours) / 4.5);
    }
    const weight = 0.5 ** (age / 21) * (0.15 + timeMatch);
    const food = foods.get(e.foodId) ?? { score: 0, amounts: new Map() };
    food.score += weight;
    food.amounts.set(e.amount, (food.amounts.get(e.amount) ?? 0) + weight);
    foods.set(e.foodId, food);
  }

  return [...foods]
    .filter(([id]) => !justEaten.has(id))
    .map(([foodId, f]) => ({
      foodId,
      score: f.score,
      amount: [...f.amounts].sort((a, b) => b[1] - a[1])[0]![0],
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
