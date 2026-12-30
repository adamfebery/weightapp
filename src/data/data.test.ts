import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDoc, parseDoc } from '../core/docs';
import { github, SyncError, type Remote } from './github';
import { loadDocs } from './idb';
import { lookup, parseProduct } from './off';
import { store } from './store';
import { syncOnce } from './sync';

/** Behaves like GitHub: writes need the current version, or they conflict. */
class FakeRemote implements Remote {
  files = new Map<string, { sha: string; text: string }>();
  blobs = new Map<string, string>();
  reads = 0;
  beforeWrite: (() => void) | null = null;
  private n = 0;
  set(path: string, text: string) {
    const sha = `sha${++this.n}`;
    this.files.set(path, { sha, text });
    this.blobs.set(sha, text);
    return sha;
  }
  async tree() {
    return new Map([...this.files].map(([p, f]) => [p, f.sha]));
  }
  async read(sha: string) {
    this.reads++;
    return this.blobs.get(sha)!;
  }
  async write(path: string, text: string, sha: string | null) {
    const hook = this.beforeWrite;
    this.beforeWrite = null;
    hook?.();
    if ((this.files.get(path)?.sha ?? null) !== sha) throw new SyncError('changed', 'conflict');
    return this.set(path, text);
  }
  records(path: string) {
    return parseDoc(this.files.get(path)!.text);
  }
}

const P = 'data/foods.json';
beforeEach(() => store.wipe());

describe('sync', () => {
  it('pushes local changes, then has nothing left to do', async () => {
    const remote = new FakeRemote();
    store.put(P, { id: 'a', name: 'Beans' });
    await syncOnce(remote);
    expect(remote.records(P).a).toMatchObject({ name: 'Beans' });
    expect(store.dirtyPaths()).toEqual([]);
    await syncOnce(remote);
    expect(remote.reads).toBe(0);
  });

  it('restores everything onto a new phone', async () => {
    const remote = new FakeRemote();
    remote.set(P, formatDoc({ a: { id: 'a', updated: 1 }, b: { id: 'b', updated: 1, deleted: true } }));
    await syncOnce(remote);
    expect(store.list(P).map((r) => r.id)).toEqual(['a']);
    expect(store.dirtyPaths()).toEqual([]);
    expect((await loadDocs()).map((d) => d.path)).toEqual([P]);
  });

  it('merges when GitHub changes mid-upload', async () => {
    const remote = new FakeRemote();
    store.put(P, { id: 'mine' });
    remote.beforeWrite = () => remote.set(P, formatDoc({ theirs: { id: 'theirs', updated: 1 } }));
    await syncOnce(remote);
    expect(Object.keys(remote.records(P)).sort()).toEqual(['mine', 'theirs']);
    expect(store.list(P)).toHaveLength(2);
  });

  it('keeps a change made during the upload queued', async () => {
    const remote = new FakeRemote();
    store.put(P, { id: 'first' });
    remote.beforeWrite = () => store.put(P, { id: 'second' });
    await syncOnce(remote);
    expect(store.dirtyPaths()).toEqual([P]);
    await syncOnce(remote);
    expect(Object.keys(remote.records(P)).sort()).toEqual(['first', 'second']);
  });

  it('carries deletions across', async () => {
    const remote = new FakeRemote();
    store.put(P, { id: 'a' });
    await syncOnce(remote);
    store.remove(P, 'a');
    await syncOnce(remote);
    expect(remote.records(P).a!.deleted).toBe(true);
    expect(store.list(P)).toEqual([]);
  });

  it('refuses a damaged file instead of overwriting it', async () => {
    const remote = new FakeRemote();
    remote.set(P, 'not json');
    store.put(P, { id: 'a' });
    await expect(syncOnce(remote)).rejects.toThrow();
    expect(remote.files.get(P)!.text).toBe('not json');
    expect(store.dirtyPaths()).toEqual([P]);
  });
});

describe('GitHub errors', () => {
  const at = (status: number, headers = {}) =>
    github({ repo: 'a/b', token: 't', branch: 'main' }, async () => new Response('{}', { status, headers }));
  it('explains what went wrong', async () => {
    await expect(at(401).tree()).rejects.toMatchObject({ kind: 'auth' });
    await expect(at(404).tree()).rejects.toMatchObject({ kind: 'missing' });
    await expect(at(403).write('data/x.json', '{}', null)).rejects.toMatchObject({ kind: 'readonly' });
    await expect(at(403, { 'x-ratelimit-remaining': '0' }).tree()).rejects.toMatchObject({ kind: 'other' });
    await expect(at(409).write('data/x.json', '{}', 's')).rejects.toMatchObject({ kind: 'conflict' });
  });
  it('encodes pound signs and accents correctly', async () => {
    let body = '';
    const remote = github({ repo: 'a/b', token: 't', branch: 'main' }, async (_u, init) => {
      body = String(init.body);
      return Response.json({ content: { sha: 'x' } });
    });
    await remote.write('data/x.json', '£2 crème', null);
    const bytes = Uint8Array.from(atob(JSON.parse(body).content), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe('£2 crème');
  });
});

describe('Open Food Facts', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('reads energy, units and missing values', () => {
    const p = parseProduct('1', { quantity: '2 l', brands: 'Tesco,Other', nutriments: { 'energy-kj_100g': 418.4, fat_100g: '' } });
    expect(p).toMatchObject({ basis: 'ml', brand: 'Tesco', per100: { kcal: 100, fat: null, protein: null } });
    expect(parseProduct('1', { quantity: '415 g', nutriments: { 'energy-kcal_100g': 0 } })).toMatchObject({ basis: 'g', per100: { kcal: 0 } });
    expect(parseProduct('1', { brands: ['xx:Huel'] }).brand).toBe('Huel');
  });
  it('separates missing products from failures', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
    expect((await lookup('5000157024671')).status).toBe('missing');
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    expect((await lookup('5000157024671')).status).toBe('error');
    vi.stubGlobal('fetch', async () => { throw new TypeError('offline'); });
    expect((await lookup('5000157024671')).status).toBe('error');
  });
});
