import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

import { join, resolve } from 'node:path';

const read = (name) =>
  readFileSync(new URL('../references/' + name, import.meta.url), 'utf8').trim();
const jobs = JSON.parse(read('work.json'));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const repo = 'JordiParraCrespo/oppenheimer';
const MAX_ACTIVE_SESSIONS = 20;
const target = 'api-arch-refactor';
const remoteBase = 'origin/' + target;
const dir = resolve(git('rev-parse', '--git-common-dir'), 'refactor');
const [action = 'status', id, ...extra] = process.argv.slice(2);
const file = (job) => join(dir, job.id + '.json');
const state = (job) =>
  existsSync(file(job)) ? JSON.parse(readFileSync(file(job), 'utf8')) : { status: 'planned' };
const active = (job) => ['pending', 'submitted', 'unknown'].includes(state(job).status);
function check(ok, message) {
  if (!ok) throw new Error(message);
}
const owners = (job) => [job.scope, ...(job.also ?? [])];
const covers = (owner, path) => (owner.endsWith('/') ? path.startsWith(owner) : path === owner);
const known = new Set();
for (const job of jobs) {
  check(
    /^REF-\d{3}$/.test(job.id) &&
      !known.has(job.id) &&
      job.task &&
      job.title &&
      job.scope?.endsWith('/') &&
      (job.also === undefined || Array.isArray(job.also)) &&
      owners(job).every(
        (path) =>
          typeof path === 'string' &&
          /^[a-zA-Z0-9_@.-]+(?:\/[a-zA-Z0-9_@.-]+)*\/?$/.test(path) &&
          !path.split('/').some((part) => part === '.' || part === '..'),
      ),
    'Invalid job ' + job.id,
  );
  for (const dep of job.after ?? []) check(known.has(dep), 'List prerequisite first ' + dep);
  known.add(job.id);
}
function blocked(job) {
  if (job.hold) return job.hold;
  const dep = job.after?.find((key) => state({ id: key }).status !== 'merged');
  if (dep) return 'waiting for ' + dep;
  const conflict = jobs.find(
    (other) =>
      active(other) &&
      owners(job).some((a) => owners(other).some((b) => covers(a, b) || covers(b, a))),
  );
  if (conflict) return 'overlap with ' + conflict.id;
  return jobs.filter(active).length >= MAX_ACTIVE_SESSIONS ? 'at capacity' : null;
}
function prompt(job, base) {
  return [
    job.id + ' ' + job.title,
    'Base ' + remoteBase + ' ' + base,
    ...owners(job).map((path) => 'Owner path ' + path),
    job.task,
    read('brief.md').replaceAll('{{target}}', target),
  ].join('\n\n');
}
function writeReceipt(job, record) {
  const temp = file(job) + '.tmp';
  writeFileSync(temp, JSON.stringify(record));
  renameSync(temp, file(job));
}
function reservePending(job) {
  check(state(job).status === 'planned', 'Already recorded. Inspect status before retrying.');
  const reason = blocked(job);
  check(!reason, reason);
  const remote = git('remote', 'get-url', 'origin');
  check(
    [
      'git@github.com:' + repo + '.git',
      'https://github.com/' + repo + '.git',
      'https://github.com/' + repo,
    ].includes(remote),
    'Unexpected origin',
  );
  git('fetch', '--quiet', 'origin', target);
  const base = git('rev-parse', 'refs/remotes/' + remoteBase);
  check(base === git('rev-parse', 'FETCH_HEAD'), 'Refresh ' + remoteBase);
  check(
    git('branch', '--show-current') === target && git('rev-parse', 'HEAD') === base,
    'Launch from the trusted, current ' + target + ' checkout',
  );
  const record = { id: job.id, target, base, created: new Date().toISOString(), status: 'pending' };
  writeFileSync(file(job), JSON.stringify(record), { flag: 'wx' });
  return record;
}
function launch(job) {
  const record = reservePending(job);
  const cwd = git('rev-parse', '--show-toplevel');
  const result = spawnSync(
    'script',
    [
      '-qec',
      'stty cols 200 rows 50 && exec claude --name "$REF_NAME" --cloud "$REF_PROMPT"',
      '/dev/null',
    ],
    {
      cwd,
      env: {
        ...process.env,
        REF_NAME: job.id + ' ' + job.title,
        REF_PROMPT: prompt(job, record.base),
      },
      encoding: 'utf8',
      input: '',
      timeout: 45000,
      killSignal: 'SIGTERM',
    },
  );
  const output = [result.stdout, result.stderr].join('\n');
  const url = output.match(/https:\/\/claude\.ai\/code\/session_[a-zA-Z0-9]+/)?.[0];
  const updated = { ...record, status: url ? 'submitted' : 'unknown', url };
  writeReceipt(job, updated);
  console.log(updated);
  if (!url) {
    if (/trust this folder/i.test(output)) {
      console.error(
        'Folder trust prompt. Open Claude interactively in this checkout to review it.',
      );
    } else if (/send my settings|settings in cloud sessions/i.test(output)) {
      console.error('Cloud settings prompt. Review settings interactively in Claude Code.');
    } else {
      console.error(result.error?.message ?? 'Claude returned no session URL', output.slice(-800));
    }
    console.error('Reservation retained. Check Claude Code Cloud before retrying.');
    process.exitCode = 1;
  }
}
function merged(job, number) {
  check(/^[1-9]\d*$/.test(number), 'Expected PR number');
  const pr = JSON.parse(
    execFileSync(
      'gh',
      [
        'pr',
        'view',
        number,
        '--repo',
        repo,
        '--json',
        'state,title,baseRefName,url,mergeCommit,files',
      ],
      { encoding: 'utf8' },
    ),
  );
  check(
    pr.state === 'MERGED' &&
      pr.baseRefName === target &&
      pr.title.split(/[^A-Z0-9-]+/).includes(job.id) &&
      pr.files.some((f) => owners(job).some((path) => covers(path, f.path))),
    'Expected matching merged PR on ' + target,
  );
  const current = state(job);
  check(current.status !== 'merged' || current.pr === pr.url, 'Already merged under another PR');
  writeReceipt(job, {
    ...current,
    id: job.id,
    target,
    status: 'merged',
    pr: pr.url,
    sha: pr.mergeCommit.oid,
  });
  console.log(job.id, pr.url, pr.mergeCommit.oid);
}
check(extra.length === (action === 'merged' ? 1 : 0), 'One assignment or merge receipt at a time');
if (action === 'status' && !id) {
  console.log(remoteBase, dir);
  for (const job of jobs) {
    const row = state(job);
    console.log(
      job.id,
      job.title,
      row.status === 'planned' ? (blocked(job) ?? 'ready') : row.status,
      row.pr ?? row.url ?? '',
    );
  }
} else {
  const job = jobs.find((item) => item.id === id);
  check(job, 'Expected status, preview REF-nnn or launch REF-nnn');
  if (action === 'preview') console.log(prompt(job, git('rev-parse', remoteBase)));
  else {
    check(['launch', 'reserve', 'merged'].includes(action), 'Unknown operation');
    mkdirSync(dir, { recursive: true });
    const lock = join(dir, 'dispatch.lock');
    mkdirSync(lock);
    try {
      if (action === 'merged') merged(job, extra[0]);
      else if (action === 'reserve') console.log(prompt(job, reservePending(job).base));
      else launch(job);
    } finally {
      rmSync(lock, { recursive: true });
    }
  }
}
