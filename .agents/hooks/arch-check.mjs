// The architecture check's decisions, for the Stop hook `arch-check.sh`:
// which packages to cruise, how, whether the practices are checked, and what
// blocks the stop. It prints the hook's answer (a `block` with the violations,
// or a `systemMessage`) and nothing when the stop may go ahead. `pnpm ci:local`
// still runs all of `pnpm arch` and `pnpm check:practices`; this is the
// in-loop subset.
//
// - The packages are found, not listed: every directory with a
//   `.dependency-cruiser.cjs`. One is cruised when the folders that its `arch`
//   script reads, its config or what its config loads (the `units.cjs` beside it,
//   the shared rules in `packages/tsconfig/depcruise`) have uncommitted changes.
// - depcruise runs directly, not through turbo, whose `^build` costs minutes
//   on a checkout with nothing built. The rules need a workspace package's
//   `dist/`, so that its imports resolve to `packages/<name>/`. When one that a
//   package reaches has never been built, turbo builds what the package needs,
//   and it is cruised after that. A `dist/` older than a new file is not built
//   again here: where the rules of a package have `resolves`, it names that cause.
// - A package that passed, or that failed in this session, is not cruised again
//   until its changes do: the fingerprint is HEAD, the diff, and the path and
//   content of every untracked file, since the rules are about where a file
//   sits.
// - The API and frontend layout contracts run for the side that changed.
// - The practices (`scripts/checks/repo/practices.mjs --changed`) run when a file
//   they read has uncommitted changes, and once for each state of them. They
//   compare the branch with `main`: a checkout without one, or without the
//   script, is not asked.
// - A failure is said once in a session. Somebody's half-done file, or work that
//   waits for an answer, would hold every turn otherwise. A check holds a turn
//   again when its report says more than it did, or after it has passed once. So
//   one that failed runs on each new state until it passes, also when nothing is
//   uncommitted. `pnpm ci:local` fails on it in any case. Started by hand,
//   without `--stop`, this says everything.
//
// Cases are in `.agents/hooks/arch-check.test.mjs` (the decisions) and
// `.agents/hooks/shell-hooks.test.mjs` (the hook end to end).

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  capped,
  keepTold,
  memoryOf,
  newsIn,
  toldIn,
  withEachCommentOnce,
} from './already-told.mjs';
import { branchBase, LARGEST_ANSWER, textOf } from './branch.mjs';
import { isMain } from './is-main.mjs';

const CONFIG = '.dependency-cruiser.cjs';
const SHARED_RULES = 'packages/tsconfig/depcruise';
const API_STRUCTURE = 'scripts/checks/api/structure.mjs';
const FRONTEND_STRUCTURE = 'scripts/checks/frontend/structure.mjs';
const PRACTICES = 'scripts/checks/repo/practices.mjs';
const PRACTICES_RUN = `node ${PRACTICES} --changed`;
const BUILD_RUN = 'pnpm turbo run build';
/** What the practices read: sources, the copy, and the manifest that makes a folder an app or a package. */
const HELD_TO_PRACTICES =
  /\.(tsx?|m[jt]s|go)$|^packages\/translations\/.*\.json$|(^|\/)(package\.json|go\.mod)$/;

function git(root, args, input) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    input,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'],
    maxBuffer: LARGEST_ANSWER,
  });
}

/** A package's name, and the folders its `arch` script reads: `src`, or those of one without. */
function manifestOf(root, dir) {
  const { name, scripts } = JSON.parse(textOf(join(root, dir, 'package.json')) ?? '{}');
  const [, folders = 'src'] = /^depcruise (.+?) --config /.exec(scripts?.arch) ?? [];
  return { name, folders: folders.split(' ') };
}

/**
 * Every package with a depcruise config: `{ dir, name, folders, watch, frontend }`,
 * where `watch` are the paths whose change re-runs it and `frontend` says its
 * rules are the frontend tier's.
 */
export function discoverPackages(root) {
  return git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z', `*${CONFIG}`])
    .split('\0')
    .filter((path) => path === CONFIG || path.endsWith(`/${CONFIG}`))
    .filter((path, i, all) => all.indexOf(path) === i && existsSync(join(root, path)))
    .map((path) => {
      const dir = dirname(path);
      const config = readFileSync(join(root, path), 'utf8');
      const { name, folders } = manifestOf(root, dir);
      const watch = [...folders.map((folder) => join(dir, folder)), path];
      if (config.includes('tsconfig/depcruise')) watch.push(SHARED_RULES);
      if (config.includes('./units.cjs')) watch.push(join(dir, 'units.cjs'));
      return { dir, name, folders, watch, frontend: config.includes('depcruise/frontend-') };
    })
    .sort((a, b) => a.dir.localeCompare(b.dir));
}

