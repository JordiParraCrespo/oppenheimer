import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './effect-sets-state.mjs';
import { hitsIn, linesIn, saidIn } from './support/harness.mjs';

const HOOK = 'apps/web/src/features/hosts/hooks/use-note.ts';

/** The lines hit in a hook that has two states and this effect, whose text starts on line 5. */
const inEffect = (effect) =>
  linesIn(
    practice,
    HOOK,
    `export function useNote({ note, isOpen, query }) {
  const [text, setText] = useState(note);
  const [seen, dispatch] = useReducer(seenReducer, []);

  ${effect}
}`,
  );

test('state that an effect sets as it runs is a hit', () => {
  const effects = [
    'useEffect(() => { setText(note); }, [note]);',
    'useEffect(() => setText(note), [note]);',
    'useEffect(function follow() { setText(note); }, [note]);',
    'React.useEffect(() => { if (!isOpen) return setText(null); }, [isOpen]);',
    "useLayoutEffect(() => { dispatch({ type: 'read' }); }, [text]);",
    'useInsertionEffect(() => { setText((held) => held.trim()); }, [text]);',
    'useEffect(() => { for (const each of query.data) dispatch(each); }, [query.data]);',
    'useEffect(() => { void (async () => { setText(null); await save(note); })(); }, [note]);',
    'useEffect(() => { void (async () => { setText(null); for await (const part of read(note)) show(part); })(); }, [note]);',
    'useEffect(() => { void (async () => { await save(note); })(); setText(null); }, [note]);',
  ];
  for (const effect of effects) assert.deepEqual(inEffect(effect), [5], effect);
});

test('data that an effect reads is a hit', () => {
  for (const read of [
    'void query.refetch();',
    'refetch();',
    "fetch('/api/v1/hosts').then(read);",
    'void queryClient.fetchQuery(hostQueries.all());',
    'void queryClient.ensureQueryData(hostQueries.all());',
    'void queryClient.prefetchQuery(hostQueries.all());',
    "void (async () => { read(await fetch('/api/v1/hosts')); })();",
    'void (async () => { await wait(); void query.refetch(); })();',
    'void (async () => { await wait(); void (async () => { await query.refetch(); })(); })();',
  ])
    assert.deepEqual(inEffect(`useEffect(() => { ${read} }, [isOpen]);`), [5], read);
});

test('what a callback of the effect does later, or an answer that it waits for, is what an effect is for', () => {
  for (const effect of [
    'useEffect(() => { void loadCatalog().then(setText); }, []);',
    'useEffect(() => { void (async () => { setText(await loadCatalog()); })(); }, []);',
    'useEffect(() => { void (async () => { const read = await loadCatalog(); setText(read); await save(read); })(); }, []);',
    'useEffect(() => { void (async () => { for await (const part of read(note)) setText(part); })(); }, [note]);',
    'useEffect(() => { void (async () => { await wait(); (() => { setText(null); })(); })(); }, []);',
    "useEffect(() => { const stop = listen('online', () => setText(null)); return stop; }, []);",
    'useEffect(() => { const timer = setTimeout(() => setText(null), WAIT_MS); return () => clearTimeout(timer); }, []);',
    'useEffect(() => () => setText(null), []);',
    'useEffect(() => { return () => { setText(null); }; }, []);',
    'useEffect(() => { const read = (() => setText(null)) as Reader; return listen(read); }, []);',
    'useEffect(() => { document.title = text; }, [text]);',
    'useEffect(() => { editor.setText(note); }, [note]);',
    'useEffect(() => { markRead.mutate(note.id); }, [note.id]);',
    'useEffect(follow, [note]);',
    'const onNote = useEffectEvent(() => setText(note));',
    'useEffect(() => { void query.fetchNextPage(); void prefetch(note); }, [note]);',
    'useEffect();',
    'const save = () => { setText(note); void query.refetch(); };',
  ])
    assert.deepEqual(inEffect(effect), [], effect);
});

test('a name is the one that is declared where it is called', () => {
  const file = `function Outer() {
  const [text, setText] = useState('');
  useEffect(() => { setText('kept'); }, []);
}
function Inner({ setText }) {
  const [first, setFirst] = list;
  const [last, setLast] = useList();
  const [notify] = useState(makeNotifier);
  useEffect(() => { setText?.('told'); setFirst(1); setLast(2); notify(); }, [setText]);
}
const useHeld = () => {
  const [held, setHeld] = React.useState(false);
  useEffect(() => { setHeld(true); }, []);
};`;
  assert.deepEqual(linesIn(practice, HOOK, file), [3, 13]);
  assert.deepEqual(saidIn(practice, { [HOOK]: file })[0], '`setText(…)` as the effect runs');
});

test('every client is read, and a spec may do as it likes', () => {
  const effect = 'const [a, setA] = useState(0);\nuseEffect(() => { setA(1); }, []);';
  const read = (path) => hitsIn(practice, { [path]: effect });
  for (const path of [
    'apps/mobile/features/hosts/hooks/use-note.ts',
    'apps/extension/src/popup/use-note.ts',
    'packages/frontend/web/src/visual/hooks/use-note.ts',
  ])
    assert.deepEqual(read(path), [`${path}:2`]);
  assert.deepEqual(read('apps/web/src/features/hosts/__tests__/use-note.spec.tsx'), []);
  assert.deepEqual(read('apps/docs/src/components/note.tsx'), []);
});
