import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './listener-of-another-event.mjs';

const LISTENER =
  'apps/api/src/tasks/application/event-handlers/task-closed.domain-event-handler.ts';
const at = (text, path = LISTENER) => linesIn(practice, path, text);

test('a decorator that names another event than the method takes is one hit, on the decorator', () => {
  const text = `class TaskClosedDomainEventHandler {
  @OnEvent(TaskMovedDomainEvent.name, { suppressErrors: false })
  async handle(event: TaskClosedDomainEvent): Promise<void> {}
}`;
  assert.deepEqual(at(text), [2]);
});

test('a method that takes an event nothing calls it for is a hit', () => {
  const text = `class TaskClosedDomainEventHandler {
  async handle(event: TaskClosedDomainEvent): Promise<void> {}
}`;
  assert.deepEqual(at(text), [2]);
});

test('each event of a union needs a decorator of its own, a type of the file included', () => {
  const text = `type Change = TaskMovedDomainEvent | TaskClosedDomainEvent;
class TaskChangesDomainEventHandler {
  @OnEvent(TaskMovedDomainEvent.name, { suppressErrors: false })
  async handle(event: Change): Promise<void> {}
}`;
  assert.deepEqual(at(text), [4]);
  const closed =
    '  @OnEvent(TaskClosedDomainEvent.name, { suppressErrors: false })\n  async handle';
  assert.deepEqual(at(text.replace('  async handle', closed)), []);
});

test('a listener of its own event is not, nor a step it calls itself, nor a decorator of another kind', () => {
  const text = `class TaskClosedDomainEventHandler {
  @Traced(TaskBoard.name)
  @OnEvent(TaskClosedDomainEvent.name, { suppressErrors: false })
  async handle(event: Pick<TaskClosedDomainEvent, 'aggregateId'>): Promise<void> {}
  @OnEvent(TaskMovedDomainEvent.name, { suppressErrors: false })
  async refresh(): Promise<void> {}
  private async tell(event: TaskClosedDomainEvent, at: Date): Promise<void> {}
  toLine(title: string, at: Date): string { return title; }
}`;
  assert.deepEqual(at(text), []);
});

test('an aggregate that takes an event is no listener', () => {
  const text = 'class Task { apply(event: TaskClosedDomainEvent): void {} }';
  assert.deepEqual(at(text, 'apps/api/src/tasks/domain/task.entity.ts'), []);
});
