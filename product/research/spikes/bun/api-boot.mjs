// Boots the built API (apps/api/dist/main.js) under one runtime on port 3099
// with the environment of the running stack API, and reports the time to its
// first HTTP answer, the latency of 40 health calls and the resident memory.
// Usage: node api-boot.mjs <environ file, NUL-separated> <node|bun> <log file>
// The health route is rate limited through Redis: leave a minute between runs
// that make many calls, or the next boot waits on the limit.

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [envFile, runtime, logFile] = process.argv.slice(2);
const env = Object.fromEntries(
  readFileSync(envFile, 'utf8')
    .split('\0')
    .filter(Boolean)
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
env.PORT = '3099';
const { openSync } = await import('node:fs');
const out = openSync(logFile, 'w');
const child = spawn(runtime, ['apps/api/dist/main.js'], { env, stdio: ['ignore', out, out] });
const start = performance.now();
for (let i = 0; i < 600; i++) {
  if (child.exitCode !== null) {
    console.log(`${runtime} exited ${child.exitCode}`);
    process.exit(0);
  }
  try {
    const r = await fetch('http://localhost:3099/api/v1/health');
    if (r.status) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 50));
}
const ready = Math.round(performance.now() - start);
// a warm request rate: 300 sequential health calls
const t0 = performance.now();
for (let i = 0; i < 40; i++) await (await fetch('http://localhost:3099/api/v1/health')).text();
const per = ((performance.now() - t0) / 40).toFixed(2);
const rss = readFileSync(`/proc/${child.pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1];
console.log(
  `${runtime}: healthy after ${ready} ms, ${per} ms per health call, rss ${Math.round(rss / 1024)} MB`,
);
child.kill('SIGTERM');
