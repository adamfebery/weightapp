// Run once on your own computer to connect Google Health:
//   node scripts/google-auth.mjs path/to/client_secret.json
// The keys go straight into this repo's encrypted secrets and are never shown.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const REDIRECT = 'http://localhost:8765/';
const SCOPES = ['activity_and_fitness', 'health_metrics_and_measurements']
  .map((s) => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`);

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
if (!process.argv[2]) fail('Give the path to the client secret file you downloaded from Google.');
const { web } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (!web) fail('That file is for a different client type. Create a "Web application" client.');
if (!web.redirect_uris?.includes(REDIRECT)) fail(`Add ${REDIRECT} as an authorised redirect URI, then download the file again.`);

const gh = (args, input) => spawnSync('gh', args, { input, encoding: 'utf8' });
const repo = gh(['repo', 'view', '--json', 'nameWithOwner,visibility']);
if (repo.status !== 0) fail('Run this inside the weightapp-data folder, signed in with "gh auth login".');
const { nameWithOwner, visibility } = JSON.parse(repo.stdout);
if (visibility !== 'PRIVATE') fail(`${nameWithOwner} isn't private. Stopping.`);

const state = randomBytes(16).toString('hex');
const verifier = randomBytes(32).toString('base64url');
const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: web.client_id, redirect_uri: REDIRECT, response_type: 'code', access_type: 'offline', prompt: 'consent',
  scope: SCOPES.join(' '), state, code_challenge_method: 'S256',
  code_challenge: createHash('sha256').update(verifier).digest('base64url'),
});
console.log(`Open this link and allow read-only access:\n\n${url}\n`);

const code = await new Promise((resolve) => {
  const server = createServer((req, res) => {
    const q = new URL(req.url, REDIRECT).searchParams;
    if (q.get('state') !== state) return void res.writeHead(400).end('Not the expected request.');
    res.end('Done. You can close this tab and go back to the terminal.');
    server.close();
    if (!q.get('code')) fail('Access was not granted.');
    resolve(q.get('code'));
  });
  server.listen(8765, 'localhost');
});

const res = await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  body: new URLSearchParams({
    code, client_id: web.client_id, client_secret: web.client_secret, redirect_uri: REDIRECT,
    grant_type: 'authorization_code', code_verifier: verifier,
  }),
});
const tokens = await res.json();
if (!res.ok || !tokens.refresh_token) fail(`Google didn't return a long-term key: ${tokens.error_description ?? tokens.error ?? res.status}`);
const missing = SCOPES.filter((s) => !String(tokens.scope).includes(s));
if (missing.length) fail('Both permissions are needed. Run this again and tick both boxes.');

for (const [name, value] of [['GOOGLE_CLIENT_ID', web.client_id], ['GOOGLE_CLIENT_SECRET', web.client_secret], ['GOOGLE_REFRESH_TOKEN', tokens.refresh_token]]) {
  if (gh(['secret', 'set', name, '--repo', nameWithOwner], value).status !== 0) fail(`Couldn't save ${name} to GitHub.`);
}
gh(['workflow', 'run', 'fitness.yml', '--repo', nameWithOwner]);
console.log('Connected. The first import has started. You can delete the client secret file now.');
process.exit(0);
