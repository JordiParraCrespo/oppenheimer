import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXIT } from './check.mjs';
import { checkoutOf, ran } from './check-harness.mjs';
import { FileRule, Rule, RuleCheck } from './rule-check.mjs';
import { SourceFile } from './source-file.mjs';

class NoTodo extends FileRule {
  files() {
    return this.tree.files;
  }

  *breachesIn({ text }) {
    for (const [at, line] of text.split('\n').entries())
      if (line.includes('TODO')) yield { line: at + 1, kind: 'todo', says: 'do it' };
  }
}

class Licence extends Rule {
  *breaches() {
    if (!this.tree.hasLicence) yield { path: 'LICENSE', kind: 'no-licence', says: 'missing' };
  }
}

class Layout extends RuleCheck {
  name = 'Layout';
  rules = [NoTodo, Licence];
  debtFile = 'debt.mjs';

  read() {
    const files = this.checkout
      .filesUnder('src')
      .map((path) => new SourceFile(this.checkout, path));
    return { files, hasLicence: this.checkout.has('LICENSE') };
  }
}

const twoTodos = (t) => checkoutOf(t, { 'src/a.mjs': 'TODO\nTODO', 'src/b.mjs': 'done' });

test('what each rule finds fails the check, with its line, in the order of the paths', async (t) => {
  const { code, err } = await ran(t, new Layout(twoTodos(t)));
  assert.equal(code, EXIT.failed);
  assert.equal(
    err,
    'Layout: 3 problems\n\n  ✖ LICENSE: missing\n  ✖ src/a.mjs:1: do it\n  ✖ src/a.mjs:2: do it',
  );
});

// Regression: a file that owes one breach may not take on a second of the same kind.
test('a debt lets one breach of its kind in its file pass, and no more', (t) => {
  const owing = (...debt) =>
    Object.assign(new Layout(twoTodos(t)), { debt })
      .breaches()
      .map(({ kind }) => kind);
  const todo = { path: 'src/a.mjs', kind: 'todo' };
  assert.deepEqual(owing(todo), ['no-licence', 'todo']);
  assert.deepEqual(owing(todo, todo), ['no-licence', 'todo']);
  assert.deepEqual(owing({ ...todo, path: 'src/b.mjs' }), [
    'no-licence',
    'todo',
    'todo',
    'paid-debt',
  ]);
});

test('a debt that is paid says where its line is', async (t) => {
  const checkout = checkoutOf(t, { LICENSE: '', 'src/a.mjs': 'done' });
  const layout = Object.assign(new Layout(checkout), {
    debt: [{ path: 'src/a.mjs', kind: 'todo' }],
  });
  assert.deepEqual(layout.problems(), [
    'src/a.mjs: no longer breaks `todo`; take it out of debt.mjs',
  ]);
});

test('a rule that does not say what breaks it fails instead of passing', (t) => {
  class Silent extends FileRule {
    files() {
      return this.tree.files;
    }
  }
  for (const Unsaid of [Silent, class extends Rule {}, class extends FileRule {}]) {
    const layout = Object.assign(new Layout(twoTodos(t)), { rules: [Unsaid] });
    assert.throws(() => layout.breaches(), /does not say/);
  }
});
