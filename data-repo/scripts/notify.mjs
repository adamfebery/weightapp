// Sends each new summary to every phone that has notifications turned on, once.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { live, PATHS } from './core.mjs';
import { dataFiles, now, readRecords, root, writeRecords } from './lib.mjs';

const STATE = 'state/notified.json';
const FRESH_MS = 20 * 3600_000;

export async function notify(send) {
  const file = join(root(), STATE);
  const sent = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
  const due = dataFiles('data/summaries')
    .flatMap((path) => live(readRecords(path)))
    .filter((s) => !sent.includes(s.id) && now().getTime() - Date.parse(s.created) < FRESH_MS);
  const phones = live(readRecords(PATHS.push));
  let delivered = 0;
  for (const summary of due) {
    const payload = JSON.stringify({ title: summary.headline, body: summary.suggestion || summary.body.split('\n')[0], tag: summary.id });
    let retry = false;
    for (const phone of phones) {
      try {
        await send(phone.subscription, payload);
        delivered++;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          const records = readRecords(PATHS.push);
          writeRecords(PATHS.push, { ...records, [phone.id]: { id: phone.id, updated: now().getTime(), deleted: true } });
        } else {
          console.error(`A notification failed (${e.statusCode ?? 'network error'}).`);
          retry = true;
        }
      }
    }
    if (!retry) sent.push(summary.id);
  }
  mkdirSync(join(root(), 'state'), { recursive: true });
  writeFileSync(file, `${JSON.stringify(sent.slice(-60), null, 1)}\n`);
  return { due: due.length, phones: phones.length, delivered };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const library = await import('web-push');
  const webpush = library.default ?? library;
  const config = readRecords(PATHS.config).push;
  if (!process.env.VAPID_PRIVATE_KEY || !config) console.log('Notifications are not set up.');
  else {
    webpush.setVapidDetails(config.subject, config.publicKey, process.env.VAPID_PRIVATE_KEY);
    const r = await notify((subscription, payload) => webpush.sendNotification(subscription, payload, { TTL: 6 * 3600 }));
    console.log(`${r.due} new, ${r.phones} phones, ${r.delivered} delivered`);
  }
}
