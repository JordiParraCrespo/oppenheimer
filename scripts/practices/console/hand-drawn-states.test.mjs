import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './hand-drawn-states.mjs';

const PART = 'apps/web/src/hosts/screens/host-detail/host-usage.tsx';
const IMPORTS =
  "import { useHost, useHostLogin, useRemoveHost } from '@oppenheimer/frontend-consumer/react';";

/** The lines hit in a component's body, counted from 1. */
const at = (body, path = PART) =>
  linesIn(
    practice,
    path,
    `${IMPORTS} export function HostUsage({ id, loading }) {\n${body}\n}`,
  ).map((line) => line - 1);

test('a ladder over a read is one hit, on the condition that picks its placeholder', () => {
  const ladder = `const { data, error, refetch } = useHost(id);
  return (
    <section>
      {data ? (
        <Usage host={data} />
      ) : error ? (
        <Button onClick={refetch} />
      ) : (
        <LoadingStatus />
      )}
    </section>
  );`;
  assert.deepEqual(at(ladder), [4]);
});

test('early returns are the same ladder, whichever rung comes first', () => {
  assert.deepEqual(
    at(`const host = useHost(id);
  if (host.isPending) return <div aria-busy><Skeleton /></div>;
  return <Usage host={host.data} />;`),
    [2],
  );
  assert.deepEqual(
    at(`const { data } = useHost(id);
  if (data) return <Usage host={data} />;
  return <UsageSkeleton />;`),
    [2],
  );
});

test("a wait under another name counts: worked out, a prop, a hook of the unit's", () => {
  assert.deepEqual(
    at(`const host = useHost(id);
  const asking = id !== null && host.isPending;
  return asking ? <LoadingStatus /> : null;`),
    [3],
  );
  assert.deepEqual(at('return <Card>{loading && <UsageSkeleton />}</Card>;'), [1]);
  assert.deepEqual(
    at(`const { rows, isPending } = useUsageRows(id);
  return isPending ? <UsageSkeleton /> : <Rows rows={rows} />;`),
    [2],
  );
  assert.deepEqual(
    at(`const { drawn, waiting } = useUsageGate(id);
  if (waiting) return <UsageSkeleton />;
  return drawn ? <Usage /> : null;`),
    [2],
  );
});

test('a bot that waits on the reader is no read that loads', () => {
  assert.deepEqual(at('return waiting ? <StatusDot state="waiting" /> : null;'), []);
});

test('a spinner in the place of the content is its placeholder, and one beside a line is not', () => {
  const spinner = '<LoaderCircle className="size-4 motion-safe:animate-spin" />';
  const read = 'const { data, isLoading } = useHost(id);';
  assert.deepEqual(
    at(`${read}\n  if (isLoading) return ${spinner};\n  return <Usage host={data} />;`),
    [2],
  );
  assert.deepEqual(
    at(`${read}\n  if (isLoading) { return <Spinner />; }\n  return <Usage host={data} />;`),
    [2],
  );
  assert.deepEqual(at(`${read}\n  return isLoading ? ${spinner} : <Usage host={data} />;`), [2]);
  const marker = `loading ? <ChatMarker icon={${spinner}}>{older}</ChatMarker> : null`;
  assert.deepEqual(at(`return <Transcript>{${marker}}</Transcript>;`), []);
});

test('a Suspense boundary of its own is a hit, unless it waits for code', () => {
  const boundary = 'return <Suspense fallback={<UsageSkeleton />}><Usage /></Suspense>;';
  assert.deepEqual(at(boundary), [1]);
  assert.deepEqual(at(`const Usage = lazy(() => import('./usage'));\n${boundary}`), []);
});

test("the kit's slots, one bar for a value and a picker's popup are not", () => {
  assert.deepEqual(
    at(`return id ? (
    <QueryState>
      <QueryState.Pending>{loading ? <UsageSkeleton /> : null}</QueryState.Pending>
    </QueryState>
  ) : null;`),
    [],
  );
  assert.deepEqual(
    at(`const { data, isPending } = useHost(id);
  return <h2>{isPending ? <span><Skeleton /></span> : data?.name}</h2>;`),
    [],
  );
  assert.deepEqual(
    at(`const hosts = useHost(id);
  return <ChipSelectPopup>{hosts.isPending ? <LoadingStatus /> : null}</ChipSelectPopup>;`),
    [],
  );
});

test("a write, a Suspense read and a flow's own states are not a read still loading", () => {
  assert.deepEqual(
    at(`const remove = useRemoveHost();
  return remove.isPending ? <LoadingStatus /> : <Button onClick={() => remove.mutate(id)} />;`),
    [],
  );
  assert.deepEqual(
    at(`const { data } = useSuspenseHost(id);
  return data ? <Usage /> : <UsageSkeleton />;`),
    [],
  );
  assert.deepEqual(
    at(`const { login, state } = useHostLogin();
  return state === 'connected' ? <Done /> : login ? <Code /> : <div aria-busy />;`),
    [],
  );
});

test("a placeholder's own file may pick its shape", () => {
  const path = 'apps/web/src/hosts/screens/host-detail/host-usage-skeleton.tsx';
  assert.deepEqual(at('return loading ? <RowSkeleton /> : null;', path), []);
});

test('the console is read wherever a unit can stand', () => {
  const picked = 'return loading ? <UsageSkeleton /> : null;';
  for (const path of [
    'apps/web/src/hosts/screens/hosts-settings.tsx',
    'apps/web/src/hosts/dialogs/remove-host/remove-host.tsx',
    'apps/web/src/hosts/tables/hosts/host-row.tsx',
    'apps/web/src/hosts/host-pane/host-pane.tsx',
    'apps/web/src/hosts/components/host-name.tsx',
    'apps/web/src/routes/_authenticated/hosts.tsx',
  ])
    assert.deepEqual(at(picked, path), [1], path);
});
