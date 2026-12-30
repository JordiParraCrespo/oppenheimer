#!/usr/bin/env node
/**
 * Fails when `apps/api/openapi.json` or the generated API client is not what
 * the built API and the generator produce: a route or a DTO changed, and
 * nobody ran `pnpm generate:api-client`.
 *
 * Both generators write beside themselves, so neither runs in the checkout.
 * A temporary directory gets the same layout (the API's `dist/`, the client's
 * sources, `node_modules` as links), the real generators run there, and the
 * results are compared with the checkout, which is only read. The client is
 * generated from the fresh document, never from the committed one, so a
 * client that is current only against a stale document still fails.
 *
 * It needs `apps/api/dist` and does not build it: `test/turbo build` is the
 * pipeline's one build (`scripts/ci/plan.mjs`). By hand, after an edit:
 *
 *   pnpm turbo run build --filter=@oppenheimer/api
 *   node scripts/checks/api/client.mjs
 */
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { CannotRun, Check } from '../../lib/check.mjs';
import { Checkout } from '../../lib/checkout.mjs';

const API = 'apps/api';
const CLIENT = 'packages/frontend/api-client';
const GENERATOR = `${API}/dist/generate-openapi.js`;
const SPEC = `${API}/openapi.json`;
/** What the client's `generate` script writes: a directory and the barrel. */
const CLIENT_DIR = `${CLIENT}/src/generated`;
const CLIENT_BARREL = `${CLIENT}/src/index.ts`;

/** What the generators read, besides `node_modules`. The client's output is left out. */
const INPUTS = [
  'biome.json',
  'biome-plugins',
  `${API}/package.json`,
  `${API}/dist`,
  `${CLIENT}/package.json`,
  `${CLIENT}/openapi-ts.config.ts`,
  `${CLIENT}/tsconfig.json`,
  `${CLIENT}/scripts`,
];
const MODULES = ['node_modules', `${API}/node_modules`, `${CLIENT}/node_modules`];

/**
 * The document is the routes and their DTOs, so the generators get none of
 * the caller's settings: a variable in a shell must not decide the result.
 */
function generatorEnv(scratch) {
  const { PATH = '', HOME = scratch } = process.env;
  return { PATH: [join(scratch, 'node_modules', '.bin'), PATH].join(delimiter), HOME };
}

function run(what, command, args, cwd, scratch) {
  const { status, signal, error, stdout, stderr } = spawnSync(command, args, {
    cwd,
    env: generatorEnv(scratch),
    encoding: 'utf8',
    timeout: 180_000,
    killSignal: 'SIGKILL',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (status === 0) return;
  const how = error?.message ?? (signal ? `killed by ${signal}` : `exit ${status}`);
  throw new CannotRun(`${what} failed (${how})\n${stdout ?? ''}${stderr ?? ''}`.trimEnd());
}

function outputs(root) {
  const checkout = new Checkout(root);
  const generated = checkout.has(CLIENT_DIR) ? checkout.filesUnder(CLIENT_DIR) : [];
  return [SPEC, CLIENT_BARREL, ...generated].filter((file) => checkout.has(file));
}

/** One line per generated file that differs, is missing, left over or not in git. */
function differences(root, scratch) {
  const fresh = new Set(outputs(scratch));
  const present = new Set(outputs(root));
  const tracked = new Set(new Checkout(root).tracked([SPEC, CLIENT_DIR, CLIENT_BARREL]));
  const problems = [];
  for (const file of [...new Set([...fresh, ...present])].sort()) {
    if (!present.has(file)) problems.push(`${file}: missing`);
    else if (!fresh.has(file)) problems.push(`${file}: no longer generated`);
    else if (!readFileSync(join(root, file)).equals(readFileSync(join(scratch, file)))) {
      problems.push(`${file}: stale, ${firstDifference(root, scratch, file)}`);
    }
    // An ignored file passes `git status`, and the commit would lack it.
    else if (!tracked.has(file)) problems.push(`${file}: generated but not in git`);
  }
  return problems;
}

function firstDifference(root, scratch, file) {
  const [was, now] = [root, scratch].map((r) => readFileSync(join(r, file), 'utf8').split('\n'));
  const at = now.findIndex((line, i) => line !== was[i]);
  const line = at === -1 ? now.length : at;
  const show = (text) => (text === undefined ? '(end of file)' : text.trim().slice(0, 120));
  return `line ${line + 1}: committed \`${show(was[line])}\`, generated \`${show(now[line])}\``;
}

/** The problems in the checkout at `root`; throws when a generator cannot run. */
export function apiClientProblems(root) {
  if (!existsSync(join(root, GENERATOR))) {
    throw new CannotRun(
      `${GENERATOR} is missing: build the API first (pnpm turbo run build --filter=@oppenheimer/api)`,
    );
  }
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'api-client-')));
  try {
    for (const input of INPUTS) {
      mkdirSync(dirname(join(scratch, input)), { recursive: true });
      cpSync(join(root, input), join(scratch, input), { recursive: true });
    }
    for (const modules of MODULES) {
      if (existsSync(join(root, modules))) {
        symlinkSync(realpathSync(join(root, modules)), join(scratch, modules), 'dir');
      }
    }
    run('Generating openapi.json', 'node', [join(scratch, GENERATOR)], join(scratch, API), scratch);
    const { scripts } = JSON.parse(readFileSync(join(scratch, CLIENT, 'package.json'), 'utf8'));
    run('Generating the client', 'sh', ['-c', scripts.generate], join(scratch, CLIENT), scratch);
    for (const file of [SPEC, CLIENT_BARREL, `${CLIENT_DIR}/index.ts`]) {
      if (!existsSync(join(scratch, file))) throw new CannotRun(`The generators wrote no ${file}`);
    }
    return differences(root, scratch);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export class ApiClient extends Check {
  name = 'API client';
  advice = 'Run `pnpm generate:api-client` and commit what it writes.';

  problems() {
    return apiClientProblems(this.checkout.root);
  }

  summary() {
    return 'openapi.json and the client match the built API';
  }
}

await ApiClient.runIfMain(import.meta.url);
