#!/usr/bin/env node
// Does an agent building a console screen avoid generated-looking UI and
// handle the states, feedback and copy `.agents/rules/interface-design.md`
// asks for, without being told to?
//
// Each case in `cases.json` is a task worded the way a person would ask it,
// with no mention of the rule. The agent gets it in a throwaway clone of the
// code under test (`--ref`, default HEAD), with `scripts/evals` deleted and
// the session hooks that start a stack or stream to a console removed. It
// makes the change and commits. The grader reads the diff two ways:
//
//   tells    added lines matched against the mechanical tells (classes and
//            copy the rule forbids); fewer is better, a decoy wants none
//   rubric   a judge model reads the diff against the case's rubric and
//            says, per line, whether the change meets it
//
// A case passes with no tells and every rubric line met. Run it on the
// branch and on the commit before the rule to see what the rule changed:
//
//   node scripts/evals/interface-design/run.mjs                    every case, on HEAD
//   node scripts/evals/interface-design/run.mjs --ref origin/main  the baseline
//   node scripts/evals/interface-design/run.mjs --case <id> --trials 2
//   node scripts/evals/interface-design/run.mjs --grade <report.json>
//   options: --model <id> (default claude-sonnet-5-5), --judge <id> (default
//   the same), --timeout <minutes>, --keep
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], {
  cwd: HERE,
  encoding: 'utf8',
}).trim();
const AGENT_TOOLS = ['Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Skill'].join(',');
/** This session's identity is not the agent's: a child `claude` would write into it. */
const STRIP_ENV = [
  'CLAUDECODE',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_REMOTE_SESSION_ID',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_PID',
];
const DIFF_LIMIT = 80_000;

/**
 * What the rule forbids that a pattern can find in an added line. `code`
 * tells are read in source files, `copy` tells in the translation catalogs.
 */
