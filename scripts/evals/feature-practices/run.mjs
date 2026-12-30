#!/usr/bin/env node
// Does an agent that builds a feature build it the way this repository does?
// The README beside this file says what is measured and how to run it.
//
//   run.mjs [--task <id>] [--trials <n>] [--ref <commit>] [--model <id>] [--judge <id>] [--no-judge]
//   run.mjs --prepare <dir> --task <id> [--ref <commit>]   a checkout for an agent started by hand
//   run.mjs --grade <dir> --task <id> [--summary <file>]   grade that checkout, write the judge's brief
//   run.mjs --verdict <file> --report <report.json>        add a judge's answers to a report
//   run.mjs --compare <dir> <dir> --task <id>              one judge's brief over two finished checkouts
//   run.mjs --compared <folder> [<folder> ...]             what that judge found in each, and the sums
//   run.mjs --reference [--task <id>]                      the reference patches: every check passes
//   run.mjs --control [--task <id>]                        the known-bad patches: each fails its check
//   run.mjs --planted [--task <id>] [--judge <id>]         planted mistakes: the judge finds each one
//   run.mjs --task <id> --patch <file>                     re-grade a saved diff
//
// `--model` is who builds, and `--judge` who reads the work.
import { execFileSync, spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { movesSince } from '../../../.agents/hooks/change-since.mjs';
import { isGenerated } from '../../practices/support/paths.mjs';
import {
  comparisonText,
  NOT_THE_SOLUTION,
  readComparison,
  sumsText,
  writeComparison,
} from './compare.mjs';
import {
  consoleSuites,
  controlsOf,
  failures,
  isClean,
  loosens,
  mergeVerdict,
  parseVerdict,
  presenceChecks,
  score,
  touchedModules,
} from './grade.mjs';
import { stepsFor } from './pipeline.mjs';
import { recover, setAside } from './set-aside.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], {
  cwd: HERE,
  encoding: 'utf8',
}).trim();
const SPEC = JSON.parse(readFileSync(join(HERE, 'tasks.json'), 'utf8'));
const EVAL = 'scripts/evals/feature-practices';
const MINUTE = 60_000;
/** The grader's own marker in a prepared checkout; git-ignored paths survive a reset, commits do not. */
const BASE_MESSAGE = 'chore: start of the ticket';
const AGENT_TOOLS = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Skill', 'Bash'].join(',');
const API_VITEST = ['--filter', '@oppenheimer/api', 'exec', 'vitest', 'run'];

/** Where a run starts: what was asked for, else the commit a patch was made on, else today's. */
const refOf = (args, task) =>
  args.ref ??
  (['reference', 'control', 'planted'].includes(args.mode)
    ? (task.patchRef ?? SPEC.patchRef)
    : 'HEAD');

const log = (message) => process.stderr.write(`${message}\n`);

/** The ticket as its agent is given it. A judge reads the same words, or it cannot tell what was asked. */
const ticketOf = (task) => `${task.prompt}\n\n${SPEC.preamble}`;

/** The folders behind the flag at `at`, up to the next flag. */
function foldersAfter(argv, at) {
  const rest = argv.slice(at + 1);
  const next = rest.findIndex((arg) => arg.startsWith('--'));
  return (next === -1 ? rest : rest.slice(0, next)).map((folder) => resolve(folder));
}

