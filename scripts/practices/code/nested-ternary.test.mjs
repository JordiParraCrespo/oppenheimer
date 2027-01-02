import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './nested-ternary.mjs';

const at = (text, path = 'apps/web/src/hosts/host-count/host-count.tsx') =>
  linesIn(practice, path, text);

test('a ternary in either arm, or in the condition, of another is a hit, in a spec too', () => {
  const chain = "const a = x ? 'one' : y ? 'two' : 'three';";
  assert.deepEqual(at(chain), [1]);
  assert.deepEqual(at(chain, 'apps/web/src/hosts/__tests__/host-count.spec.tsx'), [1]);
  assert.deepEqual(at("const a = x ? (y ? 'two' : 'three') : 'one';"), [1]);
  assert.deepEqual(at('const a = (x ? y : z) ? 1 : 2;'), [1]);
});

// Regression: `??` between the two hid the second.
test('one that a branch falls back to, or gives when something holds, is a hit', () => {
  assert.deepEqual(at("const a = x ? 'one' : (named ?? (y ? 'two' : 'three'));"), [1]);
  assert.deepEqual(at("const a = x ? named || (y ? 'two' : 'three') : 'one';"), [1]);
  assert.deepEqual(at("const a = x ? 'one' : z && (y ? 'two' : 'three');"), [1]);
});

test('a chain in JSX is a hit for each ternary after the first', () => {
  const text = `export const A = () => (
  <p>
    {loading ? <Spinner /> : failed ? <Failed /> : rows.length ? <Rows /> : null}
  </p>
);`;
  assert.deepEqual(at(text), [3, 3]);
});

test('two ternaries side by side, and one inside an element or a call that another gives, are not', () => {
  assert.deepEqual(at('const a = [x ? 1 : 2, y ? 3 : 4];'), []);
  assert.deepEqual(at('const A = () => (open ? <p>{x ? 1 : 2}</p> : null);'), []);
  assert.deepEqual(at("const a = x ? String(y ? 1 : 2) : 'none';"), []);
});

test('one that a condition asks beside something else is not', () => {
  assert.deepEqual(at('const a = z && (x ? y : w) ? 1 : 2;'), []);
  assert.deepEqual(at('const a = (named ?? (x ? y : w)) ? 1 : 2;'), []);
});
