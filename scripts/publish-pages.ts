/**
 * Publish dist/ to the gh-pages branch with a NORMAL commit (never force, never rewrite).
 * Builds first with the production passcode (env or passcode file); refuses the CI test passcode.
 *
 *   npm run publish:pages
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO_ROOT } from './lib/validate.ts';
import { isCiTestPasscode, resolvePasscode } from './lib/secrets.ts';

const git = (args: string[], cwd = REPO_ROOT) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { cwd: REPO_ROOT, stdio: 'inherit', shell: process.platform === 'win32' });

const pass = resolvePasscode();
if (!pass) { console.error('publish: no production passcode available; refusing.'); process.exit(1); }
if (isCiTestPasscode(pass.code)) { console.error('publish: the CI test passcode cannot be published; refusing.'); process.exit(1); }

const mainSha = git(['rev-parse', 'HEAD']);
if (git(['status', '--porcelain'])) console.warn('publish: working tree has uncommitted changes; publishing the current build anyway.');

run('npm', ['run', 'build']);
run('npm', ['run', 'guard']);

const dist = join(REPO_ROOT, 'dist');
const wt = mkdtempSync(join(tmpdir(), 'crypto-hq-pages-'));
rmSync(wt, { recursive: true, force: true });

let remoteHasPages = true;
try { git(['fetch', 'origin', 'gh-pages']); } catch { remoteHasPages = false; }

try {
  if (remoteHasPages) {
    git(['worktree', 'add', '-B', 'gh-pages', wt, 'origin/gh-pages']);
  } else {
    git(['worktree', 'add', '--detach', wt]);
    git(['checkout', '--orphan', 'gh-pages'], wt);
    git(['rm', '-rf', '--quiet', '.'], wt);
  }
  for (const f of readdirSync(wt)) if (f !== '.git') rmSync(join(wt, f), { recursive: true, force: true });
  cpSync(dist, wt, { recursive: true });
  if (!existsSync(join(wt, '.nojekyll'))) throw new Error('.nojekyll missing from dist');
  git(['add', '-A'], wt);
  if (!git(['status', '--porcelain'], wt)) {
    console.log('publish: gh-pages already matches this build; nothing to commit.');
  } else {
    git(['commit', '-q', '-m', `Publish Crypto HQ from main ${mainSha.slice(0, 7)}\n\nEncrypted data.json envelope only. Built from ${mainSha}.`], wt);
    git(['push', 'origin', 'gh-pages'], wt); // normal push: fast-forward or new branch, never forced
    console.log(`publish: gh-pages ${git(['rev-parse', 'HEAD'], wt)}`);
  }
} finally {
  try { git(['worktree', 'remove', '--force', wt]); } catch { /* already gone */ }
}
