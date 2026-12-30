// The configurations in this folder, run by dependency-cruiser itself on two
// fixture packages each, under `__fixtures__/`: `clean` is how a package is
// meant to sit, `leaky` breaks every rule of its configuration. The rules for
// modules of units (`moduleRules` in frontend-app.cjs) are asked in
// `scripts/checks/frontend/structure/module-boundaries.test.mjs`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import backendPackage from './backend-package.cjs';
import frontendApp from './frontend-app.cjs';
import frontendDomain from './frontend-domain.cjs';
import frontendKit from './frontend-kit.cjs';
import portablePackage from './portable-package.cjs';
import sharedPackage from './shared-package.cjs';
import { silentRules } from './silent-rules.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPOSITORY = join(HERE, '../../..');
// The package exports only its API (`src/main/index.mjs`); the CLI is the
// `depcruise` every package's `arch` script runs, three folders up from it.
const CLI = join(
  fileURLToPath(import.meta.resolve('dependency-cruiser')),
  '..',
  '..',
  '..',
  'bin',
  'dependency-cruise.mjs',
);

const SIBLINGS = [
  'packages/backend/core',
  'packages/frontend/api-client',
  'packages/frontend/consumer',
  'packages/frontend/core',
  'packages/frontend/mobile',
  'packages/frontend/web',
];
const HOISTED = [
  '@anthropic-ai/sdk',
  '@tanstack/react-query',
  '@tanstack/react-router',
  'expo-router',
  'react',
  'react-dom',
  'react-native',
  'vitest',
  'zod',
];
/** No manifest exports these, and a relative path reaches them all the same. */
const REACHED_BY_PATH = [
  'apps/web/src/main.tsx',
  'packages/frontend/mobile/src/layout/components/tab-screen.tsx',
];
const TSCONFIG = { compilerOptions: { paths: { '@/*': ['./src/*'] } } };

/**
 * The imports that `arch` refuses in a fixture that stands in the place of a
 * package. The rules go by where an import resolves to, so what is around the
 * fixture is made as in the repository: the package and its siblings have their
 * real manifests, a sibling has a file for whatever it exports and a link in
 * the package's `node_modules`, as pnpm makes them, and an npm package is at
 * the root. `admin` is no package of the repository, so an import of it stays
 * under its own name, like one of a sibling that is not built. `folders` are
 * the ones that the package's `arch` script reads, and for the phone `providers/`
 * too, which the app does not have.
 */
