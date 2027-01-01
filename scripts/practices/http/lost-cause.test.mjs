import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './lost-cause.mjs';

const at = (text) =>
  linesIn(
    { ...practice, id: 'lost-cause' },
    'apps/api/src/hosts/infrastructure/seal.gateway.ts',
    text,
  );
const caught = (body, binding = '(error) ') => at(`try { open(); } catch ${binding}{\n${body}\n}`);

test('an error raised in a catch without the one it caught is a hit', () => {
  assert.deepEqual(caught("throw new HostGoneError({ detail: 'gone' });"), [2]);
  assert.deepEqual(caught('throw new HostGoneError();', ''), [2]);
  assert.deepEqual(caught('throw isLate(error) ? new HostLateError() : error;'), [2]);
  assert.deepEqual(caught('throw known(error) ?? new HostGoneError();'), [2]);
  assert.deepEqual(caught('throw known(error) || new HostGoneError();'), [2]);
});

test('its words alone are not the error: the stack and the class are gone', () => {
  assert.deepEqual(caught('throw new HostGoneError({ detail: error.message });'), [2]);
  assert.deepEqual(caught('throw refused(describeError(error));'), [2]);
});

test('a rejection a promise catches is caught too', () => {
  assert.deepEqual(at('await find().catch(() => {\n  throw refusal();\n});'), [2]);
  assert.deepEqual(at('await find().catch((error) => {\n  throw refusal(error);\n});'), []);
});

test('passed on as the cause, as an argument, or thrown again, it is kept', () => {
  assert.deepEqual(caught('throw new HostGoneError({ detail, cause: error });'), []);
  assert.deepEqual(caught('throw new HostGoneError({ cause });', '(cause) '), []);
  assert.deepEqual(caught("throw new ArgumentInvalidException('Not a key', error as Error);"), []);
  assert.deepEqual(caught('throw error instanceof GoneError ? error : new StoreError(error);'), []);
});

test('logged in the same catch, it is kept: a cause would log it twice', () => {
  const logged = 'this.logger.error({ message, error: loggedError(error) });';
  assert.deepEqual(caught(`${logged}\nthrow new HostGoneError();`), []);
  assert.deepEqual(caught("this.logger.error('gone');\nthrow new HostGoneError();"), [3]);
});

test('a job put back on its queue is not a failure, nor is a throw in a function the catch hands on', () => {
  assert.deepEqual(caught('await job.moveToDelayed(at, token);\nthrow new DelayedError();'), []);
  assert.deepEqual(caught('retry(() => {\n  throw new HostGoneError();\n});'), []);
});
