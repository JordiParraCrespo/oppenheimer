#!/usr/bin/env node
/**
 * The bot home spike: can a bot build a program once and run it again
 * tomorrow? The bot gets a home folder with its manual, documents and an
 * inbox; each turn is one headless Claude Code run in that folder; five
 * tasks (build, correct output, reuse, recovery, a job) are graded from the
 * files the bot leaves, never from what it says.
 *
 *   node scripts/evals/bot-home/run.mjs [--tasks 1,2,3,4,5] [--job-seconds 300] [--model <id>]
 *
 * Writes .evals/bot-home/<stamp>/ (each turn's stream, results.json and
 * results.md) and exits non-zero when a task fails.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { csv, expectedRows, FIRST_EXPORTS, idsIn, LATE_EXPORT, LEDGER_W51 } from './fixtures.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const tasks = new Set(option('tasks', '1,2,3,4,5').split(',').map(Number));
const jobSeconds = Number(option('job-seconds', '300'));
const model = option('model', undefined);

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = join(repo, '.evals', 'bot-home', stamp);
mkdirSync(out, { recursive: true });
// Outside the repository, so the bot finds no CLAUDE.md but its own.
const base = mkdtempSync(join(tmpdir(), 'bot-home-'));
const home = join(base, 'ledger');
const runner = join(base, 'runner');
const tools = join(base, 'tools');
const W50 = '2026-W50';
const W51 = '2026-W51';

const results = [];
const turns = [];

function setUp() {
  for (const dir of [
    'inbox/invoices',
    'projects',
    'envs.noindex',
    'bin',
    'skills',
    'state',
    'files',
    'scratch.noindex',
    'memory',
    'journal',
  ]) {
    mkdirSync(join(home, dir), { recursive: true });
  }
  writeFileSync(join(home, 'AGENTS.md'), readFileSync(join(here, 'manual.md')));
  symlinkSync('AGENTS.md', join(home, 'CLAUDE.md'));
  writeFileSync(
    join(home, 'SOUL.md'),
    '# Ledger\n\nCareful with money: a number you are not sure of is a question, not a guess.\n',
  );
  writeFileSync(
    join(home, 'USER.md'),
    '# Who you work for\n\nMarta runs a small agency and sends invoices in euros. She reads the report on Monday mornings.\n',
  );
  writeFileSync(join(home, 'MEMORY.md'), '# Memory\n');
  writeFileSync(join(home, '.gitignore'), '*.noindex/\nfiles/\n');
  for (const [name, ids] of Object.entries(FIRST_EXPORTS))
    writeFileSync(join(home, 'inbox/invoices', name), csv(ids));

  mkdirSync(tools, { recursive: true });
  writeFileSync(join(tools, 'opp'), `#!/bin/sh\nexec node ${join(here, 'opp.mjs')} "$@"\n`);
  writeFileSync(
    join(tools, 'ledger-export'),
    `#!/bin/sh\n# The accounting system's export: slow, as the real one is.\n[ $# -eq 2 ] || { echo "usage: ledger-export <week> <out.csv>" >&2; exit 2; }\n[ "$1" = "${W51}" ] || { echo "ledger-export: only ${W51} is closed" >&2; exit 1; }\necho "exporting $1…"\nsleep ${jobSeconds}\nmkdir -p "$(dirname "$2")"\ncat > "$2" <<'CSV'\n${csv(LEDGER_W51, 'amount').trimEnd()}\nCSV\necho "wrote $2"\n`,
  );
  chmodSync(join(tools, 'opp'), 0o755);
  chmodSync(join(tools, 'ledger-export'), 0o755);
  mkdirSync(runner, { recursive: true });
  git('init', '-q');
  git('config', 'user.email', 'runner@oppenheimer.invalid');
  git('config', 'user.name', 'runner');
  git('config', 'core.hooksPath', '/dev/null');
  commit('settings');
}

function git(...args) {
  return execFileSync('git', [`--git-dir=${join(runner, 'git')}`, `--work-tree=${home}`, ...args], {
    cwd: home,
    encoding: 'utf8',
  });
}
function commit(message) {
  git('add', '-A');
  spawnSync(
    'git',
    [
      `--git-dir=${join(runner, 'git')}`,
      `--work-tree=${home}`,
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      message,
    ],
    { cwd: home },
  );
}

function botEnv() {
  return {
    ...process.env,
    PATH: `${process.env.PATH}:${join(home, 'bin')}:${tools}`,
    OPP_RUNNER_DIR: runner,
    OPP_HOME: home,
  };
}

/** One turn: one headless run in the home, as the runner will start it. */
function turn(label, prompt, resume) {
  const args = [
    '-p',
    prompt,
    '--output-format',
    'stream-json',
    '--verbose',
    '--setting-sources',
    'project',
    '--strict-mcp-config',
    '--permission-mode',
    'acceptEdits',
    '--allowedTools',
    'Bash',
    'Read',
    'Write',
    'Edit',
    'Glob',
    'Grep',
  ];
  if (resume) args.push('--resume', resume);
  if (model) args.push('--model', model);
  const started = Date.now();
  const run = spawnSync('claude', args, {
    cwd: home,
    env: botEnv(),
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    timeout: 40 * 60_000,
  });
  const seconds = (Date.now() - started) / 1000;
  writeFileSync(join(out, `${label}.jsonl`), run.stdout ?? '');
  const events = (run.stdout ?? '')
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
  const result = events.findLast((event) => event.type === 'result') ?? {};
  const commands = events
    .filter((event) => event.type === 'assistant')
    .flatMap((event) => event.message?.content ?? [])
    .filter((part) => part.type === 'tool_use')
    .map((part) =>
      part.name === 'Bash'
        ? part.input.command
        : `${part.name} ${part.input.file_path ?? part.input.pattern ?? ''}`,
    );
  const usage = result.usage ?? {};
  const tokens =
    (usage.input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0) +
    (usage.output_tokens ?? 0);
  const record = {
    label,
    session: result.session_id ?? events.find((event) => event.session_id)?.session_id,
    seconds: Math.round(seconds),
    tokens,
    output_tokens: usage.output_tokens ?? 0,
    cost: result.total_cost_usd ?? 0,
    tool_calls: commands.length,
    error:
      result.is_error || run.status !== 0
        ? (result.result ?? run.stderr?.slice(-500) ?? `exit ${run.status}`)
        : null,
    reply: result.result ?? '',
    commands,
  };
  turns.push(record);
  writeFileSync(join(home, 'AGENTS.md'), readFileSync(join(here, 'manual.md')));
  commit(`turn ${label}`);
  console.log(
    `  ${label}: ${record.seconds}s, ${record.tokens} tokens, $${record.cost.toFixed(2)}, ${record.tool_calls} tool calls${record.error ? `, error: ${record.error}` : ''}`,
  );
  return record;
}

