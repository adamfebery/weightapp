import type { Records } from '../core/docs';

export interface Doc {
  path: string;
  records: Records;
  /** GitHub version this copy was last matched to. */
  sha: string | null;
  dirty: boolean;
}

const promisify = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

let opening: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  opening ??= (() => {
    const req = indexedDB.open('weightapp', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('docs', { keyPath: 'path' });
    return promisify(req);
  })();
  return opening;
}

export async function loadDocs(): Promise<Doc[]> {
  return promisify((await db()).transaction('docs').objectStore('docs').getAll());
}

export async function saveDoc(doc: Doc): Promise<void> {
  await promisify((await db()).transaction('docs', 'readwrite').objectStore('docs').put(doc));
}

export async function clearDocs(): Promise<void> {
  await promisify((await db()).transaction('docs', 'readwrite').objectStore('docs').clear());
}
