import { normaliseBarcode } from './barcode';

export interface Food {
  barcode: string;
  name: string;
  brand: string;
  packSize: string;
  servingSize: string;
  /** Per 100 g or 100 ml. Null means the source has no value. */
  per100: { kcal: number | null; protein: number | null; carbs: number | null; fat: number | null };
}

export type LookupResult =
  | { status: 'found'; food: Food; cached: boolean }
  | { status: 'missing' }
  | { status: 'error'; message: string };

const KJ_PER_KCAL = 4.184;
const CACHE_KEY = 'foods.v1';
const FIELDS = 'product_name,product_name_en,brands,quantity,serving_size,nutriments';

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function parseProduct(barcode: string, product: Record<string, any>): Food {
  const n = product.nutriments ?? {};
  const kj = num(n['energy-kj_100g']) ?? num(n['energy_100g']);
  return {
    barcode,
    name: product.product_name_en || product.product_name || 'Unnamed product',
    brand: product.brands ?? '',
    packSize: product.quantity ?? '',
    servingSize: product.serving_size ?? '',
    per100: {
      kcal: num(n['energy-kcal_100g']) ?? (kj === null ? null : Math.round(kj / KJ_PER_KCAL)),
      protein: num(n['proteins_100g']),
      carbs: num(n['carbohydrates_100g']),
      fat: num(n['fat_100g']),
    },
  };
}

function readCache(): Record<string, Food> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

export async function lookup(rawCode: string): Promise<LookupResult> {
  const barcode = normaliseBarcode(rawCode);
  const cache = readCache();
  const hit = cache[barcode];
  if (hit) return { status: 'found', food: hit, cached: true };

  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${barcode}?fields=${FIELDS}`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (res.status === 404) return { status: 'missing' };
    if (res.status === 429 || res.status === 503) {
      return { status: 'error', message: 'Open Food Facts is busy. Wait a minute and try again.' };
    }
    if (!res.ok) return { status: 'error', message: `Lookup failed (${res.status}). Try again.` };
    const body = await res.json();
    if (!body.product) return { status: 'missing' };
    const food = parseProduct(barcode, body.product);
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ...cache, [barcode]: food }));
    return { status: 'found', food, cached: false };
  } catch {
    return { status: 'error', message: "Couldn't reach Open Food Facts. Check your connection." };
  }
}
