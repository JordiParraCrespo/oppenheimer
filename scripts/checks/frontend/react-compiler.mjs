#!/usr/bin/env node
import { createRequire } from 'node:module';
import { CannotRun, Check } from '../../lib/check.mjs';

/**
 * Lists the functions the React Compiler leaves uncompiled, and why.
 *
 * `apps/web` builds with `react({ compiler: true })`, which runs the oxc port of
 * the compiler with `panicThreshold: 'none'`: a component or hook it cannot
 * prove safe is shipped as written, unmemoised, and the build says nothing.
 * `react-compiler-healthcheck` runs the Babel compiler and misses these, so
 * this runs the same `transform` the Vite plugin runs, over every file the app
 * compiles, and prints what the compiler would have warned about.
 *
 * A bailout is not a bug on its own. It matters when the function sits on a
 * fast clock (a keystroke, a tick, a stream, a poll), where the memoisation it
 * lost is the thing that was keeping the cost down; the `frontend-audit` skill
 * judges that. This script only makes them visible.
 *
 *   node scripts/checks/frontend/react-compiler.mjs            report, exit 0
 *   node scripts/checks/frontend/react-compiler.mjs --json     the same, as JSON
 *   node scripts/checks/frontend/react-compiler.mjs --strict   exit 1 when anything bails out
 */

/** The app whose build runs the compiler; `oxc-transform-react` is its dependency. */
const APP = 'apps/web';
/** What the app compiles: its own source and every frontend package it bundles. */
const SOURCES = [
  'apps/web/src',
  'packages/frontend/core/src',
  'packages/frontend/consumer/src',
  'packages/frontend/web/src',
  'packages/frontend/design-system/web/src',
];
// The Vite plugin's own filter: a file with no component or hook in it is not compiled.
const CODE_FILTER = /forwardRef|memo|\b(?:[A-Z]|use[A-Z0-9])/;
const SKIP = /(\.d\.ts|\.spec\.tsx?|\.test\.tsx?|routeTree\.gen\.ts)$|\/__tests__\//;

function lineOf(source, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i += 1) if (source[i] === '\n') line += 1;
  return line;
}

/** The compiler the app builds with, which is a dependency of the app and not of the repository. */
async function compilerOf(checkout) {
  try {
    const require = createRequire(checkout.path(`${APP}/package.json`));
    return (await import(require.resolve('oxc-transform-react'))).transform;
  } catch {
    throw new CannotRun('oxc-transform-react is not installed; run `pnpm install` first.');
  }
}

export class ReactCompiler extends Check {
  name = 'React Compiler';
  options = { json: { type: 'boolean' }, strict: { type: 'boolean' } };

  /** How many files were read, and the bail-outs in them. */
  #compiled = { files: 0, bailouts: [] };

  async prepare() {
    this.#compiled = await this.#compile();
  }

  /** It judges only with `--strict`: whether a bail-out costs anything is for a person to say. */
  answersInstead() {
    const { json, strict } = this.asked;
    if (json) console.log(JSON.stringify(this.#compiled, null, 2));
    else if (!strict) this.#report(this.#compiled);
    // Whoever reads the JSON gets no sentence after it.
    return !strict || (json && this.#compiled.bailouts.length === 0);
  }

  problems() {
    return this.#compiled.bailouts.map(sentence);
  }

  summary() {
    return `${this.#compiled.files} files compiled, no function left uncompiled`;
  }

  #report({ files, bailouts }) {
    for (const bailout of bailouts) console.log(sentence(bailout));
    const bailed = new Set(bailouts.map(({ file }) => file)).size;
    console.log(
      `${this.name}: ${files} files compiled, ${bailed} with a function left uncompiled (${bailouts.length} diagnostics).`,
    );
  }

  async #compile() {
    const transform = await compilerOf(this.checkout);
    const sources = SOURCES.flatMap((folder) => this.checkout.filesUnder(folder))
      .filter((file) => /\.tsx?$/.test(file) && !SKIP.test(file))
      .map((file) => ({ file, source: this.checkout.text(file) }))
      .filter(({ source }) => CODE_FILTER.test(source));
    const bailouts = [];
    for (const { file, source } of sources) {
      const { errors } = await transform(this.checkout.path(file), source, {
        jsx: { runtime: 'automatic' },
        reactCompiler: {},
        sourcemap: false,
      });
      bailouts.push(...errors.map((error) => bailoutOf(error, file, source)));
    }
    return { files: sources.length, bailouts };
  }
}

function bailoutOf(error, file, source) {
  const label = error.labels?.[0];
  return {
    file,
    line: label ? lineOf(source, label.start) : null,
    reason: error.message.split('\n')[0],
    detail: label?.message ?? null,
  };
}

function sentence({ file, line, reason, detail }) {
  const where = line ? `${file}:${line}` : file;
  return `${where}  ${reason}${detail ? ` — ${detail}` : ''}`;
}

await ReactCompiler.runIfMain(import.meta.url);
