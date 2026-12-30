import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isValidBarcode, normaliseBarcode } from './barcode';
import { lookup, parseProduct } from './food';

describe('barcodes', () => {
  it('accepts valid EAN-13, UPC-A and EAN-8 codes', () => {
    expect(isValidBarcode('5000157024671')).toBe(true);
    expect(isValidBarcode('036000291452')).toBe(true);
    expect(isValidBarcode('96385074')).toBe(true);
  });
  it('rejects misreads and wrong lengths', () => {
    expect(isValidBarcode('5000157024672')).toBe(false);
    expect(isValidBarcode('12345')).toBe(false);
    expect(isValidBarcode('50001570246a1')).toBe(false);
  });
  it('stores UPC-A as EAN-13', () => {
    expect(normaliseBarcode('036000 291452')).toBe('0036000291452');
    expect(normaliseBarcode('96385074')).toBe('96385074');
  });
});

describe('parseProduct', () => {
  it('converts kJ when kcal is missing', () => {
    expect(parseProduct('1', { nutriments: { 'energy-kj_100g': 418.4 } }).per100.kcal).toBe(100);
  });
  it('keeps a real zero but reports missing values as null', () => {
    const { per100 } = parseProduct('1', { nutriments: { 'energy-kcal_100g': 0, fat_100g: '' } });
    expect(per100.kcal).toBe(0);
    expect(per100.fat).toBeNull();
    expect(per100.protein).toBeNull();
  });
});

describe('lookup', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('fetches once, then uses the saved copy', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ product: { product_name: 'Beans', nutriments: { 'energy-kcal_100g': 81 } } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await lookup('5000157024671')).toMatchObject({ status: 'found', cached: false });
    expect(await lookup('5000157024671')).toMatchObject({ status: 'found', cached: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('separates missing products from failures', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
    expect((await lookup('5000157024671')).status).toBe('missing');
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    expect((await lookup('5000157024671')).status).toBe('error');
    vi.stubGlobal('fetch', async () => { throw new TypeError('offline'); });
    expect((await lookup('5000157024671')).status).toBe('error');
  });
});