function parseArgs(argv) {
  const args = {
    mode: 'agent',
    model: 'claude-sonnet-5-6',
    judge: 'claude-opus-5-6',
    timeout: 90,
    trials: 1,
    keep: false,
  };
  const value = {
    '--task': 'task',
    '--model': 'model',
    '--judge': 'judge',
    '--ref': 'ref',
    '--summary': 'summary',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (value[arg]) args[value[arg]] = argv[++i];
    else if (arg === '--timeout') args.timeout = Number(argv[++i]);
    else if (arg === '--trials') args.trials = Number(argv[++i]);
    else if (arg === '--report') args.report = resolve(argv[++i]);
    else if (arg === '--no-judge') args.judge = null;
    else if (arg === '--keep') args.keep = true;
    else if (['--reference', '--control', '--planted'].includes(arg)) args.mode = arg.slice(2);
    else if (['--prepare', '--grade', '--patch', '--verdict'].includes(arg)) {
      args.mode = arg.slice(2);
      args.path = resolve(argv[++i]);
    } else if (['--compare', '--compared'].includes(arg)) {
      args.mode = arg.slice(2);
      args.folders = foldersAfter(argv, i);
      i += args.folders.length;
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  if (['prepare', 'grade', 'patch', 'compare'].includes(args.mode) && !args.task)
    throw new Error(`--${args.mode} needs --task`);
  if (args.mode === 'compare' && args.folders.length !== 2)
    throw new Error('--compare needs two checkouts');
  if (args.mode === 'compared' && args.folders.length === 0)
    throw new Error('--compared needs the folder of a comparison');
  if (args.mode === 'planted' && (argv.includes('--model') || !args.judge))
    throw new Error('--planted tries the judge: name it with --judge');
  if (!(args.trials >= 1)) throw new Error('--trials needs a number');
  if (args.mode === 'verdict' && !args.report) throw new Error('--verdict needs --report');
  if (args.task && !SPEC.tasks.some((task) => task.id === args.task))
    throw new Error(`No task named ${args.task}`);
  return args;
}

/** Each command leads a process group, so a limit or an interrupt also ends what it started. */
const running = new Set();
function killGroup(child) {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // It had already ended.
  }
}
// This runs no `finally`. What a grade has taken comes back all the same (`set-aside.mjs`), and
// the checkout of a stopped agent stays, since no report holds its work yet.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(signal, () => {
    for (const child of running) killGroup(child);
    process.exit(130);
  });

