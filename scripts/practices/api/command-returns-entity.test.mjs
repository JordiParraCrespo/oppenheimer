import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './command-returns-entity.mjs';

const HANDLER = 'apps/api/src/projects/commands/create-project/create-project.command-handler.ts';
const COMMAND = 'apps/api/src/projects/commands/create-project/create-project.command.ts';
const at = (text, path = HANDLER) => linesIn(practice, path, text);
const executing = (type) => `class H { async execute(command: C): Promise<${type}> {} }`;

test('an entity, alone or among others, never comes back from a command', () => {
  assert.deepEqual(at(executing('ProjectEntity')), [1]);
  assert.deepEqual(at(executing('{ project: ProjectEntity; created: boolean }')), [1]);
});

test('an entity inside the named result is the same answer', () => {
  for (const name of ['RestoreResult', 'RestoreOutcome', 'RestoreAnswer', 'RestoreResponse']) {
    assert.deepEqual(at(`interface ${name} { project: ProjectEntity }`, COMMAND), [1], name);
  }
  const either = 'export type RestoreOutcome = { project: ProjectEntity } | { refused: string };';
  assert.deepEqual(at(either, COMMAND), [1]);
});

test('an id, nothing, or what no query can read back', () => {
  assert.deepEqual(at(executing('AggregateID')), []);
  assert.deepEqual(at(executing('void')), []);
  assert.deepEqual(at(executing('{ sessionId: string; hints: string[] }')), []);
  assert.deepEqual(at('interface MintResult { token: PairingTokenEntity; command: string }'), []);
});

test('what a command is given, a helper of the handler and a query are not its answer', () => {
  assert.deepEqual(at('export interface MoveProps { project: ProjectEntity }', COMMAND), []);
  assert.deepEqual(at('class H { private load(): Promise<ProjectEntity> {} }'), []);
  const query = 'apps/api/src/projects/queries/find-project/find-project.query-handler.ts';
  assert.deepEqual(at(executing('ProjectEntity'), query), []);
});