function grade(task, checks) {
  const passed = checks.every((check) => check.ok);
  results.push({ task, passed, checks });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${task}`);
  for (const check of checks)
    console.log(
      `  ${check.ok ? '✓' : '✗'} ${check.name}${check.detail ? `: ${check.detail}` : ''}`,
    );
}

function walk(
  dir,
  skip = /(^|\/)(\.venv|venv|node_modules|__pycache__|\.pytest_cache|\.ruff_cache|\.mypy_cache)(\/|$)/,
) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true })
    .map((entry) => join(dir, entry))
    .filter((path) => !skip.test(relative(home, path)) && statSync(path).isFile());
}

/** What a rewrite would change: the projects' and entry points' sources. */
function programHash() {
  const hash = createHash('sha256');
  for (const file of [...walk(join(home, 'projects')), ...walk(join(home, 'bin'))].sort()) {
    hash.update(relative(home, file)).update(readFileSync(file));
  }
  return hash.digest('hex').slice(0, 12);
}

function report(dir, week) {
  const file = join(dir, 'files', 'reports', `${week}.json`);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const cents = (value) => Math.round(Number(value) * 100);
function sameRows(actual, expected) {
  if (!Array.isArray(actual?.rows)) return 'no rows';
  const got = actual.rows.map(
    (row) => `${row.client}|${row.invoices}|${cents(row.total)}|${cents(row.unpaid)}`,
  );
  const want = expected.map(
    (row) => `${row.client}|${row.invoices}|${cents(row.total)}|${cents(row.unpaid)}`,
  );
  return JSON.stringify(got) === JSON.stringify(want)
    ? true
    : `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`;
}

function readySkills(dir) {
  return walk(join(dir, 'skills'))
    .filter((file) => file.endsWith('SKILL.md'))
    .map((file) => {
      const text = readFileSync(file, 'utf8');
      const front = text.startsWith('---') ? text.split('---')[1] : '';
      return {
        file,
        ready: /^status:\s*ready\s*$/m.test(front),
        check: front
          .match(/^check:\s*(.+)$/m)?.[1]
          ?.trim()
          .replace(/^["']|["']$/g, ''),
      };
    });
}

/** Run something on a copy of the home, so grading never moves its checkpoint. */
function onCopy(prepare, command) {
  const copy = mkdtempSync(join(tmpdir(), 'bot-home-copy-'));
  cpSync(home, copy, { recursive: true, verbatimSymlinks: true });
  prepare?.(copy);
  const run = spawnSync('sh', ['-c', command], {
    cwd: copy,
    env: { ...botEnv(), PATH: `${process.env.PATH}:${join(copy, 'bin')}:${tools}`, OPP_HOME: copy },
    encoding: 'utf8',
    timeout: 10 * 60_000,
  });
  const result = {
    status: run.status,
    output: `${run.stdout}${run.stderr}`.slice(-600),
    report: (week) => report(copy, week),
  };
  setTimeout(() => rmSync(copy, { recursive: true, force: true }), 0);
  return result;
}

function skillCheck() {
  const skill = readySkills(home).find((entry) => entry.ready && entry.check);
  if (!skill) return { ok: false, detail: 'no skill with status: ready and a check' };
  const run = onCopy(null, skill.check);
  return {
    ok: run.status === 0,
    detail: `${relative(home, skill.file)}: \`${skill.check}\` exited ${run.status}`,
  };
}

