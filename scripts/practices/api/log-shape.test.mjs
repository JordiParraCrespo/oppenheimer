import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './log-shape.mjs';

const HANDLER = 'apps/api/src/automations/commands/send-due/send-due.command-handler.ts';
const at = (text, path = HANDLER) => linesIn(practice, path, text);
const caught = (line) => `try { run(); } catch (error) {\n  ${line}\n}`;

test('prose is a hit however it is put together', () => {
  assert.deepEqual(at(`this.logger.log('Saved', { id });`), [1]);
  assert.deepEqual(at(`this.logger.log(\`Saved \${id}\`);`), [1]);
  assert.deepEqual(at(`logger.warn('Saved ' + id);`), [1]);
  assert.deepEqual(at(`new Logger(Job.name).warn(parts.join(' '));`), [1]);
  assert.deepEqual(at(`const line = \`Saved \${id}\`;\nthis.logger.log(line);`), [2]);
  assert.deepEqual(at(`this.logger.log({ message: 'Saved', id });`), []);
  assert.deepEqual(at('this.logger.warn(runRefusedLog({ runId }));'), []);
});

test('a message with a value in it cannot be searched for, and one with a constant can', () => {
  assert.deepEqual(at(`this.logger.warn({ message: \`Run \${id} failed\` });`), [1]);
  assert.deepEqual(at(`this.logger.warn({ message: \`Under \${MIN_LENGTH} characters\` });`), []);
});

test("an error's own text, straight or through a name", () => {
  assert.deepEqual(at(caught(`this.logger.warn({ message: 'x', error: error.message });`)), [2]);
  assert.deepEqual(at(caught(`this.logger.error({ message: 'x' }, error.stack);`)), [2]);
  assert.deepEqual(at(caught(`this.logger.error({ message: 'x', error });`)), [2]);
  const named = `const why = error instanceof Error ? error.message : String(error);
  this.logger.warn({ message: 'x', why });`;
  assert.deepEqual(at(caught(named)), [3]);
});

test('loggedError, a builder that takes the error and its code are the way', () => {
  assert.deepEqual(
    at(caught(`this.logger.warn({ message: 'x', error: loggedError(error) });`)),
    [],
  );
  assert.deepEqual(at(caught(`this.logger.error({ message: 'x' }, loggedStack(error));`)), []);
  assert.deepEqual(at(caught('this.logger.warn(noPolishLog({ id, error }));')), []);
  assert.deepEqual(at(caught(`this.logger.warn({ message: 'x', code: error.code });`)), []);
});

test('the text a failed row keeps is not the log line that shares its name', () => {
  const text = `const message = error.message;
  await this.store.markFailed(id, message);
  this.logger.error({ message: 'x', error: loggedError(error) });`;
  assert.deepEqual(at(caught(text)), []);
});

test('something private by its name, in the record or in a builder', () => {
  const names = ['displayName', 'firstName', 'lastName'];
  const addresses = ['mail', 'emails', 'emailAddress', 'recipients', 'phone', 'phoneNumber'];
  const keys = ['headers', 'cookies', 'authorization', 'password', 'secret', 'token', 'apiKey'];
  const words = ['prompt', 'body', 'text', 'content', 'html', 'transcript', 'answer', 'rawBody'];
  for (const name of [...names, ...addresses, ...keys, ...words]) {
    assert.deepEqual(at(`this.logger.log({ message: 'x', ${name} });`), [1], name);
  }
  assert.deepEqual(at(`this.logger.log({ message: 'x', who: user.email });`), [1]);
  assert.deepEqual(at(`this.logger.log({ message: 'x', chars: message.text.length });`), []);
  assert.deepEqual(at(`this.logger.log({ message: 'x', tokenId: token.id });`), []);
  const builder = 'apps/api/src/automations/application/run-log.factory.ts';
  assert.deepEqual(at(`return { message: 'x', prompt: fields.prompt };`, builder), [1]);
  assert.deepEqual(at(`const LEVELS = { email: 'warn' };`, builder), []);
});

test('what a request was asked with, and not the path alone or the text of a statement', () => {
  const logged = (field) => at(`this.logger.warn({ message: 'x', ${field} });`);
  for (const field of ['url: request.originalUrl', 'asked: req.query', 'route: this.request.url'])
    assert.deepEqual(logged(field), [1], field);
  for (const field of ['path: request.path', 'query', 'url: found.url'])
    assert.deepEqual(logged(field), [], field);
});

test('a line printed to the console is a hit, but in what a person runs in a terminal', () => {
  assert.deepEqual(at('console.log({ taskId });'), [1]);
  assert.deepEqual(at("console.error('Failed', error);"), [1]);
  for (const run of ['database/seed.ts', 'generate-openapi.ts'])
    assert.deepEqual(at("console.log('Done');", `apps/api/src/${run}`), [], run);
  assert.deepEqual(at("console.warn('x');", 'packages/backend/i18n/src/translator.ts'), []);
});
