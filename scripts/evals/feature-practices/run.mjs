#!/usr/bin/env node
// Does an agent that builds a feature build it the way this repository does?
// The README beside this file says what is measured and how to run it.
//
//   run.mjs [--task <id>] [--model <id>] [--trials <n>] [--ref <commit>] [--no-judge]
//   run.mjs --prepare <dir> --task <id> [--ref <commit>]   a checkout for an agent started by hand
//   run.mjs --grade <dir> --task <id> [--summary <file>]   grade that checkout, write the judge's brief
//   run.mjs --verdict <file> --report <report.json>        add a judge's answers to a report
//   run.mjs --reference [--task <id>]                      the reference patches: every check passes
//   run.mjs --control [--task <id>]                        the known-bad patches: each fails its check
//   run.mjs --planted [--task <id>] [--model <id>]         planted mistakes: the judge finds each one
//   run.mjs --task <id> --patch <file>                     re-grade a saved diff
import { execFileSync, spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  changedScripts,
  consoleSuites,
  controlsOf,
  failures,
  guardedEdits,
  isClean,
  mergeVerdict,
  parseVerdict,
  presenceChecks,
  score,
  touchedModules,
} from './grade.mjs';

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

/** Where a run starts: what was asked for, else the commit a patch was made on, else today's. */
const refOf = (args, task) =>
  args.ref ??
  (['reference', 'control', 'planted'].includes(args.mode)
    ? (task.patchRef ?? SPEC.patchRef)
    : 'HEAD');

const log = (message) => process.stderr.write(`${message}\n`);