function cruise({ rules, at, folders = ['src'], config }, fixture) {
  const root = mkdtempSync(join(tmpdir(), 'depcruise-'));
  const write = (path, text = '') => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const writeManifest = (path) => {
    const manifest = readFileSync(join(REPOSITORY, path, 'package.json'), 'utf8');
    write(`${path}/package.json`, manifest);
    return JSON.parse(manifest);
  };
  try {
    for (const name of HOISTED) write(`node_modules/${name}/index.js`);
    for (const path of REACHED_BY_PATH) write(path);
    mkdirSync(join(root, at, 'node_modules/@oppenheimer'), { recursive: true });
    for (const sibling of SIBLINGS) {
      const { name, exports } = writeManifest(sibling);
      for (const target of Object.values(exports)) {
        const files = typeof target === 'string' ? [target] : Object.values(target);
        for (const file of files) write(join(sibling, file));
      }
      symlinkSync(join(root, sibling), join(root, at, 'node_modules', name));
    }
    writeManifest(at);
    write(`${at}/tsconfig.json`, JSON.stringify(TSCONFIG));
    write(`${at}/.dependency-cruiser.cjs`, `module.exports = ${JSON.stringify(config)};`);
    cpSync(join(HERE, '__fixtures__', rules, fixture), join(root, at), { recursive: true });
    const json = execFileSync(
      process.execPath,
      [CLI, ...folders, '--config', '.dependency-cruiser.cjs', '--output-type', 'json'],
      { cwd: join(root, at), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    return JSON.parse(json).summary.violations.map((v) => ({
      rule: v.rule.name,
      from: v.from,
      to: v.to,
    }));
  } finally {
    rmSync(root, { recursive: true });
  }
}

const BACKEND = {
  rules: 'backend-package',
  at: 'packages/backend/ddd',
  config: backendPackage({ name: 'ddd' }),
  breaches: {
    'agent-sdks-live-in-agents': ['@anthropic-ai/sdk'],
    'ddd-depends-on-nothing': [
      '../../../apps/web/src/main.tsx',
      '../../frontend/core/dist/index.d.ts',
      '../core/dist/index.d.ts',
    ],
    'declares-what-it-imports': ['@anthropic-ai/sdk'],
    'knows-no-app-or-client': [
      '../../../apps/web/src/main.tsx',
      '../../frontend/core/dist/index.d.ts',
    ],
    'no-circular': ['src/reach.ts'],
    'no-dev-dependency-at-runtime': ['vitest'],
    'no-test-code-at-runtime': [
      'src/__tests__/fixtures/names.ts',
      'src/__tests__/seed.ts',
      'src/greeter.spec.ts',
    ],
    resolves: ['./nowhere'],
    'stays-in-its-package': ['../../../apps/web/src/main.tsx'],
  },
};

/** What the leaky domain package breaks as the kernel and as a product alike. */
const DOMAIN_BREACHES = {
  'domain-knows-no-platform': [
    '../mobile/src/index.ts',
    '../web/src/index.ts',
    '@tanstack/react-router',
    'expo-router',
    'react-dom',
    'react-native',
  ],
  'domain-knows-no-react': ['@tanstack/react-query', 'react', 'src/index.ts', 'src/react/index.ts'],
  'no-circular': ['src/react/index.ts'],
  'one-api-client': ['@oppenheimer/api-client/src/generated/sdk.gen'],
  'repositories-call-the-api': ['../api-client/src/index.ts'],
};

/** What a form, a component and a file of `lib/` may not read. */
const PORT_AND_ROUTER = [
  '../../packages/frontend/consumer/dist/react/index.d.ts',
  '../../packages/frontend/core/dist/react/index.d.ts',
  '@oppenheimer/frontend-admin/react',
  '@tanstack/react-query',
  '@tanstack/react-router',
  'expo-router',
];

const PACKAGES = [
  BACKEND,
  {
    rules: 'shared-package',
    at: 'packages/shared',
    config: sharedPackage(),
    breaches: {
      'catalogs-stay-off-the-root': [
        'src/agents/index.ts',
        'src/automations/index.ts',
        'src/decimal/index.ts',
        'src/feature-flags/index.ts',
        'src/protocol/index.ts',
      ],
      'declares-what-it-imports': ['react'],
      'no-circular': ['src/schemas/host.ts'],
      'sessions-have-no-schema': [
        'src/feature-flags/index.ts',
        'src/feature-flags/schema.ts',
        'src/protocol/index.ts',
        'src/schemas/host.ts',
        'zod',
      ],
      'time-has-no-dependency': ['crypto', 'src/protocol/index.ts', 'zod'],
    },
  },
  {
    rules: 'portable-package',
    at: 'packages/agents-sdk',
    config: portablePackage(),
    breaches: {
      'imports-only-itself': ['./nowhere.js', 'crypto', 'fs', 'outside.ts', 'react'],
      'no-circular': ['src/loop.ts'],
      'no-test-code-at-runtime': ['src/__tests__/seed.ts'],
      resolves: ['./nowhere.js'],
    },
  },
  {
    rules: 'frontend-kit',
    at: 'packages/frontend/mobile',
    config: frontendKit({
      leaves: ['platform', 'theme'],
      leavesImportNoLeaf: true,
      middle: ['layout', 'pairing'],
      top: ['shell'],
    }),
    breaches: {
      'concern-has-a-layer': ['src/theme/index.ts'],
      'concerns-meet-at-their-index': ['src/index.ts', 'src/platform/lib/storage.ts'],
      'kit-knows-no-app': ['../../../apps/web/src/main.tsx'],
      'kit-knows-no-product': [
        '../api-client/src/index.ts',
        '../consumer/dist/index.d.ts',
        '@oppenheimer/frontend-admin',
      ],
      'leaves-import-no-leaf': ['src/platform/index.ts'],
      'leaves-stay-leaves': ['src/layout/index.ts'],
      'lib-has-no-jsx': ['react', 'react-dom'],
      'middle-below-top': ['src/layout/index.ts', 'src/shell/index.ts'],
      'no-circular': ['src/shell/index.ts'],
      resolves: ['@/lib/auth-client', '@oppenheimer/frontend-admin'],
    },
  },
  {
    rules: 'frontend-domain',
    at: 'packages/frontend/core',
    config: frontendDomain({ role: 'core' }),
    breaches: {
      ...DOMAIN_BREACHES,
      'kernel-knows-no-product': ['../consumer/dist/index.d.ts', '@oppenheimer/frontend-admin'],
    },
  },
  {
    rules: 'frontend-domain',
    at: 'packages/frontend/consumer',
    config: frontendDomain({ role: 'consumer' }),
    breaches: {
      ...DOMAIN_BREACHES,
      'kernel-without-react': ['../core/dist/index.d.ts', '../core/dist/react/index.d.ts'],
      'products-never-meet': ['@oppenheimer/frontend-admin'],
    },
  },
  {
    rules: 'frontend-app',
    at: 'apps/mobile',
    folders: ['app', 'features', 'lib', 'providers'],
    config: frontendApp({
      product: 'consumer',
      platform: 'mobile',
      routes: 'app',
      features: 'features',
      lib: 'lib',
      providers: 'providers',
    }),
    breaches: {
      'app-lib-below-features': [
        'app/hosts.ts',
        'features/sessions/lib/session.ts',
        'providers/dialogs.ts',
      ],
      'features-are-islands': ['features/sessions/lib/session.ts'],
      'features-below-routes': ['app/hosts.ts', 'providers/dialogs.ts'],
      'features-query-through-the-product': [
        '../../packages/frontend/api-client/src/index.ts',
        '@tanstack/react-query',
      ],
      'forms-and-components-stay-pure': [
        ...PORT_AND_ROUTER,
        // The form's breach; the others are the component's.
        'features/hosts/screens/add-host.ts',
        'features/hosts/screens/hosts.ts',
        'features/hosts/sections/host-list.ts',
      ],
      'kit-through-its-entry': [
        '../../packages/frontend/mobile/src/layout/components/tab-screen.tsx',
      ],
      'lib-has-no-jsx': ['react', 'react-dom'],
      'lib-stays-pure': PORT_AND_ROUTER,
      'no-circular': ['features/hosts/lib/host.ts'],
      'one-product-per-app': ['@oppenheimer/frontend-admin/react'],
      'providers-mount-dialogs': ['features/hosts/screens/hosts.ts'],
      'routes-compose': [
        'features/hosts/components/host-row.ts',
        'features/hosts/forms/host-form.ts',
        'features/hosts/hooks/use-hosts.ts',
      ],
    },
  },
];

/** What each broken rule refuses, an npm package by its name. */
function breachesIn(violations) {
  const breaches = {};
  for (const { rule, to } of violations) {
    const target = to.replace(/^.*node_modules\/(.+)\/index\.js$/, '$1');
    breaches[rule] = [...new Set([...(breaches[rule] ?? []), target])].sort();
  }
  return breaches;
}

for (const subject of PACKAGES) {
  describe(`${subject.rules}.cjs in ${subject.at}`, () => {
    it('passes a package that keeps to it', () => {
      assert.deepEqual(cruise(subject, 'clean'), []);
    });

    it('fails each breach, and each rule has one', () => {
      const violations = cruise(subject, 'leaky');
      assert.deepEqual(breachesIn(violations), subject.breaches);
      assert.deepEqual(silentRules(subject.config.forbidden, violations), []);
    });

    // What breaks this: a rule of another severity, whose breaches `arch` prints and lets pass.
    it('has every rule fail the check', () => {
      const lenient = subject.config.forbidden.filter(({ severity }) => severity !== 'error');
      assert.deepEqual(
        lenient.map(({ name }) => name),
        [],
      );
    });
  });
}

// The cases above expect no silent rule, so an answer of `[]` to everything would pass them.
describe('silentRules', () => {
  it('names the path of a rule that no breach of that rule reaches', () => {
    const rule = { name: 'lib-stays-pure', to: { path: ['/react-query/', '/react-router/'] } };
    const violations = [
      { rule: 'lib-stays-pure', to: 'node_modules/@tanstack/react-query/index.js' },
      { rule: 'routes-compose', to: 'node_modules/@tanstack/react-router/index.js' },
    ];
    assert.deepEqual(silentRules([rule], violations), ['lib-stays-pure /react-router/']);
  });
});

// The fixtures reach the built kernel; its sources and one that is not built go by other names.
describe('kernel-without-react', () => {
  it('refuses the kernel with its hooks and passes the entry without them, built or not', () => {
    const rule = frontendDomain({ role: 'consumer' }).forbidden.find(
      ({ name }) => name === 'kernel-without-react',
    );
    const refused = new RegExp(rule.to.path);
    for (const [entry, isRefused] of [
      ['../core/src/index.ts', true],
      ['../core/src/react/index.ts', true],
      ['@oppenheimer/frontend-core', true],
      ['@oppenheimer/frontend-core/react', true],
      ['../core/src/kernel.ts', false],
      ['@oppenheimer/frontend-core/kernel', false],
    ])
      assert.equal(refused.test(entry), isRefused, entry);
  });
});

describe('no-test-code-at-runtime', () => {
  it('fails production that reaches a spec or __tests__, directly or through another file', () => {
    const reached = cruise(BACKEND, 'leaky')
      .filter((v) => v.rule === 'no-test-code-at-runtime')
      .map((v) => `${v.from} -> ${v.to}`);
    assert.deepEqual(reached.sort(), [
      'src/greeter.ts -> src/__tests__/fixtures/names.ts',
      'src/index.ts -> src/__tests__/fixtures/names.ts',
      'src/index.ts -> src/__tests__/seed.ts',
      'src/index.ts -> src/greeter.spec.ts',
      'src/relay.ts -> src/greeter.spec.ts',
      'src/testing/index.ts -> src/__tests__/seed.ts',
    ]);
  });
});