/** The paths with uncommitted changes, untracked files included. */
export function changedPaths(root) {
  const entries = git(root, ['status', '--porcelain', '-z', '--untracked-files=all']).split('\0');
  const paths = [];
  for (let i = 0; i < entries.length; i += 1) {
    if (!entries[i]) continue;
    paths.push(entries[i].slice(3));
    // A rename or copy is `R  new\0old`, or ` R` before `git add`: the old path is the next entry.
    if (/^.?[RC]/.test(entries[i])) paths.push(entries[++i]);
  }
  return paths;
}

/** Whether any of `paths` is one of `watch` or under it. */
export function touches(paths, watch) {
  return paths.some((path) => watch.some((w) => path === w || path.startsWith(`${w}/`)));
}

/** A fingerprint of the uncommitted state under `watch`. */
export function fingerprint(root, watch) {
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z', '--', ...watch])
    .split('\0')
    .filter(Boolean);
  const state = [
    git(root, ['rev-parse', 'HEAD']),
    git(root, ['diff', 'HEAD', '--', ...watch]),
    ...untracked.map((path) => `${path}\0${textOf(join(root, path))}\0`),
  ].join('');
  return git(root, ['hash-object', '--stdin'], state).trim();
}

/**
 * Whether every workspace package `dir` reaches, directly or through another,
 * that builds to a `dist/` has one, so depcruise can resolve it.
 */
export function depsBuilt(dir, seen = new Set()) {
  const real = realpathSync(dir);
  if (seen.has(real)) return true;
  const first = seen.size === 0;
  seen.add(real);
  const pkg = JSON.parse(readFileSync(join(real, 'package.json'), 'utf8'));
  const toDist = JSON.stringify([pkg.exports, pkg.main]).includes('dist/');
  if (!first && pkg.scripts?.build && toDist && !existsSync(join(real, 'dist'))) return false;
  const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
  for (const [name, range] of Object.entries(deps)) {
    if (!String(range).startsWith('workspace:')) continue;
    const target = join(real, 'node_modules', name);
    if (!existsSync(target) || !depsBuilt(target, seen)) return false;
  }
  return true;
}

function stampOf(root, dir) {
  const state = join(git(root, ['rev-parse', '--absolute-git-dir']).trim(), 'arch-check');
  mkdirSync(state, { recursive: true });
  return join(state, dir.replaceAll('/', '_'));
}

