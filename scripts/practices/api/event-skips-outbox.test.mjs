import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './event-skips-outbox.mjs';

const HANDLER = 'apps/api/src/github/commands/handle-webhook/handle-webhook.command-handler.ts';
const at = (text, path = HANDLER) => linesIn(practice, path, text);

test('an emitter given to anything but the outbox', () => {
  assert.deepEqual(at('class H { constructor(private readonly events: EventEmitter2) {} }'), [1]);
  assert.deepEqual(at('class H {\n  @Inject() private readonly events: EventEmitter2;\n}'), [2]);
  assert.deepEqual(at('class H { constructor(private readonly events: EventBus) {} }'), [1]);
  assert.deepEqual(at('class H { constructor(private readonly commands: CommandBus) {} }'), []);
});

test('the relay emits what was staged, and a listener only listens', () => {
  const relay = 'apps/api/src/outbox/infrastructure/outbox-relay.adapter.ts';
  assert.deepEqual(at('class R { constructor(private readonly e: EventEmitter2) {} }', relay), []);
  assert.deepEqual(at('class L { @OnEvent(Deleted.name) on(event: DeletedEvent) {} }'), []);
});

const LISTENER =
  'apps/api/src/hosts/application/event-handlers/host-registered.domain-event-handler.ts';
const PROCESSOR = 'apps/api/src/queue/infrastructure/email.processor.ts';
const given = (type, path) => at(`class A { constructor(private readonly a: ${type}) {} }`, path);

test('a queue given to a use case, whose job is lost between the write and the queue', () => {
  assert.deepEqual(given('Queue'), [1]);
  assert.deepEqual(given('Queue<HostJob>'), [1]);
  assert.deepEqual(given('Queue', 'apps/api/src/hosts/application/host-jobs.resolver.ts'), [1]);
  assert.deepEqual(
    given('Queue', 'apps/api/src/hosts/queries/find-host/find-host.query-handler.ts'),
    [1],
  );
});

test('a listener that runs again, a processor and an adapter have their queue', () => {
  assert.deepEqual(given('Queue', LISTENER), []);
  assert.deepEqual(given('Queue', PROCESSOR), []);
  assert.deepEqual(given('QueueMetricsPort'), []);
});

test('an email leaves through the mail queue alone', () => {
  assert.deepEqual(given('EmailService'), [1]);
  assert.deepEqual(given('EmailService', LISTENER), [1]);
  assert.deepEqual(given('EmailService', PROCESSOR), []);
});

test('the relay is woken by the transaction that staged, and never by hand', () => {
  const calls = (line) => at(`class R {\n  async save() {\n    ${line}\n  }\n}`);
  assert.deepEqual(calls('this.outbox.wake();'), [3]);
  assert.deepEqual(calls('this.outboxService.wake();'), [3]);
  assert.deepEqual(calls('await this.outbox.transaction(write);'), []);
  assert.deepEqual(calls('await this.channel.wake({ bot });'), []);
});

test('what is staged wakes the relay only in the transaction of the outbox', () => {
  const inside = (opener, line) =>
    at(`class R {
  save() { return ${opener}(async (manager) => {
    ${line}
  }); }
  private write(manager) { return this.outbox.stageEvents(manager, note.domainEvents); }
  private lock(manager) { return manager.query(LOCK); }
  private apart() { return this.outbox.transaction((own) => this.outbox.stageJob(own, job)); }
}`);
  const staging = [
    'await this.outbox.stageEvents(manager, note.domainEvents);',
    'await this.outbox.stageJob(manager, job);',
    'await this.outbox.stageJobs(manager, jobs);',
    'await this.write(manager).then(done);',
    'await stageTurn(manager, this.outbox, turn);',
    'await manager.transaction(async (inner) => this.outbox.stageJob(inner, job));',
  ];
  const others = [
    'await this.lock(manager);',
    'await lockTurn(manager, this.turns);',
    'await this.apart();',
    'await manager.save(note);',
  ];
  for (const line of staging) {
    assert.deepEqual(inside('this.dataSource.transaction', line), [3], line);
    assert.deepEqual(inside('this.notes.manager\n.transaction', line), [4], line);
    for (const right of [
      'outbox.transaction',
      'outbox.writeWithEvents',
      'mailOutboxService.transaction',
    ]) {
      assert.deepEqual(inside(`this.${right}`, line), [], `${right}: ${line}`);
    }
  }
  for (const line of others)
    assert.deepEqual(inside('this.dataSource.transaction', line), [], line);
});
