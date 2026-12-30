import { PATHS } from '../core/docs';
import { ukTime, ukToday } from '../core/dates';
import { portionOf } from '../core/nutrition';
import type { Entry, Food, Meal, Profile, WeighIn } from '../core/types';
import { store } from './store';
import { toast } from '../ui/hooks';

type Draft<T> = Omit<T, 'updated'>;
const put = <T extends { id: string }>(path: string, ...recs: T[]) => store.put(path, ...(recs as never[]));

export function entryFor(food: Food, amount: number, date: string): Draft<Entry> {
  const p = portionOf(food, amount);
  return {
    id: crypto.randomUUID(), date, at: date === ukToday() ? ukTime() : null,
    foodId: food.id, name: food.name, amount, basis: food.basis,
    kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat, cost: p.cost,
  };
}

/** Adds to the log and offers an undo. All entries must share a date. */
export function addEntries(entries: Draft<Entry>[]) {
  if (entries.length === 0) return;
  const path = PATHS.log(entries[0]!.date);
  put(path, ...entries);
  toast(entries.length === 1 ? `Added ${entries[0]!.name}` : `Added ${entries.length} items`, {
    label: 'Undo',
    run: () => entries.forEach((e) => store.remove(path, e.id)),
  });
}

export const saveEntry = (entry: Draft<Entry>) => put(PATHS.log(entry.date), entry);

export function deleteEntry(entry: Entry) {
  store.remove(PATHS.log(entry.date), entry.id);
  toast(`Deleted ${entry.name}`, { label: 'Undo', run: () => saveEntry(entry) });
}

export const saveFood = (food: Draft<Food>) => put(PATHS.foods, food);
export const deleteFood = (id: string) => store.remove(PATHS.foods, id);
export const saveMeal = (meal: Draft<Meal>) => put(PATHS.meals, meal);
export const deleteMeal = (id: string) => store.remove(PATHS.meals, id);
export const saveWeight = (w: Draft<WeighIn>) => put(PATHS.weights, w);
export const saveProfile = (p: Draft<Profile>) => put(PATHS.profile, p);
export const setPartial = (date: string, partial: boolean) => put(PATHS.days, { id: date, partial });
