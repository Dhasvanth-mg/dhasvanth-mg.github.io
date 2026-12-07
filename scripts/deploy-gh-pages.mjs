// Builds the site and force-pushes dist/ to the `gh-pages` branch of the `origin` remote.
// GitHub Pages is then set to serve that branch (Settings > Pages > Deploy from a branch > gh-pages / root).
// Usage: npm run deploy           (BASE_PATH / SITE_URL are passed through to the build if set)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, cpSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts });
const out = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', ...opts }).trim();

const remote = out('git', ['remote', 'get-url', 'origin']);
const name = out('git', ['config', 'user.name']);
const email = out('git', ['config', 'user.email']);

run(process.execPath, ['scripts/build.mjs']);
if (!existsSync('dist/index.html')) throw new Error('dist/index.html is missing after the build');

const tmp = mkdtempSync(path.join(tmpdir(), 'portfolio-pages-'));
try {
  cpSync('dist', tmp, { recursive: true });
  writeFileSync(path.join(tmp, '.nojekyll'), '');
  const git = (...a) => run('git', a, { cwd: tmp });
  git('init', '-q', '-b', 'gh-pages');
  git('config', 'user.name', name);
  git('config', 'user.email', email);
  git('add', '-A');
  const sha = out('git', ['rev-parse', '--short', 'HEAD']);
  git('commit', '-q', '-m', `Deploy ${sha}`);
  git('push', '--force', remote, 'gh-pages:gh-pages');
  console.log(`\nPublished dist/ (built from ${sha}) to the gh-pages branch of ${remote}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
