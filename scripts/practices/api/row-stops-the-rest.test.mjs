import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './row-stops-the-rest.mjs';

const REMINDERS = 'apps/api/src/reminders';
const LISTENER = `${REMINDERS}/application/event-handlers/host-gone.domain-event-handler.ts`;

const hits = (files) => hitsIn({ ...practice, id: 'row-stops-the-rest' }, files);

/** The lines hit in a listener with this body, which starts on line 2, and this other method. */
const listening = (body, method = '') =>
  hits({ [LISTENER]: `class HostGone { async handle(event) {\n${body}\n}\n${method} }` }).map(
    (hit) => Number(hit.split(':').at(-1)),
  );

test('a loop that waits for each row with nothing to catch a failure is a hit, once when it is inside another', () => {
  const loop = 'for (const row of rows) await this.remind(row);';
  assert.deepEqual(listening(loop), [2]);
  assert.deepEqual(listening(`for (const rows of batches) {\n${loop}\n}`), [3]);
});

test('a `try` around the whole loop does not isolate a row', () => {
  const body =
    'try {\nfor (const row of rows) await this.remind(row);\n} catch (error) { failed(error); }';
  assert.deepEqual(listening(body), [3]);
});

test('a row is isolated where it is caught: in the loop, or in the method that takes it', () => {
  const caught = 'try { await this.sent(row); } catch (error) { failures.push(error); }';
  const loop = 'for (const row of rows) await this.remind(row);';
  assert.deepEqual(listening(`for (const row of rows) { ${caught} }`), []);
  assert.deepEqual(listening('for (const row of rows) await this.sent(row).catch(keep);'), []);
  assert.deepEqual(listening('for (const some of batches) await Promise.allSettled(some);'), []);
  assert.deepEqual(listening(loop, `async remind(row) { ${caught} }`), []);
});

test('rows written with one manager stand or fall together, and a loop that waits for nothing has none to lose', () => {
  assert.deepEqual(listening('for (const row of rows) await manager.save(row);'), []);
  assert.deepEqual(listening('for (const row of rows) names.push(row.name);'), []);
});

test('a transaction around the loop calls its manager what it likes, and one for each row keeps no two together', () => {
  const save = 'for (const row of rows) await this.rows.save(row, tx);';
  assert.deepEqual(listening(`await this.outbox.transaction(async (tx) => {\n${save}\n});`), []);
  const apart =
    'for (const row of rows) await this.outbox.transaction(async (tx) => this.rows.save(row, tx));';
  assert.deepEqual(listening(apart), [2]);
});

test('a command handler is a sweep when a scheduled processor sends its command', () => {
  const handler = `${REMINDERS}/commands/remind-due/remind-due.command-handler.ts`;
  const processor = (
    starting,
  ) => `import { RemindDueCommand } from '../commands/remind-due/remind-due.command';
class Processor { onApplicationBootstrap() { ${starting} } process() { return this.bus.execute(new RemindDueCommand()); } }`;
  const sentBy = (starting) => ({
    [`${REMINDERS}/infrastructure/reminders.processor.ts`]: processor(starting),
    [handler]:
      'class Remind { async execute() { for (const row of rows) await this.remind(row); } }',
  });
  assert.deepEqual(hits(sentBy("this.queue.upsertJobScheduler('remind', EVERY);")), [
    `${handler}:1`,
  ]);
  assert.deepEqual(hits(sentBy('')), []);
});

test('a reason above the loop excuses it', () => {
  const why = '// allow(row-stops-the-rest): the parts of one message go out in order';
  assert.deepEqual(listening(`${why}\nfor (const part of parts) await this.send(part);`), []);
});
