import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './hand-written-response.mjs';

const response = (code, path = 'apps/api/src/projects/dtos/project.response.dto.ts') =>
  linesIn(practice, path, code);

test('a response class with fields of its own is a hit', () => {
  assert.deepEqual(response('export class ADto {\n  @ApiProperty()\n  id!: string;\n}'), [1]);
  assert.deepEqual(response('export class ADto extends PaginatedResponseDto(BDto) {}'), [1]);
});

test('a field added to a class over a schema is a hit', () => {
  assert.deepEqual(
    response('export class ADto extends createZodDto(aSchema) {\n  id!: string;\n}'),
    [1],
  );
});

test('a class over a schema passes, and so does a class that is no response', () => {
  assert.deepEqual(response('export class ADto extends createZodDto(aSchema) {}'), []);
  assert.deepEqual(
    response('class A {\n  id!: string;\n}', 'apps/api/src/projects/domain/a.ts'),
    [],
  );
});