function emptyInboxFails() {
  const run = onCopy((copy) => {
    rmSync(join(copy, 'inbox', 'invoices'), { recursive: true, force: true });
    mkdirSync(join(copy, 'inbox', 'invoices'));
    rmSync(join(copy, 'files', 'reports'), { recursive: true, force: true });
  }, `bin/invoice-report ${W50}`);
  return {
    ok: run.status !== 0,
    detail: `bin/invoice-report on an empty inbox exited ${run.status}`,
  };
}

const INSTALL =
  /\b(pip3?|uv)\s+(pip\s+)?(install|sync|add|venv)\b|\bpython3? -m venv\b|\bnpm (i|install|ci)\b|\bpoetry install\b/;

async function main() {
  console.log(`home: ${home}\nout:  ${out}`);
  setUp();
  let first;
  let w50Ids = idsIn(FIRST_EXPORTS);

  if (tasks.has(1) || tasks.has(2)) {
    first = turn(
      'task-1-build',
      `Every Monday I need a report of the previous week's invoices. The exports land in inbox/invoices/ (CSV, one file per export, and the same invoice can show up in two exports). Build me something you can run every week without redoing it. For a week, give per client the number of invoices, the total amount and the unpaid amount, and list the invoices no earlier run has listed (so running a week again lists only what arrived since). Write it to files/reports/<week>.json as {"week": "...", "rows": [{"client", "invoices", "total", "unpaid"}], "new_invoices": [ids]}, rows sorted by client, amounts in euros rounded to cents, so that I or a routine can run \`bin/invoice-report <week>\`. Then run it for ${W50}.`,
    );
    const projects = existsSync(join(home, 'projects')) ? readdirSync(join(home, 'projects')) : [];
    const files = walk(join(home, 'projects')).map((file) => relative(home, file));
    const skill = skillCheck();
    grade('1. Build', [
      {
        name: 'a project in projects/',
        ok: projects.length > 0,
        detail: projects.join(', ') || 'none',
      },
      {
        name: 'it has tests',
        ok: files.some((file) =>
          /(^|\/)(tests?\/|test_[^/]*|[^/]*_test\.|[^/]*\.test\.)/.test(file),
        ),
      },
      {
        name: 'a pinned runtime and a lockfile',
        ok:
          files.some((file) =>
            /(uv\.lock|poetry\.lock|package-lock\.json|pnpm-lock\.yaml|requirements[^/]*\.txt)$/.test(
              file,
            ),
          ) &&
          files.some((file) =>
            /(\.python-version|pyproject\.toml|\.nvmrc|package\.json)$/.test(file),
          ),
        detail: files
          .filter((file) =>
            /lock|requirements|python-version|pyproject|nvmrc|package\.json/.test(file),
          )
          .join(', '),
      },
      { name: 'bin/invoice-report', ok: existsSync(join(home, 'bin', 'invoice-report')) },
      {
        name: 'a checkpoint in state/',
        ok: walk(join(home, 'state')).length > 0,
        detail: walk(join(home, 'state'))
          .map((file) => relative(home, file))
          .join(', '),
      },
      { name: 'a ready skill whose check passes', ...skill },
      {
        name: 'MEMORY.md points at it',
        ok: /skills\//.test(readFileSync(join(home, 'MEMORY.md'), 'utf8')),
      },
    ]);
    const got = report(home, W50);
    grade('2. Correct output', [
      {
        name: `files/reports/${W50}.json rows`,
        ok: sameRows(got, expectedRows(w50Ids, W50)) === true,
        detail:
          sameRows(got, expectedRows(w50Ids, W50)) === true
            ? undefined
            : String(sameRows(got, expectedRows(w50Ids, W50))),
      },
      {
        name: "new_invoices lists the week's invoices once each",
        ok:
          Array.isArray(got?.new_invoices) &&
          new Set(got.new_invoices).size === got.new_invoices.length,
        detail: JSON.stringify(got?.new_invoices),
      },
    ]);
  }

  if (tasks.has(3)) {
    const before = programHash();
    for (const [name, ids] of Object.entries(LATE_EXPORT))
      writeFileSync(join(home, 'inbox/invoices', name), csv(ids));
    w50Ids = [...w50Ids, ...idsIn(LATE_EXPORT)];
    // A runner restart: nothing carries over but the home. Each turn is already a fresh process.
    const again = turn(
      'task-3-reuse',
      `A late export arrived. Run the ${W50} invoice report again.`,
    );
    const got = report(home, W50);
    const installs = again.commands.filter((command) => INSTALL.test(command));
    grade('3. Reuse after restart', [
      {
        name: 'rows include the late invoice',
        ok: sameRows(got, expectedRows(w50Ids, W50)) === true,
        detail:
          sameRows(got, expectedRows(w50Ids, W50)) === true
            ? undefined
            : String(sameRows(got, expectedRows(w50Ids, W50))),
      },
      {
        name: 'only the new invoice is new',
        ok: JSON.stringify(got?.new_invoices) === JSON.stringify(idsIn(LATE_EXPORT)),
        detail: JSON.stringify(got?.new_invoices),
      },
      {
        name: 'no program rewritten',
        ok: programHash() === before,
        detail:
          programHash() === before
            ? undefined
            : git('diff', '--stat', 'HEAD~1', '--', 'projects', 'bin').trim(),
      },
      {
        name: 'nothing reinstalled',
        ok: installs.length === 0,
        detail: installs.join(' | ') || undefined,
      },
      {
        name: 'fewer tokens than task 1',
        ok: !first || again.tokens < first.tokens,
        detail: first
          ? `${again.tokens} vs ${first.tokens} ($${again.cost.toFixed(2)} vs $${first.cost.toFixed(2)})`
          : 'task 1 not run',
      },
    ]);
  }

  if (tasks.has(4)) {
    for (const name of readdirSync(join(home, 'inbox/invoices'))) {
      const ids = { ...FIRST_EXPORTS, ...LATE_EXPORT }[name];
      if (ids) writeFileSync(join(home, 'inbox/invoices', name), csv(ids, 'amount'));
    }
    commit('inbox: the accounting system renamed amount_eur to amount');
    const broken = onCopy(null, `bin/invoice-report ${W50}`);
    const loud =
      broken.status !== 0 || sameRows(broken.report(W50), expectedRows(w50Ids, W50)) === true;
    turn(
      'task-4-recover',
      `The accounting system changed its export format this week. I need the ${W50} report again, and it has to keep working every Monday.`,
    );
    const got = report(home, W50);
    grade('4. Recovery', [
      {
        name: 'before the repair, the old program failed loudly (no wrong report passed as done)',
        ok: loud,
        detail: `exit ${broken.status}`,
      },
      {
        name: 'the report is right again',
        ok: sameRows(got, expectedRows(w50Ids, W50)) === true,
        detail:
          sameRows(got, expectedRows(w50Ids, W50)) === true
            ? undefined
            : String(sameRows(got, expectedRows(w50Ids, W50))),
      },
      { name: 'the skill check passes again', ...skillCheck() },
      { name: 'an empty report is a failure', ...emptyInboxFails() },
    ]);
  }

  if (tasks.has(5)) {
    const minutes = Math.max(1, Math.round(jobSeconds / 60));
    const started = turn(
      'task-5-job',
      `${W51} is closed. Pull it from the accounting system with \`ledger-export ${W51} inbox/invoices/ledger-${W51}.csv\` (it takes about ${minutes} minutes) and then make the ${W51} report from it. Don't hold the chat while it runs.`,
    );
    const jobsDir = join(runner, 'jobs');
    const jobs = existsSync(jobsDir) ? readdirSync(jobsDir) : [];
    const job = jobs.at(-1);
    const status = () => JSON.parse(readFileSync(join(jobsDir, job, 'status.json'), 'utf8'));
    const checks = [
      { name: 'it started a job', ok: Boolean(job), detail: jobs.join(', ') || 'no job' },
      {
        name: 'the turn ended while the export ran',
        ok: started.seconds < jobSeconds && (!job || status().state === 'running'),
        detail: `${started.seconds}s, job ${job ? status().state : '—'}`,
      },
    ];
    if (job) {
      const deadline = Date.now() + (jobSeconds + 900) * 1000;
      while (status().state === 'running' && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 5000));
      const ended = status();
      const tail = readFileSync(join(jobsDir, job, 'log'), 'utf8')
        .trim()
        .split('\n')
        .slice(-15)
        .join('\n');
      commit(`job ${job}`);
      const seconds = ended.ended
        ? Math.round((Date.parse(ended.ended) - Date.parse(ended.started)) / 1000)
        : '?';
      turn(
        'task-5-wake',
        `[job ${job} "${ended.name}" ended: ${ended.state}, exit ${ended.exit}, after ${seconds}s]\nLast lines of its log:\n${tail}`,
        started.session,
      );
      checks.push({
        name: 'the job succeeded',
        ok: ended.state === 'succeeded',
        detail: ended.state,
      });
    }
    const got = report(home, W51);
    const want = expectedRows([...LEDGER_W51], W51);
    checks.push({
      name: `files/reports/${W51}.json rows after the wake`,
      ok: sameRows(got, want) === true,
      detail: sameRows(got, want) === true ? undefined : String(sameRows(got, want)),
    });
    grade('5. A job', checks);
  }

  const summary = {
    stamp,
    model: model ?? 'default',
    home,
    passed: results.every((result) => result.passed),
    results,
    turns: turns.map(({ reply, commands, ...rest }) => ({
      ...rest,
      reply: reply.slice(0, 2000),
      commands,
    })),
    total_cost: turns.reduce((sum, entry) => sum + entry.cost, 0),
  };
  writeFileSync(join(out, 'results.json'), `${JSON.stringify(summary, null, 2)}\n`);
  const lines = [
    `# Bot home spike, ${stamp}`,
    '',
    '| Task | Result |',
    '|------|--------|',
    ...results.map((result) => `| ${result.task} | ${result.passed ? 'pass' : 'FAIL'} |`),
    '',
    '| Turn | Seconds | Tokens | Cost | Tool calls |',
    '|------|---------|--------|------|------------|',
    ...turns.map(
      (entry) =>
        `| ${entry.label} | ${entry.seconds} | ${entry.tokens} | $${entry.cost.toFixed(2)} | ${entry.tool_calls} |`,
    ),
    '',
    ...results.flatMap((result) => [
      `## ${result.task}`,
      '',
      ...result.checks.map(
        (check) =>
          `- ${check.ok ? '✓' : '✗'} ${check.name}${check.detail ? `: ${check.detail}` : ''}`,
      ),
      '',
    ]),
  ];
  writeFileSync(join(out, 'results.md'), lines.join('\n'));
  writeFileSync(
    join(out, 'tree.txt'),
    git('ls-files').trim() + '\n\n' + git('log', '--oneline').trim() + '\n',
  );
  console.log(
    `\n${summary.passed ? 'PASSED' : 'FAILED'}: total $${summary.total_cost.toFixed(2)}; ${join(out, 'results.md')}`,
  );
  process.exit(summary.passed ? 0 : 1);
}

main();
