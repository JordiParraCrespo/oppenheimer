import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './enter-while-composing.mjs';
import { linesIn } from './support/harness.mjs';

const SCREEN = 'apps/web/src/features/tasks/sections/todo-add.tsx';
const linesOf = (text) => linesIn(practice, SCREEN, text);

/** A field that hands its keys to this. */
const field = (handler) =>
  `<Input value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={${handler}} />`;

const ADDS = "(event) => { if (event.key === 'Enter') add(); }";

test('a field that acts on Enter while a word is being composed is a hit, however it is asked', () => {
  const handlers = [
    ADDS,
    "(event) => { if (event.key !== 'Enter' || !draft) return; add(); }",
    "(e) => e.key === 'Enter' && !e.shiftKey && add()",
    "(event) => { switch (event.key) { case 'Escape': return close(); case 'Enter': add(); } }",
    "(event) => { if (['Enter', 'Tab'].includes(event.key)) add(); }",
  ];
  for (const handler of handlers) assert.deepEqual(linesOf(field(handler)), [1], handler);
});

test('so is one that moves through a list with the arrow keys, once for each handler', () => {
  const moves = (key) => `(event) => { if (event.key === '${key}') move(); }`;
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    assert.deepEqual(linesOf(field(moves(key))), [1], key);
  }
  const both = `(event) => {
    if (event.key === 'ArrowDown') move();
    if (event.key === 'Enter') pick();
  }`;
  assert.deepEqual(linesOf(field(both)), [2]);
});

test('any element that takes text is a field, on any event of its keys', () => {
  const fields = [
    `<textarea onChange={type} onKeyDown={${ADDS}} />`,
    `<TodoRowAdd onValueChange={setDraft} onKeyUp={${ADDS}} />`,
    `<div contentEditable onInput={type} onKeyPress={${ADDS}} />`,
    `<CommandField {...props} onChange={type} onKeyDownCapture={${ADDS}} />`,
    `<Input {...register('title')} onKeyDown={${ADDS}} />`,
    `<Combobox.Input onKeyDown={${ADDS}}></Combobox.Input>`,
    `<textarea ref={field} onKeyDown={${ADDS}} />`,
  ];
  for (const written of fields) assert.deepEqual(linesOf(written), [1], written);
});

test('a handler with a name is found in its file, and counted once', () => {
  const written = [
    `const onKey = ${ADDS};`,
    `const onKey = useCallback(${ADDS}, [draft]);`,
    "function onKey(event: KeyboardEvent) { if (event.key === 'Enter') add(); }",
    "function onKey(event: KeyboardEvent<HTMLInputElement>) { if (event.key === 'Enter') add(); }",
  ];
  for (const handler of written) {
    const two = `${handler}\nconst first = ${field('onKey')};\nconst second = ${field('onKey')};`;
    assert.deepEqual(linesOf(two), [1], handler);
  }
});

test('one that a hook gives away is known by the event it takes', () => {
  const hook = (event) =>
    `const useHistory = () => (event: ${event}) => { if (event.key === 'ArrowUp') older(); };`;
  assert.deepEqual(linesOf(hook('React.KeyboardEvent<HTMLTextAreaElement>')), [1]);
  assert.deepEqual(linesOf(hook('KeyboardEvent<HTMLInputElement>')), [1]);
  assert.deepEqual(linesOf(hook('KeyboardEvent<HTMLButtonElement>')), []);
  assert.deepEqual(linesOf(hook('KeyboardEvent')), []);
});

test('a handler that asks first is not, by either name', () => {
  const handlers = [
    "(event) => { if (event.nativeEvent.isComposing) return; if (event.key === 'Enter') add(); }",
    "(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) add(); }",
    "(event) => { if (event.keyCode === 229) return; if (event.key === 'Enter') add(); }",
  ];
  for (const handler of handlers) assert.deepEqual(linesOf(field(handler)), [], handler);
});

test('the keys that an input method leaves alone are not, nor what takes no text', () => {
  const others = [
    field("(event) => { if (event.key === 'Escape') close(); }"),
    field("(event) => { if (event.key === 'Backspace' && draft === '') removeLast(); }"),
    `<Input placeholder="Enter" onChange={type} onKeyDown={forward} />`,
    `<Input onChange={type} onKeyDown />`,
    `<div role="button" onClick={open} onKeyDown={${ADDS}} />`,
    `<form onSubmit={submit} onKeyDown={${ADDS}} />`,
    `<InputGroup onKeyDown={${ADDS}} />`,
    `<Input onChange={type} onFocus={() => show('Enter')} />`,
  ];
  for (const written of others) assert.deepEqual(linesOf(written), [], written);
});

test('the console and its kits are read, a spec and the API are not', () => {
  const at = (path) => linesIn(practice, path, field(ADDS)).length;
  assert.equal(at('packages/frontend/design-system/web/src/components/task-board.tsx'), 1);
  assert.equal(at('apps/web/src/features/tasks/__tests__/todo-add.spec.tsx'), 0);
  assert.equal(at('apps/api/src/mail/templates/field.tsx'), 0);
});
