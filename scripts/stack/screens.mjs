#!/usr/bin/env node
/**
 * The console photographed for a pull request, in one command an agent can
 * run without a prompt (`.claude/settings.json` allows `pnpm screens`):
 *
 *   pnpm screens /sessions /settings/profile anon:/login
 *   pnpm screens --phone --github /sessions/new
 *   pnpm screens /sessions spec:delete-dialog
 *   pnpm screens --not-visual "renames a prop; nothing on screen changes"
 *
 * Each route is taken light and dark into `.screenshots/` by the e2e
 * `screens` project (`e2e/tests/screens/screens.spec.ts`), against the stack
 * `stack.mjs up --web` started. `--phone` adds a 390px width to the 1440px
 * one, `--widths 1440,900,500,390` takes exactly the widths named;
 * `--github` connects a stub GitHub installation first. `spec:<name>`
 * runs `e2e/tests/screens/local/<name>.spec.ts` beside the routes: a
 * throwaway spec, git-ignored, that reaches a state an empty account cannot
 * (a dialog open, a host online) and screenshots it there. It takes the last
 * run's pictures out of `.screenshots/` first, so the folder never mixes two.
 * Chromium is the machine's own where it ships one (`scripts/lib/chromium.mjs`),
 * so nothing is downloaded.
 *
 * The manifest records the fingerprint of the branch's visual change
 * (`.agents/hooks/visual-change.mjs`), which is what the screenshot guard
 * checks; `--not-visual` writes the reason to a note named for it instead,
 * for a change there that does not show.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { noteOf, visualChange } from '../../.agents/hooks/visual-change.mjs';
import { chromiumPath } from '../lib/chromium.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = resolve(ROOT, '.screenshots');

function fingerprint() {
  try {
    return visualChange(ROOT)?.fingerprint ?? null;
  } catch {
    return null;
  }
}

const routes = [];
const env = { ...process.env };
let notVisual = null;
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i];
  if (arg === '--not-visual') notVisual = argv[++i] ?? '';
  else if (arg === '--phone') env.SCREENS_WIDTHS = '1440,390';
  else if (arg === '--widths') env.SCREENS_WIDTHS = argv[++i] ?? '';
  else if (arg === '--github') env.SCREENS_GITHUB = '1';
  else if (arg.startsWith('-')) {
    console.error(`screens: unknown option ${arg}`);
    process.exit(2);
  } else routes.push(arg);
}
if (notVisual !== null) {
  if (!notVisual.trim()) {
    console.error('screens: --not-visual needs the reason, e.g. --not-visual "renames a prop"');
    process.exit(2);
  }
  const note = resolve(ROOT, noteOf(fingerprint() ?? 'none'));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(note, `${notVisual.trim()}\n`);
  console.log(`screens: recorded as not visual in ${note}`);
  process.exit(0);
}
if (routes.length === 0) {
  console.error('screens: name at least one route, e.g. pnpm screens /sessions');
  process.exit(2);
}
for (const route of routes.filter((entry) => entry.startsWith('spec:'))) {
  const spec = resolve(ROOT, 'e2e/tests/screens/local', `${route.slice('spec:'.length)}.spec.ts`);
  if (!existsSync(spec)) {
    console.error(`screens: ${route} names no spec; write it to ${spec}`);
    process.exit(2);
  }
}

const webUrl = new URL(process.env.WEB_URL ?? 'http://localhost:3000');
const up = await new Promise((done) => {
  const socket = connect({ port: Number(webUrl.port || 80), host: webUrl.hostname });
  socket.once('connect', () => {
    socket.destroy();
    done(true);
  });
  socket.once('error', () => done(false));
});
if (!up) {
  console.error(
    `screens: no console on ${webUrl.origin}; run node scripts/stack/stack.mjs up --web`,
  );
  process.exit(1);
}

// Every run starts without pictures, so the folder only ever holds those of this code.
mkdirSync(OUT, { recursive: true });
const NOTE = basename(noteOf(''), '.md');
for (const name of readdirSync(OUT).filter((name) => !name.startsWith(NOTE)))
  rmSync(resolve(OUT, name), { recursive: true });
const taken = fingerprint();
env.SCREENS = routes.join(',');
// Named for the specs that launch a browser of their own, too.
const chromium = chromiumPath(env);
if (chromium) env.PLAYWRIGHT_CHROMIUM_PATH = chromium;
const result = spawnSync('pnpm', ['--filter', '@oppenheimer/e2e', 'screens'], {
  cwd: ROOT,
  env,
  stdio: 'inherit',
});
if (result.status === 0) {
  const manifest = resolve(OUT, 'manifest.json');
  const written = JSON.parse(readFileSync(manifest, 'utf8'));
  writeFileSync(manifest, `${JSON.stringify({ fingerprint: taken, ...written }, null, 2)}\n`);
}
process.exit(result.status ?? 1);
