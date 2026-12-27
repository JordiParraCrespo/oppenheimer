import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './failure-drawn-as-empty.mjs';
import { linesIn } from './support/harness.mjs';

const PATH = 'apps/web/src/features/projects/components/project-hosts.tsx';
const at = (text) => linesIn({ ...practice, id: 'failure-drawn-as-empty' }, PATH, text);

test('a read that is empty until it answers, and never asked whether it failed, is a hit', () => {
  assert.deepEqual(at('const { data: hosts = [] } = useHosts();'), [1]);
  assert.deepEqual(
    at('const { data = {} } = useHosts();\nconst { data: open = 0 } = useOpen();'),
    [1, 2],
  );
  const later = `function Hosts() {
  const { data: hosts, isPending } = useHosts();
  if (isPending) return null;
  return <List rows={hosts ?? []} more={(hosts?.total || 0) - 20} />;
}`;
  assert.deepEqual(at(later), [4, 4]);
});

test('so is one that is kept whole, by its `data`', () => {
  const text = `function useCounts() {
  const hosts = useHosts();
  const jobs = useJobs();
  return { hosts: hosts.data ?? [], jobs: jobs.data?.total ?? 0 };
}`;
  assert.deepEqual(at(text), [4, 4]);
});

test('a read that says it failed is none', () => {
  const words = ['isError', 'error', 'isLoadingError', 'failureReason', 'failed', 'failedPage'];
  for (const asked of [...words, 'status: hostsStatus', '...read'])
    assert.deepEqual(at(`const { data: hosts = [], ${asked} } = useHosts();`), [], asked);
  for (const use of ['if (hosts.isError) return <Failed />;', '<QueryState query={hosts} />;'])
    assert.deepEqual(at(`const hosts = useHosts();\n${use}\nshow(hosts.data ?? []);`), [], use);
});

test('one that says a later failure alone is a hit, for the first one is still empty', () => {
  assert.deepEqual(at('const { data: hosts = [], isRefetchError } = useHosts();'), [1]);
});

test('one with a sentence above it on what says the failure instead is none', () => {
  const text = `// allow(failure-drawn-as-empty): the filter row says when this read fails, with Retry
const { data: hosts = [] } = useHosts();`;
  assert.deepEqual(at(text), []);
});

test('another component of the file does not answer for it', () => {
  const text = `function One() {
  const hosts = useHosts();
  return hosts.data ?? [];
}
function Two() {
  const hosts = useHosts();
  return hosts.isError ? <Failed /> : (hosts.data ?? []);
}`;
  assert.deepEqual(at(text), [3]);
});

test('no answer yet, a gap in an answer that came, and a value that is no read are none', () => {
  const text = `const { data: limit = null } = useLimit();
const { data: name = '' } = useName();
const { data: counts } = useCounts();
const open = counts ? (counts.open ?? 0) : null;
const { data: rows = [] } = parse(text);
const rowsOf = useRowsOf();
const picked = rowsOf('open') ?? [];`;
  assert.deepEqual(at(text), []);
});
