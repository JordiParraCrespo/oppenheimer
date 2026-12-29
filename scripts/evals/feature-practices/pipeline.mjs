// The steps of the pipeline (`scripts/ci/plan.mjs`) that only some changes call
// for, each with the files it reads: a change to none of them cannot fail it.
// The ones that every change must pass are in `run.mjs`. Left out are the steps
// that take over a minute, that need a commit, or that test our own tools.

const COPY = /^packages\/translations\//;
const CONSOLE = /^(apps\/web|packages\/frontend\/(core|consumer|web|design-system\/web))\//;
const GO = /^(apps\/runner|packages\/go)\//;

/** By the step's id in the plan. */
const READS = {
  'lint/Translations assembled': COPY,
  'lint/Translation plural forms': COPY,
  'lint/Bots read the published guide': /^(apps\/docs\/docs|packages\/shared\/src)\/guide\//,
  'lint/React Compiler bail-outs': CONSOLE,
  'lint/Control heights': CONSOLE,
  'lint/Unused code': CONSOLE,
  // The catalog is two of the documents for agents.
  'lint/UI catalog': /^(packages\/frontend\/(web|design-system\/web)|\.agents)\//,
  'lint/One copy of each React singleton': /^(pnpm-lock\.yaml|apps\/web\/package\.json)$/,
  'lint/Unused backend exports': /^(apps\/api|packages\/backend)\//,
  'lint/Duplication budget': /^(apps|packages)\/.+\.([cm]?js|tsx?|go)$/,
  'test/Backend public API': /^packages\/(agents-sdk|backend)\//,
  'test/Generated files are committed': /^(packages\/shared|apps\/runner)\//,
  'test/First-load budgets': /^(apps\/web|packages\/(auth|frontend|math|shared|translations))\//,
  'go/go vet': GO,
  'go/golangci-lint': GO,
  'go/build for darwin/arm64': GO,
};

/** The plan has some of these steps only where their package is selected; here the files decide. */
const SELECTION = {
  scope: 'all',
  packages: ['translations', 'docs', 'web', 'runner'].map((name) => `@oppenheimer/${name}`),
  filters: [],
};

/** `plan` is the graded checkout's own: it knows which steps its commit has, and how each runs. */
export const stepsFor = (files, plan) =>
  plan(SELECTION).filter(({ id }) => files.some((file) => READS[id]?.test(file)));
