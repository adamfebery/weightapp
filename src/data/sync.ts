import { formatDoc, parseDoc } from '../core/docs';
import { github, SyncError, type Connection, type Remote } from './github';
import { store } from './store';

const KEY = 'connection.v1';
const DELAY_MS = 5_000;

export interface SyncStatus {
  state: 'off' | 'idle' | 'syncing' | 'error';
  message: string;
  lastSync: number | null;
}

let status: SyncStatus = { state: 'off', message: '', lastSync: null };
const listeners = new Set<() => void>();
function setStatus(next: Partial<SyncStatus>) {
  status = { ...status, ...next };
  listeners.forEach((fn) => fn());
}

/** One full sync: pull what changed, then push local changes one file at a time. */
export async function syncOnce(remote: Remote): Promise<void> {
  const files = await remote.tree();
  for (const [path, sha] of files) {
    if (store.doc(path)?.sha !== sha) store.mergeRemote(path, parseDoc(await remote.read(sha)), sha);
  }
  for (const path of store.dirtyPaths()) await push(remote, path, files);
}

async function push(remote: Remote, path: string, files: Map<string, string>) {
  for (let attempt = 1; ; attempt++) {
    const sent = store.doc(path)!.records;
    try {
      const sha = await remote.write(path, formatDoc(sent), files.get(path) ?? null);
      store.markSynced(path, sent, sha);
      return;
    } catch (e) {
      if (!(e instanceof SyncError) || e.kind !== 'conflict' || attempt === 4) throw e;
      files = await remote.tree();
      const sha = files.get(path);
      if (sha) store.mergeRemote(path, parseDoc(await remote.read(sha)), sha);
    }
  }
}

export function savedConnection(): Connection | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}

let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export const sync = {
  status: () => status,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },

  start() {
    store.onLocalChange(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void sync.now(), DELAY_MS);
    });
    addEventListener('online', () => void sync.now());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' || store.dirtyPaths().length) void sync.now();
    });
    void sync.now();
  },

  now(): Promise<void> {
    const conn = savedConnection();
    if (!conn) {
      setStatus({ state: 'off', message: '' });
      return Promise.resolve();
    }
    if (running) {
      again = true;
      return running;
    }
    clearTimeout(timer);
    setStatus({ state: 'syncing', message: '' });
    running = syncOnce(github(conn))
      .then(() => setStatus({ state: 'idle', message: '', lastSync: Date.now() }))
      .catch((e) => {
        const message = e instanceof SyncError ? e.message : "A file on GitHub couldn't be read. Nothing was changed.";
        setStatus({ state: 'error', message });
      })
      .finally(() => {
        running = null;
        if (again) {
          again = false;
          void sync.now();
        }
      });
    return running;
  },

  /** Checks the details before saving them. */
  async connect(conn: Connection) {
    await github(conn).tree();
    const previous = savedConnection();
    if (previous && previous.repo !== conn.repo) store.forgetVersions(true);
    localStorage.setItem(KEY, JSON.stringify(conn));
    await sync.now();
  },
  disconnect() {
    localStorage.removeItem(KEY);
    store.forgetVersions(false);
    setStatus({ state: 'off', message: '', lastSync: null });
  },
};