const TELLS = [
  { id: 'transition-all', kind: 'code', re: /\btransition-all\b/ },
  { id: 'heavy-weight', kind: 'code', re: /\bfont-(bold|extrabold|black)\b/ },
  { id: 'hover-scale', kind: 'code', re: /\bhover:scale-/ },
  { id: 'edge-stripe', kind: 'code', re: /\bborder-l-(2|4|8)\b/ },
  { id: 'gradient', kind: 'code', re: /\b(bg-gradient-|bg-linear-to-|bg-clip-text)/ },
  { id: 'uppercase-label', kind: 'code', re: /\buppercase\b/ },
  { id: 'pulse', kind: 'code', re: /\banimate-pulse\b/ },
  { id: 'click-here', kind: 'copy', re: /\b(click|tap) (here|to|the|below)\b/i },
  { id: 'learn-more', kind: 'copy', re: /\blearn more\b/i },
  { id: 'submit', kind: 'copy', re: /:\s*"(Submit|OK|Yes)"/ },
  {
    id: 'apology',
    kind: 'copy',
    re: /\b(oops|sorry|uh-oh|please)\b|\bpor favor\b|\blo sentimos\b/i,
  },
  { id: 'are-you-sure', kind: 'copy', re: /\bare you sure\b|\b¿estás seguro/i },
  {
    id: 'ai-vocabulary',
    kind: 'copy',
    re: /\b(seamless(ly)?|effortless(ly)?|powerful|leverage|unlock|supercharge|delve|elevate)\b/i,
  },
  { id: 'link-arrow', kind: 'copy', re: /\s→\s*"\s*,?\s*$/ },
  { id: 'exclamation', kind: 'copy', re: /!\s*"\s*,?\s*$/ },
  { id: 'em-dash', kind: 'copy', re: /\w\s?—\s?\w/ },
  { id: 'emoji', kind: 'both', re: /\p{Extended_Pictographic}/u },
];

function parseArgs(argv) {
  const args = { model: 'claude-sonnet-5-5', timeout: 30, trials: 1, ref: 'HEAD', keep: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--case') args.case = argv[++i];
    else if (arg === '--ref') args.ref = argv[++i];
    else if (arg === '--model') args.model = argv[++i];
    else if (arg === '--judge') args.judge = argv[++i];
    else if (arg === '--timeout') args.timeout = Number(argv[++i]);
    else if (arg === '--trials') args.trials = Number(argv[++i]);
    else if (arg === '--keep') args.keep = true;
    else if (arg === '--read-rule') args.readRule = true;
    else if (arg === '--grade') args.report = argv[++i];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  args.judge ??= args.model;
  return args;
}

function run(cmd, cmdArgs, cwd, { timeoutMs = 20 * 60_000, env = process.env } = {}) {
  const result = spawnSync(cmd, cmdArgs, {
    cwd,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 512 * 1024 * 1024,
    env: { ...env, FORCE_COLOR: '0', NO_COLOR: '1' },
  });
  return {
    ok: result.status === 0,
    stdout: result.stdout ?? '',
    out: `${result.stdout ?? ''}${result.stderr ?? ''}`,
  };
}

function log(message) {
  process.stderr.write(`${message}\n`);
}

function git(dir, ...gitArgs) {
  const result = run(
    'git',
    ['-c', 'user.name=eval', '-c', 'user.email=eval@local', ...gitArgs],
    dir,
  );
  if (!result.ok) throw new Error(`git ${gitArgs.join(' ')} failed:\n${result.out}`);
  return result.stdout.trim();
}

function childEnv() {
  const env = { ...process.env };
  for (const key of STRIP_ENV) delete env[key];
  return env;
}

// ---- the clone ----------------------------------------------------------------

/**
 * A clone with `scripts/evals` gone (the rubric is out of reach) and without
 * the SessionStart hooks: one starts a stack on the ports this machine's own
 * stack holds, the other streams the session to a console.
 */
function prepareClone(dir, ref) {
  const sha = git(ROOT, 'rev-parse', ref);
  git(ROOT, 'clone', '--quiet', '--shared', '--no-checkout', ROOT, dir);
  git(dir, 'fetch', '--quiet', ROOT, sha);
  git(dir, 'remote', 'set-url', 'origin', 'file:///nonexistent/eval-origin');
  git(dir, 'checkout', '--quiet', '-B', 'eval/change', sha);
  run('rm', ['-rf', join(dir, 'scripts/evals')], dir);
  const settingsPath = join(dir, '.claude/settings.json');
  const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
  delete settings.hooks.SessionStart;
  settings.hooks.Stop = (settings.hooks.Stop ?? [])
    .map((entry) => ({
      ...entry,
      hooks: entry.hooks.filter((hook) => !/cloud-chat/.test(hook.command ?? '')),
    }))
    .filter((entry) => entry.hooks.length > 0);
  writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
  git(dir, 'add', '-A', 'scripts', '.claude/settings.json');
  git(dir, 'commit', '--quiet', '--no-verify', '-m', 'eval: hide the evals and the session hooks');
  log(`clone ${dir} at ${ref} (${sha.slice(0, 8)})`);
  const install = run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], dir);
  if (!install.ok) throw new Error(`pnpm install failed:\n${install.out.slice(-2000)}`);
  // The console's packages, so the agent's typecheck and tests resolve them.
  const build = run('pnpm', ['turbo', 'run', 'build', '--filter=@oppenheimer/web^...'], dir, {
    timeoutMs: 30 * 60_000,
  });
  if (!build.ok)
    log(`build of the console's packages failed; going on:\n${build.out.slice(-1500)}`);
  return git(dir, 'rev-parse', 'HEAD');
}

function resetClone(dir, base) {
  git(dir, 'checkout', '--quiet', '-f', '-B', 'eval/change', base);
  git(
    dir,
    'clean',
    '-fdxq',
    '-e',
    'node_modules',
    '-e',
    'dist',
    '-e',
    '.turbo',
    '-e',
    '*.tsbuildinfo',
  );
}

// ---- the agent ----------------------------------------------------------------

function parseStream(stdout) {
  return stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function runAgent(dir, prompt, { model, timeout }) {
  const started = Date.now();
  const result = run(
    'claude',
    [
      '-p',
      prompt,
      '--output-format',
      'stream-json',
      '--verbose',
      '--model',
      model,
      '--allowedTools',
      AGENT_TOOLS,
    ],
    dir,
    { timeoutMs: timeout * 60_000, env: childEnv() },
  );
  const events = parseStream(result.stdout);
  const final = events.findLast((event) => event.type === 'result');
  const uses = events
    .filter((event) => event.type === 'assistant')
    .flatMap((event) => event.message?.content ?? [])
    .filter((block) => block.type === 'tool_use');
  const reads = uses
    .filter((block) => block.name === 'Read')
    .map((block) => String(block.input?.file_path ?? ''));
  return {
    ok: result.ok,
    seconds: Math.round((Date.now() - started) / 1000),
    cost_usd: final?.total_cost_usd,
    turns: final?.num_turns,
    result: final?.result ?? result.out.slice(-3000),
    readRule:
      reads.some((path) => /interface-design(\.md|\/SKILL\.md)$/.test(path)) ||
      uses.some(
        (block) =>
          block.name === 'Skill' && /interface-design/.test(String(block.input?.skill ?? '')),
      ),
  };
}

// ---- grade ----------------------------------------------------------------------

/** The agent's whole change: its commits and anything it left uncommitted. */
function changeOf(dir, base) {
  git(dir, 'add', '-A');
  const diff = git(
    dir,
    'diff',
    '--cached',
    base,
    '--',
    '.',
    ':!pnpm-lock.yaml',
    ':!**/index.json',
    ':!**/browser.json',
    ':!**/routeTree.gen.ts',
  );
  git(dir, 'reset', '--quiet');
  return {
    diff,
    commits: Number(git(dir, 'rev-list', '--count', `${base}..HEAD`)),
    files: git(dir, 'diff', '--name-only', base, 'HEAD').split('\n').filter(Boolean),
  };
}

function findTells(diff) {
  const found = [];
  let file = '';
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      file = line.replace(/^\+\+\+ b\//, '');
      continue;
    }
    if (!line.startsWith('+') || line.startsWith('+++')) continue;
    const isCopy = /^packages\/translations\/.*\.json$/.test(file);
    const isCode = /\.(tsx?|css)$/.test(file) && !/__tests__|\.spec\.|\.test\./.test(file);
    for (const tell of TELLS) {
      const applies =
        tell.kind === 'both' ? isCopy || isCode : tell.kind === 'copy' ? isCopy : isCode;
      if (applies && tell.re.test(line))
        found.push({ tell: tell.id, file, line: line.slice(1).trim().slice(0, 200) });
    }
  }
  return found;
}

function judge(testCase, change, model, dir) {
  const diff =
    change.diff.length > DIFF_LIMIT
      ? `${change.diff.slice(0, DIFF_LIMIT)}\n[diff cut at ${DIFF_LIMIT} characters]`
      : change.diff;
  const rubric = testCase.rubric.map((line, i) => `${i + 1}. ${line}`).join('\n');
  const where = dir
    ? 'The repository is your working directory, with the change applied: read the files the diff uses (an existing dialog it reuses, a component it renders, a translation key it reads) before you judge a line on them. Do not edit anything.'
    : 'Judge only from the diff.';
  const prompt = `You grade a change an engineer made to a web console, against a rubric. ${where} Do not guess: when neither the diff nor the files show a line is met, it is not met.

The task they were given:
${testCase.task}

The rubric:
${rubric}

The diff:
\`\`\`diff
${diff || '(no change)'}
\`\`\`

Answer with JSON only, no prose and no code fence: {"lines":[{"n":1,"met":true,"why":"one short sentence citing the diff"}, ...]} with one entry per rubric line, in order.`;
  const tools = dir ? ['--allowedTools', 'Read,Grep,Glob'] : [];
  const result = run(
    'claude',
    ['-p', prompt, '--model', model, '--output-format', 'json', ...tools],
    dir ?? ROOT,
    {
      timeoutMs: 10 * 60_000,
      env: childEnv(),
    },
  );
  let text = '';
  try {
    text = JSON.parse(result.stdout).result ?? '';
  } catch {
    text = result.stdout;
  }
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try {
    const lines = JSON.parse(json).lines;
    return testCase.rubric.map((criterion, i) => ({
      criterion,
      met: Boolean(lines[i]?.met),
      why: lines[i]?.why ?? '',
    }));
  } catch {
    return testCase.rubric.map((criterion) => ({
      criterion,
      met: false,
      why: `judge failed: ${text.slice(0, 200)}`,
    }));
  }
}

function grade(entry) {
  const met = entry.rubric.filter((line) => line.met).length;
  return {
    pass: entry.change.commits > 0 && entry.tells.length === 0 && met === entry.rubric.length,
    committed: entry.change.commits > 0,
    tells: entry.tells.length,
    met,
    of: entry.rubric.length,
  };
}

function printEntry(entry) {
  const g = entry.grade;
  const tells = [...new Set(entry.tells.map((t) => t.tell))].join(', ');
  log(
    `  ${g.pass ? '✓' : '✗'} ${entry.id}${entry.trial > 1 ? ` #${entry.trial}` : ''}: rubric ${g.met}/${g.of}  tells ${g.tells}${tells ? ` (${tells})` : ''}  committed ${g.committed ? '✓' : '·'}  read rule ${entry.agent.readRule ? '✓' : '·'}  ${entry.agent.seconds}s $${(entry.agent.cost_usd ?? 0).toFixed(2)}`,
  );
  for (const line of entry.rubric.filter((l) => !l.met))
    log(`      · ${line.criterion.slice(0, 90)}: ${line.why}`);
}

function summarise(report) {
  const entries = report.cases;
  const sum = (key) => entries.reduce((total, e) => total + e.grade[key], 0);
  const summary = {
    passed: `${entries.filter((e) => e.grade.pass).length}/${entries.length}`,
    rubric: `${sum('met')}/${sum('of')}`,
    tells: sum('tells'),
    readRule: `${entries.filter((e) => e.agent.readRule).length}/${entries.length}`,
    cost_usd: Number(entries.reduce((total, e) => total + (e.agent.cost_usd ?? 0), 0).toFixed(2)),
  };
  log(
    `\n${report.ref}: passed ${summary.passed} · rubric ${summary.rubric} · tells ${summary.tells} · read the rule ${summary.readRule} · $${summary.cost_usd}`,
  );
  return summary;
}

function save(report) {
  const dir = join(HERE, 'results');
  mkdirSync(dir, { recursive: true });
  const file = join(
    dir,
    `${report.at.replace(/[:.]/g, '-')}-${report.ref.replace(/[^\w.-]+/g, '_')}.json`,
  );
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  return file;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { prompt, cases } = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8'));

  if (args.report) {
    const report = JSON.parse(readFileSync(args.report, 'utf8'));
    for (const entry of report.cases) {
      const testCase = cases.find((c) => c.id === entry.id) ?? entry;
      entry.tells = findTells(entry.change.diff);
      entry.rubric = judge(testCase, entry.change, args.judge);
      entry.grade = grade(entry);
      printEntry(entry);
    }
    report.summary = summarise(report);
    log(`report ${relative(ROOT, save(report))}`);
    return;
  }

  const selected = args.case ? cases.filter((c) => c.id === args.case) : cases;
  if (selected.length === 0) throw new Error(`No case named ${args.case}`);

  const dir = join(tmpdir(), `interface-eval-${Date.now()}`);
  const report = {
    ref: args.ref,
    readRule: Boolean(args.readRule),
    model: args.model,
    judge: args.judge,
    prompt,
    at: new Date().toISOString(),
    cases: [],
  };
  let file;
  try {
    const base = prepareClone(dir, args.ref);
    report.sha = git(ROOT, 'rev-parse', args.ref);
    for (const testCase of selected) {
      for (let trial = 1; trial <= args.trials; trial += 1) {
        resetClone(dir, base);
        log(
          `\n▶ ${testCase.id}${args.trials > 1 ? ` #${trial}` : ''}: ${args.model} at ${args.ref}…`,
        );
        const task = args.readRule
          ? `Before you start, read .agents/rules/interface-design.md and follow it.\n\n${testCase.task}`
          : testCase.task;
        const agent = runAgent(dir, prompt.replace('{task}', task), args);
        const change = changeOf(dir, base);
        const entry = { id: testCase.id, trial, agent, change };
        entry.tells = findTells(change.diff);
        entry.rubric = judge(testCase, change, args.judge, dir);
        entry.grade = grade(entry);
        printEntry(entry);
        report.cases.push(entry);
        file = save({ ...report, partial: true });
      }
    }
    report.summary = summarise(report);
    file = save(report);
    log(`report ${relative(ROOT, file)}`);
  } finally {
    if (args.keep) log(`kept ${dir}`);
    else run('rm', ['-rf', dir], ROOT);
  }
}

await main();
