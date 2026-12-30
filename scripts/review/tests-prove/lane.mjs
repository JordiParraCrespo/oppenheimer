import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { whenQuiet } from './quiet.mjs';

/**
 * One Vitest instance kept alive in a process of its own, running the specs it is
 * asked for over the texts it is given. A re-run costs a worker's start and the
 * imports of its specs; a process each would load Vite and transform the whole
 * module graph again. It is a process, not a thread, so a break that never ends
 * can be killed with everything it started.
 *
 * Asked:    { texts: [path, text][], specs: string[], bail: boolean }
 * Answered: { failures: { spec, test?, message }[], hits: { spec, inTests, outsideTests }[] },
 *           or { crash: { message, stack } }
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const setup = JSON.parse(process.argv[2]);

const lane = { ...setup, texts: new Map() };
globalThis.testsProve = lane;

let vitest;
/** The spec files that came to their end in the last run. */
let ended = [];

async function startVitest() {
  const fromPackage = createRequire(join(setup.packageDir, 'package.json'));
  const { createVitest } = await import(pathToFileURL(fromPackage.resolve('vitest/node')).href);
  return createVitest(
    'test',
    {
      root: setup.packageDir,
      config: join(HERE, 'vitest.wrapper.mjs'),
      watch: false,
      reporters: [{ onTestModuleEnd: (module) => ended.push(module) }],
      maxWorkers: 1,
      passWithNoTests: true,
    },
    { clearScreen: false },
  );
}

const specificationsOf = (specs) =>
  specs.flatMap((spec) =>
    vitest.projects
      .filter((project) => project.matchesTestGlob(spec))
      .map((project) => project.createSpecification(spec)),
  );

function failuresOf(module) {
  const spec = module.moduleId;
  const failed = [...module.children.allTests('failed')];
  if (failed.length > 0) {
    return failed.map((test) => ({
      spec,
      test: test.fullName,
      message: messageOf(test.result().errors[0]),
    }));
  }
  if (module.state() !== 'failed') return [];
  // An import, or a `beforeAll` of the file or of one of its `describe`s.
  const [error] = [module, ...module.children.allSuites()].flatMap((suite) => suite.errors());
  return [{ spec, message: messageOf(error) }];
}

/** A server that is gone gives one error for each of its addresses, below one that says nothing. */
const messageOf = (error) =>
  error?.message || error?.errors?.[0]?.message || 'failed and did not say why';

/** What went wrong around the specs: a worker that died, an error nobody caught. */
function failureAround(specifications, [error]) {
  const cutShort = specifications.find(({ moduleId }) =>
    ended.every((module) => module.moduleId !== moduleId),
  );
  if (!cutShort && (!error || vitest.config.dangerouslyIgnoreUnhandledErrors)) return [];
  return [
    { spec: (cutShort ?? specifications[0]).moduleId, message: messageOf(error?.cause ?? error) },
  ];
}

async function run({ texts, specs, bail }) {
  for (const path of [...lane.texts.keys(), ...texts.map(([path]) => path)]) {
    vitest.invalidateFile(path);
  }
  lane.texts = new Map(texts);
  vitest.config.bail = bail ? 1 : 0;
  ended = [];
  const specifications = specificationsOf(specs);
  const { unhandledErrors } = await vitest.runTestSpecifications(specifications);
  const failures = ended.flatMap(failuresOf);
  return {
    failures: failures.length > 0 ? failures : failureAround(specifications, unhandledErrors),
    hits: ended.map(hitsOf),
  };
}

/** Nothing for a spec in which no test started. */
function hitsOf(module) {
  const { inTests = [], outsideTests = [] } = module.meta().testsProve ?? {};
  return { spec: module.moduleId, inTests: [...inTests], outsideTests: [...outsideTests] };
}

/** Vitest leaves its folder of broken modules behind where it is killed, and for a single project. */
function endAll() {
  for (const folder of [vitest._tmpDir, ...vitest.projects.map(({ tmpDir }) => tmpDir)]) {
    if (folder) rmSync(folder, { recursive: true, force: true });
  }
  process.kill(-process.pid, 'SIGKILL');
}

/** A teardown that hears from nobody for this long is waiting for a server that is gone. */
const SILENCE_MS = 60_000;

let isLeaving = false;

/**
 * Gives back what the specs took, such as a database for each file. That is the
 * teardown of the package's own setup, which may take its time but only starts when
 * the run is over, so the workers go first: a second cancel kills what the first
 * did not stop.
 */
async function leave() {
  if (isLeaving) return;
  isLeaving = true;
  whenQuiet(SILENCE_MS, endAll);
  if (vitest.version.startsWith('3.')) {
    // Nothing in Vitest 3 stops a test that loops: once its teardown is over, all of it is killed.
    vitest.onClose(endAll);
  } else {
    await Promise.allSettled([1, 2].map(() => vitest.cancelCurrentRun('leaving')));
  }
  await vitest.close().catch(() => {});
  endAll();
}

function serve() {
  process.on('message', async (request) => {
    const answer = await run(request).catch(crashOf);
    // Whoever asked may be gone, and an error nobody takes would end this before its teardown.
    process.send(answer, () => {});
  });
  process.on('disconnect', leave);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    // Vitest's own listener ends the process there and then.
    process.removeAllListeners(signal);
    process.on(signal, leave);
  }
  // Whoever read it may be gone before the teardown is over.
  process.stderr.on('error', () => {});
  process.send('ready');
}

const crashOf = (error) => ({ crash: { message: messageOf(error), stack: stackOf(error) } });

/**
 * The first look at a stack goes through the source maps, and throws where a module
 * came from the cache: Vitest 5.0 hands Vite 8.4 its bytes, which looks for text.
 */
function stackOf(error) {
  try {
    return error.stack;
  } catch {
    return messageOf(error);
  }
}

try {
  vitest = await startVitest();
  // Otherwise an empty snapshot is filled in on disk, with what the broken code gives. It is
  // no option above, since Vitest 3 takes `update: 'none'` for a yes and rewrites them all.
  vitest.config.snapshotOptions.updateSnapshot = 'none';
  serve();
} catch (error) {
  process.send(crashOf(error), () => process.exit(1));
}
