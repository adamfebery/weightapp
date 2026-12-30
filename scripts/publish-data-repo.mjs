// Copies the scripts and jobs in data-repo/ to the private data repository.
// Never touches its data/ or state/ folders.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = process.argv[2];
if (!repo) throw new Error('Usage: npm run publish:data -- owner/repo');
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

if (run('gh', ['repo', 'view', repo, '--json', 'visibility', '--jq', '.visibility']) !== 'PRIVATE') throw new Error(`${repo} is not private.`);
const dir = mkdtempSync(join(tmpdir(), 'weightapp-data-'));
try {
  run('gh', ['repo', 'clone', repo, dir, '--', '-q', '--config', 'core.autocrlf=false']);
  cpSync('data-repo', dir, { recursive: true, filter: (src) => !/node_modules|client_secret/.test(src) });
  run('git', ['add', '-A'], dir);
  const changes = run('git', ['status', '--short'], dir);
  if (!changes) console.log('Already up to date');
  else {
    console.log(changes);
    run('git', ['commit', '-qm', 'Update scripts and jobs'], dir);
    run('git', ['push', '-q', 'origin', 'HEAD:main'], dir);
    console.log(`Published to ${repo}`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
