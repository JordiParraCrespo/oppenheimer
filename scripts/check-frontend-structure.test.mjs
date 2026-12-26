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
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/**
 * A scratch repo holding `files` (paths under `apps/web`, and under
 * `apps/mobile`, which keeps kind directories, for those in `features/`), the
 * kernel module `users` and the product module `things`, and the checker's
 * report on it. `extra` holds files at other paths of the repo.
 */
function check(files, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'oppenheimer-structure-'));
  roots.push(root);
  mkdirSync(join(root, 'scripts'));
  for (const script of [
    'check-frontend-structure.mjs',
    'list-reads.mjs',
    'module-layout.mjs',
    'nested-ternaries.mjs',
    'query-state-slots.mjs',
    'react-effects.mjs',
    'skeleton-shape.mjs',
    'skeleton-slab-debt.mjs',
  ]) {
    copyFileSync(new URL(`./${script}`, import.meta.url), join(root, 'scripts', script));
  }
  // The nested-ternary count reads the source with TypeScript.
  mkdirSync(join(root, 'node_modules'));
  symlinkSync(
    fileURLToPath(new URL('../node_modules/typescript', import.meta.url)),
    join(root, 'node_modules/typescript'),
  );
  const depcruise = 'packages/tsconfig/depcruise';
  mkdirSync(join(root, depcruise), { recursive: true });
  copyFileSync(
    new URL(`../${depcruise}/frontend-modules.cjs`, import.meta.url),
    join(root, depcruise, 'frontend-modules.cjs'),
  );
  // A feature is named after a module of the kernel or of the product package.
  mkdirSync(join(root, 'packages/frontend/core/src/modules/users'), { recursive: true });
  mkdirSync(join(root, 'packages/frontend/consumer/src/modules/things'), { recursive: true });
  // Every frontend surface carries an ARCHITECTURE.md; give the fixture its own.
  const docs = {
    'apps/web/ARCHITECTURE.md': '# web\n',
    'apps/mobile/ARCHITECTURE.md': '# mobile\n',
    'packages/frontend/ARCHITECTURE.md': '# frontend\n',
    'scripts/nested-ternary-debt.json': '{}\n',
    'scripts/react-effect-debt.json': '{}\n',
  };
  const all = {
    ...docs,
    ...Object.fromEntries(
      Object.entries(files).map(([path, body]) => [
        `apps/${path.startsWith('features/') ? 'mobile' : 'web'}/${path}`,
        body,
      ]),
    ),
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

const LIST_SECTION = `export function ThingList({ rows }: { rows: string[] }) {
  return <ul>{rows.map((row) => <li key={row}>{row}</li>)}</ul>;
}
`;

test('a conforming feature passes', () => {
  const { status, report } = check({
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
    'src/routes/things.tsx': "export const Route = 'things';\n",
    'src/lib/nav.ts': 'export const NAV = [];\n',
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

test('a screen that subscribes only to feed one section is reported', () => {
  const { status, report } = check({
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
  const { report } = check({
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
  const { report } = check({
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
  const { report } = check({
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

test('a feature named after a page is reported; a module passes', () => {
  const { report } = check({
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
  const { report } = check({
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

const THINGS_TABLE = {
  'src/things/tables/things-table/things-table.tsx': 'export function ThingsTable() {}\n',
  'src/things/tables/things-table/lib/things-search.ts': 'export const SEARCH = {};\n',
  'src/things/tables/list-page-foot.tsx': 'export function ListPageFoot() {}\n',
};

test('a module in the unit layout passes, beside a feature in the old one', () => {
  const { status, report } = check({
    ...THINGS_TABLE,
    'units.cjs':
      "module.exports = { 'things/tables/things-table': { exposes: ['lib/things-search'] } };\n",
    'src/things/things-sidebar/things-sidebar.tsx': 'export function ThingsSidebar() {}\n',
    'src/things/screens/things.tsx': 'export function ThingsScreen() {}\n',
    'src/things/lib/time.ts': 'export const HOUR = 1;\n',
    'src/things/__tests__/fixtures/rows.ts': 'export const rows = [];\n',
    'features/users/screens/users.tsx': 'export function UsersScreen() {}\n',
  });
  assert.equal(status, 0, report);
});

test('a module holds units and what they share, each folder with its entry', () => {
  const { report } = check({
    ...THINGS_TABLE,
    'src/things/loose.tsx': 'export function Loose() {}\n',
    'src/things/sections/thing-list.tsx': 'export function ThingList() {}\n',
    'src/things/tables/things-table/parts/cell.tsx': 'export function Cell() {}\n',
    'src/things/components/rows/row.tsx': 'export function Row() {}\n',
    'src/things/screens/index.ts': "export * from './things';\n",
    'src/features/things/screens/things.tsx': 'export function ThingsScreen() {}\n',
    'src/settings/screens/settings.tsx': 'export function SettingsScreen() {}\n',
  });
  assert.match(report, /src\/things\/loose\.tsx: a module holds no loose file/);
  assert.match(report, /src\/things\/sections: no sections\.tsx/);
  assert.match(report, /src\/things\/tables\/things-table\/parts: no parts\.tsx/);
  assert.match(report, /src\/things\/components\/rows: components\/ holds files/);
  assert.match(report, /src\/things\/screens\/index\.ts: no barrels inside a module/);
  assert.match(report, /apps\/web\/src\/features: a module lives directly under src/);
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

test('in a module, a query handed to one unit that may read is reported; to a private row, it passes', () => {
  const screen = (from) => `import { useThings } from '@oppenheimer/frontend-consumer/react';
import { ThingList } from '${from}';
export function Things() {
  const things = useThings();
  return <ThingList rows={things.data} />;
}
`;
  const { report } = check({
    'src/things/screens/things.tsx': screen('../tables/thing-list/thing-list'),
    'src/things/tables/thing-list/thing-list.tsx': LIST_SECTION,
    'src/things/tables/other/other.tsx': screen('./thing-list'),
    'src/things/tables/other/thing-list.tsx': LIST_SECTION,
  });
  assert.match(
    report,
    /screens\/things\.tsx: subscribes to `things` only to hand it to <ThingList \/> \(things\/tables\/thing-list\/thing-list\)/,
  );
  assert.doesNotMatch(report, /other\.tsx: subscribes/);
});

test('in a module, a query that only seeds an editor through an initial… prop passes; one it also follows does not', () => {
  const editor = (props) => `import { useThing } from '@oppenheimer/frontend-consumer/react';
import { ThingEditor } from '../dialogs/thing-editor';
export function EditThing() {
  const thing = useThing();
  if (!thing.data) return null;
  return <ThingEditor ${props} />;
}
`;
  const run = (props) => check({ 'src/things/screens/edit-thing.tsx': editor(props) }).report;
  assert.match(run('initialDraft={toDraft({ ...thing.data })}'), /conform/);
  assert.match(
    run('initialDraft={toDraft({ ...thing.data })} stale={thing.isError}'),
    /edit-thing\.tsx: subscribes to `thing`/,
  );

  const feature = check({
    'features/things/screens/edit-thing.tsx': editor(
      'initialDraft={toDraft({ ...thing.data })}',
    ).replace('../dialogs', '@/features/things/dialogs'),
  });
  assert.match(feature.report, /edit-thing\.tsx: subscribes to `thing`/);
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

test('a query a control of the parent waits on passes; one the parent only draws the failure of does not', () => {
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
  assert.match(run(`<Page><Button>x</Button>${child}</Page>`), reported);
  assert.match(run(`<Page><ErrorAlert error={thing.error} />${child}</Page>`), reported);
  assert.match(
    run(
      `<QueryState query={thing}><QueryState.Error onRetry={() => thing.refetch()} /><QueryState.Data>${child}</QueryState.Data></QueryState>`,
    ),
    reported,
  );
});

test('a mutation the parent calls too passes; one only its dialog calls does not', () => {
  const run = (button) =>
    check({
      'src/things/screens/thing.tsx': `import { useSaveThing } from '@oppenheimer/frontend-consumer/react';
import { EditThing } from '../dialogs/edit-thing';
export function Thing() {
  const save = useSaveThing();
  return <Page>${button}<EditThing onSave={(name) => save.mutate(name)} isPending={save.isPending} /></Page>;
}
`,
    }).report;
  assert.match(run('<Button onClick={() => save.mutate(null)}>x</Button>'), /conform/);
  assert.match(run('<Button>x</Button>'), /thing\.tsx: subscribes to `save`/);
});

test('a module file the kit already ships is reported', () => {
  const { report } = check(
    { 'src/things/components/empty.tsx': 'export function Empty() {}\n' },
    { 'packages/frontend/web/src/layout/components/empty.tsx': 'export function Empty() {}\n' },
  );
  assert.match(report, /things\/components\/empty\.tsx: @oppenheimer\/frontend-web already ships/);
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
    { 'src/things/components/page-head.tsx': 'export function PageHead() {}\n' },
    {
      'packages/frontend/web/src/layout/components/page-head.tsx':
        'export function PageHead() {}\n',
    },
  );
  assert.match(
    report,
    /src\/things\/components\/page-head\.tsx: @oppenheimer\/frontend-web already ships page-head\.tsx/,
  );
});

test('components/ at the app root belongs to no module', () => {
  const { report } = check({ 'src/components/thing.tsx': 'export function Thing() {}\n' });
  assert.match(report, /apps\/web\/src\/components: components live in src\/<module>\/ or/);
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
    'src/things/one/one.tsx': `const LIMIT = 3;
export function ThingCount() {
  return LIMIT;
}
`,
  });
  assert.match(report, /things\/two\/two\.tsx: 2 components \(ThingList, ThingRow\)/);
  assert.match(report, /things\/typed\/typed\.tsx: 2 components \(ThingList, ThingRow\)/);
  assert.doesNotMatch(report, /things\/one\/one\.tsx/);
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
const DEBT = {
  'scripts/skeleton-slab-debt.mjs': `export const SLAB_DEBT = new Map([['apps/web/${DEBTOR}', 1]]);\n`,
};

test('a slab placeholder is reported with its file and line', () => {
  const { report } = check({ 'src/things/thing-list/thing-list.tsx': slabbed(SLAB) });
  assert.match(report, /things\/thing-list\/thing-list\.tsx:5: Skeleton is a slab \(h-60 w-full\)/);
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

const TERNARIES = 'src/things/lib/thing-words.ts';
const NESTED =
  "export const wordsOf = (n: number) => (n === 0 ? 'none' : n === 1 ? 'one' : 'many');\n";

test('a ternary inside another is reported with its line, through parentheses too, in a kit as in an app', () => {
  const wrapped = `export const a = (n: number) =>
  n === 0 ? 'none' : (n === 1 ? 'one' : 'many');
`;
  const kit = 'packages/frontend/web/src/words.ts';
  const { report } = check({ [TERNARIES]: wrapped }, { [kit]: NESTED });
  assert.match(report, /thing-words\.ts: a ternary inside another \(line 2\)/);
  assert.match(report, /frontend\/web\/src\/words\.ts: a ternary inside another \(line 1\)/);
});

test("a ternary in a branch's own markup or in a call's argument stands alone", () => {
  const { report } = check({
    'src/things/thing-line/thing-line.tsx': `export function ThingLine({ on, big }: { on: boolean; big: boolean }) {
  return on ? <b>{big ? 'A' : 'a'}</b> : <i>{String(big ? 1 : 2)}</i>;
}
`,
  });
  assert.doesNotMatch(report, /ternary/);
});

test('a file with nested ternaries from before the rule is held to its count, and the count only falls', () => {
  const debt = (count, name = `apps/web/${TERNARIES}`) => ({
    'scripts/nested-ternary-debt.json': JSON.stringify({ [name]: count }),
  });
  assert.doesNotMatch(check({ [TERNARIES]: NESTED }, debt(1)).report, /ternar/);
  assert.match(
    check({ [TERNARIES]: NESTED + NESTED.replace('wordsOf', 'more') }, debt(1)).report,
    /a ternary inside another \(line 1, 2; the file may hold 1/,
  );
  assert.match(
    check({ [TERNARIES]: 'export const words = 1;\n' }, debt(1)).report,
    /holds 0 nested ternaries, .* says 1 — lower its count/,
  );
  assert.match(
    check({}, debt(1, 'apps/web/src/gone.ts')).report,
    /gone\.ts is not a frontend file/,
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
    {
      'src/things/__tests__/thing.spec.tsx': LISTENS,
      'features/things/hooks/use-thing.ts': LISTENS,
    },
    {
      'packages/frontend/core/src/react/effects.ts': LISTENS,
      'packages/frontend/design-system/web/src/hooks/use-thing.ts': LISTENS,
    },
  );
  assert.doesNotMatch(report, /React's effects/);
});

test('a file with effects from before the rule is held to its count', () => {
  const file = 'src/things/hooks/use-thing.ts';
  const debt = (count) => ({
    'scripts/react-effect-debt.json': JSON.stringify({ [`apps/web/${file}`]: count }),
  });
  assert.doesNotMatch(check({ [file]: LISTENS }, debt(1)).report, /effects/);
  assert.match(check({ [file]: LISTENS }, debt(2)).report, /holds 1 effects, .* says 2/);
});
