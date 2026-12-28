/**
 * The frontend layout contract, run against trees built for the purpose.
 *
 * Running the checker over the repository only says the repository conforms
 * today; it cannot exercise a rule nothing currently breaks. The script reads
 * the tree beside it, so each case copies it into a scratch root with a
 * minimal app and asserts on what it reports.
 *
 * The fixtures build `apps/web`, so the suite goes when that app does.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** The checker, and all that it imports. */
const CHECKER = [
  'scripts/check-frontend-structure.mjs',
  'scripts/list-reads.mjs',
  'scripts/query-state-slots.mjs',
  'scripts/reading-hooks.mjs',
  'scripts/skeleton-shape.mjs',
  'scripts/skeleton-slab-debt.mjs',
  '.agents/hooks/file-kinds.mjs',
];

/**
 * A scratch repo holding `apps/web` with `files` (paths under the app), the
 * kernel module `users` and the product module `things`, and the checker's
 * report on it. `extra` holds files at other paths of the repo.
 */
function check(files, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'oppenheimer-structure-'));
  roots.push(root);
  for (const path of CHECKER) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(new URL(`../${path}`, import.meta.url), join(root, path));
  }
  // A feature is named after a module of the kernel or of the product package.
  mkdirSync(join(root, 'packages/frontend/core/src/modules/users'), { recursive: true });
  mkdirSync(join(root, 'packages/frontend/consumer/src/modules/things'), { recursive: true });
  const base = {
    // Every frontend surface carries an ARCHITECTURE.md; give the fixture its own.
    'apps/web/ARCHITECTURE.md': '# web\n',
    'packages/frontend/ARCHITECTURE.md': '# frontend\n',
    // The repository's own list names files that the fixture does not have.
    'scripts/frontend-structure-debt.mjs': 'export const STRUCTURE_DEBT = new Map();\n',
  };
  const all = {
    ...base,
    ...Object.fromEntries(Object.entries(files).map(([path, body]) => [`apps/web/${path}`, body])),
    ...extra,
  };
  for (const [path, contents] of Object.entries(all)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, contents);
  }
  const run = spawnSync(process.execPath, [join(root, 'scripts/check-frontend-structure.mjs')], {
    encoding: 'utf8',
  });
  return { status: run.status, report: `${run.stdout}${run.stderr}` };
}

/** Files of the phone app, at paths under `apps/mobile`, for `check`'s `extra`. */
const onThePhone = (files) => ({
  'apps/mobile/ARCHITECTURE.md': '# mobile\n',
  ...Object.fromEntries(Object.entries(files).map(([path, body]) => [`apps/mobile/${path}`, body])),
});

const LIST_SECTION = `export function ThingList({ rows }: { rows: string[] }) {
  return <ul>{rows.map((row) => <li key={row}>{row}</li>)}</ul>;
}
`;

test('a conforming feature passes', () => {
  const { status, report } = check({
    'src/features/things/screens/things.tsx': `import { ThingList } from '@/features/things/sections/thing-list';
export function ThingsScreen() {
  return <ThingList />;
}
`,
    'src/features/things/sections/thing-list.tsx': `import { useThings } from '@oppenheimer/frontend-consumer/react';
export function ThingList() {
  const things = useThings();
  return <ul>{things.data?.map((thing) => <li key={thing}>{thing}</li>)}</ul>;
}
`,
    'src/features/things/__tests__/fixtures/rows.ts': 'export const rows = [];\n',
    'src/routes/things.tsx': "export const Route = 'things';\n",
    'src/lib/nav.ts': 'export const NAV = [];\n',
  });
  assert.equal(status, 0, report);
  assert.match(report, /conform/);
});

// Two pickers sent `{ limit: 100 }` and could not reach the 101st project.
test('a fixed limit in a client, the product package included, is reported unless a note bounds it', () => {
  const capped = check(
    { 'src/features/things/hooks/use-thing-names.ts': 'export const QUERY = { limit: 100 };\n' },
    {
      'packages/frontend/consumer/src/modules/things/things.repository.ts':
        'export const FIRST = { limit: 50 };\n',
    },
  );
  assert.equal(capped.status, 1);
  assert.match(capped.report, /use-thing-names\.ts:1: a fixed `limit`/);
  assert.match(capped.report, /things\.repository\.ts:1: a fixed `limit`/);

  const bounded = check({
    'src/features/things/hooks/use-thing-names.ts':
      '// Bounded: three are named and the total counts the rest\nexport const QUERY = { limit: 3 };\n',
  });
  assert.equal(bounded.status, 0, bounded.report);
});

test('a screen that subscribes only to feed one section is reported', () => {
  const { status, report } = check({
    'src/features/things/screens/things.tsx': `import { useThings } from '@oppenheimer/frontend-consumer/react';
import { ThingList } from '@/features/things/sections/thing-list';
export function ThingsScreen() {
  const things = useThings();
  return <ThingList rows={things.data} />;
}
`,
    'src/features/things/sections/thing-list.tsx': LIST_SECTION,
  });
  assert.equal(status, 1);
  assert.match(
    report,
    /screens\/things\.tsx: subscribes to `things` only to hand it to <ThingList \/> \(sections\/\)/,
  );
});

