import type { Entry } from './types';

/** Quotes a cell. A leading = + - @ is neutralised so a spreadsheet can't run it. */
export function csvCell(value: string | number | null): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function entriesToCsv(entries: Entry[]): string {
  const head = 'Date,Time,Food,Amount,Unit,kcal,Protein g,Carbs g,Fat g,Cost GBP';
  const rows = entries.map((e) =>
    [e.date, e.at, e.name, e.amount, e.amount === null ? '' : e.basis, e.kcal, e.protein, e.carbs, e.fat, e.cost === null ? null : Math.round(e.cost) / 100]
      .map(csvCell).join(','));
  return [head, ...rows].join('\r\n') + '\r\n';
}