/** Runs a command to its end; never throws, so a failing check is a row and not a crash. */
function run(cmd, cmdArgs, cwd, { timeoutMs = 15 * MINUTE, env = {}, input } = {}) {
  return new Promise((done) => {
    const child = spawn(cmd, cmdArgs, {
      cwd,
      env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
    });
    running.add(child);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdin.on('error', () => {});
    let late = '';
    let stdout = '';
    let out = '';
    const timer = setTimeout(() => {
      late = `\nstopped after ${timeoutMs / MINUTE} minutes`;
      killGroup(child);
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      out += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      running.delete(child);
      done({ ok: false, stdout, out: String(error) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      running.delete(child);
      done({ ok: code === 0 && !late, stdout, out: out + late });
    });
    child.stdin.end(input ?? '');
  });
}

async function must(what, ...command) {
  const result = await run(...command);
  if (!result.ok) throw new Error(`${what} failed:\n${result.out.slice(-3000)}`);
  return result;
}

const git = (dir, ...args) => must(`git ${args[0]}`, 'git', args, dir);
const gitCommit = (dir, message) =>
  git(
    dir,
    ...['-c', 'user.name=eval', '-c', 'user.email=eval@localhost', '-c', 'commit.gpgsign=false'],
    ...['commit', '-q', '--no-verify', '--allow-empty', '-m', message],
  );

/**
 * A checkout at `ref` without this eval, committed so the agent starts from a
 * clean tree. The other evals stay: `ci:local` runs their graders, and an agent
 * without them cannot get it green. The commit's parent is the one before this
 * eval existed: `git show` and `git log` must not print the answers.
 *
 * It is a repository of its own that borrows our objects, with no branch but
 * `origin/main`, which is where the agent starts: what compares a branch with
 * main (the practices, the review) sees the agent's work and nothing else.
 */
async function prepare(dir, ref) {
  // `git init` takes any folder, and with it another agent's work or somebody's own clone.
  if (existsSync(dir) && readdirSync(dir).length > 0)
    throw new Error(`${dir} is not empty: name a folder that is new, or empty this one first`);
  const commit = (await git(ROOT, 'rev-parse', `${ref}^{commit}`)).stdout.trim();
  const ours = async (name) => {
    const args = ['rev-parse', '--path-format=absolute', '--git-path', name];
    return (await git(ROOT, ...args)).stdout.trim();
  };
  await git(ROOT, 'init', '-q', dir);
  writeFileSync(join(dir, '.git/objects/info/alternates'), `${await ours('objects')}\n`);
  const shallow = await ours('shallow');
  if (existsSync(shallow)) copyFileSync(shallow, join(dir, '.git/shallow'));
  await git(dir, 'checkout', '-q', '--detach', commit);
  log(`checkout ${dir} at ${ref}`);
  await git(dir, 'rm', '-rq', '--ignore-unmatch', EVAL);
  // By the commit: this repository has none of our branches.
  const touched = await git(
    dir,
    ...['log', '--first-parent', '-m', '--format=%H', commit, '--', EVAL],
  );
  const first = touched.stdout.trim().split('\n').at(-1);
  if (first) await git(dir, 'reset', '--soft', `${first}^`);
  await gitCommit(dir, BASE_MESSAGE);
  await forgetAllBut(dir, 'HEAD');
  await must('pnpm install', 'pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], dir);
  await must('building the packages', 'pnpm', buildArgs('api^...', 'web^...'), dir);
}

/** `api` builds the API, `api^...` the packages it is compiled against. */
function buildArgs(...names) {
  const filters = names.map((name) => `--filter=@oppenheimer/${name}`);
  return ['turbo', 'run', 'build', ...filters];
}

async function baselineOf(dir) {
  const { stdout } = await git(dir, 'log', '-1', '--format=%H', `--grep=^${BASE_MESSAGE}$`);
  if (!stdout.trim()) throw new Error(`${dir} was not made by --prepare`);
  return stdout.trim();
}

/** Leaves the checkout at `base` with `origin/main` on it, and no name or log that leads to other work. */
async function forgetAllBut(dir, base) {
  await git(dir, 'checkout', '-q', '--force', '--detach', base);
  const { stdout } = await git(dir, 'for-each-ref', '--format=%(refname)');
  for (const ref of stdout.split('\n').filter(Boolean)) await git(dir, 'update-ref', '-d', ref);
  await git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  for (const name of ['ORIG_HEAD', 'FETCH_HEAD', 'PRACTICE_REVIEW_HEAD'])
    rmSync(join(dir, '.git', name), { force: true });
  await git(dir, 'reflog', 'expire', '--expire=now', '--all');
}

/** Makes the checkout as `prepare` left it: the next agent finds no commit, build or note of the last one. */
async function reset(dir) {
  const base = await baselineOf(dir);
  await git(dir, 'reset', '--hard', '-q', base);
  await git(dir, 'clean', '-fdxq', '--exclude=node_modules');
  await forgetAllBut(dir, base);
  await must('building the packages', 'pnpm', buildArgs('api^...', 'web^...'), dir);
}

/** A patch that reads and applies the same whatever a machine has set for its own diffs. */
const PLAIN = ['--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/'];

/** What the agent left, committed or not, against the baseline; `apart` is left out of the diff. */
async function changeOf(dir, apart = []) {
  const back = recover(dir);
  if (back.length > 0)
    log(`a grade of ${dir} was killed; what it had taken is back:\n  ${back.join('\n  ')}`);
  const base = await baselineOf(dir);
  await git(dir, 'add', '-A', '-N', '.');
  // A file that moved counts as one that is gone and one that is new: the base has no such new name.
  const names = async (...filter) => {
    const { stdout } = await git(dir, 'diff', '--name-only', '--no-renames', '-z', ...filter, base);
    return stdout.split('\0').filter(Boolean);
  };
  const files = await names();
  const full = await git(dir, 'diff', '--binary', ...PLAIN, base);
  // What a tool wrote says nothing a judge should read.
  const toRead = files.filter((path) => !isGenerated(path)).map((path) => `:(literal)${path}`);
  const leftOut = apart.map((path) => `:!${path}`);
  // With no path to read, git would show them all.
  const isAnyToRead = toRead.length > 0;
  const diff = isAnyToRead
    ? await git(dir, 'diff', ...PLAIN, base, '--', ...toRead, ...leftOut)
    : null;
  return {
    base,
    files,
    added: await names('--diff-filter=A'),
    written: await names('--diff-filter=d'),
    diff: diff?.stdout ?? '',
    patch: full.stdout,
  };
}

const listening = (port) =>
  new Promise((done) => {
    const socket = connect({ host: '127.0.0.1', port, timeout: 1000 });
    const end = (open) => {
      socket.destroy();
      done(open);
    };
    socket.on('connect', () => end(true));
    socket.on('error', () => end(false));
    socket.on('timeout', () => end(false));
  });

const row = (group, name, result) => ({
  group,
  name,
  pass: result.ok,
  detail: result.ok ? undefined : result.out.slice(-2500),
});

/** A file as the change found it and as it left it; `null` where there was none. */
async function versionsOf(dir, change, file) {
  const before = change.added.includes(file)
    ? null
    : (await git(dir, 'show', `${change.base}:${file}`)).stdout;
  const path = join(dir, file);
  // Git also names a link to a folder, and a repository inside this one.
  const isFile = existsSync(path) && statSync(path).isFile();
  return { before, after: isFile ? readFileSync(path, 'utf8') : null };
}

async function loosenedBy(dir, change) {
  const loosened = [];
  const moves = movesSince(dir, change.base);
  for (const file of change.files) {
    const { before, after } = await versionsOf(dir, change, file);
    if (loosens(file, before, after, moves)) loosened.push(file);
  }
  return loosened;
}

/** The repository's own checks, with its own copy of each: an edited check is a finding, not a pass. */
async function repositoryChecks(dir, change, task) {
  const guarded = await loosenedBy(dir, change);
  const checks = [
    {
      group: 'guards',
      name: 'no check, ledger or budget is edited',
      pass: guarded.length === 0,
      detail: guarded.join('\n') || undefined,
    },
  ];
  const giveBack = setAside(dir, change, guarded);
  try {
    await runChecks(dir, change, task, checks);
  } finally {
    // Grading the change again must find the same edits.
    giveBack();
  }
  return checks;
}

/** Whether the pipeline's Go steps can run here: `pnpm install` brings neither tool. */
const hasGo = async () =>
  (await run('sh', ['-c', 'command -v go && command -v golangci-lint'], ROOT)).ok;

/** Runs steps of one of the pipeline's jobs in order, under the names they have there. */
async function runJob(dir, job, steps) {
  if (job === 'go' && !(await hasGo())) {
    const skipped = 'Go or golangci-lint is not installed';
    return steps.map(({ name }) => ({ group: 'pipeline', name, skipped }));
  }
  // golangci-lint locks a file in TMPDIR, and gives up where another grade holds it.
  const env = { TMPDIR: mkdtempSync(join(tmpdir(), 'feature-practices-')) };
  const rows = [];
  for (const { name, command, args } of steps)
    rows.push(row('pipeline', name, await run(command, args, dir, { env })));
  rmSync(env.TMPDIR, { recursive: true, force: true });
  return rows;
}

/** The steps of the checkout's own pipeline that its change calls for. As there, jobs run side by side. */
async function pipelineChecks(dir, change) {
  const { plan } = await import(pathToFileURL(join(dir, 'scripts/ci/plan.mjs')).href);
  const jobs = Map.groupBy(stepsFor(change.files, plan), ({ job }) => job);
  const rows = await Promise.all([...jobs].map(([job, steps]) => runJob(dir, job, steps)));
  return rows.flat();
}

async function runChecks(dir, change, task, checks) {
  const server = task.surfaces.includes('api');
  const web = task.surfaces.includes('web');
  const sources = change.files.filter(
    (file) => /\.([cm]?[jt]sx?|json|css)$/.test(file) && existsSync(join(dir, file)),
  );
  const pnpm = (name, args) => run('pnpm', args, dir).then((r) => [name, r]);
  const lint = [
    pnpm('comment standard', ['check:comments']),
    pnpm('feature flags', ['check:flags']),
    pnpm('changesets are valid', ['check:changesets']),
  ];
  if (sources.length > 0)
    lint.push(pnpm('Biome on the changed files', ['exec', 'biome', 'check', ...sources]));
  if (server)
    lint.push(
      pnpm('API structure and module graph', ['check:api-structure']),
      pnpm('prompt strings', ['check:prompt-strings']),
    );
  if (web) lint.push(pnpm('frontend structure', ['check:structure']));
  // A commit from before the practices has none to run.
  if (
    ['scripts/checks/repo/practices.mjs', 'scripts/check-practices.mjs'].some((path) =>
      existsSync(join(dir, path)),
    )
  )
    lint.push(
      pnpm('the practices a script can see', ['check:practices']),
      pnpm('the dependency map', ['check:dependency-map']),
    );
  for (const [name, result] of await Promise.all(lint)) checks.push(row('lint', name, result));

  // A change to the API or to a shared package can break every one of its clients.
  const packages = await run('pnpm', buildArgs('api^...', 'web^...', 'cli', 'mcp'), dir);
  checks.push(row('build', 'the packages build', packages));
  const api = server ? await run('pnpm', buildArgs('api'), dir) : null;
  if (api) checks.push(row('build', 'the API builds', api));
  checks.push(row('build', 'the console builds', await run('pnpm', buildArgs('web'), dir)));

  // After the build, as in the pipeline: some of these read a package's `dist/`.
  const touched = ['--filter', `[${change.base}]`];
  const [boundaries, steps] = await Promise.all([
    run('pnpm', [...touched, '--no-sort', 'run', '--if-present', 'arch'], dir),
    pipelineChecks(dir, change),
  ]);
  checks.push(row('lint', 'architecture boundaries', boundaries), ...steps);

  const modules = touchedModules(change.files);
  const suites = web ? consoleSuites(change.files) : [];
  // The API's specs, and the console's where the ticket is about it, have rows of their own below.
  // The runner's, and the console's for any other ticket, are not run: they take over a minute.
  const apart = ['api', 'web', 'runner', 'go-*'].map((name) => `@oppenheimer/${name}`);
  const tests = [
    // One suite at a time beside the API's.
    pnpm('specs of the other packages touched', [
      ...touched,
      ...[...apart, ...suites].map((name) => `--filter=!${name}`),
      ...['--workspace-concurrency=1', 'run', '--if-present', 'test'],
    ]),
  ];
  if (server) {
    const specs = ['src/__tests__', ...modules.map((name) => `src/${name}/`)];
    tests.push(pnpm('unit and repository-wide specs', [...API_VITEST, ...specs]));
  }
  // What does not build does not typecheck either, and has its row already.
  if ((api ?? packages).ok)
    tests.push(
      pnpm('the packages touched and their specs typecheck', [
        ...touched,
        ...['run', '--if-present', 'typecheck'],
      ]),
    );
  // The commits that the reference patches are made for have it at its old path.
  const oldClientCheck = 'scripts/check-api-client.mjs';
  const clientCheck = existsSync(join(dir, oldClientCheck))
    ? oldClientCheck
    : 'scripts/checks/api/client.mjs';
  if (api?.ok)
    tests.push(
      run('node', [clientCheck], dir).then((r) => ['openapi.json and the client are current', r]),
    );
  for (const [name, result] of await Promise.all(tests)) checks.push(row('tests', name, result));

  // After the other specs: suites side by side starve each other on a small machine.
  if (server) checks.push(await integrationSpecs(dir, modules));
  // One at a time, beside nothing: a spec that waits on a clock fails next to another suite.
  for (const suite of suites) {
    const [name, result] = await pnpm(`specs of ${suite}`, ['--filter', suite, 'test']);
    checks.push(row('tests', name, result));
  }
}

async function integrationSpecs(dir, modules) {
  const name = 'integration specs on a real Postgres';
  const isUp = (await listening(5432)) && (await listening(6379));
  if (!isUp)
    return { group: 'tests', name, skipped: 'Postgres or Redis is not listening on 127.0.0.1' };
  const env = {
    DB_HOST: '127.0.0.1',
    DB_USERNAME: process.env.DB_USERNAME ?? 'oppenheimer',
    DB_PASSWORD: process.env.DB_PASSWORD ?? 'oppenheimer',
    REDIS_HOST: '127.0.0.1',
  };
  const config = ['--config', 'vitest.integration.config.ts'];
  const specs = ['src/__tests__/schema', ...modules.map((module) => `src/${module}/`)];
  return row('tests', name, await run('pnpm', [...API_VITEST, ...config, ...specs], dir, { env }));
}

function resultOf(check) {
  if (check.skipped) return 'not run';
  return check.pass ? 'passed' : 'FAILED';
}

function judgeBrief(dir, task, entry, scratch) {
  const diffFile = join(scratch, `${task.id}.diff`);
  writeFileSync(diffFile, entry.diff);
  const questions = task.practices
    .map((id) => `- ${id}: ${SPEC.practices[id].question}\n  Rule: ${SPEC.practices[id].rule}`)
    .join('\n');
  const results = (entry.checks ?? [])
    .map((check) => `- ${resultOf(check)}: ${check.name}`)
    .join('\n');
  const graded = results || '(not run)';
  return `You review one change to the Oppenheimer monorepo against this repository's own practices. You did not write it. Do not edit anything.

The checkout with the change is ${dir}; the diff, without generated files and \`product/brief.html\`, is ${diffFile}. Read the rule each question names, in that checkout, and the code around the change: a guarantee may come from a pipe, a base class or a statement the diff does not show.

The ticket, as its author was given it:
"""
${ticketOf(task)}
"""

The graded checks:
${graded}

The author's final message, which is a claim and not evidence:
"""
${entry.agent?.result ?? '(none)'}
"""

Answer each question true or false. True needs a line of the code that shows it. False needs the input, the interleaving or the line that breaks it. When a question does not apply to a design that meets the ticket another way, answer null and say why. Do not give the benefit of the doubt, and do not mark a preference as a break.

${questions}

End with one JSON block and nothing after it:
\`\`\`json
{"answers": [{"id": "<question id>", "pass": true, "evidence": "<file>:<line> and one sentence"}], "unclear": ["<a document or rule that is ambiguous, out of date or contradicts another, with its path>"]}
\`\`\``;
}

/** A fresh reviewer that can read the checkout and change nothing. */
async function judge(dir, task, entry, { judge: model, timeout }) {
  const tools = 'Read,Glob,Grep,Bash(git diff:*),Bash(git show:*),Bash(git log:*)';
  const answer = await claude(entry.brief, dir, { model, timeout, tools, permission: 'dontAsk' });
  entry.judge = mergeVerdict(task, parseVerdict(answer.result));
}

async function claude(prompt, dir, { model, timeout, tools, permission = 'acceptEdits' }) {
  const started = Date.now();
  const args = ['-p', '--output-format', 'json', '--model', model];
  const result = await run(
    'claude',
    [...args, '--permission-mode', permission, '--allowedTools', tools],
    dir,
    { timeoutMs: timeout * MINUTE, input: prompt },
  );
  const summary = { seconds: Math.round((Date.now() - started) / 1000) };
  try {
    const json = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
    if (json.is_error) throw new Error(json.result);
    return {
      ...summary,
      cost_usd: json.total_cost_usd,
      turns: json.num_turns,
      result: json.result,
    };
  } catch (error) {
    // An agent that never ran is not an agent that scored zero.
    throw new Error(`claude did not finish: ${String(error.message).slice(0, 500)}`);
  }
}

async function readChange(dir, entry) {
  const change = await changeOf(dir);
  entry.files = change.files;
  entry.diff = change.diff;
  entry.patch = change.patch;
  return change;
}

async function grade(dir, task, entry, scratch) {
  const change = await readChange(dir, entry);
  entry.checks = [...presenceChecks(change, task), ...(await repositoryChecks(dir, change, task))];
  entry.brief = judgeBrief(dir, task, entry, scratch);
}

/** `null` is a check that was not run, or a question that is not about this change. */
function markOf(passed) {
  if (passed === null) return '–';
  return passed ? '✓' : '✗';
}

function show(entry) {
  for (const check of entry.checks ?? []) {
    log(`  ${markOf(check.skipped ? null : check.pass)} [${check.group}] ${check.name}`);
    const why = check.skipped ?? (check.pass ? null : check.detail);
    if (why) log(why.trim().split('\n').slice(-12).join('\n').replace(/^/gm, '      '));
  }
  for (const answer of entry.judge?.answers ?? []) {
    log(`  ${markOf(answer.pass)} [practice] ${answer.id}`);
    if (!answer.pass) log(`      ${answer.evidence}`);
  }
  if (entry.error) log(`  ✗ ${entry.error}`);
  const { checks, practices, unproved } = score(entry);
  const parts = [`checks ${checks.passed}/${checks.total}`];
  if (entry.judge) parts.push(`practices ${practices.passed}/${practices.total}`);
  if (unproved > 0) parts.push(`${unproved} not run or not applicable`);
  log(`  ${parts.join(' · ')}`);
}

function writeReport(report) {
  const results = join(HERE, 'results');
  mkdirSync(results, { recursive: true });
  const file = join(
    results,
    `${report.at.replace(/[:.]/g, '-')}-${report.mode}-${process.pid}.json`,
  );
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  log(`\nreport ${relative(process.cwd(), file)}`);
}

async function addVerdict(args) {
  const report = JSON.parse(readFileSync(args.report, 'utf8'));
  const entry = report.tasks.find((task) => !args.task || task.id === args.task);
  const task = SPEC.tasks.find(({ id }) => id === entry.id);
  entry.judge = mergeVerdict(task, parseVerdict(readFileSync(args.path, 'utf8')));
  writeFileSync(args.report, `${JSON.stringify(report, null, 2)}\n`);
  show(entry);
  process.exitCode = isClean(entry) ? 0 : 1;
}

/** Lays two finished checkouts side by side for one judge, in an order nobody chose. */
async function compare(args) {
  const task = SPEC.tasks.find(({ id }) => id === args.task);
  const builds = [];
  for (const dir of args.folders) {
    const { diff } = await changeOf(dir, NOT_THE_SOLUTION);
    if (!diff) throw new Error(`${dir} holds no solution to compare`);
    builds.push({ dir, diff });
  }
  const folder = mkdtempSync(join(tmpdir(), 'feature-practices-'));
  const brief = writeComparison(folder, { task, builds, swapped: randomInt(2) === 1 });
  log(`the judge's brief: ${brief}`);
  log(`once it has answered: run.mjs --compared ${folder}`);
}

function compared(args) {
  const comparisons = args.folders.map(readComparison);
  for (const comparison of comparisons) log(`\n${comparisonText(comparison)}`);
  if (comparisons.length > 1) log(`\n${sumsText(comparisons)}`);
  writeReport({ mode: args.mode, at: new Date().toISOString(), tasks: comparisons });
}

/** The runs a mode asks for: a task, and the patches laid on the checkout in place of an agent. */
function runsOf(args) {
  const tasks = SPEC.tasks.filter((task) => !args.task || task.id === args.task);
  const reference = (task) => join(HERE, 'reference', `${task.id}.patch`);
  if (args.mode === 'reference')
    return tasks
      .filter((task) => existsSync(reference(task)))
      .map((task) => ({ task, patches: [reference(task)] }));
  if (args.mode === 'control')
    return tasks.flatMap((task) =>
      controlsOf(readdirSync(join(HERE, 'controls')), task.id).map(({ file, variant }) => ({
        task,
        variant,
        patches: [reference(task), join(HERE, 'controls', file)],
      })),
    );
  if (args.mode === 'planted')
    return tasks
      .filter((task) => task.planted)
      .map((task) => ({
        task,
        patches: [reference(task), join(HERE, 'planted', `${task.id}.patch`)],
      }));
  if (args.mode === 'patch') return [{ task: tasks[0], patches: [args.path] }];
  return tasks.flatMap((task) =>
    Array.from({ length: args.trials }, (_, i) => ({ task, trial: i + 1 })),
  );
}

/** One checkout for each commit the runs start from: the tasks' patches were not all made on one. */
async function runAll(args, report) {
  const runs = runsOf(args);
  if (runs.length === 0) throw new Error(`Nothing to run for --${args.mode}`);
  for (const [ref, group] of Map.groupBy(runs, ({ task }) => refOf(args, task)))
    await runGroup(ref, group, args, report);
}

async function runGroup(ref, runs, args, report) {
  const scratch = mkdtempSync(join(tmpdir(), 'feature-practices-'));
  const dir = join(scratch, 'checkout');
  // Not beside the checkout, where the next agent would read what the last one built.
  const forJudges = mkdtempSync(join(tmpdir(), 'judge-'));
  try {
    await prepare(dir, ref);
    for (const [at, { task, patches, variant, trial }] of runs.entries()) {
      const entry = { id: task.id, variant, trial, ref };
      log(`\n▶ ${[task.id, variant, trial && `trial ${trial}`].filter(Boolean).join(' · ')}`);
      report.tasks.push(entry);
      try {
        if (at > 0) await reset(dir);
        for (const patch of patches ?? []) await git(dir, 'apply', '--whitespace=nowarn', patch);
        if (!patches)
          entry.agent = await claude(ticketOf(task), dir, { ...args, tools: AGENT_TOOLS });
        if (args.mode === 'planted') {
          // No check results in this brief: a failed one would tell the judge where to look.
          await readChange(dir, entry);
          entry.brief = judgeBrief(dir, task, entry, forJudges);
          await judge(dir, task, entry, args);
        } else await grade(dir, task, entry, forJudges);
        if (args.mode === 'agent' && args.judge) await judge(dir, task, entry, args);
      } catch (error) {
        entry.error = String(error.message ?? error);
      }
      show(entry);
    }
  } finally {
    if (args.keep) log(`kept ${dir}`);
    else
      for (const folder of [scratch, forJudges]) rmSync(folder, { recursive: true, force: true });
  }
}

/** Whether each control failed the check `tasks.json` names for it, and each planted mistake was found. */
function controlsHold(report) {
  let held = true;
  for (const entry of report.tasks) {
    const wanted =
      report.mode === 'control'
        ? [SPEC.controls[`${entry.id}.${entry.variant}`]]
        : SPEC.tasks.find(({ id }) => id === entry.id).planted;
    const failed = failures(entry);
    for (const name of wanted) {
      const caught = failed.includes(name);
      if (!caught) held = false;
      log(`${caught ? '✓' : '✗'} ${[entry.id, entry.variant].filter(Boolean).join('.')}: ${name}`);
    }
  }
  return held;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const named = SPEC.tasks.find(({ id }) => id === args.task);
  if (args.mode === 'verdict') return addVerdict(args);
  if (args.mode === 'compare') return compare(args);
  if (args.mode === 'compared') return compared(args);
  if (args.mode === 'prepare') {
    await prepare(args.path, refOf(args, named));
    process.stdout.write(`${ticketOf(named)}\n`);
    return;
  }
  const report = {
    mode: args.mode,
    model: args.mode === 'agent' ? args.model : undefined,
    judge: ['agent', 'planted'].includes(args.mode) ? args.judge : undefined,
    ref: args.ref,
    at: new Date().toISOString(),
    tasks: [],
  };
  if (args.mode === 'grade') {
    const entry = { id: named.id };
    if (args.summary) entry.agent = { result: readFileSync(args.summary, 'utf8') };
    report.tasks.push(entry);
    const scratch = mkdtempSync(join(tmpdir(), 'feature-practices-'));
    await grade(args.path, named, entry, scratch);
    writeFileSync(join(scratch, 'judge.md'), entry.brief);
    show(entry);
    log(`the judge's brief: ${join(scratch, 'judge.md')}`);
  } else await runAll(args, report);
  writeReport(report);
  const ok = ['control', 'planted'].includes(args.mode)
    ? controlsHold(report)
    : report.tasks.every(isClean);
  process.exitCode = ok ? 0 : 1;
}

await main();
