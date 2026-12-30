export interface Connection {
  repo: string;
  token: string;
  branch: string;
}

export class SyncError extends Error {
  constructor(message: string, readonly kind: 'auth' | 'readonly' | 'missing' | 'conflict' | 'offline' | 'other') {
    super(message);
  }
}

export interface Remote {
  /** Path to version for every data file. */
  tree(): Promise<Map<string, string>>;
  read(sha: string): Promise<string>;
  write(path: string, text: string, sha: string | null): Promise<string>;
}

function toBase64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export function github(conn: Connection, fetcher: Fetcher = (url, init) => fetch(url, init)): Remote {
  const base = `https://api.github.com/repos/${conn.repo}`;

  async function call(path: string, init: RequestInit = {}, accept = 'application/vnd.github+json') {
    let res: Response;
    try {
      res = await fetcher(base + path, {
        ...init,
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
        headers: { Accept: accept, Authorization: `Bearer ${conn.token}`, 'X-GitHub-Api-Version': '2022-11-28' },
      });
    } catch {
      throw new SyncError("Can't reach GitHub. Changes are saved on this device.", 'offline');
    }
    if (res.ok) return res;
    if (res.status === 401) throw new SyncError('GitHub rejected the access key. It may have expired.', 'auth');
    if (res.status === 403 || res.status === 429) {
      const limited = res.status === 429 || res.headers.get('x-ratelimit-remaining') === '0';
      if (limited) throw new SyncError('GitHub is limiting requests. Sync will try again later.', 'other');
      throw new SyncError('This access key is read-only, so changes stay on this device.', 'readonly');
    }
    if (res.status === 404) {
      // GitHub also answers 404 when a key can see a repo but not write to it.
      if (init.method === 'PUT') throw new SyncError('This access key is read-only, so changes stay on this device.', 'readonly');
      throw new SyncError("The access key can't see that repository. Check the name and the key.", 'missing');
    }
    if (res.status === 409 || res.status === 422) throw new SyncError('The file changed on GitHub.', 'conflict');
    throw new SyncError(`GitHub returned an error (${res.status}).`, 'other');
  }

  return {
    async tree() {
      const body = await (await call(`/git/trees/${encodeURIComponent(conn.branch)}?recursive=1`)).json();
      const files = new Map<string, string>();
      for (const item of body.tree) {
        if (item.type === 'blob' && /^data\/.+\.json$/.test(item.path)) files.set(item.path, item.sha);
      }
      return files;
    },
    async read(sha) {
      return (await call(`/git/blobs/${sha}`, {}, 'application/vnd.github.raw+json')).text();
    },
    async write(path, text, sha) {
      const res = await call(`/contents/${path}`, {
        method: 'PUT',
        body: JSON.stringify({
          message: `Update ${path.replace(/^data\//, '').replace(/\.json$/, '')}`,
          content: toBase64(text),
          branch: conn.branch,
          ...(sha ? { sha } : {}),
        }),
      });
      return (await res.json()).content.sha;
    },
  };
}
