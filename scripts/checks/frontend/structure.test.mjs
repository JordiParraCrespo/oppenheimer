/**
 * The frontend layout contract, run against trees built for the purpose.
 *
 * Running the checker over the repository only says the repository conforms
 * today; it cannot exercise a rule nothing currently breaks. So each case builds a
 * scratch repo with a minimal app and asserts on what the check says of it.
 *
 * The fixtures build `apps/web`, whose modules hold units, and `apps/mobile`,
 * whose features hold kind directories.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { EXIT } from '../../lib/check.mjs';
import { Checkout } from '../../lib/checkout.mjs';
import { counted } from '../../lib/text.mjs';
import { FrontendStructure } from './structure.mjs';

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/**
 * What the check says of a scratch repo that holds `apps/web` with `files`
 * (paths under the app), the kernel module `users` and the product module
 * `things`. `extra` holds files at other paths of the repo, and `owed` the lists
 * of what is known, which are empty unless a case says so.
 */
function check(files, extra = {}, { debt = [], slabDebt = new Map() } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'oppenheimer-structure-'));
  roots.push(root);
  // A module of an app is named after one of the kernel or of the product package.
  mkdirSync(join(root, 'packages/frontend/core/src/modules/users'), { recursive: true });
  mkdirSync(join(root, 'packages/frontend/consumer/src/modules/things'), { recursive: true });
  const all = {
    // Every frontend surface carries an ARCHITECTURE.md; give the fixture its own.
    'apps/web/ARCHITECTURE.md': '# web\n',
    'packages/frontend/ARCHITECTURE.md': '# frontend\n',
    ...Object.fromEntries(Object.entries(files).map(([path, body]) => [`apps/web/${path}`, body])),
    ...extra,
  };
  for (const [path, contents] of Object.entries(all)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, contents);
  }
  const structure = Object.assign(new FrontendStructure(new Checkout(root)), { debt, slabDebt });
  const problems = structure.problems();
  if (problems.length === 0) return { status: EXIT.passed, report: structure.summary() };
  const lines = problems.map((problem) => `  ✖ ${problem}`);
  return {
    status: EXIT.failed,
    report: [`${structure.name}: ${counted(problems.length, 'problem')}`, ...lines].join('\n'),
  };
}

/** Files of the phone app, at paths under `apps/mobile`, for `check`'s `extra`. */
const onThePhone = (files) => ({
  'apps/mobile/ARCHITECTURE.md': '# mobile\n',
  ...Object.fromEntries(Object.entries(files).map(([path, body]) => [`apps/mobile/${path}`, body])),
});
const checkPhone = (files) => check({}, onThePhone(files));

const LIST_SECTION = `export function ThingList({ rows }: { rows: string[] }) {
  return <ul>{rows.map((row) => <li key={row}>{row}</li>)}</ul>;
}
`;

test('a conforming feature passes', () => {
  const { status, report } = checkPhone({
    'features/things/screens/things.tsx': `import { ThingList } from '@/features/things/sections/thing-list';
export function ThingsScreen() {
  return <ThingList />;
}
`,
    'features/things/sections/thing-list.tsx': `import { useThings } from '@oppenheimer/frontend-consumer/react';
export function ThingList() {
  const things = useThings();
  return <ul>{things.data?.map((thing) => <li key={thing}>{thing}</li>)}</ul>;
}
`,
    'features/things/__tests__/fixtures/rows.ts': 'export const rows = [];\n',
    'app/things.tsx': 'export default function Things() {}\n',
    'lib/query.ts': 'export const persistence = {};\n',
  });
  assert.equal(status, 0, report);
  assert.match(report, /conform/);
});

// Two pickers sent `{ limit: 100 }` and could not reach the 101st project.
test('a fixed limit in a client, the product package included, is reported unless a note bounds it', () => {
  const capped = check(
    { 'src/things/hooks/use-thing-names.ts': 'export const QUERY = { limit: 100 };\n' },
    {
      'packages/frontend/consumer/src/modules/things/things.repository.ts':
        'export const FIRST = { limit: 50 };\n',
    },
  );
  assert.equal(capped.status, 1);
  assert.match(capped.report, /use-thing-names\.ts:1: a fixed `limit`/);
  assert.match(capped.report, /things\.repository\.ts:1: a fixed `limit`/);

  const bounded = check({
    'src/things/hooks/use-thing-names.ts':
      '// Bounded: three are named and the total counts the rest\nexport const QUERY = { limit: 3 };\n',
  });
  assert.equal(bounded.status, 0, bounded.report);
});

test('a fixed limit is reported in every client of the API', () => {
  const files = ['extension', 'cli', 'mcp'].map((app) => `apps/${app}/src/hosts.ts`);
  const extra = Object.fromEntries(files.map((path) => [path, 'const all = { limit: 100 };\n']));
  const { report } = check({}, extra);
  for (const path of files) assert.ok(report.includes(`${path}:1: a fixed \`limit\``), path);
});

test('a package without its documents, or whose map leads to no rule, is reported', () => {
  const roots = [
    'apps',
    'packages',
    ...['backend', 'go', 'frontend'].map((one) => `packages/${one}`),
  ];
  const bare = [...roots, 'packages/frontend/design-system'].map((root) => `${root}/gadget`);
  const { report } = check(
    { 'package.json': '{}', 'README.md': '', 'AGENTS.md': 'Read the code.\n' },
    Object.fromEntries(bare.map((path) => [`${path}/package.json`, '{}'])),
  );
  for (const path of bare)
    for (const name of ['README.md', 'AGENTS.md'])
      assert.ok(report.includes(`${path}: missing ${name}`), `${path} ${name}`);
  assert.match(report, /apps\/web\/AGENTS\.md: links no rule file/);
});

