// Backup for mornings when Claude's summary didn't arrive. Numbers only.
import { pathToFileURL } from 'node:url';
import { pounds } from './core.mjs';
import { saveSummary } from './save-summary.mjs';
import { summaryPlan } from './stats.mjs';

const n = (value) => Math.round(value).toLocaleString('en-GB');

export function numbersSummary({ kind, stats }) {
  const lines = [];
  let headline;
  if (kind === 'week') {
    const w = stats.lastWeek;
    headline = 'Your week in numbers';
    lines.push(w.averageKcal === null ? 'No full days were logged.' : `You averaged ${n(w.averageKcal)} kcal and ${w.averageProtein} g of protein over ${w.completeDays} full days.`);
    lines.push(`You spent ${pounds(w.spendPence)}.`);
  } else {
    const { totals, logged } = stats.yesterday;
    headline = logged ? `${n(totals.kcal)} kcal yesterday` : 'Nothing logged yesterday';
    if (logged) {
      const left = stats.target ? stats.target.kcal - totals.kcal : null;
      if (left !== null) lines.push(left >= 0 ? `That's ${n(left)} under your target.` : `That's ${n(-left)} over your target.`);
      lines.push(`${totals.protein} g protein, ${totals.carbs} g carbs, ${totals.fat} g fat. You spent ${pounds(totals.cost)}.`);
    } else lines.push('You can still add it by going back a day in the app.');
  }
  const { trendLb, changePerWeekLb: change } = stats.weight;
  if (trendLb !== null) {
    lines.push(`Your weight trend is ${trendLb} lb${change === null ? '' : `, ${change <= 0 ? 'down' : 'up'} ${Math.abs(change)} lb a week`}.`);
  }
  return { headline, body: lines.join('\n'), suggestion: '' };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const plan = summaryPlan();
  if (plan.action === 'skip') console.log(plan.reason);
  else console.log(`Saved ${saveSummary(numbersSummary(plan), 'numbers')}`);
}
