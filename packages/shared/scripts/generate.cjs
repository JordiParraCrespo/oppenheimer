#!/usr/bin/env node
/**
 * Write every committed file generated from this package: the protocol schema
 * and its samples, and the runner's Go. `--check` writes nothing: it names each
 * committed file that is missing or stale and exits 1.
 *
 * It is not part of `build`. Turborepo caches a build and restores only its
 * `dist/`, so a build that also wrote these files left them stale on a cache
 * hit while reporting success. `pnpm --filter @oppenheimer/shared generate`
 * builds first; `check:generated` compares with the `dist/` already there.
 *
 * Every `emit-*.cjs` beside this file is a generator: it exports `outputs()`,
 * its `[path, content]` pairs, and writes nothing itself.
 */
const { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } = require('node:fs');
const { dirname, join, relative } = require('node:path');

const repo = join(__dirname, '..', '..', '..');
const shown = (path) => relative(repo, path);

/** All of them rendered before any is written, so a generator that throws leaves the tree as it was. */
function renderAll() {
  return readdirSync(__dirname)
    .filter((name) => /^emit-.*\.cjs$/.test(name))
    .flatMap((name) => require(join(__dirname, name)).outputs())
    .sort(([a], [b]) => (a < b ? -1 : 1));
}

function check(outputs) {
  const problems = outputs.flatMap(([path, content]) => {
    if (!existsSync(path)) return [`${shown(path)} is missing`];
    return readFileSync(path, 'utf8') === content ? [] : [`${shown(path)} is stale`];
  });
  if (problems.length === 0) {
    console.log(`${outputs.length} generated files are current`);
    return;
  }
  problems.push('run pnpm --filter @oppenheimer/shared generate and commit the result');
  console.error(problems.join('\n'));
  process.exitCode = 1;
}

function write(outputs) {
  for (const [path, content] of outputs) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, 'utf8');
    console.log(`wrote ${shown(path)}`);
  }
}

if (!existsSync(join(__dirname, '..', 'dist'))) {
  console.error(
    'packages/shared/dist is missing; run pnpm turbo run build --filter=@oppenheimer/shared',
  );
  process.exitCode = 1;
} else if (process.argv.includes('--check')) {
  check(renderAll());
} else {
  write(renderAll());
}
