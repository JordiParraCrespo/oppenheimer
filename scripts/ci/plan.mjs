/**
 * The pipeline as data: every step `local.mjs` runs, which job it belongs to,
 * and what it waits for. Building the list runs nothing, so the selection is
 * testable (`plan.test.mjs`); `run.mjs` executes it.
 *
 * A step is `{ id, job, name, command, args, env?, after?, lane? }`. The steps of
 * a job, or of a lane of it, run in order and stop at the first that fails; jobs
 * run side by side, and so do the lanes of one. `after` names steps of other jobs
 * this one waits for, and a step whose wait failed does not run. Every job waits
 * for `push-ready`, so nothing starts for a branch that no push guard would let
 * through. The other waits are what keeps two Turborepo runs from building the
 * same package at once: `test/turbo build` is the one build, and everything that
 * reads `dist/` waits for it.
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { laneOf } from './run.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The jobs `--skip` accepts; `services`, the one other, follows from integration and e2e. */
export const SKIPPABLE = ['push-ready', 'lint', 'evals', 'go', 'test', 'integration', 'e2e'];

const BUILD = 'test/turbo build';
/** What builds the stack's API when the job above is skipped. */
const BUILD_API = 'services/build the API';
const REACHED = 'Console tests the change reaches';
/** The step that runs the unit tests: the console's reached ones, or every selected package's. */
const unitTests = (consoleFiles) => `test/${consoleFiles ? REACHED : 'turbo test'}`;
const GOVULNCHECK = 'golang.org/x/vuln/cmd/govulncheck@v1.11.0';

/**
 * A package's own Playwright suite, the one in `dir`. With `CI_EXTENSION_IN_DOCKER` set it runs
 * in Playwright's own image for the installed version, which carries Chromium
 * and the system libraries it loads: the CI runner has neither, nor the root
 * to install them. The checkout is mounted at its own path so the hoisted
 * node_modules resolve, and the container runs as this user so what it
 * writes stays ours.
 */
function browserSuite(name, dir, env) {
  if (!env.CI_EXTENSION_IN_DOCKER) {
    return ['pnpm', ['--filter', name, 'e2e']];
  }
  // Resolved as the package resolves it: the linker hoists it to the root.
  const locate = createRequire(join(dir, 'package.json')).resolve;
  const { version } = JSON.parse(readFileSync(locate('@playwright/test/package.json'), 'utf8'));
  const user = `${process.getuid()}:${process.getgid()}`;
  const image = `mcr.microsoft.com/playwright:v${version}-noble`;
  const mount = `${ROOT}:${ROOT}`;
  const run = ['run', '--rm', '--ipc=host', '--user', user, '-e', 'HOME=/tmp', '-v', mount];
  return ['docker', [...run, '-w', dir, image, 'node', locate('@playwright/test/cli'), 'test']];
}

/**
 * How many packages' tests run at a time, rather than the fifteen of `turbo.json`:
 * each runs its own pool of workers. On GitHub's VM two, since many at once starved
 * it until a test on the real clock ran past its timeout and the runner was lost
 * (main-red #1066, as #595 was for every job at once). A contributor's machine takes
 * half its cores, unless `TURBO_CONCURRENCY` says otherwise: with all fifteen, four
 * cores time tests out too.
 */
function testConcurrency(env, cores) {
  if (env.GITHUB_ACTIONS) return ['--concurrency=2'];
  if (env.TURBO_CONCURRENCY) return [];
  return [`--concurrency=${Math.max(2, Math.floor(cores / 2))}`];
}

const AGENTS_SDK = '@oppenheimer/agents-sdk';
const STACK_UP = 'services/stack up';

/**
 * @param {object} selection  `affected.mjs`'s outputs: scope, packages,
 *   filters, lintOnly (the changed files that the lint job reads and that force
 *   no full run), apiSuites (false when nothing that the API's suites check has
 *   changed), toolTests (false when nothing that the tests of our own tools read has
 *   changed), go (false when nothing the Go job reads changed, though a package
 *   it covers is affected), auditEval (false when nothing the frontend audit
 *   eval runs changed),
 *   consoleFiles (the changed console sources, when they are all that needs
 *   the console's tests; null runs the whole suite)
 * @param {object} options  dirty: lint only, on uncommitted work; skip: jobs
 *   left out; fresh: reuse no test result of an earlier run; cores: the
 *   machine's; env: the environment (`CI_EXTENSION_IN_DOCKER`, and
 *   `GITHUB_ACTIONS`, which caps the unit tests' concurrency and leaves out what
 *   a push waits for)
 */
