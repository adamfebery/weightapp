import { normaliseBarcode } from '../core/barcode';
import type { Basis, Nutrients } from '../core/types';

/** A product as found online, before it has been checked against the label. */
export interface Found {
  barcode: string;
  name: string;
  brand: string;
  basis: Basis;
  per100: Nutrients;
  packSize: number | null;
  servingSize: number | null;
  categories: string[];
}

export type LookupResult =
  | { status: 'found'; product: Found }
  | { status: 'missing' }
  | { status: 'error'; message: string };

const FIELDS =
  'code,product_name,product_name_en,brands,quantity,product_quantity,product_quantity_unit,serving_quantity,nutriments,categories_tags';
const BUSY = 'Open Food Facts is busy. Wait a minute and try again.';
const OFFLINE = "Couldn't reach Open Food Facts. Check your connection.";

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : null;
}

export function parseProduct(barcode: string, p: Record<string, any>): Found {
  const n = p.nutriments ?? {};
  const kj = num(n['energy-kj_100g']) ?? num(n['energy_100g']);
  const kcal = num(n['energy-kcal_100g']) ?? (kj === null ? null : kj / 4.184);
  const brand = Array.isArray(p.brands) ? p.brands[0] : p.brands?.split(',')[0];
  const unit = String(p.product_quantity_unit ?? '').toLowerCase();
  const ml = unit ? unit === 'ml' : /\d\s*(ml|cl|l|litres?)\b/i.test(p.quantity ?? '');
  return {
    barcode,
    name: String(p.product_name_en || p.product_name || '').trim(),
    brand: String(brand ?? '').replace(/^xx:/, '').trim(),
    basis: ml ? 'ml' : 'g',
    per100: {
      kcal: kcal === null ? null : Math.round(kcal),
      protein: num(n.proteins_100g),
      carbs: num(n.carbohydrates_100g),
      fat: num(n.fat_100g),
    },
    packSize: num(p.product_quantity) || null,
    servingSize: num(p.serving_quantity) || null,
    categories: Array.isArray(p.categories_tags) ? p.categories_tags : [],
  };
}

export async function lookup(rawCode: string): Promise<LookupResult> {
  const barcode = normaliseBarcode(rawCode);
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${barcode}?fields=${FIELDS}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) return { status: 'missing' };
    if (res.status === 429 || res.status === 503) return { status: 'error', message: BUSY };
    if (!res.ok) return { status: 'error', message: `Lookup failed (${res.status}). Try again.` };
    const body = await res.json();
    return body.product ? { status: 'found', product: parseProduct(barcode, body.product) } : { status: 'missing' };
  } catch {
    return { status: 'error', message: OFFLINE };
  }
}

/** Only called when asked for: the service blocks search-as-you-type. */
export async function searchOnline(query: string): Promise<{ products: Found[]; error?: string }> {
  try {
    const params = new URLSearchParams({ q: query, page_size: '20', langs: 'en' });
    const res = await fetch(`https://search.openfoodfacts.org/search?${params}`, { signal: AbortSignal.timeout(10_000) });
    if (res.status === 429 || res.status === 503) return { products: [], error: BUSY };
    if (!res.ok) return { products: [], error: `Search failed (${res.status}). Try again.` };
    const hits: Record<string, any>[] = (await res.json()).hits ?? [];
    return { products: hits.map((h) => parseProduct(String(h.code), h)).filter((f) => f.name && f.per100.kcal !== null) };
  } catch {
    return { products: [], error: OFFLINE };
  }
}
