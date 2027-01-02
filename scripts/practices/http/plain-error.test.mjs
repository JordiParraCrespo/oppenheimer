import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './plain-error.mjs';

const API = 'apps/api/src/voice/application/transcription/speech-provider.registry.ts';
const at = (text, path = API) => linesIn({ ...practice, id: 'plain-error' }, path, text);

test('a plain error thrown, rejected with, or thrown by its name is a hit', () => {
  assert.deepEqual(at("throw new Error('Two providers share an id');"), [1]);
  assert.deepEqual(at("if (at < 0) throw new RangeError('out of range');"), [1]);
  assert.deepEqual(at("throw known ?? (late ? new Error('late') : new HostGoneError());"), [1]);
  assert.deepEqual(at("throw new Error('late') as LateError;"), [1]);
  assert.deepEqual(at("await new Promise((_, reject) => reject(new Error('late')));"), [1]);
  assert.deepEqual(at("function a() {\n  const error = Error('x');\n  throw error;\n}"), [2]);
});

test('so is one a helper answers for its caller to throw', () => {
  assert.deepEqual(at("const refused = (why) => new Error(why);\nthrow refused('late');"), [1]);
});

test('the reason beside it excuses it, above the throw or above a guard on one line', () => {
  const reason = '// allow(plain-error): a wiring fault, found when the API boots';
  assert.deepEqual(at(`${reason}\nthrow new Error('Two providers share an id');`), []);
  assert.deepEqual(at(`${reason}\nif (!reader) throw new Error('No reader');`), []);
  assert.deepEqual(at("// Two of them clash.\nthrow new Error('Two providers share an id');"), [2]);
});

test('a named error is not, nor a plain one that is logged, compared or the cause of a named one', () => {
  assert.deepEqual(at('throw new HostGoneError({ detail });'), []);
  assert.deepEqual(at("throw new HostGoneError({ cause: new Error('no field') });"), []);
  assert.deepEqual(at("throw failure(new Error('no field'));"), []);
  assert.deepEqual(at("const LOGGED = new Error('This failure has its own log line');"), []);
  assert.deepEqual(at('const err = new Error(message);\nlog.error({ err }, message);'), []);
});

test('a spec, the assertions a package hands to specs, and a client are not read', () => {
  const text = "throw new Error('x');";
  assert.deepEqual(at(text, 'apps/api/src/voice/__tests__/a.spec.ts'), []);
  assert.deepEqual(at(text, 'packages/backend/authz/src/testing/expect-ability.ts'), []);
  assert.deepEqual(at(text, 'apps/web/src/app/boot.ts'), []);
});
