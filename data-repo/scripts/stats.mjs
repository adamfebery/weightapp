// Prints the numbers for today's summary, and whether one should be written.
import { pathToFileURL } from 'node:url';
import { addDays, buildStats, daysBetween, PATHS, ukToday, weekStart } from './core.mjs';
import { loadDataset, now, readRecords } from './lib.mjs';

export function summaryPlan() {
  const today = ukToday(now());
  const stats = buildStats(loadDataset(), today);
  const kind = weekStart(today) === today ? 'week' : 'day';
  const date = kind === 'week' ? addDays(today, -7) : addDays(today, -1);
  const id = `${kind}-${date}`;
  const quiet = stats.lastLogged === null ? Infinity : daysBetween(stats.lastLogged, today);
  let reason = '';
  if (readRecords(PATHS.summaries(date))[id]) reason = 'This summary has already been written.';
  else if (quiet > (kind === 'week' ? 7 : 3)) reason = 'Nothing has been logged recently.';
  return { action: reason ? 'skip' : 'write', reason, kind, date, id, stats };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(summaryPlan(), null, 1));
