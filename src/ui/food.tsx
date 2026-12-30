import { useMemo, useState } from 'preact/hooks';
import { ukToday } from '../core/dates';
import { PATHS } from '../core/docs';
import { labelWarnings, portionOf, pounds } from '../core/nutrition';
import type { Basis, Entry, Food, Meal } from '../core/types';
import { addEntries, deleteEntry, deleteFood, deleteMeal, entryFor, saveEntry, saveFood, saveMeal } from '../data/actions';
import { searchOnline, type Found } from '../data/off';
import { store } from '../data/store';
import { asText, parseNum, toast, useData } from './hooks';
import { Field, Select, Sheet } from './parts';
import type { OpenSheet } from './app';

/** What the food form starts from: a saved food, an online match or a blank. */
export type Draft = Partial<Omit<Food, 'updated'>> & { servingSize?: number | null; categories?: string[] };

export const draftFrom = (p: Found): Draft => ({ ...p });

const amountText = (food: Pick<Food, 'unit' | 'basis'>, amount: number) => {
  if (!food.unit) return `${amount} ${food.basis}`;
  const count = Math.round((amount / food.unit.size) * 100) / 100;
  return `${count} ${food.unit.name}${count === 1 || food.unit.name.endsWith('s') ? '' : 's'}`;
};
export const describeAmount = (entry: Pick<Entry, 'amount' | 'basis' | 'foodId'>, foods: Map<string, Food>) => {
  if (entry.amount === null) return '';
  return amountText({ unit: foods.get(entry.foodId ?? '')?.unit ?? null, basis: entry.basis }, entry.amount);
};

export function AmountSheet({ food, entry, date, amount, open, close }: {
  food: Food; entry?: Entry; date: string; amount?: number; open: OpenSheet; close: () => void;
}) {
  const start = entry?.amount ?? amount ?? food.portion;
  const [inUnits, setInUnits] = useState(food.unit !== null);
  const [text, setText] = useState(asText(food.unit ? Math.round((start / food.unit.size) * 100) / 100 : start));
  const size = inUnits && food.unit ? food.unit.size : 1;
  const typed = parseNum(text);
  const grams = typed === null ? null : Math.round(typed * size * 10) / 10;
  const p = grams === null ? null : portionOf(food, grams);
  const [keep, setKeep] = useState(false);

  const setGrams = (g: number) => setText(asText(Math.round((g / size) * 100) / 100));
  function submit(e: Event) {
    e.preventDefault();
    if (!grams || !p) return;
    if (keep) saveFood({ ...food, portion: grams });
    if (entry) {
      saveEntry({ ...entry, amount: grams, kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat, cost: p.cost });
      toast(`Updated ${food.name}`);
    } else addEntries([entryFor(food, grams, date)]);
    close();
  }

  return (
    <Sheet title={food.name} onClose={close}>
      <form onSubmit={submit}>
        <div class="pair">
          <Field label="Amount" numeric autoFocus value={text} onInput={setText} suffix={inUnits ? undefined : food.basis} />
          {food.unit && (
            <Select
              label="Measured in"
              value={inUnits ? 'unit' : 'basis'}
              options={[
                { value: 'unit', label: `${food.unit.name} (${food.unit.size} ${food.basis})` },
                { value: 'basis', label: food.basis === 'g' ? 'grams' : 'millilitres' },
              ]}
              onChange={(v) => {
                const g = grams ?? food.portion;
                const next = v === 'unit';
                setInUnits(next);
                setText(asText(Math.round((g / (next ? food.unit!.size : 1)) * 100) / 100));
              }}
            />
          )}
        </div>
        <div class="chips">
          <button type="button" onClick={() => setGrams(food.portion)}>Usual</button>
          {food.packSize && <button type="button" onClick={() => setGrams(food.packSize! / 2)}>Half pack</button>}
          {food.packSize && <button type="button" onClick={() => setGrams(food.packSize!)}>Whole pack</button>}
        </div>
        <p class="result" aria-live="polite">
          <strong>{p ? p.kcal : 0} kcal</strong>
          <span>
            {p && `${p.protein ?? '?'} g protein, ${p.carbs ?? '?'} g carbs, ${p.fat ?? '?'} g fat`}
          </span>
          <span>{p && (p.cost === null ? 'No price saved' : pounds(p.cost))}</span>
        </p>
        {grams !== null && grams > 0 && grams !== food.portion && (
          <label class="check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.currentTarget.checked)} /> Make this my usual amount</label>
        )}
        <button class="primary" disabled={!grams}>{entry ? 'Save' : 'Add to log'}</button>
        <div class="row">
          <button type="button" class="quiet" onClick={() => open({ type: 'edit', draft: food })}>Edit food or price</button>
          {entry && <button type="button" class="quiet danger" onClick={() => { deleteEntry(entry); close(); }}>Delete</button>}
        </div>
      </form>
    </Sheet>
  );
}