test('a value derived from the query counts as the query', () => {
  const { report } = check({
    'src/features/things/screens/things.tsx': `import { useThings } from '@oppenheimer/frontend-consumer/react';
import { ThingList } from '@/features/things/sections/thing-list';
export function ThingsScreen() {
  const things = useThings();
  const rows = things.data ?? [];
  return <ThingList rows={rows} />;
}
`,
  });
  assert.match(report, /subscribes to `rows` only to hand it to <ThingList \/>/);
});

test('handing a mutation to a form is the prescribed shape: a form cannot fetch', () => {
  const { report } = check({
    'src/features/things/sections/create-thing.tsx': `import { useCreateThing } from '@oppenheimer/frontend-consumer/react';
import { ThingForm } from '@/features/things/forms/thing-form';
export function CreateThing() {
  const create = useCreateThing();
  return <ThingForm pending={create.isPending} onSubmit={(values) => create.mutate(values)} />;
}
`,
  });
  assert.doesNotMatch(report, /subscribes to/);
});

test('two siblings sharing one result pass', () => {
  const { report } = check({
    'src/features/things/screens/things.tsx': `import { useThings } from '@oppenheimer/frontend-consumer/react';
import { ThingCount } from '@/features/things/sections/thing-count';
import { ThingList } from '@/features/things/sections/thing-list';
export function ThingsScreen() {
  const things = useThings();
  return (
    <>
      <ThingCount count={things.data} />
      <ThingList rows={things.data} />
    </>
  );
}
`,
  });
  assert.doesNotMatch(report, /subscribes to/);
});

test('a feature named after a page is reported; a module or an allowlisted name passes', () => {
  const { report } = check({
    'src/features/settings/screens/settings.tsx': 'export function SettingsScreen() {}\n',
    'src/features/users/screens/users.tsx': 'export function UsersScreen() {}\n',
    'src/features/public/screens/about.tsx': 'export function AboutScreen() {}\n',
  });
  assert.match(
    report,
    /features\/settings: not a module of @oppenheimer\/frontend-core or @oppenheimer\/frontend-consumer/,
  );
  assert.doesNotMatch(report, /features\/(users|public): not a module/);
});

test('a feature holds only flat kind directories, with no barrel and no loose file', () => {
  const { report } = check({
    'src/features/things/panels/thing.tsx': 'export function Thing() {}\n',
    'src/features/things/components/rows/thing-row.tsx': 'export function ThingRow() {}\n',
    'src/features/things/screens/index.ts': "export * from './things';\n",
    'src/features/things/things.tsx': 'export function Things() {}\n',
    'src/features/loose.tsx': 'export function Loose() {}\n',
  });
  assert.match(report, /features\/things\/panels: not a kind directory/);
  assert.match(report, /features\/things\/components\/rows: a kind directory holds files/);
  assert.match(report, /features\/things\/screens\/index\.ts: no barrels inside a feature/);
  assert.match(report, /features\/things\/things\.tsx: a feature holds kind directories/);
  assert.match(report, /features\/loose\.tsx: a feature is a directory named after a module/);
});

test('a file is what its kind directory says, in the console and on the phone', () => {
  const misplaced = {
    'features/things/hooks/thing-names.ts': 'export function useThingNames() {}\n',
    'features/things/hooks/useThing.ts': 'export function useThing() {}\n',
    'features/things/lib/thing-label.tsx': 'export const label = () => <b>thing</b>;\n',
    'features/things/sections/thing-list.spec.tsx': "test('lists', () => {});\n",
    'features/things/lib/thing-order.test.ts': "test('orders', () => {});\n",
    'features/things/sections/index.tsx': "export { ThingList } from './thing-list';\n",
    'features/things/sections/ThingRows.tsx': 'export function ThingRows() {}\n',
    'features/things/dialogs/edit-thing-dialog.tsx': 'export function EditThingDialog() {}\n',
    'features/things/screens/things-screen.tsx': 'export function ThingsScreen() {}\n',
    'features/things/sections/thing-section.tsx': 'export function ThingSection() {}\n',
    'features/things/components/thing-component.tsx': 'export function ThingComponent() {}\n',
    'features/things/hooks/use-thing-hook.tsx': 'export function useThingHook() {}\n',
    'features/things/components/thing-form-dialog.tsx': `export function ThingFormDialog() {
  return <Dialog open><DialogContent>thing</DialogContent></Dialog>;
}
`,
    'features/things/components/delete-thing.tsx': `export function DeleteThing() {
  return <ConfirmDialog open title="Delete" />;
}
`,
    'features/things/components/thing-sheet.tsx': `export function ThingSheet() {
  return <Modal visible>thing</Modal>;
}
`,
  };
  const { report } = check(
    Object.fromEntries(Object.entries(misplaced).map(([path, body]) => [`src/${path}`, body])),
    onThePhone(misplaced),
  );
  for (const features of ['apps/web/src/features', 'apps/mobile/features']) {
    const says = (file, words) =>
      assert.ok(report.includes(`${features}/things/${file}: ${words}`), `${file}: ${report}`);
    says('hooks/thing-names.ts', 'a file in hooks/ is named after its hook');
    says('hooks/useThing.ts', 'a file in hooks/ is named after its hook');
    says('lib/thing-label.tsx', 'lib/ holds types, mappers and constants in .ts files');
    says('sections/thing-list.spec.tsx', "a feature's specs are in its __tests__/");
    says('lib/thing-order.test.ts', "a feature's specs are in its __tests__/");
    says('sections/index.tsx', 'no barrels inside a feature');
    says('sections/ThingRows.tsx', 'a file name is kebab-case');
    for (const file of [
      'dialogs/edit-thing-dialog.tsx',
      'screens/things-screen.tsx',
      'sections/thing-section.tsx',
      'components/thing-component.tsx',
      'hooks/use-thing-hook.tsx',
    ])
      says(file, 'a file name is kebab-case and does not repeat its kind');
    says('components/thing-form-dialog.tsx', 'a dialog is a file of dialogs/');
    says('components/delete-thing.tsx', 'a dialog is a file of dialogs/');
    says('components/thing-sheet.tsx', 'a dialog is a file of dialogs/');
  }
});

