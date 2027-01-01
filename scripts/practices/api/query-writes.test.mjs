import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './query-writes.mjs';

const HANDLER = 'apps/api/src/calendar/queries/find-events/find-events.query-handler.ts';
const at = (text, path = HANDLER) => linesIn(practice, path, text);
const handler = (injected, line) => `class H {
  constructor(private readonly ${injected}) {}
  async execute() { ${line} }
}`;

test('a query that saves, or marks a row on the way, is a command', () => {
  const port = 'connections: ConnectionRepositoryPort';
  assert.deepEqual(at(handler(port, 'await this.connections.markRevoked(row);')), [3]);
  assert.deepEqual(at(handler(port, 'await this.connections.save(row);')), [3]);
  assert.deepEqual(at(handler(port, 'return this.connections.findAllOwn(scope);')), []);
});

test('a repository says its writes in many words, and some of them are reads elsewhere', () => {
  const asked = (type, method) =>
    at(handler(`rows: ${type}`, `return this.rows.${method}(scope);`)).length;
  for (const method of ['touchLastUsedAt', 'put', 'clear', 'setDefault', 'releaseHostClaim']) {
    assert.equal(asked('ApiTokenRepositoryPort', method), 1, method);
  }
  for (const method of ['syncStates', 'page', 'search', 'endedSince', 'settings']) {
    assert.equal(asked('PullRequestRepositoryPort', method), 0, method);
  }
  assert.equal(asked('WorkspaceEventBusPort', 'subscribe'), 0);
  assert.equal(asked('HostSettingsPort', 'set'), 0);
});

test('a command bus, a queue, the outbox or an emitter is of no use to a read', () => {
  for (const type of ['CommandBus', 'EventEmitter2', 'OutboxService', 'Queue']) {
    assert.deepEqual(at(handler(`given: ${type}`, 'return null;')), [2], type);
  }
  assert.deepEqual(at(handler('queries: QueryBus', 'return null;')), []);
});

test('a cache is filled by reading, and a name that only starts like a write is a read', () => {
  const cached = handler('kept: BranchCachePort', 'await this.kept.fill(key, rows);');
  assert.deepEqual(at(cached), []);
  const runs = 'runs: RunRepositoryPort';
  assert.deepEqual(at(handler(runs, 'return this.runs.updatedSince(at);')), []);
});

test('a command handler writes', () => {
  const command = 'apps/api/src/calendar/commands/revoke/revoke.command-handler.ts';
  const text = handler('connections: ConnectionRepositoryPort', 'this.connections.save(row);');
  assert.deepEqual(at(text, command), []);
});
