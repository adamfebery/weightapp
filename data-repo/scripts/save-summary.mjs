// Saves a summary. Reads {"headline","body","suggestion"} as JSON from a file.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PATHS } from './core.mjs';
import { now, readRecords, writeRecords } from './lib.mjs';
import { summaryPlan } from './stats.mjs';

const LIMITS = { headline: 60, body: 1800, suggestion: 300 };

export function saveSummary(text, source) {
  const plan = summaryPlan();
  if (plan.action === 'skip') throw new Error(plan.reason);
  for (const [key, max] of Object.entries(LIMITS)) {
    if (typeof text[key] !== 'string') throw new Error(`"${key}" must be text.`);
    if (key !== 'suggestion' && !text[key].trim()) throw new Error(`"${key}" is empty.`);
    if (text[key].length > max) throw new Error(`"${key}" is ${text[key].length} characters. The limit is ${max}.`);
  }
  const path = PATHS.summaries(plan.date);
  const record = {
    id: plan.id, updated: now().getTime(), kind: plan.kind, date: plan.date, created: now().toISOString(),
    headline: text.headline.trim(), body: text.body.trim(), suggestion: text.suggestion.trim(), source,
  };
  writeRecords(path, { ...readRecords(path), [plan.id]: record });
  return path;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(`Saved ${saveSummary(JSON.parse(readFileSync(process.argv[2], 'utf8')), 'claude')}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
