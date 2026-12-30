import { useState } from 'preact/hooks';
import { isValidBarcode, normaliseBarcode } from './barcode';
import { lookup, type LookupResult } from './food';
import { Scanner } from './scanner';

interface Result {
  code: string;
  scanMs: number | null;
  lookupMs: number;
  outcome: LookupResult;
}

const show = (value: number | null, unit = '') => (value === null ? 'No data' : `${value}${unit}`);

export function App() {
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedError, setTypedError] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  async function find(code: string, scanMs: number | null) {
    setScanning(false);
    setResult(null);
    setBusy(true);
    const startedAt = performance.now();
    const outcome = await lookup(code);
    setResult({ code, scanMs, lookupMs: Math.round(performance.now() - startedAt), outcome });
    setBusy(false);
  }

  function submit(event: Event) {
    event.preventDefault();
    const code = normaliseBarcode(typed);
    if (!isValidBarcode(code)) {
      setTypedError("That isn't a valid barcode. Check the 8, 12 or 13 digits.");
      return;
    }
    setTypedError('');
    find(code, null);
  }

  return (
    <main>
      <header>
        <h1>Scanner test</h1>
        <p>Scan food from your cupboard and check it against the label.</p>
      </header>

      {scanning ? (
        <Scanner onScan={find} onCancel={() => setScanning(false)} />
      ) : (
        <button type="button" class="primary" disabled={busy} onClick={() => setScanning(true)}>
          {result ? 'Scan another' : 'Scan a barcode'}
        </button>
      )}

      <div aria-live="polite">
        {busy && <p class="notice">Looking it up…</p>}
        {result && !scanning && <ResultCard result={result} />}
      </div>

      {!scanning && (
        <form onSubmit={submit}>
          <label for="code">Or type the number</label>
          <div class="row">
            <input
              id="code"
              inputMode="numeric"
              autocomplete="off"
              value={typed}
              onInput={(e) => setTyped(e.currentTarget.value)}
            />
            <button type="submit" disabled={busy}>Look up</button>
          </div>
          {typedError && <p class="error" role="alert">{typedError}</p>}
        </form>
      )}

      <footer>
        Food data from <a href="https://world.openfoodfacts.org">Open Food Facts</a> (ODbL). Build {__BUILD__}
      </footer>
    </main>
  );
}

function ResultCard({ result }: { result: Result }) {
  const { code, scanMs, lookupMs, outcome } = result;
  const timing = `${scanMs === null ? '' : `Scanned in ${(scanMs / 1000).toFixed(1)} s. `}Looked up in ${(lookupMs / 1000).toFixed(1)} s.`;

  if (outcome.status === 'error') return <p class="notice" role="alert">{outcome.message}</p>;
  if (outcome.status === 'missing') {
    return (
      <section class="card">
        <h2>Not in the database</h2>
        <p>Barcode {code} was read correctly, but Open Food Facts doesn't have it.</p>
        <p class="meta">{timing}</p>
      </section>
    );
  }

  const { food, cached } = outcome;
  return (
    <section class="card">
      <h2>{food.name}</h2>
      <p>{[food.brand, food.packSize].filter(Boolean).join(', ')}</p>
      <p class="kcal"><strong>{show(food.per100.kcal)}</strong> kcal per 100 g or ml</p>
      <dl>
        <div><dt>Protein</dt><dd>{show(food.per100.protein, ' g')}</dd></div>
        <div><dt>Carbs</dt><dd>{show(food.per100.carbs, ' g')}</dd></div>
        <div><dt>Fat</dt><dd>{show(food.per100.fat, ' g')}</dd></div>
      </dl>
      <p>Serving: {food.servingSize || 'not listed'}</p>
      <p class="meta">Barcode {code}. {cached ? 'Loaded from this phone.' : timing}</p>
    </section>
  );
}
