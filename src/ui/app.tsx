import { useEffect, useRef, useState } from 'preact/hooks';
import { isValidBarcode, normaliseBarcode } from '../core/barcode';
import { addDays, ukToday } from '../core/dates';
import type { Entry, Food, Meal } from '../core/types';
import { lookup } from '../data/off';
import { store } from '../data/store';
import { AddSheet, AmountSheet, draftFrom, FoodSheet, MealSheet, PickSheet, QuickSheet, type Draft } from './food';
import { useRoute, useSyncStatus, useToast } from './hooks';
import { Field, Sheet } from './parts';
import { Scanner } from './scanner';
import { Settings } from './settings';
import { Today, WeighSheet } from './today';
import { Trends } from './trends';

export type SheetState =
  | { type: 'scan' | 'add' | 'copy' | 'saveMeal' | 'weigh' }
  | { type: 'amount'; food: Food; entry?: Entry }
  | { type: 'edit'; draft: Draft }
  | { type: 'quick'; entry?: Entry }
  | { type: 'meal'; meal: Meal };
export type OpenSheet = (sheet: SheetState) => void;

export function App() {
  const route = useRoute();
  const status = useSyncStatus();
  const [date, setDate] = useState(ukToday);
  const [sheet, setSheet] = useState<{ key: number; state: SheetState } | null>(null);
  const open: OpenSheet = (state) => setSheet((s) => ({ key: (s?.key ?? 0) + 1, state }));
  // A sheet that has already been replaced must not close its successor.
  const close = () => setSheet((s) => (s && s.key === sheet?.key ? null : s));

  return (
    <>
      {status.state === 'error' && <p class="banner" role="status">{status.message} <a href="#settings">Sync settings</a></p>}
      {route === 'today' && <Today date={date} setDate={setDate} open={open} />}
      {route === 'trends' && <Trends />}
      {route === 'settings' && <Settings />}
      <nav>
        <a href="#today" aria-current={route === 'today' ? 'page' : undefined} onClick={() => setDate(ukToday())}>Today</a>
        <a href="#trends" aria-current={route === 'trends' ? 'page' : undefined}>Trends</a>
        <a href="#settings" aria-current={route === 'settings' ? 'page' : undefined}>Settings</a>
      </nav>
      {sheet && <ActiveSheet key={sheet.key} state={sheet.state} date={date} open={open} close={close} />}
      <ToastView />
    </>
  );
}

function ActiveSheet({ state, date, open, close }: { state: SheetState; date: string; open: OpenSheet; close: () => void }) {
  switch (state.type) {
    case 'scan': return <ScanSheet open={open} close={close} />;
    case 'add': return <AddSheet date={date} open={open} close={close} />;
    case 'copy': return <PickSheet mode="copy" from={addDays(date, -1)} date={date} close={close} />;
    case 'saveMeal': return <PickSheet mode="meal" from={date} date={date} close={close} />;
    case 'weigh': return <WeighSheet close={close} />;
    case 'amount': return <AmountSheet food={state.food} entry={state.entry} date={date} open={open} close={close} />;
    case 'edit': return <FoodSheet draft={state.draft} open={open} close={close} />;
    case 'quick': return <QuickSheet date={date} entry={state.entry} close={close} />;
    case 'meal': return <MealSheet meal={state.meal} date={date} close={close} />;
  }
}

function ScanSheet({ open, close }: { open: OpenSheet; close: () => void }) {
  const [code, setCode] = useState('');
  const [found, setFound] = useState<string | null>(null);
  const [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);

  async function find(raw: string) {
    const barcode = normaliseBarcode(raw);
    const mine = store.dataset().foods.find((f) => f.barcode === barcode);
    if (mine) return open({ type: 'amount', food: mine });
    setFound(barcode);
    setError('');
    const result = await lookup(barcode);
    if (!alive.current) return;
    if (result.status === 'found') open({ type: 'edit', draft: draftFrom(result.product) });
    else if (result.status === 'missing') open({ type: 'edit', draft: { barcode } });
    else setError(result.message);
  }

  return (
    <Sheet title="Scan a barcode" onClose={close}>
      {found && !error && <p aria-live="polite">Looking up {found}…</p>}
      {found && error && (
        <>
          <p class="warning" role="alert">{error}</p>
          <div class="row">
            <button type="button" onClick={() => find(found)}>Try again</button>
            <button type="button" onClick={() => open({ type: 'edit', draft: { barcode: found } })}>Copy from the label</button>
          </div>
        </>
      )}
      {!found && <Scanner onScan={find} />}
      {!found && (
        <form class="search" onSubmit={(e) => {
          e.preventDefault();
          if (isValidBarcode(normaliseBarcode(code))) void find(code);
          else setError("That isn't a valid barcode. Check the 8, 12 or 13 digits.");
        }}>
          <Field label="Or type the number" numeric value={code} onInput={setCode} />
          <button>Look up</button>
          {error && <p class="warning" role="alert">{error}</p>}
        </form>
      )}
    </Sheet>
  );
}

function ToastView() {
  const { toast, dismiss } = useToast();
  return (
    <div class="toast" role="status">
      {toast && (
        <p>
          {toast.text}
          {toast.action && <button type="button" onClick={() => { toast.action!.run(); dismiss(); }}>{toast.action.label}</button>}
        </p>
      )}
    </div>
  );
}