test("the kernel's own `core` is no module that an app may have", () => {
  const { report } = check(
    { 'src/core/screens/core.tsx': 'export function Core() {}\n' },
    {
      ...onThePhone({ 'features/core/screens/core.tsx': 'export function Core() {}\n' }),
      'packages/frontend/core/src/modules/core/errors.ts': '',
    },
  );
  assert.match(report, /apps\/web\/src\/core: a directory of src\//);
  assert.match(report, /apps\/mobile\/features\/core: not a module of/);
});

const HARNESS = `import { useThings } from '@oppenheimer/frontend-consumer/react';
import { ThingList } from '../sections/thing-list';
export function Harness() {
  const things = useThings();
  return <ThingList rows={things.data} />;
}
`;

test("a feature's test helper is held to the same: a query is not held for one section", () => {
  const { report } = checkPhone({
    'features/things/__tests__/things-harness.tsx': HARNESS,
    'features/things/__tests__/things.spec.tsx': HARNESS,
    'features/things/panels/things.tsx': HARNESS,
  });
  assert.match(report, /things-harness\.tsx: subscribes to `things`/);
  assert.doesNotMatch(report, /things(?:\.spec)?\.tsx: subscribes/);

  const inAFolder = checkPhone({
    'features/things/__tests__/components/things-harness.tsx': `import { useThings } from '../../hooks/use-things';
export const Harness = () => useThings();
`,
    'features/things/hooks/use-things.ts': `import { useThings as read } from '@oppenheimer/frontend-consumer/react';
export const useThings = () => read();
`,
  });
  assert.equal(inAFolder.status, 0, inAFolder.report);
});

test('a barrel that draws a dialog is one problem', () => {
  const { report } = check({
    'src/things/screens/index.tsx': `import { Dialog } from '@oppenheimer/design-system-web';
export const Thing = () => <Dialog open />;
`,
  });
  assert.match(report, /: 1 problem\n.*screens\/index\.tsx: no barrels/, report);
});

test('a screen that subscribes only to feed one section is reported', () => {
  const { status, report } = checkPhone({
    'features/things/screens/things.tsx': `import { useThings } from '@oppenheimer/frontend-consumer/react';
import { ThingList } from '@/features/things/sections/thing-list';
export function ThingsScreen() {
  const things = useThings();
  return <ThingList rows={things.data} />;
}
`,
    'features/things/sections/thing-list.tsx': LIST_SECTION,
  });
  assert.equal(status, 1);
  assert.match(
    report,
    /screens\/things\.tsx: subscribes to `things` only to hand it to <ThingList \/> \(sections\/\)/,
  );
});

test('a value derived from the query counts as the query', () => {
  const { report } = checkPhone({
    'features/things/screens/things.tsx': `import { useThings } from '@oppenheimer/frontend-consumer/react';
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
  const { report } = checkPhone({
    'features/things/sections/create-thing.tsx': `import { useCreateThing } from '@oppenheimer/frontend-consumer/react';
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
  const { report } = checkPhone({
    'features/things/screens/things.tsx': `import { useThings } from '@oppenheimer/frontend-consumer/react';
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

test('two queries held for a child each are both reported', () => {
  const { report } = checkPhone({
    'features/things/screens/things.tsx': `import { useThings, useUsers } from '@oppenheimer/frontend-consumer/react';
import { ThingList } from '@/features/things/sections/thing-list';
import { UserList } from '@/features/things/sections/user-list';
export function ThingsScreen() {
  const things = useThings();
  const users = useUsers();
  return <Page><ThingList rows={things.data} /><UserList rows={users.data} /></Page>;
}
`,
  });
  assert.match(report, /subscribes to `things` only to hand it to <ThingList \/>/);
  assert.match(report, /subscribes to `users` only to hand it to <UserList \/>/);
});

test('a screen that imports its one section from `../sections/` is reported too; one that reads the value itself passes', () => {
  const screen = (from, title) => `import { useThing } from '@oppenheimer/frontend-consumer/react';
import { ThingBody } from '${from}';
export function ThingScreen() {
  const read = useThing();
  const thing = read.data ?? null;
  return <Page title={${title}}><ThingBody thing={thing} /></Page>;
}
`;
  const { report } = checkPhone({
    'features/things/screens/to-section.tsx': screen('../sections/thing-body', "''"),
    'features/things/screens/to-component.tsx': screen('../components/thing-body', "''"),
    'features/things/screens/titled.tsx': screen('../sections/thing-body', 'thing?.name'),
  });
  assert.match(
    report,
    /screens\/to-section\.tsx: subscribes to `thing` only to hand it to <ThingBody \/> \(sections\/\)/,
  );
  assert.match(report, /: 1 problem/, report);
});

test('a feature named after a page is reported; a module passes', () => {
  const { report } = checkPhone({
    'features/settings/screens/settings.tsx': 'export function SettingsScreen() {}\n',
    'features/users/screens/users.tsx': 'export function UsersScreen() {}\n',
  });
  assert.match(
    report,
    /features\/settings: not a module of @oppenheimer\/frontend-core or @oppenheimer\/frontend-consumer/,
  );
  assert.doesNotMatch(report, /features\/users: not a module/);
});

test('a feature holds only flat kind directories, with no barrel and no loose file', () => {
  const { report } = checkPhone({
    'features/things/panels/thing.tsx': 'export function Thing() {}\n',
    'features/things/components/rows/thing-row.tsx': 'export function ThingRow() {}\n',
    'features/things/screens/index.ts': "export * from './things';\n",
    'features/things/things.tsx': 'export function Things() {}\n',
    'features/loose.tsx': 'export function Loose() {}\n',
  });
  assert.match(report, /features\/things\/panels: not a kind directory/);
  assert.match(report, /features\/things\/components\/rows: a kind directory holds files/);
  assert.match(report, /features\/things\/screens\/index\.ts: no barrels inside a feature/);
  assert.match(report, /features\/things\/things\.tsx: a feature holds kind directories/);
  assert.match(report, /features\/loose\.tsx: a feature is a directory named after a module/);
});

test('a file of a feature is what its kind directory says', () => {
  const { report } = checkPhone({
    'features/things/hooks/thing-names.ts': 'export function useThingNames() {}\n',
    'features/things/hooks/useThing.ts': 'export function useThing() {}\n',
    'features/things/lib/thing-label.tsx': 'export const label = () => <b>thing</b>;\n',
    'features/things/sections/thing-list.spec.tsx': "test('lists', () => {});\n",
    'features/things/lib/thing-order.test.ts': "test('orders', () => {});\n",
    'features/things/sections/index.tsx': "export { ThingList } from './thing-list';\n",
    'features/things/sections/ThingRows.tsx': 'export function ThingRows() {}\n',
    'features/things/sections/thing_row.tsx': 'export function ThingRow() {}\n',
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
  });
  const says = (file, words) =>
    assert.ok(
      report.includes(`apps/mobile/features/things/${file}: ${words}`),
      `${file}: ${report}`,
    );
  says('hooks/thing-names.ts', 'a file in hooks/ is named after its hook');
  says('hooks/useThing.ts', 'a file in hooks/ is named after its hook');
  says('lib/thing-label.tsx', 'lib/ holds types, mappers and constants in .ts files');
  says('sections/thing-list.spec.tsx', "a feature's specs are in its __tests__/");
  says('lib/thing-order.test.ts', "a feature's specs are in its __tests__/");
  says('sections/index.tsx', 'no barrels inside a feature');
  says('sections/ThingRows.tsx', 'a file name is kebab-case');
  says('sections/thing_row.tsx', 'a file name is kebab-case');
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
});

test('a dialog in dialogs/, its content or its placeholder in components/, and a spec in __tests__/ pass', () => {
  const { status, report } = checkPhone({
    'features/things/forms/thing-form.tsx': 'export function ThingForm() {}\n',
    'features/things/components/delete-dialog-text.tsx': 'export function DeleteText() {}\n',
    'features/things/hooks/use-thing-names.ts': 'export function useThingNames() {}\n',
    'features/things/lib/thing-label.ts': "export const label = () => 'thing';\n",
    'features/things/__tests__/thing-list.spec.tsx': "test('lists', () => {});\n",
    'features/things/__tests__/index.spec.ts': "test('names', () => {});\n",
    'features/things/dialogs/edit-thing.tsx': `export function EditThing() {
  return <Dialog open><DialogContent>thing</DialogContent></Dialog>;
}
`,
    // A confirm belongs to the section whose row asks for it.
    'features/things/sections/thing-list.tsx': `export function ThingList() {
  return <ConfirmDialog open title="Delete" />;
}
`,
    // A placeholder draws the real container of what it stands for.
    'features/things/components/thing-editor-skeleton.tsx': `export function ThingEditorSkeleton() {
  return <Dialog open><DialogContent>loading</DialogContent></Dialog>;
}
`,
    'features/things/components/thing-fields.tsx': `// Drawn inside \`<Dialog>\`, which \`dialogs/edit-thing.tsx\` opens.
export function ThingFields() {
  return <DialogBody>thing</DialogBody>;
}
`,
  });
  assert.equal(status, 0, report);
});

const THINGS_TABLE = {
  'src/things/tables/things-table/things-table.tsx': 'export function ThingsTable() {}\n',
  'src/things/tables/things-table/lib/things-search.ts': 'export const SEARCH = {};\n',
  'src/things/tables/list-page-foot.tsx': 'export function ListPageFoot() {}\n',
};

test('a module of units passes, named after one of the product or of the kernel', () => {
  const { status, report } = check({
    ...THINGS_TABLE,
    'units.cjs':
      "module.exports = { 'things/tables/things-table': { exposes: ['lib/things-search'] } };\n",
    'src/things/things-sidebar/things-sidebar.tsx': 'export function ThingsSidebar() {}\n',
    'src/things/screens/things.tsx': 'export function ThingsScreen() {}\n',
    'src/things/lib/time.ts': 'export const HOUR = 1;\n',
    'src/things/__tests__/fixtures/rows.ts': 'export const rows = [];\n',
    'src/users/screens/users.tsx': 'export function UsersScreen() {}\n',
  });
  assert.equal(status, 0, report);
});

// Which hooks read is asked in `reading-hooks.test.mjs`; which files are asked, here.
test('what is handed what it shows and reads through a hook is reported, in both apps, and no other file is', () => {
  const naming = (component, from) => `import { useThingNames } from '${from}';
export function ${component}() {
  return <b>{useThingNames()}</b>;
}
`;
  const hook = `import { useThings } from '@oppenheimer/frontend-consumer/react';
export type ThingNames = string[];
export const useThingNames = () => useThings();
`;
  const cell = `import {
  // Whoever draws the cell reads them, and hands them to it.
  type ThingNames,
} from '../hooks/use-thing-names';
export function ThingCell({ names }: { names: ThingNames }) {
  return <b>{names}</b>;
}
`;
  const { report } = check(
    {
      'src/things/hooks/use-thing-names.ts': hook,
      'src/things/components/thing-row.tsx': naming('ThingRow', '../hooks/use-thing-names'),
      'src/things/components/thing-cell.tsx': cell,
      'src/things/components/thing-pager.tsx': `import { usePage } from '@oppenheimer/frontend-web';
export function ThingPager() {
  return <b>{usePage()}</b>;
}
`,
      'src/things/forms/thing-form.tsx': naming('ThingForm', '@/things/hooks/use-thing-names'),
      'src/things/tables/thing-bar.tsx': naming('ThingBar', '../hooks/use-thing-names'),
      'src/things/tables/thing-list/thing-list.tsx': naming(
        'ThingList',
        '../../hooks/use-thing-names',
      ),
      'src/things/screens/things.tsx': naming('ThingsScreen', '../hooks/use-thing-names'),
    },
    {
      ...onThePhone({
        'features/things/hooks/use-thing-names.ts': hook,
        'features/things/components/thing-row.tsx': naming('ThingRow', '../hooks/use-thing-names'),
        'features/things/components/thing-cell.tsx': cell,
        'features/things/components/thing-row.spec-support.ts': 'export const rows = [];\n',
        'features/things/forms/thing-form.tsx': naming('ThingForm', '../hooks/use-thing-names'),
        'features/things/sections/thing-list.tsx': naming('ThingList', '../hooks/use-thing-names'),
      }),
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
    [...report.matchAll(/✖ (.*): calls ([a-z-]+), which reads/g)]
      .map(([, file, called]) => `${file} calls ${called}`)
      .sort(),
    [
      'apps/mobile/features/things/components/thing-row.tsx calls use-thing-names',
      'apps/mobile/features/things/forms/thing-form.tsx calls use-thing-names',
      'apps/web/src/things/components/thing-pager.tsx calls use-page',
      'apps/web/src/things/components/thing-row.tsx calls use-thing-names',
      'apps/web/src/things/forms/thing-form.tsx calls use-thing-names',
      'apps/web/src/things/tables/thing-bar.tsx calls use-thing-names',
    ],
    report,
  );
  assert.match(report, /: 6 problems/, report);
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

test('a module holds units and what they share, each folder with its entry', () => {
  const { report } = check({
    ...THINGS_TABLE,
    'src/things/loose.tsx': 'export function Loose() {}\n',
    'src/things/sections/thing-list.tsx': 'export function ThingList() {}\n',
    'src/things/tables/things-table/parts/cell.tsx': 'export function Cell() {}\n',
    'src/things/components/rows/row.tsx': 'export function Row() {}\n',
    'src/things/screens/index.ts': "export * from './things';\n",
    'src/settings/screens/settings.tsx': 'export function SettingsScreen() {}\n',
  });
  assert.match(report, /src\/things\/loose\.tsx: a module holds no loose file/);
  assert.match(report, /src\/things\/sections: no sections\.tsx/);
  assert.match(report, /src\/things\/tables\/things-table\/parts: no parts\.tsx/);
  assert.match(report, /src\/things\/components\/rows: components\/ holds files/);
  assert.match(report, /src\/things\/screens\/index\.ts: no barrels inside a module/);
  assert.match(report, /src\/settings: a directory of src\/ beside the app's own is a module/);
});

test('a hook is always in hooks/ and a plain helper in lib/, even a single one', () => {
  const right = check({
    ...THINGS_TABLE,
    'src/things/tables/things-table/hooks/use-filters.ts': 'export const useFilters = 1;\n',
    'src/things/hooks/use-actions.ts': 'export const useActions = 1;\n',
  });
  assert.equal(right.status, 0, right.report);

  const { report } = check({
    ...THINGS_TABLE,
    'src/things/tables/things-table/use-filters.ts': 'export const useFilters = 1;\n',
    'src/things/tables/things-table/period.ts': 'export const PERIOD = 1;\n',
    'src/things/tables/things-table/hooks/period.ts': 'export const PERIOD = 1;\n',
    'src/things/tables/things-table/lib/cell.tsx': 'export function Cell() {}\n',
    'src/things/tables/things-table/lib/deep/x.ts': 'export const X = 1;\n',
  });
  assert.match(report, /things-table\/use-filters\.ts: a use-\* file goes in the hooks\//);
  assert.match(report, /things-table\/period\.ts: a plain \.ts file goes in the lib\//);
  assert.match(report, /hooks\/period\.ts: hooks\/ holds use-\* files only/);
  assert.match(report, /lib\/cell\.tsx: lib\/ holds plain \.ts files/);
  assert.match(report, /things-table\/lib\/deep: lib\/ holds files, never a folder/);
});

test("a module's files are named in kebab-case, and its specs are in its __tests__/", () => {
  const { report } = check({
    ...THINGS_TABLE,
    'src/things/components/ThingRow.tsx': 'export function ThingRow() {}\n',
    'src/things/components/thing_row.tsx': 'export function ThingRow() {}\n',
    'src/things/__tests__/thingRow.spec.tsx': "test('draws', () => {});\n",
    'src/things/__tests__/things-table.spec.tsx': "test('lists', () => {});\n",
    'src/things/components/thing-row.spec.tsx': "test('draws', () => {});\n",
    'src/things/tables/things-table/lib/things-search.test.ts': "test('searches', () => {});\n",
  });
  const refused = [...report.matchAll(/✖ apps\/web\/src\/things\/(\S+): ([^(]+) \(/g)];
  assert.deepEqual(refused.map(([, file, words]) => `${file}: ${words}`).sort(), [
    '__tests__/thingRow.spec.tsx: a file name is kebab-case',
    'components/ThingRow.tsx: a file name is kebab-case',
    "components/thing-row.spec.tsx: a module's specs are in its __tests__/",
    'components/thing_row.tsx: a file name is kebab-case',
    "tables/things-table/lib/things-search.test.ts: a module's specs are in its __tests__/",
  ]);
  assert.match(report, /: 5 problems/, report);
});

test('units.cjs may name only a unit and files that are there', () => {
  const { report } = check({
    ...THINGS_TABLE,
    'units.cjs': `module.exports = {
  'things/tables/things-table': { exposes: ['lib/things-search', 'gone'], reads: ['moved'] },
  'things/tables/old-table': {},
};
`,
  });
  assert.match(report, /'things\/tables\/things-table' declares gone, which it does not hold/);
  assert.match(report, /'things\/tables\/things-table' declares moved/);
  assert.match(report, /'things\/tables\/old-table' is not a folder unit/);
  assert.doesNotMatch(report, /declares lib\/things-search/);
});

test('in a module, a query handed to one unit that may read is reported; to what only takes props, it passes', () => {
  const handing = (from) => `import { useThings } from '@oppenheimer/frontend-consumer/react';
import { ThingList } from '${from}';
export function Things() {
  const things = useThings();
  return <ThingList rows={things.data} />;
}
`;
  const { report } = check({
    'units.cjs': "module.exports = { 'things/tables/declared': { reads: ['thing-list'] } };\n",
    'src/things/screens/to-unit.tsx': handing('../tables/thing-list/thing-list'),
    'src/things/screens/to-form.tsx': handing('../forms/thing-list'),
    'src/things/screens/to-component.tsx': handing('@/things/components/thing-list'),
    'src/things/screens/to-table-part.tsx': handing('../tables/thing-list'),
    'src/things/tables/private/private.tsx': handing('./thing-list'),
    'src/things/tables/declared/declared.tsx': handing('./thing-list'),
    'src/things/tables/declared/thing-list.tsx': LIST_SECTION,
  });
  const reported = [
    ...report.matchAll(/✖ apps\/web\/src\/things\/(\S+): subscribes to `things` .*?\((\S+)\)/g),
  ];
  assert.deepEqual(reported.map(([, file, to]) => `${file} hands it to ${to}`).sort(), [
    'screens/to-unit.tsx hands it to things/tables/thing-list/thing-list',
    'tables/declared/declared.tsx hands it to things/tables/declared/thing-list',
  ]);
  assert.match(report, /: 2 problems/, report);
});

test('a query that only seeds an editor through an initial… prop passes; one it also follows does not', () => {
  const editor = (props) => `import { useThing } from '@oppenheimer/frontend-consumer/react';
import { ThingEditor } from '../dialogs/thing-editor';
export function EditThing() {
  const thing = useThing();
  if (thing.isPending) return null;
  return <ThingEditor ${props} />;
}
`;
  const inModule = (body) => check({ 'src/things/screens/edit-thing.tsx': body });
  const inFeature = (body) => checkPhone({ 'features/things/screens/edit-thing.tsx': body });
  for (const run of [inModule, inFeature]) {
    assert.match(run(editor('initialDraft={toDraft({ ...thing.data })}')).report, /conform/);
    assert.match(
      run(editor('initialDraft={toDraft({ ...thing.data })} stale={thing.isError}')).report,
      /edit-thing\.tsx: subscribes to `thing`/,
    );
  }
});

test('in a module, a query one unit draws and another is seeded from has two consumers', () => {
  const { report } = check({
    'src/things/screens/things.tsx': `import { useThings } from '@oppenheimer/frontend-consumer/react';
import { ThingEditor } from '../dialogs/thing-editor';
import { ThingList } from '../tables/thing-list/thing-list';
export function Things() {
  const things = useThings();
  return <Page><ThingEditor initialDraft={things.data} /><ThingList rows={things.data} /></Page>;
}
`,
    'src/things/tables/thing-list/thing-list.tsx': LIST_SECTION,
  });
  assert.match(report, /conform/);
});

test('a query taken apart where it is called is one query: it passes when the parent uses any name of it, or shares one', () => {
  // What the page says of `rows` by itself is not the value: a comment, two longer words, two texts, an attribute, a key and a field.
  const screen = (parts, body) => `import { useThings } from '@oppenheimer/frontend-consumer/react';
import { ThingCount } from '../components/thing-count';
import { usePicked } from '../hooks/use-picked';
import { ThingList } from '../tables/thing-list/thing-list';
export function Things({ page }) {
  // The rows of a page.
  const { picked } = usePicked();
  const {
    ${parts},
  } = useThings();
  return (
    <Page arrows rowsPerPage={9} id="rows" title={t('rows.title')} rows={9} look={{ rows: page.rows }}>
      ${body}
    </Page>
  );
}
`;
  const all = 'data: rows = [], isPending, error';
  const screens = {
    'hands-all': ['data: rows = [], isPending', '<ThingList rows={rows} isPending={isPending} />'],
    'hands-one': ['data: rows', '<ThingList rows={rows ?? []} picked={picked} />'],
    'hands-in-object': ['data: rows', '<ThingList page={{ rows, size: 9 }} />'],
    'in-an-element': [all, '<ThingList rows={rows} title={<b>{rows.length}</b>} />'],
    'in-a-prop': [all, '<ThingList rows={rows} title={<ThingCount rows={rows} />} />'],
    skeleton: [all, '{isPending ? <Skeleton /> : <ThingList rows={rows} />}'],
    failure: [all, '<ErrorAlert error={error} /><ThingList rows={rows} />'],
    spread: [all, '<ThingCount count={[...rows].length} /><ThingList rows={rows} />'],
    'two-children': [all, '<ThingCount rows={rows} /><ThingList rows={rows} />'],
    'may-not-read': [all, '<ThingCount rows={rows} />'],
    callback: [all, '<ThingList onPick={(id) => open(rows.find((row) => row.id === id))} />'],
    'hands-and-reads': [all, '<ThingList rows={rows} onPick={(id) => open(rows.indexOf(id))} />'],
    'starts-over': [all, '<ThingList key={rows.length} rows={rows} />'],
    seeds: [all, '<ThingList initialRows={rows} />'],
    calls: [
      'mutate, isPending',
      '<ThingList isPending={isPending} onSave={(row) => mutate(row)} />',
    ],
    'calls-too': [
      'mutate, isPending',
      '<Button onClick={() => mutate(null)} /><ThingList isPending={isPending} onSave={(row) => mutate(row)} />',
    ],
  };
  const { report } = check(
    Object.fromEntries(
      Object.entries(screens).map(([name, [parts, body]]) => [
        `src/things/screens/${name}.tsx`,
        screen(parts, body),
      ]),
    ),
  );
  assert.deepEqual(
    [...report.matchAll(/screens\/(\S+)\.tsx: subscribes to `(.*?)` only to hand it to <(\w+)/g)]
      .map(([, file, names, child]) => `${file}: ${names} to ${child}`)
      .sort(),
    [
      'calls: mutate, isPending to ThingList',
      'hands-all: rows, isPending to ThingList',
      'hands-in-object: rows to ThingList',
      'hands-one: rows to ThingList',
    ],
  );
  assert.match(report, /: 4 problems/, report);
});

test('a query a control of the parent waits on, or whose value it reads, passes; one the parent only draws the failure of does not', () => {
  const run = (body, hook = 'useThing') =>
    check({
      'src/things/screens/thing.tsx': `import { ${hook} } from '@oppenheimer/frontend-consumer/react';
import { DeleteThing } from '../dialogs/delete-thing';
export function Thing() {
  const thing = ${hook}();
  return ${body};
}
`,
    }).report;
  const reported = /thing\.tsx: subscribes to `thing`/;
  const child = '<DeleteThing thing={thing.data} />';
  assert.match(run(`<Page><Button disabled={!thing.data}>x</Button>${child}</Page>`), /conform/);
  assert.match(run(`<Page title={thing.data?.errorCount}>${child}</Page>`), /conform/);
  assert.match(run(`<Page title={t('thing.title')}>${child}</Page>`), reported);
  assert.match(run(`<Page><Button>x</Button>${child}</Page>`), reported);
  assert.match(run(`<Page><ErrorAlert error={thing.error} />${child}</Page>`), reported);
  assert.match(run(`<Page>{thing.isSuccess && ${child}}</Page>`), reported);
  assert.match(
    run(
      `<QueryState query={thing}><QueryState.Error onRetry={() => thing.refetch()} /><QueryState.Data>${child}</QueryState.Data></QueryState>`,
    ),
    reported,
  );
});

test('a value read out of a query passes when the parent uses it too, under a name of its own or as `read.data`', () => {
  const inModule = (body) => check({ 'src/things/screens/thing.tsx': body });
  const inFeature = (body) => checkPhone({ 'features/things/screens/thing.tsx': body });
  for (const [thing, declared] of [
    ['thing', 'const thing = read.data ?? null;'],
    ['thing', 'const thing = named(read.data);'],
    ['read.data', ''],
  ]) {
    const screen = (
      guard,
      props,
    ) => `import { useThing } from '@oppenheimer/frontend-consumer/react';
import { EditThing } from '../dialogs/edit-thing';
export function Thing({ thingId }) {
  const read = useThing(thingId);
  ${declared}
  ${guard}
  return <Page><EditThing thing={${thing}} isPending={read.isPending} ${props} /></Page>;
}
`;
    for (const run of [inModule, inFeature]) {
      for (const [guard, props] of [
        [`if (!${thing}) return <NotFound />;`, ''],
        ['', `key={${thing}?.id}`],
        ['', `onDone={() => leave(${thing})}`],
        [`const onDone = () => leave(${thing});`, 'onDone={onDone}'],
      ]) {
        assert.match(run(screen(guard, props)).report, /conform/, `${guard}${props}`);
      }
      assert.match(
        run(screen('if (!thingId) return <NotFound />;', 'isOpen')).report,
        /thing\.tsx: subscribes to `(thing|read)` only to hand it to <EditThing/,
      );
    }
  }
});

test('what a screen makes of the value first goes with it, in as many steps as it takes', () => {
  const screen = (
    made,
    props,
    page,
  ) => `import { useThings } from '@oppenheimer/frontend-consumer/react';
import { ThingList } from '../tables/thing-list/thing-list';
export function Things() {
  const read = useThings();
  ${made}
  return <Page ${page}><ThingList ${props} isPending={read.isPending} /></Page>;
}
`;
  const makes = {
    'a-call': 'const shown = byName(read.data);',
    'a-second-const': 'const rows = read.data ?? []; const shown = byName(rows);',
    'a-third-const': 'const rows = read.data; const mine = own(rows); const shown = byName(mine);',
    'a-variable': 'let shown = byName(read.data);',
    'a-type': 'const shown: Thing[] = read.data ?? [];',
    'a-generic': 'const shown = toOptions<Thing>(read.data);',
    'an-option': 'const shown = toOptions(read.data, { offline: true });',
    'an-object': 'const shown = { rows: read.data, size: 9 };',
    'a-field': 'const { items: shown = [], total } = read.data ?? {};',
    'the-first': 'const [shown, ...others] = read.data ?? [];',
    'a-callback-after-it': 'const shown = byName(read.data).map((thing) => ({ id: thing.id }));',
    'a-name-again': 'const rows = read.data; const shown = byName(rows); { const rows = shown; }',
  };
  const eachWith = (props, page) =>
    check(
      Object.fromEntries(
        Object.entries(makes).map(([name, made]) => [
          `src/things/screens/${name}.tsx`,
          screen(made, props, page),
        ]),
      ),
    ).report;
  const handedOn = eachWith('rows={shown}', '');
  for (const name of Object.keys(makes)) {
    assert.match(handedOn, new RegExp(`screens/${name}\\.tsx: subscribes to .*<ThingList />`));
  }
  assert.match(eachWith('rows={shown}', 'count={shown.length}'), /conform/);
  const usedBeside = {
    'another-field': [makes['a-field'], 'rows={shown}', 'count={total}'],
    'a-callback': [
      'const pick = (id) => open(read.data.indexOf(id));',
      'rows={read.data} onPick={pick}',
      '',
    ],
    'an-element': [
      'const title = <b>{read.data?.length}</b>;',
      'rows={read.data} title={title}',
      '',
    ],
    'a-fragment': ['const title = <>{read.data?.length}</>;', 'rows={read.data} title={title}', ''],
  };
  for (const [name, parts] of Object.entries(usedBeside)) {
    const { report } = check({ 'src/things/screens/things.tsx': screen(...parts) });
    assert.match(report, /conform/, name);
  }
});

test('a mutation the parent calls too passes; one only its dialog calls does not', () => {
  const run = (button) =>
    check({
      'src/things/screens/thing.tsx': `import { useSaveThing } from '@oppenheimer/frontend-consumer/react';
import { EditThing } from '../dialogs/edit-thing';
export function Thing() {
  const save = useSaveThing();
  return <Page>${button}<EditThing onSave={(name) => { if (!name) { return; } save.mutate(name); }} isPending={save.isPending} /></Page>;
}
`,
    }).report;
  assert.match(run('<Button onClick={() => save.mutate(null)}>x</Button>'), /conform/);
  assert.match(run('<Button disabled={save.isPending}>x</Button>'), /conform/);
  assert.match(run('<Button>x</Button>'), /thing\.tsx: subscribes to `save`/);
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

test("an app's lib/ holds that app's configuration only", () => {
  const files = ['auth-client', 'console', 'format-age', 'nav', 'oppenheimer', 'query'];
  const under = (lib) =>
    Object.fromEntries(files.map((name) => [`${lib}/${name}.ts`, 'export const app = {};\n']));
  const { report } = check(under('src/lib'), onThePhone(under('lib')));
  const refused = [...report.matchAll(/✖ (\S+): this app's lib\/ holds only/g)];
  assert.deepEqual(refused.map(([, file]) => file).sort(), [
    'apps/mobile/lib/console.ts',
    'apps/mobile/lib/format-age.ts',
    'apps/mobile/lib/nav.ts',
    'apps/web/src/lib/format-age.ts',
    'apps/web/src/lib/query.ts',
  ]);
  assert.match(report, /: 5 problems/, report);
});

test('an app file the kit already ships is reported, in both apps', () => {
  const { report } = check(
    { 'src/things/components/page-head.tsx': 'export function PageHead() {}\n' },
    {
      ...onThePhone({
        'features/things/components/tab-screen.tsx': 'export function TabScreen() {}\n',
      }),
      'packages/frontend/web/src/layout/components/page-head.tsx':
        'export function PageHead() {}\n',
      'packages/frontend/mobile/src/layout/components/tab-screen.tsx':
        'export function TabScreen() {}\n',
    },
  );
  assert.match(
    report,
    /src\/things\/components\/page-head\.tsx: @oppenheimer\/frontend-web already ships page-head\.tsx/,
  );
  assert.match(
    report,
    /features\/things\/components\/tab-screen\.tsx: @oppenheimer\/frontend-mobile already ships tab-screen\.tsx/,
  );
});

test('an app has its code in its routes, its modules and what starts them', () => {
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
  const kept = ['lib/oppenheimer.ts', '__tests__/fakes.ts'];
  // No code of ours: declarations and styles, and in an app's root pictures and what a tool left there.
  const noCode = ['types/env.d.ts', 'native-sources.d.ts', 'styles/globals.css'];
  const inRoot = [
    'assets/logo.svg',
    ...['.expo', 'node_modules', 'android', 'ios', 'dist', 'coverage'].map(
      (dir) => `${dir}/made.ts`,
    ),
    ...['vitest.config.ts', 'vitest.setup.ts'],
  ];
  const inSrc = [
    ...[...elsewhere, ...kept, ...noCode],
    // The console has no features: its modules are directly under src/.
    'features/things/screens/things.tsx',
    ...['app.tsx', 'main.tsx', 'providers/query.tsx', 'routeTree.gen.ts', 'routes/things.tsx'],
  ];
  const inWeb = [
    ...inSrc.map((path) => `src/${path}`),
    ...['components/thing.tsx', 'utils.ts', 'vite.config.ts', ...inRoot],
  ];
  const inMobile = [
    ...[...elsewhere, ...kept, ...noCode, ...inRoot],
    ...['index.ts', 'app/index.tsx', 'app.config.ts'],
  ];
  const { report } = check(
    Object.fromEntries(inWeb.map((path) => [path, code])),
    onThePhone(Object.fromEntries(inMobile.map((path) => [path, code]))),
  );
  const refused = [...report.matchAll(/✖ (\S+): (?:the code of|a directory of src\/ beside)/g)];
  const expected = [
    'apps/mobile/components',
    'apps/mobile/config',
    'apps/mobile/generated',
    'apps/mobile/hooks',
    'apps/mobile/utils',
    'apps/mobile/utils.ts',
    'apps/web/components',
    'apps/web/src/components',
    'apps/web/src/config',
    'apps/web/src/features',
    'apps/web/src/generated',
    'apps/web/src/hooks',
    'apps/web/src/utils',
    'apps/web/src/utils.ts',
    'apps/web/utils.ts',
  ];
  assert.deepEqual(refused.map(([, path]) => path).sort(), expected);
  assert.match(report, new RegExp(`: ${expected.length} problems`), 'each of them once');
  assert.match(
    report,
    /the code of apps\/web\/src is in src\/<module>\/ and in __tests__, app\.tsx/,
  );
  assert.match(
    report,
    /the code of apps\/mobile is in features\/<module>\/ and in __tests__, app,/,
  );
  assert.match(report, /For the settings of a new tool, add the name of their file to `keeps`/);
});

test("a component in an app's types/ is no declaration and is reported", () => {
  const { report } = check({ 'src/types/row.tsx': 'export const Row = () => null;\n' });
  assert.match(report, /apps\/web\/src\/types: the code of apps\/web\/src is in/);
});

const FENCED = ['useQuery', 'useQueries', 'useSuspenseQuery', 'useSuspenseQueries'];
test("a product query hook on TanStack's own useQuery is reported; the core's passes", () => {
  const { report } = check(
    {},
    {
      'packages/frontend/consumer/src/react/things.queries.ts': `import { useMutation, ${FENCED.join(', ')} } from '@tanstack/react-query';
export const useThings = () => useQuery({ queryKey: ['things'], queryFn: () => [] });
`,
      'packages/frontend/consumer/src/react/other.queries.ts': `import { useQuery } from '@oppenheimer/frontend-core/react';
import { useMutation } from '@tanstack/react-query';
export const useOther = () => useQuery({ queryKey: ['other'], queryFn: () => [] });
`,
    },
  );
  for (const hook of FENCED) assert.ok(report.includes(`things.queries.ts: imports ${hook} from`));
  assert.doesNotMatch(report, /other\.queries\.ts/);
});
test('a poll is LIVE_POLL: a raw refetchInterval fails, a hook that spreads pollWhile passes', () => {
  const { report } = check(
    {
      'src/things/thing-list/thing-list.tsx': `import { useThings } from '@oppenheimer/frontend-consumer/react';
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
  assert.match(report, /src\/things\/thing-list\/thing-list\.tsx: sets refetchInterval/);
  assert.match(report, /raw\.queries\.ts: sets refetchInterval/);
  assert.doesNotMatch(report, /things\.queries\.ts: sets refetchInterval/);
  assert.doesNotMatch(report, /live-poll\.ts: sets/);
});

test('a screen that paints the ground or draws the page frame is reported; public pages pass', () => {
  const painted = check({
    'src/things/screens/things.tsx': `export function ThingsScreen() {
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
    'src/things/screens/thing.tsx': `import { EditorPageBack } from '@oppenheimer/design-system-web';
export function ThingScreen() {
  return <EditorPageBack href="/things">Back</EditorPageBack>;
}
`,
    'src/public/public-layout/public-layout.tsx': `export function PublicLayout() {
  return <div className="min-h-svh bg-canvas">page</div>;
}
`,
  });
  assert.equal(content.status, 0, content.report);
});

test('a scroller around a centred column is reported, through cn() too; a scroller beside one, a comment and PageFrame pass', () => {
  const rebuilt = check({
    'src/things/screens/thing.tsx': `export function ThingScreen() {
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

  const underAHeader = check({
    'src/things/screens/thing.tsx': `export function ThingScreen() {
  return (
    <div className="overflow-y-auto">
      <div>things</div>
      <div className="mx-auto max-w-180">thing</div>
    </div>
  );
}
`,
  });
  assert.match(underAHeader.report, /an element that scrolls around a centred/);

  const throughCn = check({
    'src/things/screens/thing.tsx': `import { cn } from '@/lib/cn';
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
    'src/things/thing-sidebar/thing-sidebar.tsx': `export function ThingSidebar() {
  return (
    <div>
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-5">rows</div>
      <p className="mx-auto max-w-60 truncate">beside the list, not inside it</p>
    </div>
  );
}
`,
    'src/things/thing-status/thing-status.tsx': `import { PageFrame } from '@oppenheimer/frontend-web';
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
    'src/things/two/two.tsx': `export function ThingList() {
  return null;
}

function ThingRow() {
  return null;
}
`,
    'src/things/typed/typed.tsx': `export const ThingList: FC = () => null;
const ThingRow = memo(function Row() {
  return null;
});
`,
    'src/things/generic/generic.tsx': `export const ThingList = <T,>({ rows }: { rows: T[] }) => null;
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
    'src/things/called/called.tsx': `export const ThingList: FC<{ onOpen: () => void }> = ({ onOpen }) => null;
const ThingRow = ({ name, at = new Date() }: { name: string; at?: Date }) => null;
const COMPARE: (a: string, b: string) => number = COLLATOR.compare;
`,
    'src/routes/things.tsx': `const ThingCount = () => null;

export default function () {
  return <ThingCount />;
}
`,
    'src/things/one/one.tsx': `const LIMIT = 3;
const LABELS = new Map<string, string>([['thing', label(function () {})]]);
export function ThingCount() {
  return LIMIT;
}
`,
  });
  assert.match(report, /things\/two\/two\.tsx: 2 components \(ThingList, ThingRow\)/);
  assert.match(report, /things\/typed\/typed\.tsx: 2 components \(ThingList, ThingRow\)/);
  assert.match(
    report,
    /things\/generic\/generic\.tsx: 5 components \(ThingList, ThingRow, ThingCell, ThingFoot, ThingBoundary\)/,
  );
  assert.match(report, /things\/called\/called\.tsx: 2 components \(ThingList, ThingRow\)/);
  assert.match(report, /routes\/things\.tsx: 2 components \(ThingCount, function\)/);
  assert.doesNotMatch(report, /things\/one\/one\.tsx/);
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
    'src/things/no-error/no-error.tsx': `export function ThingList({ things }: { things: Source }) {
  return (
    <QueryState>
      <QueryState.Pending>loading</QueryState.Pending>
      <QueryState.Data><ThingRows /></QueryState.Data>
    </QueryState>
  );
}
`,
  });
  assert.match(
    report,
    /things\/no-error\/no-error\.tsx:3: <QueryState> without QueryState\.Error —/,
  );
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
const DEBTOR = 'src/things/old-list/old-list.tsx';
const DEBT = { slabDebt: new Map([[`apps/web/${DEBTOR}`, 1]]) };

test('a slab placeholder is reported with its file and line, in the design system too', () => {
  const { report } = check(
    { 'src/things/thing-list/thing-list.tsx': slabbed(SLAB) },
    {
      'packages/frontend/design-system/web/src/components/thing.tsx': `export const x = ${SLAB};\n`,
    },
  );
  assert.match(report, /things\/thing-list\/thing-list\.tsx:5: Skeleton is a slab \(h-60 w-full\)/);
  assert.match(report, /design-system\/web\/src\/components\/thing\.tsx:1: Skeleton is a slab/);
});

test('a debt-listed file is held to its count: one more slab is reported, as many pass', () => {
  assert.doesNotMatch(check({ [DEBTOR]: slabbed(SLAB) }, {}, DEBT).report, /old-list\.tsx.*slab/);
  assert.match(
    check({ [DEBTOR]: slabbed(SLAB, SLAB) }, {}, DEBT).report,
    /old-list\.tsx:\d+: Skeleton is a slab/,
  );
});

test('a debt-listed file with fewer slabs than its count asks for the count to come down', () => {
  assert.match(
    check({ [DEBTOR]: slabbed('<ThingListSkeleton />') }, {}, DEBT).report,
    /old-list\.tsx: holds 0 slabs, SLAB_DEBT says 1 — lower its count/,
  );
});

test('a dialog drawn outside dialogs/ is reported; one opened by name from there passes', () => {
  const dialog = `import { ConfirmDialog, ErrorAlert } from '@oppenheimer/frontend-web';
export function DeleteThingDialog() {
  return <ConfirmDialog title="Delete" />;
}
`;
  const opener = `import { DeleteThingDialog } from '../dialogs/delete-thing';
export function ThingRow() {
  return <DeleteThingDialog />;
}
`;
  const kept = check({
    'src/things/dialogs/delete-thing.tsx': dialog,
    'src/things/thing-row/thing-row.tsx': opener,
  });
  assert.doesNotMatch(kept.report, /dialog/i);
  const { report } = check({ 'src/things/thing-row/thing-row.tsx': dialog });
  assert.match(
    report,
    /things\/thing-row\/thing-row\.tsx: draws a ConfirmDialog — a dialog is a unit/,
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
    'src/things/silent-rows/silent-rows.tsx': rows(false),
    'src/things/thing-rows/thing-rows.tsx': rows(true),
    'src/things/snapshot-rows/snapshot-rows.tsx': reasoned,
  });
  assert.match(
    report,
    /things\/silent-rows\/silent-rows\.tsx: reads through useSuspenseThings and draws no ErrorAlert/,
  );
  assert.doesNotMatch(report, /things\/thing-rows\/thing-rows\.tsx/);
  assert.doesNotMatch(report, /things\/snapshot-rows\/snapshot-rows\.tsx/);
});

const LISTENS = `import { useEffect } from 'react';
export function useThing() {
  useEffect(() => {}, []);
}
`;

test("one of React's effects is refused in a hook of the console, a kit's and the product's, however it is imported", () => {
  const { report } = check(
    { 'src/things/hooks/use-thing.ts': LISTENS },
    {
      'packages/frontend/web/src/shell/hooks/use-shell.ts': `import * as React from 'react';
export const useShell = () => React.useLayoutEffect(() => {});
`,
      'packages/frontend/consumer/src/react/things.queries.ts': `import { useEffect as later } from 'react';
export const useThings = () => later(() => {});
`,
    },
  );
  assert.match(report, /use-thing\.ts: a call to one of React's effects \(line 3\)/);
  assert.match(report, /use-shell\.ts: a call to one of React's effects \(line 2\)/);
  assert.match(report, /things\.queries\.ts: a call to one of React's effects \(line 2\)/);
});

test('the shared hooks, the design system, the phone app and a spec may call one', () => {
  const { report } = check(
    { 'src/things/__tests__/thing.spec.tsx': LISTENS },
    {
      ...onThePhone({ 'features/things/hooks/use-thing.ts': LISTENS }),
      'packages/frontend/core/src/react/effects.ts': LISTENS,
      'packages/frontend/design-system/web/src/hooks/use-thing.ts': LISTENS,
    },
  );
  assert.doesNotMatch(report, /React's effects/);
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
  const things = (body, kinds) =>
    check({}, onThePhone({ 'features/things/components/thing.tsx': body }), {
      debt: kinds.map((kind) => ({
        path: 'apps/mobile/features/things/components/thing.tsx',
        kind,
      })),
    });

  const owed = things(TWO, ['one-component-per-file']);
  assert.equal(owed.status, 0, owed.report);

  const another = things(`${TWO}export const open = <Dialog open />;\n`, [
    'one-component-per-file',
  ]);
  assert.match(another.report, /thing\.tsx: a dialog is a file of dialogs\//);

  const paid = things('export function ThingList() {}\n', ['one-component-per-file']);
  assert.equal(paid.status, 1);
  assert.match(paid.report, /thing\.tsx: no longer breaks `one-component-per-file`; take it out/);
});
