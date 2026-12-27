#!/usr/bin/env node
/**
 * The package as someone outside this repository gets it: packed, installed
 * from the tarball into an empty folder with no registry to ask, then loaded
 * as ES modules and as CommonJS, played through `conformance/scenarios.mjs`
 * and typechecked by consumers with no Node types and no DOM. Nothing is
 * published. Needs `pnpm build` first.
 *
 *   pnpm --filter @oppenheimer/agents-sdk smoke
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), '..');
const NAME = '@oppenheimer/agents-sdk';
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const consumer = mkdtempSync(join(tmpdir(), 'agents-sdk-consumer-'));
process.on('exit', () => rmSync(consumer, { recursive: true, force: true }));

function run(command, args, cwd = consumer) {
  try {
    return execFileSync(command, args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    console.error(`${command} ${args.join(' ')}\n${error.stdout ?? ''}${error.stderr ?? ''}`);
    process.exit(1);
  }
}
const write = (file, text) => writeFileSync(join(consumer, file), text);

run('pnpm', ['pack', '--pack-destination', consumer], PACKAGE);
const tarball = readdirSync(consumer).find((file) => file.endsWith('.tgz'));
write('package.json', JSON.stringify({ name: 'consumer', private: true }));
run('npm', ['install', `./${tarball}`, '--offline', '--ignore-scripts', '--no-audit', '--no-fund']);

const installed = join(consumer, 'node_modules', NAME);
assert.deepEqual(
  readdirSync(join(consumer, 'node_modules')).filter((name) => !name.startsWith('.')),
  ['@oppenheimer'],
  'the package brought something with it',
);
const manifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'));
for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies'])
  assert.equal(manifest[field], undefined, `the packed manifest has ${field}`);

// Every module an emitted file or declaration names is one of its own.
const files = readdirSync(installed, { recursive: true, encoding: 'utf8' });
const emitted = files.filter((file) => /\.(js|d\.ts)$/.test(file));
assert.ok(emitted.length > 0, 'nothing was packed: build first');
assert.deepEqual(
  files.filter((file) => /__tests__|\.spec\./.test(file)),
  [],
);
for (const file of emitted) {
  const source = readFileSync(join(installed, file), 'utf8');
  const named = source.matchAll(
    /(?:from\s+|import\s+|import\(\s*|require\(\s*|<reference (?:types|path)=)["']([^"']+)["']/g,
  );
  for (const [, specifier] of named)
    assert.match(specifier, /^\.\.?\//, `${file} reaches for ${specifier}`);
}

copyFileSync(join(PACKAGE, 'conformance', 'scenarios.mjs'), join(consumer, 'scenarios.mjs'));
const check = `
  const { default: assert } = await import('node:assert/strict');
  const { playAll } = await import('./scenarios.mjs');
  const played = await playAll(sdk);
  for (const { name, actual, expected } of played) assert.deepEqual(actual, expected, name);
  assert.equal(typeof adapter.guardTurn, 'function');
  console.log(played.length);
`;
write(
  'esm.mjs',
  `import * as sdk from '${NAME}';\nimport * as adapter from '${NAME}/adapter';\n${check}`,
);
write(
  'cjs.cjs',
  `const sdk = require('${NAME}');\nconst adapter = require('${NAME}/adapter');\n(async () => {${check}})();`,
);
// One copy in Node however it is loaded: an \`instanceof ModelError\` holds across the two.
write(
  'one-copy.mjs',
  `import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { ModelError } from '${NAME}';
assert.equal(createRequire(import.meta.url)('${NAME}').ModelError, ModelError);
`,
);
// The files a bundler for the browser is given, which Node's own condition passes over.
write(
  'browser-build.mjs',
  `const sdk = await import('./node_modules/${NAME}/dist/esm/index.js');
const adapter = await import('./node_modules/${NAME}/dist/esm/adapter.js');
${check}`,
);
const played = ['esm.mjs', 'cjs.cjs', 'browser-build.mjs'].map((file) =>
  run(process.execPath, [file]).trim(),
);
run(process.execPath, ['one-copy.mjs']);

write(
  'consumer.ts',
  `import { type BotEngineEvent, type ModelProvider, runBotTurn } from '${NAME}';
import { failed, guardTurn } from '${NAME}/adapter';

export async function ask(model: ModelProvider, message: string, signal: AbortSignal) {
  const turn = { model: 'any', systemPrompt: '', history: [], message };
  const events: BotEngineEvent[] = [];
  for await (const event of runBotTurn(turn, { model, tools: [] }, signal)) events.push(event);
  return events;
}

export const refuse = (signal: AbortSignal) =>
  guardTurn({ apiKey: '', signal }, () => [failed('No engine.')]);

// @ts-expect-error a turn needs an account or a model
runBotTurn({ model: 'any', systemPrompt: '', history: [], message: '' }, { tools: [] }, new AbortController().signal);
`,
);
const RESOLUTIONS = [
  ['node16', 'node16'],
  ['esnext', 'bundler'],
  ['commonjs', 'node10'],
];
for (const [module, resolution] of RESOLUTIONS) {
  run(process.execPath, [
    tsc,
    ...['--noEmit', '--strict', '--target', 'ES2022', '--lib', 'ES2022,WebWorker'],
    ...['--skipLibCheck', 'false', '--ignoreDeprecations', '6.0'],
    ...['--module', module, '--moduleResolution', resolution, 'consumer.ts'],
  ]);
}

console.log(
  `${relative(consumer, join(consumer, tarball))}: ${emitted.length} files, no dependency; ` +
    `${played.join(' + ')} scenarios as ESM, CommonJS and the browser build; ` +
    `typechecks under ${RESOLUTIONS.map(([, name]) => name).join(', ')}.`,
);
