import { describe, expect, it } from 'vitest';
import {
  createRoleSchema,
  roleEditorSchema,
  roleResponseSchema,
  updateRolePermissionsSchema,
  updateRoleSchema,
} from '../role.schema.js';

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
    ['roleEditorSchema', roleEditorSchema],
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
    expect(roleResponseSchema.shape.permissions.parse([rule])).toEqual([rule]);
  });
});