test('a dialog in dialogs/, its content or its placeholder in components/, and a spec in __tests__/ pass', () => {
  const { status, report } = check({
    'src/features/things/forms/thing-form.tsx': 'export function ThingForm() {}\n',
    'src/features/things/components/delete-dialog-text.tsx': 'export function DeleteText() {}\n',
    'src/features/things/hooks/use-thing-names.ts': 'export function useThingNames() {}\n',
    'src/features/things/lib/thing-label.ts': "export const label = () => 'thing';\n",
    'src/features/things/__tests__/thing-list.spec.tsx': "test('lists', () => {});\n",
    'src/features/things/__tests__/index.spec.ts': "test('names', () => {});\n",
    'src/features/things/dialogs/edit-thing.tsx': `export function EditThing() {
  return <Dialog open><DialogContent>thing</DialogContent></Dialog>;
}
`,
    // A confirm belongs to the section whose row asks for it.
    'src/features/things/sections/thing-list.tsx': `export function ThingList() {
  return <ConfirmDialog open title="Delete" />;
}
`,
    // A placeholder draws the real container of what it stands for.
    'src/features/things/components/thing-editor-skeleton.tsx': `export function ThingEditorSkeleton() {
  return <Dialog open><DialogContent>loading</DialogContent></Dialog>;
}
`,
    'src/features/things/components/thing-fields.tsx': `// Drawn inside \`<Dialog>\`, which \`dialogs/edit-thing.tsx\` opens.
export function ThingFields() {
  return <DialogBody>thing</DialogBody>;
}
`,
  });
  assert.equal(status, 0, report);
});

// Which hooks read is asked in `reading-hooks.test.mjs`; which files are asked, here.
test('a form or a component that reads through a hook is reported, in both apps, and no other kind is', () => {
  const things = {
    'features/things/hooks/use-thing-names.ts': `import { useThings } from '@oppenheimer/frontend-consumer/react';
export type ThingNames = string[];
export const useThingNames = () => useThings();
`,
    'features/things/components/thing-row.tsx': `import { useThingNames } from '../hooks/use-thing-names';
export function ThingRow() {
  return <li>{useThingNames()}</li>;
}
`,
    'features/things/forms/thing-form.tsx': `import { useThingNames } from '@/features/things/hooks/use-thing-names';
export function ThingForm() {
  return <form id={useThingNames()} />;
}
`,
    'features/things/components/thing-cell.tsx': `import {
  // Its section reads them, and hands them to the cell.
  type ThingNames,
} from '../hooks/use-thing-names';
export function ThingCell({ names }: { names: ThingNames }) {
  return <b>{names}</b>;
}
`,
    'features/things/components/thing-row.spec-support.ts': 'export const rows = [];\n',
    'features/things/sections/thing-list.tsx': `import { useThingNames } from '../hooks/use-thing-names';
export function ThingList() {
  return <ul>{useThingNames()}</ul>;
}
`,
  };
  const { report } = check(
    {
      ...Object.fromEntries(Object.entries(things).map(([path, body]) => [`src/${path}`, body])),
      'src/features/things/components/thing-pager.tsx': `import { usePage } from '@oppenheimer/frontend-web';
export function ThingPager() {
  return <b>{usePage()}</b>;
}
`,
    },
    {
      ...onThePhone(things),
      'packages/frontend/web/ARCHITECTURE.md': '# kit\n',
      'packages/frontend/web/src/index.ts':
        "export { usePage } from './platform/hooks/use-page';\n",
      'packages/frontend/web/src/platform/index.ts':
        "export { usePage } from './hooks/use-page';\n",
      'packages/frontend/web/src/platform/hooks/use-page.ts': `import { useSearch } from '@tanstack/react-router';
export const usePage = () => useSearch();
`,
    },
  );
  assert.deepEqual(
    [...report.matchAll(/✖ (.*): calls ([a-z-]+), which reads/g)].map((match) => match.slice(1)),
    [
      ['apps/web/src/features/things/components/thing-pager.tsx', 'use-page'],
      ['apps/web/src/features/things/components/thing-row.tsx', 'use-thing-names'],
      ['apps/web/src/features/things/forms/thing-form.tsx', 'use-thing-names'],
      ['apps/mobile/features/things/components/thing-row.tsx', 'use-thing-names'],
      ['apps/mobile/features/things/forms/thing-form.tsx', 'use-thing-names'],
    ],
    report,
  );
  assert.match(report, /: 5 problems/, report);
});

