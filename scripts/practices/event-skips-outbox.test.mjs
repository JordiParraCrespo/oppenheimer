import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './event-skips-outbox.mjs';
import { linesIn } from './support/harness.mjs';

const HANDLER = 'apps/api/src/github/commands/handle-webhook/handle-webhook.command-handler.ts';
const at = (text, path = HANDLER) => linesIn(practice, path, text);

test('an emitter given to anything but the outbox', () => {
  assert.deepEqual(at('class H { constructor(private readonly events: EventEmitter2) {} }'), [1]);
  assert.deepEqual(at('class H {\n  @Inject() private readonly events: EventEmitter2;\n}'), [2]);
});

test('the relay emits what was staged, and a listener only listens', () => {
  const relay = 'apps/api/src/outbox/infrastructure/outbox-relay.adapter.ts';
  assert.deepEqual(at('class R { constructor(private readonly e: EventEmitter2) {} }', relay), []);
  assert.deepEqual(at('class L { @OnEvent(Deleted.name) on(event: DeletedEvent) {} }'), []);
});
