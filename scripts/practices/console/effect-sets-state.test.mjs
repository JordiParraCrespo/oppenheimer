import assert from 'node:assert/strict';
import { test } from 'node:test';
import { effectsBanned } from '../../checks/frontend/structure/react-effects.mjs';
import { hitsIn, linesIn, saidIn } from '../support/harness.mjs';
import practice from './effect-sets-state.mjs';

const HOOK = 'apps/mobile/features/hosts/hooks/use-note.ts';
/** A hook of the console, which may call no effect itself. */
const CONSOLE_HOOK = 'apps/web/src/hosts/screens/hosts-settings/host-card/hooks/use-note.ts';

/** The lines hit in a hook that has two states and this effect, whose text starts on line 5. */
const inEffect = (effect, path = HOOK) =>
  linesIn(
    practice,
    path,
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

// Regression: an effect that only copies a prop into state is written as the shared hook that runs it once.
test('a function handed to a shared hook that does nothing but set state is a hit', () => {
  for (const effect of [
    'useOncePer(note, () => setText(note));',
    'useOncePer(note, () => { setText(note); });',
    'useOncePer(query.data, () => { if (!query.data) return; setText(query.data.text.trim()); });',
    'useOncePer(note, () => { held.current = note; setText(note); });',
    'useOncePer(note, () => { if (note !== text) setText(note); });',
    'useOncePer(note, () => { if (note instanceof Draft) setText(note.text); });',
    'useOncePer<string>(note, () => { if (isOpen) setText(note); else setText(null); }, options);',
    "useOncePer(note, function follow() { dispatch({ type: 'read' }); });",
    'useSubscription(note, () => { setText((held) => held ?? new Date(note)); });',
  ])
    assert.deepEqual(new Set(inEffect(effect, CONSOLE_HOOK)), new Set([5]), effect);
});

// Regression: the same function went by when it had a name, in the console and on the phone.
test('a function that is handed by its name is read where the file declares it', () => {
  for (const effect of [
    'const follow = () => setText(note); useOncePer(note, follow);',
    'function follow() { setText(note); } useSubscription(note, follow);',
    'const read = () => void query.refetch(); useOncePer(note, read);',
    'function follow(): void; function follow(now = note) { setText(now); } useOncePer(note, follow);',
  ])
    assert.deepEqual(inEffect(effect, CONSOLE_HOOK), [5], effect);
  assert.deepEqual(inEffect('const follow = () => setText(note); useEffect(follow, [note]);'), [5]);
  for (const effect of [
    'const save = () => { setText(null); held.current?.(note); }; useOncePer(note, save);',
    'const open = () => source.on(note, setText); useSubscription(note, open);',
  ])
    assert.deepEqual(inEffect(effect, CONSOLE_HOOK), [], effect);
});

test('data that a shared hook reads as it runs is a hit', () => {
  for (const effect of [
    'useOncePer(isOpen || null, () => void query.refetch());',
    'useOncePer(isOpen || null, query.refetch);',
    'useOncePer(isOpen || null, refetch);',
    "useSubscription(note, () => { fetch('/api/v1/hosts').then(read); return stop; });",
    'useOncePer(note, () => { void (async () => { await wait(); void query.refetch(); })(); });',
  ])
    assert.deepEqual(inEffect(effect, CONSOLE_HOOK), [5], effect);
});

test('a shared hook that opens, writes or settles something may set state beside it, and a timer or a listener sets it later', () => {
  for (const effect of [
    'useSubscription(note, () => { const stream = open(note); setText(null); return () => stream.close(); });',
    'useSubscription(blobs, () => { const made = new Map(); setText(made); return () => release(made); });',
    'useSubscription(note, () => { setText(null); return () => { held.current = null; }; });',
    'useOncePer(text, () => { setText(null); held.current?.(text); });',
    'useOncePer(note, () => { document.title = note; setText(note); });',
    'useOncePer(note, () => { seen.count += 1; setText(note); });',
    'useOncePer(note, () => { held.current = new Reader(note); setText(note); });',
    'useOncePer(note, () => markRead.mutate(note.id));',
    'useOncePer(note, () => void load(note).then(setText));',
    'useOncePer(note, () => sessionNotes.write(note));',
    'useOncePer(note, follow);',
    'useOncePer(note);',
    'useTimeout(text, SHOWN_FOR_MS, () => setText(null));',
    "useGlobalEvent('window', 'blur', () => setText(null));",
    'useOnUnmount(() => setText(null));',
    'useMemo(note, () => setText(note));',
  ])
    assert.deepEqual(inEffect(effect, CONSOLE_HOOK), [], effect);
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
  assert.deepEqual(saidIn(practice, { [HOOK]: file })[0], '`setText(…)` as `useEffect` runs');
});

test('every client is read, and a spec may do as it likes', () => {
  const read = (path, hook = 'useEffect(() => { setA(1); }, []);') =>
    hitsIn(practice, { [path]: `const [a, setA] = useState(0);\n${hook}` });
  for (const path of [
    HOOK,
    'apps/extension/src/popup/use-note.ts',
    'packages/frontend/mobile/src/visual/hooks/use-note.ts',
    'packages/frontend/design-system/web/src/hooks/use-note.ts',
  ])
    assert.deepEqual(read(path), [`${path}:2`]);
  for (const path of [
    CONSOLE_HOOK,
    'packages/frontend/web/src/visual/hooks/use-note.ts',
    'packages/frontend/consumer/src/react/use-note.ts',
  ])
    assert.deepEqual(read(path, 'useOncePer(note, () => setA(1));'), [`${path}:2`]);
  assert.deepEqual(read('apps/mobile/features/hosts/__tests__/use-note.spec.tsx'), []);
  assert.deepEqual(read('apps/docs/src/components/note.tsx'), []);
});

// Regression: one effect of the console was refused twice, in two different sentences.
test('where no effect may be called at all, an effect is left to the check that says so', () => {
  const effect = 'useEffect(() => { setText(note); void query.refetch(); }, [note]);';
  assert.deepEqual(inEffect(effect, CONSOLE_HOOK), []);
  assert.equal(effectsBanned(CONSOLE_HOOK), true);
  assert.equal(effectsBanned(HOOK), false);
});
