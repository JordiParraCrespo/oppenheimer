import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './late-answer-wins.mjs';

const REACT = 'packages/frontend/consumer/src/react/';
const HOOKS = `${REACT}hosts.queries.ts`;
const KEYS = {
  [`${REACT}hosts.keys.ts`]: `export const hostsKeys = {
  all: ['hosts'] as const,
  lists: () => [...hostsKeys.all, 'list'] as const,
  list: () => [...hostsKeys.lists()] as const,
  details: () => [...hostsKeys.all, 'detail'] as const,
  // Not a list: one host.
  detail: (id: string) => [...hostsKeys.details(), id] as const,
  log: (id: string) => [...hostsKeys.detail(id), 'log'] as const,
  draft: (id: string) => [...hostsKeys.detail(id), 'draft'] as const,
};`,
  [`${REACT}hosts.draft.ts`]: `export const useDraft = (id) =>
  useQuery({
    queryKey: hostsKeys.draft(id),
    // Never read from the API: only the form writes it.
    queryFn: skipToken,
  });`,
};

/** The lines hit in a file of hooks. */
const at = (text) => hitsIn(practice, { ...KEYS, [HOOKS]: text }).map((hit) => hit.split(':')[1]);

/** Whether a mutation whose `update` does this is a hit. */
const isHit = (update, name = 'useRenameHost') =>
  at(`export const ${name} = mutation<Host, string>({
  run: (app, id) => app.hosts.rename(id),
  update: (queryClient, host) => { ${update} },
});`).length > 0;

const WRITE = 'queryClient.setQueryData(hostsKeys.detail(host.id), host);';

test('a write over a read nobody stops is a hit, in either way to declare a mutation', () => {
  assert.equal(isHit(WRITE), true);
  assert.deepEqual(
    at(`export function useRenameHost(options) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => rename(id),
    ...withCacheOnSuccess(options, (host) => { ${WRITE} }),
  });
}`),
    ['1'],
  );
});

test('cancelling the read, or asking it again, stops the late answer', () => {
  assert.equal(
    isHit(`queryClient.cancelQueries({ queryKey: hostsKeys.detail(host.id) }); ${WRITE}`),
    false,
  );
  assert.equal(
    isHit(`${WRITE} queryClient.invalidateQueries({ queryKey: hostsKeys.all });`),
    false,
  );
  assert.equal(
    isHit(`${WRITE} for (const queryKey of keys) queryClient.invalidateQueries({ queryKey });`),
    false,
  );
  assert.deepEqual(
    at(`export const useRenameHost = mutation({
  run: (app, id) => app.hosts.rename(id),
  invalidates: () => [hostsKeys.details()],
  update: (queryClient, host) => ${WRITE}
});`),
    [],
  );
});

test('stopping another read is not enough', () => {
  assert.equal(
    isHit(`${WRITE} queryClient.invalidateQueries({ queryKey: hostsKeys.lists() });`),
    true,
  );
});

test('a key that has a name there is the same key', () => {
  const named = 'const queryKey = hostsKeys.detail(host.id);';
  const write = 'queryClient.setQueryData(queryKey, host);';
  assert.equal(isHit(`${named} ${write}`), true);
  assert.equal(isHit(`${named} queryClient.setQueriesData({ queryKey }, host);`), true);
  assert.equal(isHit(`${named} queryClient.cancelQueries({ queryKey }); ${write}`), false);
  const another = 'const listKey = hostsKeys.lists();';
  assert.equal(
    isHit(`${named} ${another} queryClient.cancelQueries({ queryKey: listKey }); ${write}`),
    true,
  );
});

test('a helper of the file is read with the hook, and each hook that leans on it is a hit', () => {
  const helper = (first) => `function settle(queryClient, host) {
  ${first}
  ${WRITE}
}
export const useRename = mutation({ update: (queryClient, host) => settle(queryClient, host) });
export const useMove = mutation({ update: settle });`;
  assert.deepEqual(at(helper('')), ['5', '6']);
  assert.deepEqual(at(helper('queryClient.cancelQueries({ queryKey: hostsKeys.details() });')), []);
});

test('what another file does with the client is not seen, so it passes', () => {
  assert.equal(isHit(`${WRITE} refetchEverything(queryClient);`), false);
});

test('a record only just made, and an entry only the hooks write, have no read on its way', () => {
  assert.equal(isHit(WRITE, 'useCreateHost'), false);
  assert.equal(
    isHit('queryClient.setQueryData(hostsKeys.log(host.id), []);', 'useCreateHost'),
    false,
  );
  assert.equal(isHit('queryClient.setQueryData(hostsKeys.list(), []);', 'useCreateHost'), true);
  assert.equal(isHit("queryClient.setQueryData(hostsKeys.draft(host.id), '');"), false);
});

test('a hook that only reads the cache passes', () => {
  assert.deepEqual(at(`export function useHostSeed() { ${WRITE} }`), []);
});
