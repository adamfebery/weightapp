import { datasetFrom, live, mergeRecords, type Records } from '../core/docs';
import type { Dataset, Rec } from '../core/types';
import { clearDocs, loadDocs, saveDoc, type Doc } from './idb';

const docs = new Map<string, Doc>();
const listeners = new Set<() => void>();
/** Keeps other open copies of the app, such as a browser tab, in step. */
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('weightapp');
let version = 0;
let cached: { version: number; data: Dataset } | null = null;
let onLocalChange: () => void = () => {};

export const store = {
  async load() {
    if (channel) channel.onmessage = (e: MessageEvent<Doc | 'wiped'>) => receive(e.data);
    for (const doc of await loadDocs()) docs.set(doc.path, doc);
    changed();
  },
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
  version: () => version,
  onLocalChange(fn: () => void) {
    onLocalChange = fn;
  },

  doc: (path: string) => docs.get(path),
  paths: () => [...docs.keys()],
  dirtyPaths: () => [...docs.values()].filter((d) => d.dirty).map((d) => d.path),
  list: <T extends Rec>(path: string) => live<T>(docs.get(path)?.records),
  listAll: <T extends Rec>(prefix: string) =>
    [...docs.values()].filter((d) => d.path.startsWith(prefix)).flatMap((d) => live<T>(d.records)),

  dataset(): Dataset {
    if (cached?.version !== version) {
      cached = { version, data: datasetFrom([...docs.values()].map((d) => [d.path, d.records])) };
    }
    return cached.data;
  },

  /** Saves records on this device and queues them for sync. */
  put(path: string, ...records: (Omit<Rec, 'updated'> & Record<string, unknown>)[]) {
    const doc = docs.get(path) ?? { path, records: {}, sha: null, dirty: false };
    const next: Records = { ...doc.records };
    for (const r of records) {
      // Always newer than the version it replaces, even if a clock is wrong.
      next[r.id] = { ...r, updated: Math.max(Date.now(), (next[r.id]?.updated ?? 0) + 1) };
    }
    replace({ ...doc, records: next, dirty: true });
    onLocalChange();
  },
  remove(path: string, id: string) {
    store.put(path, { id, deleted: true });
  },

  /** Takes in a copy from GitHub without losing newer local changes. */
  mergeRemote(path: string, records: Records, sha: string) {
    const doc = docs.get(path);
    replace({ path, sha, dirty: doc?.dirty ?? false, records: doc ? mergeRecords(doc.records, records) : records });
  },
  /** Marks a file as synced, unless it changed again while uploading. */
  markSynced(path: string, sent: Records, sha: string) {
    const doc = docs.get(path);
    if (doc) replace({ ...doc, sha, dirty: doc.records !== sent });
  },
  /** Used when disconnecting. Moving to another repo also queues everything for upload. */
  forgetVersions(uploadAll: boolean) {
    for (const doc of [...docs.values()]) replace({ ...doc, sha: null, dirty: doc.dirty || uploadAll });
  },
  async wipe() {
    docs.clear();
    await clearDocs();
    channel?.postMessage('wiped');
    changed();
  },
};

function replace(doc: Doc) {
  docs.set(doc.path, doc);
  channel?.postMessage(doc);
  saveDoc(doc).catch(() => {
    window.dispatchEvent(new CustomEvent('storage-failed'));
  });
  changed();
}

function receive(doc: Doc | 'wiped') {
  if (doc === 'wiped') docs.clear();
  else {
    const mine = docs.get(doc.path);
    docs.set(doc.path, mine
      ? { ...doc, records: mergeRecords(mine.records, doc.records), dirty: mine.dirty || doc.dirty }
      : doc);
  }
  changed();
}

function changed() {
  version++;
  listeners.forEach((fn) => fn());
}
