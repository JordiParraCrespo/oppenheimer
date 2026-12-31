import type { PermissionDefinition } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { RoleEntity } from '../../domain/role.entity';
import { Permission } from '../../domain/value-objects/permission.value-object';
import { replaceRolePermissions } from '../role-permissions.policy';

const NOW = new Date('2027-01-01T12:00:00.000Z');

const FULL: PermissionDefinition = { action: 'manage', subject: 'all' };
const READ: PermissionDefinition = { action: 'read', subject: 'Project' };

const role = (isSystem: boolean, permissions: PermissionDefinition[]) =>
  RoleEntity.create({
    id: 'role-1',
    props: {
      name: 'admin',
      description: null,
      isSystem,
      organizationId: null,
      permissions: permissions.map((definition) => Permission.fromDefinition(definition)),
    },
  });

describe('replaceRolePermissions', () => {
  // Both role writes go through here: an admin who lost `manage all` could not undo it.
  it('refuses to take full access from a system role that has it, and changes nothing', () => {
    const admin = role(true, [FULL]);

    expect(() => replaceRolePermissions(admin, [READ], NOW)).toThrow(
      expect.objectContaining({ code: 'ROLE_004' }),
    );
    expect(admin.hasFullAccess()).toBe(true);
  });

  it('lets that role change while it keeps full access', () => {
    const admin = role(true, [FULL]);
    replaceRolePermissions(admin, [READ, FULL], NOW);
    expect(admin.permissions).toHaveLength(2);
  });

  it.each([
    ['a custom role lose full access', role(false, [FULL])],
    ['a system role that never had it change', role(true, [READ])],
  ])('lets %s', (_label, changed) => {
    replaceRolePermissions(changed, [READ], NOW);
    expect(changed.hasFullAccess()).toBe(false);
  });
});
