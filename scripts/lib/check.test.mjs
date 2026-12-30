import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CannotRun, Check, EXIT } from './check.mjs';
import { ran } from './check-harness.mjs';

class Finds extends Check {
  name = 'Finds';
  advice = 'Mend it.';
  options = { list: { type: 'boolean' } };

  constructor(...found) {
    super();
    this.found = found;
  }

  answersInstead() {
    if (this.asked.list) console.log('the list');
    return Boolean(this.asked.list);
  }

  async problems() {
    return this.found;
  }
}

test('a check that finds nothing passes, and one that finds something names each and fails', async (t) => {
  assert.deepEqual(await ran(t, new Finds()), {
    code: EXIT.passed,
    out: 'Finds: nothing wrong.',
    err: '',
  });
  assert.deepEqual(await ran(t, new Finds('a', 'b')), {
    code: EXIT.failed,
    out: '',
    err: 'Finds: 2 problems\n\n  ✖ a\n  ✖ b\n\nMend it.',
  });
});

test('a call for something else is answered, and judges nothing', async (t) => {
  const { code, out } = await ran(t, new Finds('a'), '--list');
  assert.deepEqual([code, out], [EXIT.passed, 'the list']);
});

// Regression: the checks looked for the flags they know, and a mistyped one ran the whole check and passed.
test('a flag that the check does not know, and one that cannot answer, are no pass', async (t) => {
  class Reads extends Finds {
    prepare() {
      assert.fail('nothing is read for a call that is refused');
    }
  }
  const mistyped = await ran(t, new Reads(), '--lits');
  assert.equal(mistyped.code, EXIT.couldNotRun);
  assert.match(mistyped.err, /--lits/);

  class Unable extends Check {
    problems() {
      throw new CannotRun('build it first');
    }
  }
  const { code, err } = await ran(t, new Unable());
  assert.deepEqual([code, err], [EXIT.couldNotRun, 'Unable: build it first']);
});

test('a flag is read after the `--` that pnpm hands on', async (t) => {
  assert.equal((await ran(t, new Finds('a'), '--', '--list')).out, 'the list');
});

test('a fault in a check is thrown, and never taken for an answer', async () => {
  class Broken extends Check {
    problems() {
      return undefined.length;
    }
  }
  await assert.rejects(new Broken().run(), TypeError);
  await assert.rejects(new Check().run(), /does not say what it looks for/);
});
