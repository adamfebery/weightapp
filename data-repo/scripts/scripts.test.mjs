import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { addDays, dateRange, PATHS } from './core.mjs';
import { importFitness } from './fitness.mjs';
import { loadDataset, readRecords, writeRecords } from './lib.mjs';
import { notify } from './notify.mjs';
import { numbersSummary } from './numbers-summary.mjs';
import { saveSummary } from './save-summary.mjs';
import { summaryPlan } from './stats.mjs';

const at = (iso) => (process.env.WEIGHTAPP_NOW = iso);
beforeEach(() => {
  process.env.WEIGHTAPP_ROOT = mkdtempSync(join(tmpdir(), 'weightapp-'));
  at('2027-03-02T08:07:00Z'); // A Tuesday.
});

function log(date, kcal = 1900) {
  const path = PATHS.log(date);
  const entry = { id: date, updated: 1, date, at: '12:00', foodId: null, name: 'Lunch', amount: null, basis: 'g', kcal, protein: 100, carbs: 150, fat: 60, cost: 350 };
  writeRecords(path, { ...readRecords(path), [date]: entry });
}
const text = { headline: 'Good day', body: 'On target.', suggestion: 'More yogurt.' };

test('plans a daily summary, then skips once saved', () => {
  log('2027-03-01');
  assert.partialDeepStrictEqual(summaryPlan(), { action: 'write', kind: 'day', id: 'day-2027-03-01' });
  const path = saveSummary(text, 'claude');
  assert.equal(readRecords(path)['day-2027-03-01'].headline, 'Good day');
  assert.equal(summaryPlan().action, 'skip');
  assert.throws(() => saveSummary(text, 'claude'), /already/);
});

test('writes a weekly review on Mondays, using UK time', () => {
  dateRange('2027-06-21', '2027-06-27').forEach((d) => log(d));
  at('2027-06-27T23:30:00Z'); // Already Monday in the UK.
  const plan = summaryPlan();
  assert.partialDeepStrictEqual(plan, { kind: 'week', id: 'week-2027-06-21' });
  assert.match(numbersSummary(plan).body, /averaged 1,900 kcal.*7 full days/);
});

test("doesn't nag after days without logging", () => {
  assert.equal(summaryPlan().action, 'skip');
  log('2027-02-20');
  assert.equal(summaryPlan().action, 'skip');
});

test('rejects bad summary text', () => {
  log('2027-03-01');
  assert.throws(() => saveSummary({ ...text, headline: 'x'.repeat(61) }, 'claude'), /limit/);
  assert.throws(() => saveSummary({ headline: 'Hi', body: '' , suggestion: '' }, 'claude'), /empty/);
  assert.throws(() => saveSummary({ headline: 'Hi', body: 'x' }, 'claude'), /suggestion/);
});

/** Answers like the Google Health API, checking each request's shape. */
function fakeGoogle(requests) {
  return async (url, init) => {
    if (url.includes('oauth2')) return Response.json({ access_token: 'temp' });
    assert.equal(init.headers.Authorization, 'Bearer temp');
    if (url.includes('/exercise/')) {
      return Response.json({ dataPoints: url.includes('2027-02-') ? [{ exercise: { exerciseType: 'OUTDOOR_WALK', interval: { startTime: '2027-02-27T10:00:00Z', endTime: '2027-02-27T10:45:00Z', startUtcOffset: '0s' } } }] : [] });
    }
    const body = JSON.parse(init.body);
    requests.push({ url, body });
    const iso = ({ date: d }) => new Date(Date.UTC(d.year, d.month - 1, d.day)).toISOString().slice(0, 10);
    const days = dateRange(iso(body.range.start), addDays(iso(body.range.end), -1));
    assert.ok(days.length <= 14);
    const watch = body.dataSourceFamily.endsWith('google-wearables');
    const value = url.includes('/steps/') ? { steps: { countSum: watch ? '7000' : '8000' } }
      : url.includes('/total-calories/') ? { totalCalories: { kcalSum: 2900.4 } }
      : url.includes('/active-energy-burned/') ? { activeEnergyBurned: { kcalSum: 550 } }
      : { weight: { weightGramsAvg: 90718.5 } };
    const points = days.reverse().map((d) => ({ civilStartTime: { date: { year: +d.slice(0, 4), month: +d.slice(5, 7), day: +d.slice(8) }, time: {} }, ...value }));
    // Split across two pages.
    return Response.json(body.pageToken ? { rollupDataPoints: points.slice(3) } : { rollupDataPoints: points.slice(0, 3), nextPageToken: 'next' });
  };
}

test('imports fitness, backfills once, then only refreshes recent days', async () => {
  const first = [];
  assert.equal(await importFitness(fakeGoogle(first), {}), 84);
  const day = loadDataset().fitness.find((f) => f.id === '2027-02-27');
  assert.partialDeepStrictEqual(day, { steps: 8000, watchSteps: 7000, totalKcal: 2900, activeKcal: 550, weightLb: 200, exercises: [{ type: 'outdoor walk', minutes: 45 }] });
  const second = [];
  assert.equal(await importFitness(fakeGoogle(second), {}), 0);
  assert.ok(second.length < first.length);
});

test('reports Google errors clearly', async () => {
  const revoked = async () => Response.json({ error: 'invalid_grant' }, { status: 400 });
  await assert.rejects(importFitness(revoked, {}), /400: invalid_grant/);
});

test('notifies each phone once and forgets dead subscriptions', async () => {
  log('2027-03-01');
  saveSummary(text, 'claude');
  writeRecords(PATHS.push, { a: { id: 'a', updated: 1, subscription: 'good' }, b: { id: 'b', updated: 1, subscription: 'gone' } });
  const got = [];
  const send = async (sub, payload) => {
    if (sub === 'gone') throw Object.assign(new Error(), { statusCode: 410 });
    got.push(JSON.parse(payload));
  };
  assert.equal((await notify(send)).delivered, 1);
  assert.deepEqual(got, [{ title: 'Good day', body: 'More yogurt.', tag: 'day-2027-03-01' }]);
  assert.equal(readRecords(PATHS.push).b.deleted, true);
  assert.equal((await notify(send)).due, 0);
});

test('tries again after a temporary failure', async () => {
  log('2027-03-01');
  saveSummary(text, 'claude');
  writeRecords(PATHS.push, { a: { id: 'a', updated: 1, subscription: 'x' } });
  await notify(async () => { throw Object.assign(new Error(), { statusCode: 500 }); });
  assert.equal((await notify(async () => {})).delivered, 1);
});

test('stops on a damaged data file', () => {
  log('2027-03-01');
  writeFileSync(join(process.env.WEIGHTAPP_ROOT, 'data/foods.json'), '{oops');
  assert.throws(() => summaryPlan());
});
