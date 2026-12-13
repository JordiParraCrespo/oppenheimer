#!/usr/bin/env node
/**
 * The spike's `opp job`: what the runner will do for a bot's jobs
 * (bot-homes.md §4.3), small enough to read. A job runs detached in the
 * home, its log and status kept on the runner's side ($OPP_RUNNER_DIR), so
 * it outlives the turn that started it.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const runnerDir = process.env.OPP_RUNNER_DIR;
const home = process.env.OPP_HOME ?? process.cwd();
if (!runnerDir) fail('OPP_RUNNER_DIR is not set');
const jobsDir = join(runnerDir, 'jobs');
mkdirSync(jobsDir, { recursive: true });

const [area, verb, ...rest] = process.argv.slice(2);
if (area !== 'job') fail('usage: opp job start|status|logs|cancel|list');

const read = (id) => {
  const file = join(jobsDir, id, 'status.json');
  if (!existsSync(file)) fail(`no job ${id}`);
  return JSON.parse(readFileSync(file, 'utf8'));
};

if (verb === 'start') {
  const dash = rest.indexOf('--');
  const nameAt = rest.indexOf('--name');
  if (dash < 0 || nameAt < 0 || nameAt > dash)
    fail('usage: opp job start --name <name> -- <command…>');
  const name = rest[nameAt + 1];
  const command = rest.slice(dash + 1);
  if (command.length === 0) fail('no command');
  const running = readdirSync(jobsDir).filter((id) => read(id).state === 'running');
  if (running.length >= 4) fail('4 jobs are already running');
  const id = `job-${readdirSync(jobsDir).length + 1}`;
  const dir = join(jobsDir, id);
  mkdirSync(dir);
  const started = new Date().toISOString();
  writeFileSync(
    join(dir, 'status.json'),
    JSON.stringify({ id, name, command, state: 'running', started }),
  );
  const log = openSync(join(dir, 'log'), 'a');
  const wrapper = `
    "$@"; code=$?
    node -e 'const f=process.argv[1];const s=JSON.parse(require("fs").readFileSync(f,"utf8"));s.state=process.argv[2]==="0"?"succeeded":"failed";s.exit=Number(process.argv[2]);s.ended=new Date().toISOString();require("fs").writeFileSync(f,JSON.stringify(s))' "${dir}/status.json" "$code"`;
  const child = spawn('sh', ['-c', wrapper, 'job', ...command], {
    cwd: home,
    detached: true,
    stdio: ['ignore', log, log],
  });
  writeFileSync(join(dir, 'pid'), String(child.pid));
  child.unref();
  console.log(id);
} else if (verb === 'status') {
  console.log(JSON.stringify(read(rest[0]), null, 2));
} else if (verb === 'logs') {
  read(rest[0]);
  process.stdout.write(readFileSync(join(jobsDir, rest[0], 'log'), 'utf8'));
} else if (verb === 'cancel') {
  read(rest[0]);
  process.kill(-Number(readFileSync(join(jobsDir, rest[0], 'pid'), 'utf8')), 'SIGTERM');
  console.log(`cancelled ${rest[0]}`);
} else if (verb === 'list') {
  for (const id of readdirSync(jobsDir)) {
    const job = read(id);
    console.log(`${job.id}\t${job.state}\t${job.name}`);
  }
} else {
  fail('usage: opp job start|status|logs|cancel|list');
}

function fail(message) {
  console.error(`opp: ${message}`);
  process.exit(2);
}
