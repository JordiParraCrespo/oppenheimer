import { describe, expect, it } from 'vitest';
import {
  createRoleSchema,
  permissionSchema,
  ROLE_DESCRIPTION_MAX,
  updateRolePermissionsSchema,
  updateRoleSchema,
} from '../role.schema.js';
import { heldAt, letters, limitsHeldBy } from './refused-at.spec-support.js';

/**
 * Every way a role's rules are written refuses conditions the permission
 * engine ignores; reading a role saved before that still works. Which
 * conditions those are is `permissions/conditions.spec.ts`.
 */
describe('a role’s rules', () => {
  const rule = {
    action: 'read',
    subject: 'Session',
    inverted: true,
    conditions: { $or: [{ status: 'open' }] },
  };

  it.each([
    ['createRoleSchema', createRoleSchema],
    ['updateRoleSchema', updateRoleSchema],
    ['updateRolePermissionsSchema', updateRolePermissionsSchema],
  ])('%s refuses a deny written with $or, naming it', (_name, schema) => {
    const result = schema.safeParse({ name: 'reviewer', permissions: [rule] });

    expect(result.error?.issues).toMatchObject([
      { path: ['permissions', 0, 'conditions', '$or'], message: expect.stringContaining('$or') },
    ]);
  });

  it('are kept as sent when the engine supports them', () => {
    const permissions = [{ ...rule, conditions: { status: { $in: ['open'] } } }];

    expect(updateRolePermissionsSchema.parse({ permissions })).toEqual({ permissions });
  });

  it('can be read when they were saved before the check', () => {
    expect(permissionSchema.parse(rule)).toEqual(rule);
  });
});

it('holds a new role to its name and its description', () => {
  expect(
    limitsHeldBy(createRoleSchema, (over) => ({
      name: letters(50 + over),
      description: letters(ROLE_DESCRIPTION_MAX + over),
    })),
  ).toEqual(heldAt('name', 'description'));
});