export function plan(
  {
    scope,
    packages,
    filters,
    lintOnly = [],
    apiSuites = true,
    toolTests = true,
    go = true,
    auditEval = true,
    consoleFiles = null,
  },
  {
    dirty = false,
    skip = new Set(),
    fresh = false,
    env = process.env,
    cores = availableParallelism(),
  } = {},
) {
  // Runs a task whose saved result Turborepo could replay. `--only`, since
  // `--force` alone would build the dependencies again, beside the one build.
  const force = fresh ? ['--force', '--only'] : [];
  const touches = (name) => packages.includes(name);
  const any = packages.length > 0;
  const steps = [];
  const add = (job, name, command, args, extra = {}) => {
    if (skip.has(job)) return;
    const step = { id: `${job}/${name}`, job, name, command, args, ...extra };
    const pushReady = steps.find((each) => each.job === 'push-ready');
    const isFirst = !steps.some((each) => laneOf(each) === laneOf(step));
    if (pushReady && isFirst) step.after = [pushReady.id, ...(extra.after ?? [])];
    steps.push(step);
  };

  const apiChanged = touches('@oppenheimer/api') && apiSuites;
  const needsIntegration = !dirty && apiChanged && !skip.has('integration');
  const needsE2e = !dirty && (apiChanged || touches('@oppenheimer/e2e')) && !skip.has('e2e');
  const needsStack = needsIntegration || needsE2e;

  /** The step that builds: the test job's, or the stack's own when that job is skipped. */
  const findBuildStep = () => {
    if (!any || dirty) return null;
    if (!skip.has('test')) return BUILD;
    return needsStack ? BUILD_API : null;
  };
  const buildStep = findBuildStep();
  /** Waits for the build, when this run has one. */
  const afterBuild = () => (buildStep ? { after: [buildStep] } : {});

  // The backend packages' and the agents SDK's declarations, checked whatever else the diff touched.
  const needsPublicApi =
    scope === 'all' ||
    touches(AGENTS_SDK) ||
    packages.some((name) => name.startsWith('@oppenheimer/backend-'));

  // `apps/api/openapi.json` and the client generated from it: the API side
  // and the client side can each go stale alone.
  const needsApiClient = apiChanged || touches('@oppenheimer/api-client');

  // The evals start some of the tools, and this pipeline's own tests read both, and the scripts
  // of the root package.json.
  const evalsChanged =
    scope === 'all' ||
    toolTests ||
    lintOnly.some((file) => /^(scripts\/evals\/|package\.json$)/.test(file));

  // The review, the run on the stack, the evals and the screenshots. The push guards ask for them
  // too, but no hook runs in a session that was started outside the checkout. A job of its own, and
  // the first: `services` stops the API that a run on the stack is recorded against. The records
  // that answer it stay on the machine they were made on: GitHub has none.
  if (!dirty && !env.GITHUB_ACTIONS) {
    add('push-ready', 'What a push waits for', 'node', ['.agents/hooks/push-ready.mjs']);
  }

  // The checks that read the API alone have nothing to say about a change to
  // the console; an edit to a check itself (`lintOnly`) runs them all.
  const backend = scope === 'all' || lintOnly.length > 0 || apiChanged || needsPublicApi;

  // lint — always. Its steps are independent reads of the tree, so they run in
  // lanes: one after another they were the longest job of a small change.
  // `pnpm check` is the contributor's command and writes the fixes it can; a
  // drift Biome could fix would then pass. Check without writing.
  add('lint', 'Biome', 'pnpm', ['exec', 'biome', 'check', '.']);
  add('lint', 'pnpm check:biome-plugins', 'pnpm', ['check:biome-plugins']);
  add('lint', 'Design-system lint (reports, never fails)', 'pnpm', ['lint:design']);
  if (backend) add('lint', 'API structure', 'pnpm', ['check:api-structure'], { lane: 'lint api' });
  // What a model is told is prose in a module's prompt files, never a sentence in its code.
  if (backend)
    add('lint', 'Prompt strings', 'pnpm', ['check:prompt-strings'], { lane: 'lint api' });
  // The comment standard (`.claude/skills/deslop/SKILL.md`): its five mechanical shapes.
  add('lint', 'Comment standard', 'pnpm', ['check:comments'], { lane: 'lint repo' });
  // The written rules a script can see (`scripts/practices/`), against ledgers of
  // the old breaches; and that every rule says what holds it (`rules-held.mjs`).
  // With them, the tests of our tools that read the repository: any branch can break one.
  add('lint', 'Practices', 'pnpm', ['check:practices'], { lane: 'lint practices' });
  // The other tests of our tools take minutes, and only a change of what they read breaks them.
  if (toolTests) {
    // The practices one by one, the review step and the list of sentences that may be out of date.
    add('lint', 'Tests of the practices', 'pnpm', ['test:practices'], { lane: 'lint practices' });
    // The tool that breaks each new line to see whether a spec notices, on fixtures of its own.
    add('lint', 'Tests prove', 'pnpm', ['check:tests-prove'], { lane: 'lint repo' });
    // What the hooks of an agent's session (`.agents/hooks/`) refuse and let through, case by case.
    add('lint', 'Agent hooks', 'pnpm', ['check:hooks'], { lane: 'lint repo' });
  }
  // Which workspace package may depend on which: a new edge joins the list or fails. With it,
  // two tests that read files of several packages, so any branch can break one: of `.env.example`,
  // and of the two copies of the cloud chat hook.
  add('lint', 'Dependency map', 'pnpm', ['check:dependency-map'], { lane: 'lint repo' });
  add('lint', 'Feature flags', 'pnpm', ['check:flags']);
  add('lint', 'Dev bootstrap', 'pnpm', ['check:bootstrap'], { lane: 'lint repo' });
  // The tests an eval has of its own: that its cases can be read, and that its
  // grader tells a good answer from a bad one. The evals themselves need an
  // agent on a model, so they run by hand. `run.test.mjs` holds the cases to the
  // repository, so it runs whatever changed.
  const evalTests = `scripts/evals/*/${evalsChanged ? '*' : 'run'}.test.mjs`;
  add('lint', 'Eval graders and cases', 'node', ['--test', evalTests]);
  // What the checks share, and that each of them fails on what it is there for.
  add('lint', 'Tests of the checks', 'pnpm', ['test:checks'], { lane: 'lint repo' });
  // This pipeline's own selection and runner.
  if (evalsChanged) {
    add('lint', 'CI selection and runner', 'pnpm', ['check:ci'], { lane: 'lint repo' });
  }
  // The pending changesets assemble into the plan the Release workflow builds
  // on main; a changeset mixing an ignored package with versioned ones fails here.
  add('lint', 'Changesets', 'pnpm', ['check:changesets']);
  // How much of the code is a copy, held under `scripts/checks/repo/duplication-budget.json`;
  // raising a ceiling is the user's call, like the bundle budget's.
  add('lint', 'Duplication budget', 'pnpm', ['check:duplication'], { lane: 'lint repo' });
  // The runner release path's refusals: no keys, unsigned, tampered.
  add('lint', 'Runner release publishing', 'pnpm', ['check:runner-release'], { lane: 'lint repo' });
  add('lint', 'Desktop release publishing', 'pnpm', ['check:desktop-release'], {
    lane: 'lint repo',
  });
  // A server's setting never breaks the release already running on it.
  add('lint', 'Dev deployment', 'pnpm', ['check:deploy'], { lane: 'lint repo' });
  add('lint', 'Frontend structure', 'pnpm', ['check:structure'], { lane: 'lint web' });
  // The design-system catalog names only public components, and every
  // component has a row or an `// uncatalogued:` reason (`scripts/checks/frontend/ui-catalog.mjs`).
  add('lint', 'UI catalog', 'pnpm', ['check:ui-catalog'], { lane: 'lint web' });
  // Every control stands on the 28 / 34 / 42 ramp; a hand-written height
  // fails beyond its debt (`scripts/checks/frontend/control-heights.mjs`).
  add('lint', 'Control heights', 'pnpm', ['check:control-heights'], { lane: 'lint web' });
  // The React Compiler gives up silently on a function it cannot compile (the
  // build prints nothing). The web tier is at zero bail-outs; keep it.
  add('lint', 'React Compiler bail-outs', 'pnpm', ['check:compiler', '--strict'], {
    lane: 'lint web',
  });
  // Unused exports, files and dependencies in the console and the frontend
  // packages (knip, `knip.json`): an export nobody imports is deleted.
  add('lint', 'Unused code', 'pnpm', ['check:unused'], { lane: 'lint web' });
  // `pnpm check:singletons`: apps/web's module-state libraries, once each.
  if (touches('@oppenheimer/web')) {
    add('lint', 'One copy of each React singleton', 'pnpm', ['check:singletons']);
  }
  // The assembled catalogs (`index.json`, `browser.json`) match their namespaces.
  if (touches('@oppenheimer/translations')) {
    add('lint', 'Translations assembled', 'node', [
      'packages/translations/scripts/assemble.mjs',
      '--check',
    ]);
    // Every counted key has each plural form its locale uses (Spanish `_many`).
    add('lint', 'Translation plural forms', 'sh', [
      '-c',
      'node packages/translations/scripts/check-plurals.mjs && node --test packages/translations/scripts/check-plurals.test.mjs',
    ]);
  }
  if (!dirty) {
    // A product note that changed moves the brief and the decision list with
    // it, or a commit says why not (`Product-Sync:`). It reads the branch's
    // commits, so it has nothing to say about uncommitted work.
    add('lint', 'Product notes in sync', 'sh', [
      '-c',
      'node scripts/checks/repo/product-sync.mjs && node --test scripts/checks/repo/product-sync.test.mjs',
    ]);
  }
  // The guide every bot reads (`@oppenheimer/shared/guide`) is the docs
  // site's `docs/guide` as generated by `pnpm generate:guide`.
  if (touches('@oppenheimer/docs') || touches('@oppenheimer/shared')) {
    add('lint', 'Bots read the published guide', 'pnpm', [
      '--filter',
      '@oppenheimer/docs',
      'check:guide',
    ]);
  }
  if (!dirty) {
    // The hexagon audit's eval plants its violations by anchoring on exact
    // lines of apps/api; a refactor that moves one silently retires the eval.
    // Planting into a throwaway worktree of HEAD proves every anchor still
    // matches, so it has nothing to say about uncommitted work.
    add('lint', 'Audit evals stay plantable', 'sh', [
      '-c',
      'dir=$(mktemp -d) && git worktree add -q --detach "$dir/planted" HEAD && node .agents/routines/evals/hexagon-audit/plant.mjs "$dir/planted"; status=$?; git worktree remove --force "$dir/planted"; rm -rf "$dir"; exit $status',
    ]);
  }
  // The frontend audit's fixtures: each case still typechecks, and the
  // mechanical checks fail only where the case says they should. Slow (its
  // own worktree, and every whole-console check run over it), so it is a job of its
  // own, and runs when the eval or a check that it uses changed, and with `--all`:
  // the scheduled run catches the console moving under a case. What a new practice
  // refuses in one shows in the eval's own tests, above.
  if (!dirty && auditEval) {
    // After the unit tests, not beside them: the two are the run's heaviest
    // CPU, and together on four cores a synchronous 300ms test hit vitest's
    // five-second timeout.
    add(
      'evals',
      'Frontend audit eval fixtures',
      'node',
      ['scripts/evals/frontend-audit/run.mjs', '--validate'],
      any && !skip.has('test') ? { after: [unitTests(consoleFiles)] } : {},
    );
  }
  // The same for the backend packages (`knip.backend.json`): an export of
  // `packages/backend/*` that neither the API nor another package imports is
  // deleted. The API's own files and the authz, llm, agents and engine
  // packages are read for what they import but not reported on (its `ignore`).
  if (backend)
    add('lint', 'Unused backend exports', 'pnpm', ['check:unused:backend'], { lane: 'lint api' });
  // These two read the workspace packages' `dist/`, so they wait for the build, where this
  // run has one, in a lane of their own: the rest of the job does not wait with them.
  if (any) {
    add('lint', 'Architecture boundaries', 'pnpm', ['turbo', 'run', 'arch', ...filters], {
      ...afterBuild(),
      lane: 'lint built',
    });
    add('lint', 'Typecheck', 'pnpm', ['turbo', 'run', 'typecheck', ...filters], {
      ...afterBuild(),
      lane: 'lint built',
    });
  }

  if (dirty) return steps;

  // Three ways in: the shared modules, the runner, and the network simulator
  // (`e2e/netsim`), a Go module inside the e2e package.
  const goSelected =
    packages.some((name) => name.startsWith('@oppenheimer/go-')) ||
    touches('@oppenheimer/runner') ||
    touches('@oppenheimer/e2e');
  if (go && goSelected) {
    // After the build and the generated-files check: both have
    // `packages/shared` write the runner's `*.gen.go`, and a Go step reading
    // one mid-write fails to parse it.
    const regenerates = touches('@oppenheimer/shared') || touches('@oppenheimer/runner');
    const built = afterBuild().after;
    const goAfter = built
      ? {
          after: [
            ...built,
            ...(regenerates && !skip.has('test') ? ['test/Generated files unchanged'] : []),
          ],
        }
      : {};
    add('go', 'go vet', 'go', ['vet', 'github.com/jordiparracrespo/oppenheimer/...'], goAfter);
    // NUL-delimited, like `packages/go/Makefile`: unquoted, the module
    // directories split on the spaces in a checkout path and golangci-lint
    // lints nothing while reporting `0 issues`.
    add('go', 'golangci-lint', 'sh', [
      '-c',
      `go list -m -f '{{.Dir}}/...' | tr '\\n' '\\0' | xargs -0 golangci-lint run`,
    ]);
    // Under the race detector wherever Go has a C compiler to build it with
    // (`CGO_ENABLED` is 0 without one); a machine that lacks it says so in the
    // step's log and runs the same tests plain. Always
    // `-count=1`: Go's own cache does not notice a change to a file outside
    // the module, and tests here read some (`errors.md`, the link's schema).
    add('go', 'go test', 'sh', [
      '-c',
      `if [ "$(go env CGO_ENABLED)" = 1 ]; then race=-race; else echo 'no C compiler: running without the race detector'; fi; go test $race -count=1 github.com/jordiparracrespo/oppenheimer/...`,
    ]);
    // On a full run only: an advisory is published whenever someone finds a
    // hole, whatever a branch changed. The scheduled run on main is the one
    // meant to find it; a branch that needs a full run has it too.
    if (scope === 'all') {
      add('go', 'known vulnerabilities', 'sh', [
        '-c',
        `dirs=$(go list -m -f '{{.Dir}}') || exit 1; printf '%s\\n' "$dirs" | while IFS= read -r dir; do (cd "$dir" && go run ${GOVULNCHECK} ./...) || exit 1; done`,
      ]);
    }
    add('go', 'build the runner', 'sh', [
      '-c',
      'cd apps/runner && go build -trimpath -o /dev/null ./cmd/runner',
    ]);
    for (const target of ['darwin/arm64', 'darwin/amd64', 'linux/arm64']) {
      const [goos, goarch] = target.split('/');
      add('go', `build for ${target}`, 'sh', [
        '-c',
        `cd apps/runner && GOOS=${goos} GOARCH=${goarch} go build -o /dev/null ./...`,
      ]);
    }
  }

  if (any) {
    // The one build. A selection names its packages and Turborepo adds their
    // dependencies; what other steps read beyond them is named here, so they
    // never start a build of their own. A full run builds everything already.
    const extra = [];
    if (filters.length && needsPublicApi) extra.push('--filter=./packages/backend/*');
    if (filters.length && (needsStack || needsApiClient)) extra.push('--filter=@oppenheimer/api');
    add('test', 'turbo build', 'pnpm', ['turbo', 'run', 'build', ...filters, ...extra]);
    // The backend packages must compile against their dependencies' built
    // declarations, every one of them, whenever any is affected.
    if (needsPublicApi) add('test', 'Backend public API', 'pnpm', ['check:public-api']);
    if (touches('@oppenheimer/shared') || touches('@oppenheimer/runner')) {
      add('test', 'Generated files are committed', 'pnpm', [
        '--filter',
        '@oppenheimer/shared',
        'run',
        'check:generated',
      ]);
      add('test', 'Generated files unchanged', 'git', [
        'diff',
        '--exit-code',
        '--',
        'packages/shared/protocol-schema',
        'apps/runner/internal',
      ]);
    }
    // In this job, so after the build: it reads the API's `dist/`, generates
    // in a temporary directory and compares, writing nothing here.
    if (needsApiClient) {
      add('test', 'API document and client are current', 'sh', [
        '-c',
        'node scripts/checks/api/client.mjs && node --test scripts/checks/api/client.test.mjs',
      ]);
    }
    // The go job runs every Go module's tests once, or has none to run;
    // Turborepo would run them again.
    const notGo = goSelected
      ? ['--filter=!@oppenheimer/go-*', '--filter=!@oppenheimer/runner']
      : [];
    if (consoleFiles) {
      // Vitest follows the imports from each spec, `import()` included, and
      // runs those that lead to one of these files. A spec that reads a source
      // from disk imports nothing, so `affected.mjs` names those every time.
      add('test', REACHED, 'pnpm', [
        '--filter',
        '@oppenheimer/web',
        'exec',
        'vitest',
        'related',
        '--run',
        '--passWithNoTests',
        ...consoleFiles.map((file) => join(ROOT, file)),
      ]);
    } else {
      add('test', 'turbo test', 'pnpm', [
        'turbo',
        'run',
        'test',
        ...filters,
        ...notGo,
        ...testConcurrency(env, cores),
        ...force,
      ]);
    }
    // The built extension in Chromium against a fake claude.ai: the page
    // tap, the poll, the badge, the notifications and the popup.
    if (touches('@oppenheimer/extension')) {
      add(
        'test',
        'Extension in Chromium',
        ...browserSuite('@oppenheimer/extension', join(ROOT, 'apps', 'extension'), env),
      );
    }
    // The agents SDK as others get it: packed and installed with nothing
    // beside it, then its built modules and its example in Chromium.
    if (touches(AGENTS_SDK)) {
      add('test', 'Agents SDK, packed', 'pnpm', ['--filter', AGENTS_SDK, 'smoke']);
      const suite = browserSuite(AGENTS_SDK, join(ROOT, 'packages', 'agents-sdk'), env);
      add('test', 'Agents SDK in Chromium', ...suite);
    }
    // The build above built the web app; this weighs it.
    if (touches('@oppenheimer/web')) add('test', 'First-load budgets', 'pnpm', ['check:bundle']);
  }

  // Both suites need the stack's services: `stack.mjs up` uses a Postgres and
  // Redis already listening (the workflow's service containers), and otherwise
  // starts them under Docker, starting the daemon in a sandbox that ships it
  // stopped. Testcontainers then needs that same daemon, so where Postgres and
  // Redis run outside Docker, Docker still has to be running. The services
  // start while the build runs; the API starts once it is built.
  if (needsStack) {
    // `up` leaves an API that is already answering alone, and that API may
    // be an earlier build or someone's dev server: the suites would test it,
    // not this commit. Stop the API the stack started before (and only it: a
    // console started with `--web` stays up for the screenshots), then insist
    // the port is free, so the API the suites reach is the one built here.
    add('services', 'stack down (a stale API)', 'node', [
      'scripts/stack/stack.mjs',
      'down',
      '--api',
    ]);
    add('services', 'nothing else answers on the API port', 'node', [
      'scripts/stack/stack.mjs',
      'api-port-free',
    ]);
    add('services', 'stack services', 'node', ['scripts/stack/stack.mjs', 'up', '--no-api']);
    // With the test job skipped, nothing else builds the API the stack runs.
    if (buildStep === BUILD_API) {
      add('services', 'build the API', 'pnpm', [
        'turbo',
        'run',
        'build',
        '--filter=@oppenheimer/api',
        '--filter=@oppenheimer/e2e',
      ]);
    }
    add('services', 'stack up', 'node', ['scripts/stack/stack.mjs', 'up', '--no-build'], {
      after: [buildStep],
    });
    if (needsIntegration) {
      // Ryuk is one more image to pull from Docker Hub; every suite stops its
      // own containers.
      add('integration', 'pnpm test:integration', 'pnpm', ['test:integration', ...force], {
        env: { TESTCONTAINERS_RYUK_DISABLED: 'true' },
        after: [STACK_UP],
      });
    }
    if (needsE2e) {
      add('e2e', 'e2e:api', 'pnpm', ['--filter', '@oppenheimer/e2e', 'e2e:api'], {
        after: [STACK_UP],
      });
    }
  }

  return steps;
}

/** What to run once the run is over, whatever happened, by the rows of its steps. */
export function teardown(rows) {
  // A stack that no step has touched is still the one of whoever brought it up.
  if (!rows.some(({ job, status }) => job === 'services' && status !== 'not run')) return null;
  // The stack decides: a console it serves (`up --web`, for the screenshots)
  // keeps it up, with the API this run built; otherwise it comes down.
  return ['node', ['scripts/stack/stack.mjs', 'down', '--keep-console']];
}