function read(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

function hasMain(root) {
  try {
    branchBase(root);
    return true;
  } catch {
    return false;
  }
}

/** The key and the stamp of the practices' run, or null when this stop needs none. */
function practicesRun(root, changed, told) {
  const files = changed.filter((path) => HELD_TO_PRACTICES.test(path));
  const hasFailed = Boolean(told[PRACTICES_RUN]);
  if (files.length === 0 && !hasFailed) return null;
  if (!existsSync(join(root, PRACTICES)) || !hasMain(root)) return null;
  const key = fingerprint(root, files);
  const stamp = stampOf(root, 'practices');
  return read(stamp) === key && !hasFailed ? null : { key, stamp };
}

/**
 * What this stop checks: `cruise` (built) and `unbuilt` (cruised once turbo has
 * built what they need), each with the stamp to write on a pass, which layout
 * contracts run, and `practices`. A check that is in `told` has failed, and runs
 * until it passes, whatever changed.
 */
export function plan(root, told) {
  const changed = changedPaths(root);
  const result = {
    cruise: [],
    unbuilt: [],
    apiStructure: touches(changed, ['apps/api/src']) || told[API_STRUCTURE],
    frontendStructure: touches(changed, ['packages/frontend']) || told[FRONTEND_STRUCTURE],
    practices: practicesRun(root, changed, told),
  };
  for (const pkg of discoverPackages(root)) {
    const hasFailed = Boolean(told[pkg.dir]);
    if (!touches(changed, pkg.watch) && !hasFailed) continue;
    if (pkg.frontend) result.frontendStructure = true;
    const key = fingerprint(root, pkg.watch);
    const stamp = stampOf(root, pkg.dir);
    if (read(stamp) === key && !hasFailed) continue;
    const list = depsBuilt(join(root, pkg.dir)) ? result.cruise : result.unbuilt;
    list.push({ ...pkg, key, stamp });
  }
  return result;
}

function exec(command, args, cwd) {
  return new Promise((done) => {
    let output = '';
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    child.on('error', (error) => done({ ok: false, output: String(error) }));
    child.on('close', (code) => {
      // The first line keeps its indentation, which says what it stands under.
      done({ ok: code === 0, output: output.trimEnd() || 'It ended without a word.' });
    });
  });
}

/**
 * The hook's answer for the checkout at `root`, or null to let the stop go
 * ahead. `memory` is the file of what the session was told, which is not said
 * again. Without one, everything is said.
 */
export async function check(root, memory) {
  const told = toldIn(memory);
  /** Whether the session knows that a check fails on this state of its files. */
  const isKnown = (label, key) => told[label]?.key === key;
  const work = plan(root, told);
  const jobs = [];
  if (work.practices && !existsSync(join(root, 'node_modules/typescript'))) {
    return {
      systemMessage:
        'Architecture and practices check skipped: TypeScript is not installed (run `pnpm install --frozen-lockfile`).',
    };
  }
  if (work.cruise.length + work.unbuilt.length > 0) {
    const depcruise = join(root, 'node_modules/.bin/depcruise');
    if (!existsSync(depcruise)) {
      return {
        systemMessage:
          'Architecture check skipped: dependency-cruiser is not installed (run `pnpm install --frozen-lockfile`).',
      };
    }
    const cruise = async ({ dir, folders, key, stamp }) => {
      // The long report has the comment of each rule, which says what to do instead.
      const args = [...folders, '--config', CONFIG, '--output-type', 'err-long'];
      const result = await exec(depcruise, args, join(root, dir));
      if (result.ok) writeFileSync(stamp, key);
      return { ...result, label: dir, key, show: withEachCommentOnce };
    };
    const isNew = ({ dir, key }) => !isKnown(dir, key);
    jobs.push(...work.cruise.filter(isNew).map(cruise));
    const unbuilt = work.unbuilt.filter(isNew);
    const key = unbuilt.map((pkg) => pkg.key).join(' ');
    if (unbuilt.length > 0 && !isKnown(BUILD_RUN, key)) {
      // By name: before 2.11.12, turbo builds the package too where a `^` follows its folder.
      const filters = unbuilt.map(({ name }) => `--filter=${name}^...`);
      const args = ['turbo', 'run', 'build', '--output-logs=errors-only', ...filters];
      const build = exec('pnpm', args, root);
      jobs.push(build.then((result) => ({ ...result, label: BUILD_RUN, key })));
      const cruiseThen = async (pkg) => {
        const { ok } = await build;
        // The build says what failed. No key, because nobody has cruised this state yet.
        return ok ? cruise(pkg) : { ok, label: pkg.dir, output: '' };
      };
      jobs.push(...unbuilt.map(cruiseThen));
    }
  }
  for (const [wanted, script] of [
    [work.apiStructure, API_STRUCTURE],
    [work.frontendStructure, FRONTEND_STRUCTURE],
  ]) {
    if (wanted && existsSync(join(root, script))) {
      jobs.push(exec(process.execPath, [script], root).then((r) => ({ ...r, label: script })));
    }
  }
  if (work.practices && !isKnown(PRACTICES_RUN, work.practices.key)) {
    const { key, stamp } = work.practices;
    jobs.push(
      exec(process.execPath, [PRACTICES, '--changed'], root).then((result) => {
        if (result.ok) writeFileSync(stamp, key);
        const show = (report, news) => capped(report, news, PRACTICES_RUN);
        return { ...result, label: PRACTICES_RUN, key, show };
      }),
    );
  }
  const failures = [];
  for (const { ok, label, key, output, show = () => output } of await Promise.all(jobs)) {
    const said = told[label]?.said ?? [];
    const { unsaid, news } = ok ? { unsaid: [] } : newsIn(output, said);
    // Once a check has passed, what it finds is new.
    told[label] = ok ? undefined : { key, said: [...said, ...unsaid] };
    if (unsaid.length > 0) failures.push(`${label}\n${show(output, news)}`);
  }
  // Before it is said: what cannot be noted would be said on every stop, and no turn would end.
  if (memory && jobs.length > 0) keepTold(memory, told);
  if (failures.length === 0) return null;
  return {
    decision: 'block',
    reason: `These checks failed on what was changed here: fix what they name before finishing. Leave what somebody else wrote as it is, and say so. For a boundary or a layout, see the ARCHITECTURE.md of what you changed; a practice (✗) says what to write instead, and where its rule is. Each failure is said here once, and \`pnpm ci:local\` fails until it is mended:\n\n${failures.join('\n\n')}`,
  };
}

async function main(argv) {
  let root;
  try {
    root = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
  } catch {
    return;
  }
  const isStop = argv.includes('--stop');
  const memory = isStop ? memoryOf(JSON.parse(readFileSync(0, 'utf8'))) : undefined;
  const answer = await check(root, memory);
  if (answer) process.stdout.write(`${JSON.stringify(answer)}\n`);
}

if (isMain(import.meta.url)) await main(process.argv.slice(2));