export function FoodSheet({ draft, open, close }: { draft: Draft; open: OpenSheet; close: () => void }) {
  const saved = draft.id !== undefined;
  const [name, setName] = useState(draft.name ?? '');
  const [brand, setBrand] = useState(draft.brand ?? '');
  const [basis, setBasis] = useState<Basis>(draft.basis ?? 'g');
  const [kcal, setKcal] = useState(asText(draft.per100?.kcal));
  const [protein, setProtein] = useState(asText(draft.per100?.protein));
  const [carbs, setCarbs] = useState(asText(draft.per100?.carbs));
  const [fat, setFat] = useState(asText(draft.per100?.fat));
  const [pack, setPack] = useState(asText(draft.packSize));
  const [price, setPrice] = useState(draft.price ? (draft.price / 100).toFixed(2) : '');
  const [unitName, setUnitName] = useState(draft.unit?.name ?? (draft.servingSize ? 'serving' : ''));
  const [unitSize, setUnitSize] = useState(asText(draft.unit?.size ?? draft.servingSize));
  const [portion, setPortion] = useState(asText(draft.portion ?? draft.servingSize ?? 100));

  const per100 = { kcal: parseNum(kcal), protein: parseNum(protein), carbs: parseNum(carbs), fat: parseNum(fat) };
  const warnings = kcal === '' && !draft.per100 ? [] : labelWarnings(per100, basis, draft.categories);
  const ready = name.trim() !== '' && per100.kcal !== null && Boolean(parseNum(portion));

  function submit(e: Event) {
    e.preventDefault();
    if (!ready) return;
    const pence = parseNum(price);
    const newPrice = pence ? Math.round(pence * 100) : null;
    const size = parseNum(unitSize);
    const prices = draft.prices ?? [];
    const food: Omit<Food, 'updated'> = {
      id: draft.id ?? (draft.barcode ? `bc-${draft.barcode}` : crypto.randomUUID()),
      name: name.trim(), brand: brand.trim(), basis, per100,
      ...(draft.barcode ? { barcode: draft.barcode } : {}),
      packSize: parseNum(pack) || null,
      unit: unitName.trim() && size ? { name: unitName.trim(), size } : null,
      portion: parseNum(portion)!,
      price: newPrice,
      prices: newPrice && newPrice !== draft.price
        ? [...prices.filter((x) => x.date !== ukToday()), { date: ukToday(), price: newPrice }]
        : prices,
    };
    saveFood(food);
    if (saved) toast(`Saved ${food.name}`);
    open({ type: 'amount', food: { ...food, updated: 0 } });
  }

  return (
    <Sheet title={saved ? 'Edit food' : draft.name ? 'Check the label' : 'New food'} onClose={close}>
      <form onSubmit={submit}>
        {!saved && draft.name && <p>Compare these with the packet. You only need to do this once.</p>}
        {!saved && draft.barcode && !draft.name && <p>Barcode {draft.barcode} isn't in Open Food Facts. Copy the label once and it's saved for next time.</p>}
        {warnings.map((w) => <p class="warning" key={w}>{w}</p>)}
        <Field label="Name" value={name} onInput={setName} required autoFocus={!draft.name} />
        <Field label="Brand (optional)" value={brand} onInput={setBrand} />
        <fieldset>
          <legend>Per 100 {basis}</legend>
          <div class="pair">
            <Field label="Calories" numeric required value={kcal} onInput={setKcal} suffix="kcal" />
            <Select label="Sold by" value={basis} options={[{ value: 'g', label: 'Weight (g)' }, { value: 'ml', label: 'Volume (ml)' }]} onChange={setBasis} />
          </div>
          <div class="trio">
            <Field label="Protein" numeric value={protein} onInput={setProtein} suffix="g" />
            <Field label="Carbs" numeric value={carbs} onInput={setCarbs} suffix="g" />
            <Field label="Fat" numeric value={fat} onInput={setFat} suffix="g" />
          </div>
        </fieldset>
        <fieldset>
          <legend>Pack and price</legend>
          <div class="pair">
            <Field label="Pack size" numeric value={pack} onInput={setPack} suffix={basis} />
            <Field label="Pack price" numeric value={price} onInput={setPrice} prefix="£" />
          </div>
        </fieldset>
        <fieldset>
          <legend>How you eat it</legend>
          <div class="pair">
            <Field label="Counted in (optional)" value={unitName} onInput={setUnitName} hint="Such as slice or biscuit" />
            <Field label="Size of one" numeric value={unitSize} onInput={setUnitSize} suffix={basis} />
          </div>
          <Field label="Usual amount" numeric required value={portion} onInput={setPortion} suffix={basis} />
        </fieldset>
        <button class="primary" disabled={!ready}>{saved ? 'Save food' : 'Save and choose amount'}</button>
        {saved && (
          <button type="button" class="quiet danger" onClick={() => {
            const { id } = draft;
            deleteFood(id!);
            toast(`Deleted ${draft.name}`, { label: 'Undo', run: () => saveFood(draft as Food) });
            close();
          }}>Delete food</button>
        )}
      </form>
    </Sheet>
  );
}

