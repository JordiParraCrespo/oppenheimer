import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './limit-in-text.mjs';

const CONTROLLER = 'apps/api/src/projects/queries/find-projects/find-projects.http.controller.ts';
const at = (text, path = CONTROLLER) => linesIn(practice, path, text);

test('a limit typed into an error, a description or a screen is a hit', () => {
  assert.deepEqual(at("const errors = { full: 'A project holds at most 20 repositories' };"), [1]);
  assert.deepEqual(
    at("class A { @ApiQuery({ description: 'Default 10, max 1,000' }) read() {} }"),
    [1],
  );
  assert.deepEqual(at('const hint = <p>Up to 5 MB each</p>;', 'apps/web/src/hint.tsx'), [1]);
  for (const bound of ['under 20%', 'below 20%', 'over 80%', 'above 80%']) {
    assert.deepEqual(at(`const why = 'The host asks for room ${bound} of its disk';`), [1]);
  }
});

test('a length of time spelled in words is a limit too', () => {
  assert.deepEqual(
    at("const how = 'Whoever sends the code within ten minutes is the owner.';"),
    [1],
  );
  assert.deepEqual(
    at("throw new RatesDown({ detail: 'It is asked again within a minute.' });"),
    [1],
  );
  assert.deepEqual(at("const how = 'The agent is usually back within a minute.';"), []);
});

test('a sentence that holds the constant passes, and so does a number that is no limit', () => {
  assert.deepEqual(at(`const wrong = \`At most \${NAME_MAX} characters\`;`), []);
  assert.deepEqual(at("const wrong = 'Split weights must add up to 100';"), []);
  assert.deepEqual(at("const wrong = 'Pick at least 1 project, and 24 hours to start with';"), []);
  assert.deepEqual(
    at("const how = 'The relay goes over HTTP/2, and the message above 1 line';"),
    [],
  );
});

test('a test may type the number it expects, and a prompt how much to write', () => {
  assert.deepEqual(
    at("expect(message).toBe('At most 20');", 'apps/api/src/a/__tests__/a.spec.ts'),
    [],
  );
  assert.deepEqual(
    at("const ask = 'At most 3 lines.';", 'apps/api/src/a/domain/prompts/ask.ts'),
    [],
  );
});
