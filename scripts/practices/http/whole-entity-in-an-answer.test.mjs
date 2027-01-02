import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn, saidIn } from '../support/harness.mjs';
import practice from './whole-entity-in-an-answer.mjs';

const MAPPER = 'apps/api/src/projects/dtos/project-response.mapper.ts';
const mapping = (...lines) =>
  `export class M {\n  toResponse(entity) {\n${lines.join('\n')}\n  }\n}`;

test('an answer that takes all of an entity at once is a hit, spread or assigned', () => {
  const spread = mapping('return { ...entity.getProps(), id: entity.id };');
  assert.deepEqual(saidIn(practice, { [MAPPER]: spread }), ['`entity.getProps()`']);
  for (const line of [
    'return Object.assign(new ProjectResponseDto(), entity.getProps());',
    'const props = entity.getProps();',
    'return entity.toObject();',
  ])
    assert.deepEqual(linesIn(practice, MAPPER, mapping(line)), [3], line);
});

test('one that names its fields is not', () => {
  const named = mapping(
    'dto.name = entity.name;',
    'dto.hosts = entity.hosts.map((h) => ({ ...h }));',
  );
  assert.deepEqual(linesIn(practice, MAPPER, named), []);
});

test('a row has all of them, so its mapper may ask for them', () => {
  const rows = 'apps/api/src/projects/database/project.mapper.ts';
  assert.deepEqual(linesIn(practice, rows, mapping('return { ...entity.getProps() };')), []);
});
