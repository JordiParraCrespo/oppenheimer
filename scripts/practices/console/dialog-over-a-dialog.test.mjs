import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn, saidIn } from '../support/harness.mjs';
import practice from './dialog-over-a-dialog.mjs';

const FORM = 'apps/web/src/hosts/dialogs/host/host.tsx';
const drawing = (...lines) => `export const Form = () => (\n${lines.join('\n')}\n);`;
const at = (...lines) => linesIn(practice, FORM, drawing(...lines));

test('a dialog drawn inside another one is a hit, and says over which', () => {
  const inside = ['<DialogContent>', '<LabelDialog onClose={close} />', '</DialogContent>'];
  assert.deepEqual(at(...inside), [3]);
  assert.deepEqual(at('<HostDialog>', '{isNew ? <LabelDialog /> : null}', '</HostDialog>'), [3]);
  assert.deepEqual(saidIn(practice, { [FORM]: drawing(...inside) }), [
    '`<LabelDialog>` opens over `<DialogContent>`, which stays open',
  ]);
});

/** A form in a dialog with a button that asks to delete, beside the confirm it opens. */
const formBeside = ({
  form = 'open',
  onDelete = 'setDeleting(true)',
  confirm = '{deleting ? <DeleteHostDialog onClose={() => setDeleting(false)} /> : null}',
} = {}) =>
  at(
    '<>',
    `<Dialog ${form} onOpenChange={onClose}><DialogContent>`,
    `<Button onClick={() => ${onDelete}}>Delete</Button>`,
    '</DialogContent></Dialog>',
    confirm,
    '</>',
  );

test('so is a confirm beside the form that opens it, when the form stays open', () => {
  assert.deepEqual(formBeside(), [6]);
  assert.deepEqual(formBeside({ form: 'open={isOpen}' }), [6]);
  assert.deepEqual(
    formBeside({ confirm: '<ConfirmDialog open={deleting} onClose={() => setDeleting(false)} />' }),
    [6],
  );
  assert.deepEqual(formBeside({ confirm: '{deleting && <DeleteHostDialog />}' }), [6]);
  assert.deepEqual(formBeside({ onDelete: '{ track(); setDeleting(true); }' }), [6]);
});

test('and one handed the setter itself', () => {
  assert.deepEqual(
    at(
      '<>',
      '<EditHostDialog host={host} onDelete={setDeleting} />',
      '{deleting ? <DeleteHostDialog host={deleting} /> : null}',
      '</>',
    ),
    [4],
  );
});

test('a form that makes way is no hit: by its `open`, its condition or its own handler', () => {
  assert.deepEqual(formBeside({ form: 'open={!deleting}' }), []);
  assert.deepEqual(formBeside({ onDelete: '{ onClose(); setDeleting(true); }' }), []);
  assert.deepEqual(
    formBeside({ form: 'open={editing}', onDelete: '{ setEditing(false); setDeleting(true); }' }),
    [],
  );
  assert.deepEqual(
    at(
      '<>',
      "{step === 'edit' ? <EditHostDialog onDelete={() => setStep('delete')} /> : null}",
      "{step === 'delete' ? <DeleteHostDialog /> : null}",
      '</>',
    ),
    [],
  );
});

// Regression: a name of the author's own for closing, or for the condition, was not read.
test('nor is one that is closed by a call of any name, or whose condition has a name', () => {
  for (const [form, way] of [
    ['open onClose={close}', 'close()'],
    ['open onClose={done}', 'done()'],
    ['open', 'onOpenChange(false)'],
    ['open', 'closePreferences()'],
  ]) {
    assert.deepEqual(formBeside({ form, onDelete: `{ ${way}; setDeleting(true); }` }), [], way);
  }
  const named = (condition, form) => `
export function Form() {
  const ${condition};
  return <>
    <Dialog ${form}><Button onClick={() => setDeleting(true)} /></Dialog>
    {deleting ? <DeleteHostDialog onClose={() => setDeleting(false)} /> : null}
  </>;
}`;
  const isAsking = 'isAsking = deleting && host !== undefined';
  assert.deepEqual(linesIn(practice, FORM, named(isAsking, 'open={!isAsking}')), []);
  assert.deepEqual(linesIn(practice, FORM, named('isEditing = !deleting', 'open={isEditing}')), []);
  assert.deepEqual(linesIn(practice, FORM, named(isAsking, 'open={isOpen}')), [6]);
});

test('nor are two dialogs that the page opens, each closing itself', () => {
  assert.deepEqual(
    at(
      '<>',
      '<HostMenu onEdit={() => setEditing(true)} onDelete={() => setDeleting(true)} />',
      '{editing ? <EditHostDialog onClose={() => setEditing(false)} /> : null}',
      '{deleting ? <DeleteHostDialog onClose={() => setDeleting(false)} /> : null}',
      '</>',
    ),
    [],
  );
});

test('nor is a confirm that takes the place of the form', () => {
  const text = `
export function Form() {
  if (deleting) return <DeleteHostDialog onClose={() => setDeleting(false)} />;
  return <Dialog open><Button onClick={() => setDeleting(true)} /></Dialog>;
}`;
  assert.deepEqual(linesIn(practice, FORM, text), []);
});

test('a phone has sheets and pages, and its own reviewer', () => {
  const phone = 'apps/mobile/features/hosts/dialogs/host.tsx';
  const text = drawing('<DialogContent>', '<LabelDialog />', '</DialogContent>');
  assert.deepEqual(linesIn(practice, phone, text), []);
});
