import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './undescribed-null.mjs';

const field = (options, type = 'string | null') =>
  linesIn(
    practice,
    'apps/api/src/automations/dtos/automation-run.response.dto.ts',
    `class AutomationRunResponseDto {\n  @ApiProperty(${options})\n  note!: ${type};\n}`,
  );
const described = (description) =>
  field(`{ type: String, nullable: true, description: '${description}' }`);

test('a field that can be null and has no description is a hit', () => {
  assert.deepEqual(field('{ type: String, nullable: true }'), [3]);
  assert.deepEqual(field('nullableEnum(SKIP_REASONS)', 'SkipReason | null'), [3]);
  assert.deepEqual(field('{ type: String }'), [3]);
});

test('a description that says what the field is, and not when it is null, is a hit', () => {
  assert.deepEqual(described('The note left with the mark.'), [3]);
  assert.deepEqual(described('What was written when it was.'), [3]);
  assert.deepEqual(described('The note, or null. Shown under the run.'), [3]);
});

test('a description that says when it is null passes', () => {
  assert.deepEqual(described('The note. Null until somebody writes one.'), []);
  assert.deepEqual(described('The note, or null when the mark has none.'), []);
  assert.deepEqual(described('For `failed`: what went wrong; otherwise null.'), []);
});

test('a description that says when there is one passes', () => {
  assert.deepEqual(described('The branch, once the session has one.'), []);
  assert.deepEqual(described('Set while the run is paused.'), []);
});

test('a field that is never null, or is described by a constant from elsewhere, is left alone', () => {
  assert.deepEqual(field('{ type: String }', 'string'), []);
  assert.deepEqual(field('{ type: String, nullable: true, description: NOTE_HELP }'), []);
});

const contract = (value) =>
  linesIn(
    practice,
    'packages/api-contracts/src/automations/automation-run.response.schema.ts',
    `export const runSchema = z.object({\n  note: ${value},\n});`,
  );

test('a nullable field of a contract is held to the same', () => {
  assert.deepEqual(contract('z.string().nullable()'), [2]);
  assert.deepEqual(
    contract("z.string().nullable().optional().meta({ description: 'The note.' })"),
    [2],
  );
  assert.deepEqual(
    contract("z.string().nullable().meta({ description: 'Null until somebody writes one.' })"),
    [],
  );
  assert.deepEqual(contract("z.string().meta({ description: 'The note.' })"), []);
});

test('an object that holds a nullable field is not nullable itself', () => {
  assert.deepEqual(contract('z.object({ at: z.array(z.string()) })'), []);
});