test('an app or a kit without its ARCHITECTURE.md fails', () => {
  const surfaces = ['apps/mobile', 'packages/frontend/web', 'packages/frontend/mobile'];
  const { report } = check(
    {},
    Object.fromEntries(surfaces.map((surface) => [`${surface}/README.md`, '# read me\n'])),
  );
  for (const surface of surfaces)
    assert.ok(report.includes(`${surface}: missing ARCHITECTURE.md`), `${surface}: ${report}`);
});

test("a kit's concern holds flat kind directories and an index.ts; a folder of declarations is no concern", () => {
  const laid = check(
    {},
    {
      'packages/frontend/web/ARCHITECTURE.md': '# web kit\n',
      'packages/frontend/web/src/index.ts': "export * from './things';\n",
      'packages/frontend/web/src/things/index.ts': 'export const things = [];\n',
      'packages/frontend/web/src/things/components/thing.tsx': 'export function Thing() {}\n',
      'packages/frontend/web/src/things/components/thing.spec.tsx': "test('draws', () => {});\n",
      'packages/frontend/web/src/things/lib/label.spec.tsx': "test('labels', () => {});\n",
      'packages/frontend/web/src/things/__tests__/fixtures/rows.ts': 'export const rows = [];\n',
      'packages/frontend/web/src/types/i18next.d.ts': "declare module 'i18next' {}\n",
      'packages/frontend/web/src/test-kernel.spec-support.ts': 'export const kernel = [];\n',
      // The phone's kit mounts whole sign-in screens; the console's holds none.
      'packages/frontend/mobile/ARCHITECTURE.md': '# mobile kit\n',
      'packages/frontend/mobile/src/auth/index.ts': 'export const auth = [];\n',
      'packages/frontend/mobile/src/auth/screens/login.tsx': 'export function Login() {}\n',
      'packages/frontend/mobile/src/auth/forms/login-form.tsx': 'export function LoginForm() {}\n',
    },
  );
  assert.equal(laid.status, 0, laid.report);

  const { report } = check(
    {},
    {
      'packages/frontend/web/src/things/index.ts': 'export const things = [];\n',
      'packages/frontend/web/src/things/panels/thing.tsx': 'export function Thing() {}\n',
      'packages/frontend/web/src/things/screens/things.tsx': 'export function Things() {}\n',
      'packages/frontend/web/src/things/lib/dates/day.ts': 'export const day = 1;\n',
      'packages/frontend/web/src/things/lib/label.tsx':
        'export const label = () => <b>thing</b>;\n',
      'packages/frontend/web/src/things/hooks/thing-names.ts':
        'export const useNames = () => [];\n',
      'packages/frontend/web/src/constants.ts': 'export const PAGE = 20;\n',
      'packages/frontend/web/src/things/types.ts': 'export type Thing = string;\n',
      'packages/frontend/mobile/src/haptics/lib/tap.ts': 'export const tap = () => {};\n',
      'packages/frontend/mobile/src/haptics/sections/tap-list.tsx': 'export function Taps() {}\n',
      'packages/frontend/mobile/src/haptics/dialogs/tap-dialog.tsx': 'export function Tap() {}\n',
      'packages/frontend/mobile/src/haptics/screens/taps.tsx': 'export function AllTaps() {}\n',
      'packages/frontend/mobile/src/haptics/forms/tap-form.tsx': 'export function TapForm() {}\n',
    },
  );
  assert.match(report, /frontend\/web\/src\/things\/panels: not a kind directory of this concern/);
  assert.match(report, /frontend\/web\/src\/things\/screens: not a kind directory of this concern/);
  assert.match(report, /frontend\/web\/src\/things\/lib\/dates: a kind directory holds files/);
  assert.match(report, /frontend\/web\/src\/things\/lib\/label\.tsx: lib\/ holds types, mappers/);
  assert.match(report, /frontend\/web\/src\/things\/hooks\/thing-names\.ts: a file in hooks\//);
  assert.match(report, /frontend\/mobile\/src\/haptics: a concern has an index\.ts/);
  for (const kind of ['sections', 'dialogs', 'screens', 'forms'])
    assert.match(report, new RegExp(`frontend/mobile/src/haptics/${kind}: not a kind directory`));
  assert.match(report, /frontend\/web\/src\/constants\.ts: a file in no concern/);
  assert.match(report, /frontend\/web\/src\/things\/types\.ts: a file in no kind directory/);
});

test('a route file past 120 lines is reported, and one at the cap passes', () => {
  const lines = (count) => Array.from({ length: count }, () => '// composes').join('\n');
  const { report } = check({
    'src/routes/at-cap.tsx': lines(120),
    'src/routes/past-cap.tsx': lines(121),
  });
  assert.match(report, /apps\/web\/src\/routes\/past-cap\.tsx: 121 lines; a route file composes/);
  assert.doesNotMatch(report, /at-cap\.tsx/);
});

test("an app's lib/ holds configuration only", () => {
  const { report } = check({
    'src/lib/format-age.ts': 'export const formatAge = () => {};\n',
    'src/lib/oppenheimer.ts': 'export const app = {};\n',
  });
  assert.match(report, /apps\/web\/src\/lib\/format-age\.ts: an app's lib\/ holds only/);
  assert.doesNotMatch(report, /lib\/oppenheimer\.ts/);
});

test('an app file the kit already ships is reported', () => {
  const { report } = check(
    { 'src/features/things/components/page-head.tsx': 'export function PageHead() {}\n' },
    {
      'packages/frontend/web/src/layout/components/page-head.tsx':
        'export function PageHead() {}\n',
    },
  );
  assert.match(
    report,
    /features\/things\/components\/page-head\.tsx: @oppenheimer\/frontend-web already ships page-head\.tsx/,
  );
});

test('an app has its code in its routes, its features and what starts them', () => {
  const code = 'export const x = 1;\n';
  const elsewhere = [
    'components/thing.tsx',
    'components/thing.svg',
    // The next two are called like a file of a tool, in a folder that no tool reads.
    'config/site.config.ts',
    'generated/things.gen.ts',
    'hooks/use-thing.ts',
    'utils/dates/format.ts',
    'utils.ts',
  ];
  const kept = ['lib/nav.ts', '__tests__/fakes.ts'];
  // No code of ours: declarations, styles and pictures, and what a tool left there.
  const declarations = ['types/env.d.ts', 'native-sources.d.ts'];
  const pictures = ['styles/globals.css', 'assets/logo.svg'];
  const ofATool = ['.expo', 'node_modules', 'android', 'ios', 'dist', 'coverage'].map(
    (folder) => `${folder}/made.ts`,
  );
  const files = [...elsewhere, ...kept, ...declarations, ...pictures, ...ofATool];
  const forVitest = ['vitest.config.ts', 'vitest.setup.ts'];
  const inSrc = [...files, 'app.tsx', 'main.tsx', 'providers/query.tsx', 'routeTree.gen.ts'];
  const inWeb = [
    ...inSrc.map((path) => `src/${path}`),
    ...['components/thing.tsx', 'utils.ts', 'vite.config.ts', ...forVitest, ...ofATool],
  ];
  const inMobile = [...files, 'index.ts', 'app/index.tsx', 'app.config.ts', ...forVitest];
  const { report } = check(
    Object.fromEntries(inWeb.map((path) => [path, code])),
    onThePhone(Object.fromEntries(inMobile.map((path) => [path, code]))),
  );
  const refused = [...report.matchAll(/(apps\/\S+): the code of \S+ is in/g)];
  assert.deepEqual(refused.map(([, path]) => path).sort(), [
    'apps/mobile/components',
    'apps/mobile/config',
    'apps/mobile/generated',
    'apps/mobile/hooks',
    'apps/mobile/utils',
    'apps/mobile/utils.ts',
    'apps/web/components',
    'apps/web/src/components',
    'apps/web/src/config',
    'apps/web/src/generated',
    'apps/web/src/hooks',
    'apps/web/src/utils',
    'apps/web/src/utils.ts',
    'apps/web/utils.ts',
  ]);
  assert.match(report, /What one feature uses is in src\/features\/<module>\/<kind>\//);
  assert.match(report, /For the settings of a new tool, add the name of their file to `keeps`/);
});

test("a component in an app's types/ is no declaration and is reported", () => {
  const { report } = check({ 'src/types/row.tsx': 'export const Row = () => null;\n' });
  assert.match(report, /apps\/web\/src\/types: the code of apps\/web\/src is in/);
});

test("a product query hook on TanStack's own useQuery is reported; the core's passes", () => {
  const { report } = check(
    {},
    {
      'packages/frontend/consumer/src/react/things.queries.ts': `import { useMutation, useQuery } from '@tanstack/react-query';
export const useThings = () => useQuery({ queryKey: ['things'], queryFn: () => [] });
`,
      'packages/frontend/consumer/src/react/other.queries.ts': `import { useQuery } from '@oppenheimer/frontend-core/react';
import { useMutation } from '@tanstack/react-query';
export const useOther = () => useQuery({ queryKey: ['other'], queryFn: () => [] });
`,
    },
  );
  assert.match(report, /things\.queries\.ts: imports useQuery from @tanstack\/react-query/);
  assert.doesNotMatch(report, /other\.queries\.ts/);
});
test('a poll is LIVE_POLL: a raw refetchInterval fails, a hook that spreads pollWhile passes', () => {
  const { report } = check(
    {
      'src/features/things/sections/thing-list.tsx': `import { useThings } from '@oppenheimer/frontend-consumer/react';
export function ThingList() {
  const things = useThings({ refetchInterval: 2000 });
  return <ul>{things.data?.map((row) => <li key={row}>{row}</li>)}</ul>;
}
`,
    },
    {
      'packages/frontend/consumer/src/react/live-poll.ts': `export const LIVE_POLL = { thing: { interval: 2000, inBackground: true } } as const;
export const pollWhile = (kind, active) => ({ refetchInterval: active ? LIVE_POLL[kind].interval : false, refetchIntervalInBackground: LIVE_POLL[kind].inBackground });
`,
      'packages/frontend/consumer/src/react/raw.queries.ts': `import { useQuery } from '@oppenheimer/frontend-core/react';
export const useRaw = () => useQuery({ queryKey: ['raw'], queryFn: () => [], refetchInterval: 2000 });
`,
      'packages/frontend/consumer/src/react/things.queries.ts': `import { useQuery } from '@oppenheimer/frontend-core/react';
import { pollWhile } from './live-poll';
export const useThings = (options) =>
  useQuery({ queryKey: ['things'], queryFn: () => [], ...options, ...pollWhile('thing', true) });
`,
    },
  );
  assert.match(report, /features\/things\/sections\/thing-list\.tsx: sets refetchInterval/);
  assert.match(report, /raw\.queries\.ts: sets refetchInterval/);
  assert.doesNotMatch(report, /things\.queries\.ts: sets refetchInterval/);
  assert.doesNotMatch(report, /live-poll\.ts: sets/);
});

test('a screen that paints the ground or draws the page frame is reported; public pages pass', () => {
  const painted = check({
    'src/features/things/screens/things.tsx': `export function ThingsScreen() {
  return <div className="min-h-0 flex-1 overflow-y-auto bg-canvas-recessed">things</div>;
}
`,
  });
  assert.equal(painted.status, 1);
  assert.match(painted.report, /screens\/things\.tsx: `bg-canvas`/);

  const framed = check({
    'src/routes/things.tsx': `import { EditorPage, EditorPageBody } from '@oppenheimer/design-system-web';
export const Route = () => <EditorPage><EditorPageBody size="wide" /></EditorPage>;
`,
  });
  assert.equal(framed.status, 1);
  assert.match(framed.report, /routes\/things\.tsx: `<EditorPage`/);

  const content = check({
    'src/features/things/screens/thing.tsx': `import { EditorPageBack } from '@oppenheimer/design-system-web';
export function ThingScreen() {
  return <EditorPageBack href="/things">Back</EditorPageBack>;
}
`,
    'src/features/public/sections/public-layout.tsx': `export function PublicLayout() {
  return <div className="min-h-svh bg-canvas">page</div>;
}
`,
  });
  assert.equal(content.status, 0, content.report);
});

test('a scroller around a centred column is reported, through cn() too; a scroller beside one, a comment and PageFrame pass', () => {
  const rebuilt = check({
    'src/features/things/screens/thing.tsx': `export function ThingScreen() {
  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto">
      <div className="m-auto mx-auto w-full max-w-180 px-8 py-12">thing</div>
    </div>
  );
}
`,
  });
  assert.equal(rebuilt.status, 1);
  assert.match(rebuilt.report, /screens\/thing\.tsx: an element that scrolls around a centred/);

  const throughCn = check({
    'src/features/things/screens/thing.tsx': `import { cn } from '@/lib/cn';
export function ThingScreen({ wide }: { wide: boolean }) {
  return (
    <section className={cn('min-h-0 flex-1', 'overflow-y-auto')}>
      <header>things</header>
      <div className={cn('mx-auto w-full', wide ? 'max-w-230' : 'max-w-190')}>thing</div>
    </section>
  );
}
`,
  });
  assert.equal(throughCn.status, 1);
  assert.match(throughCn.report, /an element that scrolls around a centred/);

  const fine = check({
    'src/features/things/sections/thing-sidebar.tsx': `export function ThingSidebar() {
  return (
    <div>
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-5">rows</div>
      <p className="mx-auto max-w-60 truncate">beside the list, not inside it</p>
    </div>
  );
}
`,
    'src/features/things/sections/thing-status.tsx': `import { PageFrame } from '@oppenheimer/frontend-web';
// Not \`bg-canvas-recessed\`: the shell paints the ground.
export function ThingStatus() {
  return (
    <PageFrame size="status">
      {/* A centred column, the shell's own. */}
      <p className="max-w-60 truncate">status</p>
    </PageFrame>
  );
}
`,
  });
  assert.equal(fine.status, 0, fine.report);
});

test('two components side by side in an app file are reported; one passes', () => {
  const { report } = check({
    'src/features/things/sections/two.tsx': `export function ThingList() {
  return null;
}

function ThingRow() {
  return null;
}
`,
    'src/features/things/sections/typed.tsx': `export const ThingList: FC = () => null;
const ThingRow = memo(function Row() {
  return null;
});
`,
    'src/features/things/sections/generic.tsx': `export const ThingList = <T,>({ rows }: { rows: T[] }) => null;
const ThingRow = forwardRef<HTMLLIElement, RowProps>(function Row() {
  return null;
});
const ThingCell = React.memo(Cell);
const ThingFoot = function () {
  return null;
};
class ThingBoundary extends Component<Props> {}
class ThingError extends Error {}
`,
    'src/features/things/sections/called.tsx': `export const ThingList: FC<{ onOpen: () => void }> = ({ onOpen }) => null;
const ThingRow = ({ name, at = new Date() }: { name: string; at?: Date }) => null;
const COMPARE: (a: string, b: string) => number = COLLATOR.compare;
`,
    'src/routes/things.tsx': `const ThingCount = () => null;

export default function () {
  return <ThingCount />;
}
`,
    'src/features/things/sections/one.tsx': `const LIMIT = 3;
const LABELS = new Map<string, string>([['thing', label(function () {})]]);
export function ThingCount() {
  return LIMIT;
}
`,
  });
  assert.match(report, /sections\/two\.tsx: 2 components \(ThingList, ThingRow\)/);
  assert.match(report, /sections\/typed\.tsx: 2 components \(ThingList, ThingRow\)/);
  assert.match(
    report,
    /sections\/generic\.tsx: 5 components \(ThingList, ThingRow, ThingCell, ThingFoot, ThingBoundary\)/,
  );
  assert.match(report, /sections\/called\.tsx: 2 components \(ThingList, ThingRow\)/);
  assert.match(report, /routes\/things\.tsx: 2 components \(ThingCount, function\)/);
  assert.doesNotMatch(report, /sections\/one\.tsx/);
});

// The phone keeps its code in `app/`, `features/` and `lib/`, not in `src/`.
test("the phone's three folders are read for the rules that are the phone's too", () => {
  const { report } = check(
    {},
    onThePhone({
      'app/(app)/things.tsx': `function ThingRow() {
  return null;
}

export default function Things() {
  return <ThingRow />;
}
`,
      'features/things/sections/thing-list.tsx': `export function ThingList({ things }: { things: Source }) {
  return (
    <QueryState>
      <QueryState.Pending><Skeleton className="h-60 w-full" /></QueryState.Pending>
      <QueryState.Data><ThingRows /></QueryState.Data>
    </QueryState>
  );
}
`,
      'features/things/hooks/use-thing-names.ts':
        'export const useThingNames = () => useThings({ refetchInterval: 2000 });\n',
      'lib/query.ts': 'export const FIRST = { limit: 100 };\n',
    }),
  );
  assert.match(
    report,
    /apps\/mobile\/app\/\(app\)\/things\.tsx: 2 components \(ThingRow, Things\)/,
  );
  assert.match(report, /apps\/mobile\/features\/.*\/thing-list\.tsx:3: <QueryState> without/);
  assert.match(report, /apps\/mobile\/features\/.*\/thing-list\.tsx:4: Skeleton is a slab/);
  assert.match(report, /apps\/mobile\/features\/.*\/use-thing-names\.ts: sets refetchInterval/);
  assert.match(report, /apps\/mobile\/lib\/query\.ts:1: a fixed `limit`/);
});

test("the ground is the console's rule: the phone's gate and root layout paint their own", () => {
  const { status, report } = check(
    {},
    onThePhone({
      'app/_layout.tsx': `export default function RootLayout() {
  return <View className="flex-1 bg-background" />;
}
`,
    }),
  );
  assert.equal(status, 0, report);
});

test('a QueryState missing a rung is reported with its file and line', () => {
  const { report } = check({
    'src/features/things/sections/no-error.tsx': `export function ThingList({ things }: { things: Source }) {
  return (
    <QueryState>
      <QueryState.Pending>loading</QueryState.Pending>
      <QueryState.Data><ThingRows /></QueryState.Data>
    </QueryState>
  );
}
`,
  });
  assert.match(report, /sections\/no-error\.tsx:3: <QueryState> without QueryState\.Error —/);
});
const slabbed = (...pendings) => `export function ThingList() {
  return (
    <>
${pendings
  .map(
    (inside) => `      <QueryState>
        <QueryState.Pending>${inside}</QueryState.Pending>
        <QueryState.Error fallback="failed" />
        <QueryState.Data><ThingRows /></QueryState.Data>
      </QueryState>`,
  )
  .join('\n')}
    </>
  );
}
`;
const SLAB = '<Skeleton className="h-60 w-full" />';
// A file the fixture's own SLAB_DEBT holds to one slab: the repository's
// list is empty, so the count is exercised on a list written for the case.
const DEBTOR = 'src/features/things/sections/old-list.tsx';
const DEBT = {
  'scripts/skeleton-slab-debt.mjs': `export const SLAB_DEBT = new Map([['apps/web/${DEBTOR}', 1]]);\n`,
};

test('a slab placeholder is reported with its file and line, in the design system too', () => {
  const { report } = check(
    { 'src/features/things/sections/thing-list.tsx': slabbed(SLAB) },
    {
      'packages/frontend/design-system/web/src/components/thing.tsx': `export const x = ${SLAB};\n`,
    },
  );
  assert.match(report, /sections\/thing-list\.tsx:5: Skeleton is a slab \(h-60 w-full\)/);
  assert.match(report, /design-system\/web\/src\/components\/thing\.tsx:1: Skeleton is a slab/);
});

test('a debt-listed file is held to its count: one more slab is reported, as many pass', () => {
  assert.doesNotMatch(check({ [DEBTOR]: slabbed(SLAB) }, DEBT).report, /old-list\.tsx.*slab/);
  assert.match(
    check({ [DEBTOR]: slabbed(SLAB, SLAB) }, DEBT).report,
    /old-list\.tsx:\d+: Skeleton is a slab/,
  );
});

test('a debt-listed file with fewer slabs than its count asks for the count to come down', () => {
  assert.match(
    check({ [DEBTOR]: slabbed('<ThingListSkeleton />') }, DEBT).report,
    /old-list\.tsx: holds 0 slabs, SLAB_DEBT says 1 — lower its count/,
  );
});

test('a Suspense read that draws no ErrorAlert for a later failure is reported', () => {
  const rows = (alert) => `import { useSuspenseThings } from '@oppenheimer/frontend-consumer/react';
export function ThingRows() {
  const { data, error } = useSuspenseThings();
  return (
    <ul>
      ${alert ? "<ErrorAlert error={error} fallback='failed' />" : ''}
      {data.map((thing) => <li key={thing}>{thing}</li>)}
    </ul>
  );
}
`;
  const reasoned = rows(false).replace(
    '  const { data, error }',
    '  // A refetch that fails is not drawn here: the rows are a snapshot.\n  const { data, error }',
  );
  const { report } = check({
    'src/features/things/sections/silent-rows.tsx': rows(false),
    'src/features/things/sections/thing-rows.tsx': rows(true),
    'src/features/things/sections/snapshot-rows.tsx': reasoned,
  });
  assert.match(
    report,
    /sections\/silent-rows\.tsx: reads through useSuspenseThings and draws no ErrorAlert/,
  );
  assert.doesNotMatch(report, /sections\/thing-rows\.tsx/);
  assert.doesNotMatch(report, /sections\/snapshot-rows\.tsx/);
});

test("on the phone a Suspense read's later failure is its `error`, asked for or handed on with the read", () => {
  const rows = (
    read,
    drawn = '',
  ) => `import { useSuspenseThings } from '@oppenheimer/frontend-consumer/react';
export function ThingRows() {
  ${read}
  return <ThingTable rows={data}>${drawn}</ThingTable>;
}
`;
  const { report } = check(
    {},
    onThePhone({
      'features/things/sections/silent-rows.tsx': rows('const { data } = useSuspenseThings();'),
      'features/things/sections/silent-feed.tsx': rows(
        'const things = useSuspenseThings();\n  const { data } = things;',
      ),
      'features/things/sections/taken-rows.tsx': rows(
        'const { data, error } = useSuspenseThings();',
        '{error ? <Text tone="destructive">failed</Text> : null}',
      ),
      'features/things/sections/asked-rows.tsx': rows(
        'const things = useSuspenseThings();\n  const { data } = things;',
        '{things.error ? <Text tone="destructive">failed</Text> : null}',
      ),
      'features/things/sections/handed-rows.tsx': rows(
        'const things = useSuspenseThings();\n  const { data } = things;',
        '<ThingsFailed read={things} />',
      ),
      'features/things/sections/snapshot-rows.tsx': rows(
        '// A refetch that fails is not drawn here: the rows are a snapshot.\n  const { data } = useSuspenseThings();',
      ),
    }),
  );
  assert.match(report, /silent-rows\.tsx: reads through useSuspenseThings and never asks/);
  assert.match(report, /silent-feed\.tsx: reads through useSuspenseThings and never asks/);
  assert.doesNotMatch(report, /(taken|asked|handed|snapshot)-rows\.tsx/);
});

// One rule owed is not leave to break the others, nor to keep a line that has been paid.
test('a file in the debt passes for the rule it owes, and fails for another or for one it has paid', () => {
  const TWO = 'export function ThingList() {}\nexport function ThingRow() {}\n';
  const owing = (rules) => ({
    'scripts/frontend-structure-debt.mjs': `export const STRUCTURE_DEBT = new Map([['apps/web/src/features/things/components/thing.tsx', ${JSON.stringify(rules)}]]);\n`,
  });
  const things = (body) => ({ 'src/features/things/components/thing.tsx': body });

  const owed = check(things(TWO), owing(['one-component-per-file']));
  assert.equal(owed.status, 0, owed.report);

  const another = check(
    things(`${TWO}export const open = <Dialog open />;\n`),
    owing(['one-component-per-file']),
  );
  assert.match(another.report, /thing\.tsx: a dialog is a file of dialogs\//);

  const paid = check(things('export function ThingList() {}\n'), owing(['one-component-per-file']));
  assert.equal(paid.status, 1);
  assert.match(paid.report, /thing\.tsx: no longer breaks `one-component-per-file`; take it out/);
});
