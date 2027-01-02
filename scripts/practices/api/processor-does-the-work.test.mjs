import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './processor-does-the-work.mjs';

const PROCESSOR = 'apps/api/src/api-tokens/infrastructure/token-expiry.processor.ts';
const at = (text, path = PROCESSOR) => linesIn(practice, path, text);

test('paging a repository and writing for each row is one hit, on the outer loop', () => {
  const text = `do {
  const due = await this.tokens.findDue(after);
  for (const token of due) await this.emails.add(token);
  after = due.next;
} while (after);`;
  assert.deepEqual(at(text), [1]);
});

test('every other loop that waits is one too', () => {
  for (const loop of [
    'for await (const token of due) send(token);',
    'for (const id in due) await send(due[id]);',
    'for (let i = 0; i < due.length; i += 1) await send(due[i]);',
    'while (due.length > 0) await send(due.pop());',
  ])
    assert.deepEqual(at(loop), [1], loop);
  for (const method of ['map', 'flatMap', 'forEach', 'reduce']) {
    assert.deepEqual(at(`due.${method}(async (token) => { await send(token); });`), [1], method);
  }
});

test('a call on the repository is a use case too, in a loop or on its own', () => {
  const processor = (body, type = 'TokenRepositoryPort') =>
    at(`class A {
  constructor(private readonly tokens: ${type}) {}
  async process(job) {
    ${body}
  }
}`);
  assert.deepEqual(processor('return this.tokens.restageStalled(job.data.before);'), [4]);
  assert.deepEqual(processor('for (const id of ids) await this.tokens.expire(id);'), [4]);
  const purge = 'purgeInBatches((limit) => this.tokens.deleteBefore(cutoff, limit), retention)';
  assert.deepEqual(processor(`return ${purge};`), []);
  assert.deepEqual(processor('return this.tokens.renew(job.data);', 'TokenRenewalPort'), []);
});

test('dispatching a command and purging by age are what a processor does', () => {
  assert.deepEqual(at('await this.commandBus.execute(new SendRemindersCommand({ now }));'), []);
  assert.deepEqual(
    at('await purgeInBatches(limits, (size) => this.runs.purge(cutoff, size));'),
    [],
  );
});

test('a loop that waits for nothing only reads the job', () => {
  assert.deepEqual(at('for (const frame of job.data.frames) sizes.push(frame.length);'), []);
  assert.deepEqual(at('const ids = job.data.rows.map((row) => row.id);'), []);
});

test('the handler the loop moves to is not read', () => {
  const handler =
    'apps/api/src/api-tokens/commands/send-reminders/send-reminders.command-handler.ts';
  assert.deepEqual(at('for (const token of due) await this.emails.add(token);', handler), []);
});
