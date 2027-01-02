import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './form-loses-what-was-typed.mjs';

const FORM = 'apps/web/src/tasks/dialogs/milestone/milestone-form.tsx';
const at = (text, path = FORM) => linesIn(practice, path, text);

test('`values` with nothing that keeps what was typed is a hit', () => {
  assert.deepEqual(at('const form = useForm<Values>({\n  resolver,\n  values,\n});'), [3]);
  assert.deepEqual(at('useForm({ values: { title: task.title } });'), [1]);
  assert.deepEqual(at('useForm({ values, resetOptions: { keepErrors: true } });'), [1]);
  assert.deepEqual(at('useForm({ values, resetOptions: { keepDirtyValues: false } });'), [1]);
});

test('one that keeps it is not, by the name of the kit or of the file', () => {
  assert.deepEqual(at('useForm({ values, resetOptions: KEEP_TYPED });'), []);
  assert.deepEqual(at('useForm({ values, resetOptions: { keepDirtyValues: true } });'), []);
  const named = `const KEEP_EDITS = { ...KEEP_TYPED, keepErrors: true };
function ProfileForm() { return useForm({ values, resetOptions: KEEP_EDITS }); }`;
  assert.deepEqual(at(named), []);
});

test('a form that opens on a copy, and `values` of another call, are not', () => {
  assert.deepEqual(at('useForm({ defaultValues: { title: task.title } });'), []);
  assert.deepEqual(at('useForm();'), []);
  assert.deepEqual(at('useLiveValues({ values });'), []);
});