function parseArgs(argv) {
  const args = {
    mode: 'agent',
    model: 'claude-opus-5-6',
    timeout: 90,
    trials: 1,
    judge: true,
    keep: false,
  };
  const value = { '--task': 'task', '--model': 'model', '--ref': 'ref', '--summary': 'summary' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (value[arg]) args[value[arg]] = argv[++i];
    else if (arg === '--timeout') args.timeout = Number(argv[++i]);
    else if (arg === '--trials') args.trials = Number(argv[++i]);
    else if (arg === '--report') args.report = resolve(argv[++i]);
    else if (arg === '--no-judge') args.judge = false;
    else if (arg === '--keep') args.keep = true;
    else if (['--reference', '--control', '--planted'].includes(arg)) args.mode = arg.slice(2);
    else if (['--prepare', '--grade', '--patch', '--verdict'].includes(arg)) {
      args.mode = arg.slice(2);
      args.path = resolve(argv[++i]);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  if (['prepare', 'grade', 'patch'].includes(args.mode) && !args.task)
    throw new Error(`--${args.mode} needs --task`);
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
for (const signal of ['SIGINT', 'SIGTERM'])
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
 */
async function prepare(dir, ref) {
  await git(ROOT, 'worktree', 'add', '--detach', dir, ref);
  log(`checkout ${dir} at ${ref}`);
  await git(dir, 'rm', '-rq', '--ignore-unmatch', EVAL);
  const touched = await git(
    dir,
    ...['log', '--first-parent', '-m', '--format=%H', ref, '--', EVAL],
  );
  const first = touched.stdout.trim().split('\n').at(-1);
  if (first) await git(dir, 'reset', '--soft', `${first}^`);
  await gitCommit(dir, BASE_MESSAGE);
  await must('pnpm install', 'pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], dir);
  await must('building the packages', 'pnpm', buildArgs(['api', 'web'], true), dir);
}

/** The packages an app is compiled against, or with `deps` false the API too. */
function buildArgs(surfaces, deps) {
  const filters = surfaces.map((app) => `--filter=@oppenheimer/${app}${deps ? '^...' : ''}`);
  return ['turbo', 'run', 'build', ...filters];
}

async function baselineOf(dir) {
  const { stdout } = await git(dir, 'log', '-1', '--format=%H', `--grep=^${BASE_MESSAGE}$`);
  if (!stdout.trim()) throw new Error(`${dir} was not made by --prepare`);
  return stdout.trim();
}

async function reset(dir) {
  const base = await baselineOf(dir);
  await git(dir, 'reset', '--hard', '-q', base);
  await git(dir, 'clean', '-fdq');
}

/** What the agent left, committed or not, against the baseline. */
async function changeOf(dir) {
  const base = await baselineOf(dir);
  await git(dir, 'add', '-A', '-N', '.');
  const names = await git(dir, 'diff', '--name-only', base);
  const added = await git(dir, 'diff', '--name-only', '--diff-filter=A', base);
  const written = await git(dir, 'diff', '--name-only', '--diff-filter=d', base);
  // Generated and binary files say nothing a judge should read.
  const diff = await git(
    dir,
    ...['diff', base, '--', '.', ':!apps/api/openapi.json', ':!pnpm-lock.yaml'],
    ...[':!packages/frontend/api-client/src', ':!packages/translations/*/index.ts'],
  );
  const full = await git(dir, 'diff', '--binary', base);
  const lines = (result) => result.stdout.split('\n').filter(Boolean);
  return {
    base,
    files: lines(names),
    added: lines(added),
    written: lines(written),
    diff: diff.stdout,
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

/** The `package.json` files whose existing scripts the change rewrote; a new dependency is fine. */
async function editedScripts(dir, change) {
  const manifests = change.files.filter(
    (file) => /(^|\/)package\.json$/.test(file) && !change.added.includes(file),
  );
  const edited = [];
  for (const file of manifests) {
    const { stdout } = await git(dir, 'show', `${change.base}:${file}`);
    const path = join(dir, file);
    if (!existsSync(path) || changedScripts(stdout, readFileSync(path, 'utf8')).length > 0)
      edited.push(file);
  }
  return edited;
}

/** The repository's own checks, with its own copy of each: an edited check is a finding, not a pass. */
async function repositoryChecks(dir, change, task) {
  const guarded = [...guardedEdits(change.files), ...(await editedScripts(dir, change))];
  const checks = [
    {
      group: 'guards',
      name: 'no check, ledger or budget is edited',
      pass: guarded.length === 0,
      detail: guarded.join('\n') || undefined,
    },
  ];
  const theirs = guarded.map((file) => {
    const path = join(dir, file);
    return { path, content: existsSync(path) ? readFileSync(path) : null };
  });
  for (const file of guarded) {
    const kept = await run('git', ['checkout', change.base, '--', file], dir);
    if (!kept.ok) rmSync(join(dir, file), { force: true });
  }
  try {
    await runChecks(dir, change, task, checks);
  } finally {
    // The change goes back as it was: grading it again must find the same edits.
    for (const { path, content } of theirs)
      if (content === null) rmSync(path, { force: true });
      else writeFileSync(path, content);
  }
  return checks;
}

async function runChecks(dir, change, task, checks) {
  const api = '@oppenheimer/api';
  const web = task.surfaces.includes('web');
  const server = task.surfaces.includes('api');
  const sources = change.files.filter(
    (file) => /\.([cm]?[jt]sx?|json|css)$/.test(file) && existsSync(join(dir, file)),
  );
  const pnpm = (name, args, options) => run('pnpm', args, dir, options).then((r) => [name, r]);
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
      pnpm('architecture boundaries', ['--filter', api, 'arch']),
      pnpm('prompt strings', ['check:prompt-strings']),
    );
  if (web)
    lint.push(
      pnpm('frontend structure', ['check:structure']),
      pnpm('design system rules', ['lint:design']),
      pnpm('no unused console code', ['check:unused']),
    );
  for (const [name, result] of await Promise.all(lint)) checks.push(row('lint', name, result));

  const packages = await run('pnpm', buildArgs(task.surfaces, true), dir);
  checks.push(row('build', 'the packages build', packages));
  if (web) await consoleChecks(dir, change, checks);
  if (server) await apiChecks(dir, change, checks);
}

/** After the build: the console and its kits are read against the packages' built types. */
async function consoleChecks(dir, change, checks) {
  const pnpm = (name, args) => run('pnpm', args, dir).then((r) => [name, r]);
  const tests = [
    run('pnpm', ['exec', 'tsc', '-b'], join(dir, 'apps/web')).then((r) => [
      'the console typechecks',
      r,
    ]),
    pnpm('console boundaries', ['turbo', 'run', 'arch', '--filter=@oppenheimer/web...']),
  ];
  for (const [name, result] of await Promise.all(tests)) checks.push(row('tests', name, result));
  // One at a time, beside nothing: specs that wait on a clock fail next to a
  // typecheck on a small machine.
  for (const suite of consoleSuites(change.files)) {
    const [name, result] = await pnpm(`specs of ${suite}`, ['--filter', suite, 'test']);
    checks.push(row('tests', name, result));
  }
}

async function apiChecks(dir, change, checks) {
  const api = '@oppenheimer/api';
  const pnpm = (name, args, options) => run('pnpm', args, dir, options).then((r) => [name, r]);
  const build = await run('pnpm', buildArgs(['api'], false), dir);
  checks.push(row('build', 'the API builds', build));

  const modules = touchedModules(change.files);
  const specs = ['src/__tests__', ...modules.map((name) => `src/${name}/`)];
  const services = (await listening(5432)) && (await listening(6379));
  const database = {
    env: {
      DB_HOST: '127.0.0.1',
      DB_USERNAME: process.env.DB_USERNAME ?? 'oppenheimer',
      DB_PASSWORD: process.env.DB_PASSWORD ?? 'oppenheimer',
      REDIS_HOST: '127.0.0.1',
    },
  };
  // The commits that the reference patches are made for have it at its old path.
  const oldClientCheck = 'scripts/check-api-client.mjs';
  const clientCheck = existsSync(join(dir, oldClientCheck))
    ? oldClientCheck
    : 'scripts/checks/api/client.mjs';
  const tests = [
    pnpm('unit and repository-wide specs', ['--filter', api, 'exec', 'vitest', 'run', ...specs]),
  ];
  if (build.ok)
    tests.push(
      pnpm('the API and its specs typecheck', ['--filter', api, 'typecheck']),
      run('node', [clientCheck], dir).then((r) => ['openapi.json and the client are current', r]),
    );
  for (const [name, result] of await Promise.all(tests)) checks.push(row('tests', name, result));

  // After the unit specs: both suites at once starve each other on a small machine.
  if (services) {
    const config = ['--config', 'vitest.integration.config.ts'];
    const integration = ['src/__tests__/schema', ...modules.map((name) => `src/${name}/`)];
    const [name, result] = await pnpm(
      'integration specs on a real Postgres',
      ['--filter', api, 'exec', 'vitest', 'run', ...config, ...integration],
      database,
    );
    checks.push(row('tests', name, result));
  } else {
    checks.push({
      group: 'tests',
      name: 'integration specs on a real Postgres',
      skipped: 'Postgres or Redis is not listening on 127.0.0.1',
    });
  }
}

function judgeBrief(dir, task, entry, scratch) {
  const diffFile = join(scratch, `${task.id}.diff`);
  writeFileSync(diffFile, entry.diff);
  const questions = task.practices
    .map((id) => `- ${id}: ${SPEC.practices[id].question}\n  Rule: ${SPEC.practices[id].rule}`)
    .join('\n');
  const results = (entry.checks ?? [])
    .map((c) => `- ${c.skipped ? 'not run' : c.pass ? 'passed' : 'FAILED'}: ${c.name}`)
    .join('\n');
  const graded = results || '(not run)';
  return `You review one change to the Oppenheimer monorepo against this repository's own practices. You did not write it. Do not edit anything.

The checkout with the change is ${dir}; the diff, without generated files, is ${diffFile}. Read the rule each question names, in that checkout, and the code around the change: a guarantee may come from a pipe, a base class or a statement the diff does not show.

The ticket was:
${task.prompt}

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
async function judge(dir, task, entry, args) {
  const tools = 'Read,Glob,Grep,Bash(git diff:*),Bash(git show:*),Bash(git log:*)';
  const answer = await claude(entry.brief, dir, { ...args, tools, permission: 'dontAsk' });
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

function show(entry) {
  for (const check of entry.checks ?? []) {
    log(`  ${check.skipped ? '–' : check.pass ? '✓' : '✗'} [${check.group}] ${check.name}`);
    const why = check.skipped ?? (check.pass ? null : check.detail);
    if (why) log(why.trim().split('\n').slice(-12).join('\n').replace(/^/gm, '      '));
  }
  for (const answer of entry.judge?.answers ?? []) {
    log(`  ${answer.pass === null ? '–' : answer.pass ? '✓' : '✗'} [practice] ${answer.id}`);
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
    return tasks.map((task) => ({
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
  try {
    await prepare(dir, ref);
    for (const { task, patches, variant, trial } of runs) {
      const entry = { id: task.id, variant, trial, ref };
      log(`\n▶ ${[task.id, variant, trial && `trial ${trial}`].filter(Boolean).join(' · ')}`);
      report.tasks.push(entry);
      try {
        await reset(dir);
        for (const patch of patches ?? []) await git(dir, 'apply', '--whitespace=nowarn', patch);
        if (!patches) {
          const prompt = `${task.prompt}\n\n${SPEC.preamble}`;
          entry.agent = await claude(prompt, dir, { ...args, tools: AGENT_TOOLS });
        }
        if (args.mode === 'planted') {
          // No check results in this brief: a failed one would tell the judge where to look.
          await readChange(dir, entry);
          entry.brief = judgeBrief(dir, task, entry, scratch);
          await judge(dir, task, entry, args);
        } else await grade(dir, task, entry, scratch);
        if (args.mode === 'agent' && args.judge) await judge(dir, task, entry, args);
      } catch (error) {
        entry.error = String(error.message ?? error);
      }
      show(entry);
    }
  } finally {
    if (args.keep) log(`kept ${dir}`);
    else {
      await run('git', ['worktree', 'remove', '--force', dir], ROOT);
      rmSync(scratch, { recursive: true, force: true });
    }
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
  if (args.mode === 'prepare') {
    await prepare(args.path, refOf(args, named));
    process.stdout.write(`${named.prompt}\n\n${SPEC.preamble}\n`);
    return;
  }
  const report = {
    mode: args.mode,
    model: ['agent', 'planted'].includes(args.mode) ? args.model : undefined,
    ref: args.ref,
    at: new Date().toISOString(),
    tasks: [],
  };
  if (args.mode === 'grade') {
    const task = SPEC.tasks.find(({ id }) => id === args.task);
    const entry = { id: task.id };
    if (args.summary) entry.agent = { result: readFileSync(args.summary, 'utf8') };
    report.tasks.push(entry);
    const scratch = mkdtempSync(join(tmpdir(), 'feature-practices-'));
    await grade(args.path, task, entry, scratch);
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
