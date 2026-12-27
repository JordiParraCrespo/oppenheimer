import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from './support/harness.mjs';
import practice from './undecorated-field.mjs';

test('a field of a DTO with no decorator is a hit, and one of any other class is none', () => {
  const field = (decorator, file = 'admin/dtos/user.response.dto.ts') =>
    linesIn(
      practice,
      `apps/api/src/${file}`,
      `class UserResponseDto {\n  ${decorator}\n  id!: string;\n}`,
    );
  assert.deepEqual(field(''), [3]);
  assert.deepEqual(field('@IsString()'), [3]);
  assert.deepEqual(field('@ApiProperty()'), []);
  assert.deepEqual(field('@ApiHideProperty()'), []);
  assert.deepEqual(field('', 'admin/domain/user.entity.ts'), []);
});