type UkFood = [name: string, kcal: number, protein: number | null, carbs: number | null, fat: number | null, drink: 0 | 1];
let ukFoods: Promise<UkFood[]> | null = null;
const loadUkFoods = () => (ukFoods ??= fetch(`${import.meta.env.BASE_URL}cofid.json`).then((r) => r.json()).catch(() => {
  ukFoods = null;
  return [];
}));

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9£%]+/).filter(Boolean);
/** Every typed word must start a word in the name. Shorter names come first. */
export function matches<T>(items: T[], query: string, name: (item: T) => string, limit: number): T[] {
  const wanted = words(query);
  if (wanted.length === 0) return [];
  return items
    .filter((item) => {
      const have = words(name(item));
      return wanted.every((w) => have.some((h) => h.startsWith(w)));
    })
    .sort((a, b) => Number(words(name(b))[0]?.startsWith(wanted[0]!)) - Number(words(name(a))[0]?.startsWith(wanted[0]!)) || name(a).length - name(b).length)
    .slice(0, limit);
}

export function AddSheet({ date, open, close }: { date: string; open: OpenSheet; close: () => void }) {
  const data = useData();
  const meals = store.list<Meal>(PATHS.meals);
  const [query, setQuery] = useState('');
  const [uk, setUk] = useState<UkFood[]>([]);
  const [online, setOnline] = useState<{ query: string; products: Found[]; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useMemo(() => void loadUkFoods().then(setUk), []);

  const recent = useMemo(() => {
    const last = new Map<string, string>();
    for (const e of data.entries) if (e.foodId) last.set(e.foodId, [last.get(e.foodId) ?? '', `${e.date} ${e.at ?? ''}`].sort()[1]!);
    return [...data.foods].sort((a, b) => (last.get(b.id) ?? '').localeCompare(last.get(a.id) ?? '')).slice(0, 30);
  }, [data]);
  const mine = query ? matches(data.foods, query, (f) => `${f.name} ${f.brand}`, 20) : recent;
  const mealHits = query ? matches(meals, query, (m) => m.name, 5) : meals;
  const basics = matches(uk, query, (f) => f[0], 15);

  async function search(e: Event) {
    e.preventDefault();
    if (!query.trim() || busy) return;
    setBusy(true);
    setOnline({ query, ...(await searchOnline(query.trim())) });
    setBusy(false);
  }

  return (
    <Sheet title="Add food" onClose={close}>
      <form onSubmit={search} class="search">
        <Field label="Search" value={query} onInput={setQuery} autoFocus />
        <button disabled={!query.trim() || busy}>{busy ? 'Searching…' : 'Search online'}</button>
      </form>
      <div class="chips">
        <button type="button" onClick={() => open({ type: 'quick' })}>Just calories</button>
        <button type="button" onClick={() => open({ type: 'edit', draft: { name: '' } })}>New food</button>
        <button type="button" onClick={() => open({ type: 'copy' })}>Copy day before</button>
      </div>

      {mealHits.length > 0 && <List title="Meals">
        {mealHits.map((m) => <Item key={m.id} name={m.name} detail={`${m.items.length} items`} onPick={() => open({ type: 'meal', meal: m })} />)}
      </List>}
      {mine.length > 0 && <List title={query ? 'Your foods' : 'Recent'}>
        {mine.map((f) => (
          <Item key={f.id} name={f.name} detail={[f.brand, amountText(f, f.portion)].filter(Boolean).join(', ')}
            kcal={portionOf(f, f.portion).kcal} onPick={() => open({ type: 'amount', food: f })} />
        ))}
      </List>}
      {online && online.query === query && <List title="Open Food Facts">
        {online.error && <p class="warning">{online.error}</p>}
        {!online.error && online.products.length === 0 && <p>Nothing found. Try fewer words, or add it as a new food.</p>}
        {online.products.map((p) => (
          <Item key={p.barcode} name={p.name} detail={[p.brand, 'per 100 ' + p.basis].filter(Boolean).join(', ')} kcal={p.per100.kcal ?? 0}
            onPick={() => open({ type: 'edit', draft: draftFrom(p) })} />
        ))}
      </List>}
      {basics.length > 0 && <List title="UK basics">
        {basics.map(([name, kcal, protein, carbs, fat, drink]) => (
          <Item key={name} name={name} detail={`per 100 ${drink ? 'ml' : 'g'}`} kcal={kcal}
            onPick={() => open({ type: 'edit', draft: { name, basis: drink ? 'ml' : 'g', per100: { kcal, protein, carbs, fat } } })} />
        ))}
      </List>}
      {!query && mine.length === 0 && <p>Scan a barcode or search to add your first food. It'll be here next time.</p>}
    </Sheet>
  );
}

function List({ title, children }: { title: string; children: preact.ComponentChildren }) {
  return <section class="list"><h3>{title}</h3>{children}</section>;
}
function Item({ name, detail, kcal, onPick }: { name: string; detail: string; kcal?: number; onPick: () => void }) {
  return (
    <button type="button" class="item" onClick={onPick}>
      <span><b>{name}</b><small>{detail}</small></span>
      {kcal !== undefined && <span class="num">{kcal}</span>}
    </button>
  );
}

export function QuickSheet({ date, entry, close }: { date: string; entry?: Entry; close: () => void }) {
  const [name, setName] = useState(entry?.name ?? '');
  const [kcal, setKcal] = useState(asText(entry?.kcal));
  const [protein, setProtein] = useState(asText(entry?.protein));
  const [cost, setCost] = useState(entry?.cost ? (entry.cost / 100).toFixed(2) : '');
  const calories = parseNum(kcal);
  function submit(e: Event) {
    e.preventDefault();
    if (calories === null) return;
    const price = parseNum(cost);
    const blank = entryFor({ id: '', updated: 0, name: '', brand: '', basis: 'g', per100: { kcal: 0, protein: null, carbs: null, fat: null }, packSize: null, unit: null, portion: 0, price: null, prices: [] }, 0, date);
    const next = {
      ...(entry ?? blank), foodId: entry?.foodId ?? null, amount: entry?.amount ?? null, name: name.trim() || 'Quick calories',
      kcal: Math.round(calories), protein: parseNum(protein), cost: price === null ? null : Math.round(price * 100),
    };
    if (entry) saveEntry(next);
    else addEntries([next]);
    close();
  }
  return (
    <Sheet title={entry ? 'Edit entry' : 'Just calories'} onClose={close}>
      <form onSubmit={submit}>
        <Field label="What was it?" value={name} onInput={setName} hint="Such as pub lunch" />
        <div class="trio">
          <Field label="Calories" numeric required value={kcal} onInput={setKcal} suffix="kcal" />
          <Field label="Protein" numeric value={protein} onInput={setProtein} suffix="g" />
          <Field label="Cost" numeric value={cost} onInput={setCost} prefix="£" />
        </div>
        <button class="primary" disabled={calories === null}>{entry ? 'Save' : 'Add to log'}</button>
        {entry && <button type="button" class="quiet danger" onClick={() => { deleteEntry(entry); close(); }}>Delete</button>}
      </form>
    </Sheet>
  );
}

/** Tick-list of a day's entries, used to copy a day or save a meal. */
export function PickSheet({ mode, from, date, close }: { mode: 'copy' | 'meal'; from: string; date: string; close: () => void }) {
  const data = useData();
  const list = data.entries.filter((e) => e.date === from && (mode === 'copy' || e.foodId));
  const [off, setOff] = useState<Set<string>>(new Set());
  const [name, setName] = useState('');
  const chosen = list.filter((e) => !off.has(e.id));
  function submit(e: Event) {
    e.preventDefault();
    if (mode === 'copy') {
      addEntries(chosen.map(({ updated: _u, ...x }) => ({ ...x, id: crypto.randomUUID(), date })));
    } else {
      saveMeal({ id: crypto.randomUUID(), name: name.trim(), items: chosen.map((x) => ({ foodId: x.foodId!, amount: x.amount! })) });
      toast(`Saved ${name.trim()}`);
    }
    close();
  }
  return (
    <Sheet title={mode === 'copy' ? 'Copy the day before' : 'Save as a meal'} onClose={close}>
      <form onSubmit={submit}>
        {list.length === 0 && <p>{mode === 'copy' ? 'Nothing was logged the day before.' : 'Log some saved foods first, then save them as a meal.'}</p>}
        {mode === 'meal' && list.length > 0 && <Field label="Meal name" value={name} onInput={setName} autoFocus />}
        {list.map((e) => (
          <label class="check" key={e.id}>
            <input type="checkbox" checked={!off.has(e.id)} onChange={() => {
              const next = new Set(off);
              if (!next.delete(e.id)) next.add(e.id);
              setOff(next);
            }} />
            <span>{e.name}</span><span class="num">{e.kcal}</span>
          </label>
        ))}
        {list.length > 0 && (
          <button class="primary" disabled={chosen.length === 0 || (mode === 'meal' && !name.trim())}>
            {mode === 'copy' ? `Add ${chosen.length} ${chosen.length === 1 ? 'item' : 'items'}` : 'Save meal'}
          </button>
        )}
      </form>
    </Sheet>
  );
}

export function MealSheet({ meal, date, close }: { meal: Meal; date: string; close: () => void }) {
  const data = useData();
  const items = meal.items.flatMap((i) => {
    const food = data.foods.find((f) => f.id === i.foodId);
    return food ? [{ food, amount: i.amount }] : [];
  });
  const missing = meal.items.length - items.length;
  return (
    <Sheet title={meal.name} onClose={close}>
      {items.map((i) => (
        <div class="line" key={i.food.id}><span>{i.food.name}<small>{amountText(i.food, i.amount)}</small></span><span class="num">{portionOf(i.food, i.amount).kcal}</span></div>
      ))}
      {missing > 0 && <p class="warning">{missing} deleted {missing === 1 ? 'food is' : 'foods are'} left out.</p>}
      <button type="button" class="primary" disabled={items.length === 0} onClick={() => { addEntries(items.map((i) => entryFor(i.food, i.amount, date))); close(); }}>Add to log</button>
      <button type="button" class="quiet danger" onClick={() => {
        deleteMeal(meal.id);
        toast(`Deleted ${meal.name}`, { label: 'Undo', run: () => saveMeal(meal) });
        close();
      }}>Delete meal</button>
    </Sheet>
  );
}
