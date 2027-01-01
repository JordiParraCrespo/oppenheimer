import { describe, expect, it } from 'vitest';
import { PLATFORM_ROLES } from '../../constants/index.js';
import {
  adminCreateUserSchema,
  banUserBodySchema,
  listUsersQuerySchema,
  setUserRoleBodySchema,
} from '../admin.schema.js';
import { heldAt, letters, limitsHeldBy } from './refused-at.spec-support.js';

describe('the roles an administrator may give', () => {
  it.each([...Object.values(PLATFORM_ROLES), [PLATFORM_ROLES.USER, PLATFORM_ROLES.ADMIN]])(
    'takes %s',
    (role) => {
      expect(setUserRoleBodySchema.parse({ role })).toEqual({ role });
    },
  );

  // Better Auth looks a role up on a plain object, so `constructor` passes its
  // own check, and an empty list is stored as a role of no name.
  it.each([
    ['a role of an organization', 'owner'],
    ['a name every object has', 'constructor'],
    ['several names in one string', 'user,admin'],
    ['no role at all', []],
    ['one unknown among known ones', ['user', 'root']],
  ])('refuses %s', (_, role) => {
    expect(setUserRoleBodySchema.safeParse({ role }).success).toBe(false);
    expect(adminCreateUserSchema.safeParse({ email: 'a@b.com', name: 'Ada', role }).success).toBe(
      false,
    );
  });
});

it('holds the reason of a ban, and a page of users, to their limits', () => {
  expect(limitsHeldBy(banUserBodySchema, (over) => ({ banReason: letters(500 + over) }))).toEqual(
    heldAt('banReason'),
  );
  expect(limitsHeldBy(listUsersQuerySchema, (over) => ({ limit: 100 + over }))).toEqual(
    heldAt('limit'),
  );
});
