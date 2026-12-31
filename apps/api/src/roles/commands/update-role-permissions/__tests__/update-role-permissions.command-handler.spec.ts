import { AppError, FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { roleGrantPolicyFake } from '../../../__tests__/roles-collaborators.spec-support';
import { roleRepositoryFake } from '../../../__tests__/roles-ports.spec-support';
import type { RoleRepositoryPort } from '../../../database/role.repository.port';
import { RoleEntity } from '../../../domain/role.entity';
import { RoleErrors } from '../../../domain/role.errors';
import { Permission } from '../../../domain/value-objects/permission.value-object';
import { UpdateRolePermissionsCommand } from '../update-role-permissions.command';
import { UpdateRolePermissionsCommandHandler } from '../update-role-permissions.command-handler';

const NOW = new Date('2027-01-01T12:00:00.000Z');

const MANAGE_ALL = { action: 'manage', subject: 'all' } as const;

function makeRole({
  isSystem = false,
  permissions = [],
}: {
  isSystem?: boolean;
  permissions?: Permission[];
} = {}): RoleEntity {
  return RoleEntity.create({
    id: 'role-1',
    props: {
      name: 'admin',
      description: null,
      isSystem,
      organizationId: null,
      permissions,
    },
  });
}

describe('UpdateRolePermissionsCommandHandler', () => {
  let service: UpdateRolePermissionsCommandHandler;
  let repo: Pick<RoleRepositoryPort, 'findOneById' | 'edit'>;
  let role: RoleEntity;
  let policy: ReturnType<typeof roleGrantPolicyFake>;

  beforeEach(() => {
    role = makeRole();
    repo = {
      findOneById: vi.fn(async () => Some(role)),
      edit: vi.fn(async (_role, change) => {
        change(role);
        return Some(role);
      }),
    };
    policy = roleGrantPolicyFake({
      assertGrantable: async () => undefined,
      assertCanModify: async () => undefined,
    });
    service = new UpdateRolePermissionsCommandHandler(
      roleRepositoryFake(repo),
      policy,
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  const ACTOR = { id: 'actor-1', role: 'admin', organizationId: 'org-1' };

  function execute() {
    return service.execute(
      new UpdateRolePermissionsCommand({
        roleId: 'role-1',
        permissions: [MANAGE_ALL],
        actorId: testId('actor-1'),
        actorRole: 'admin',
        organizationId: testId('org-1'),
      }),
    );
  }

  // No privilege escalation: the author must hold every permission they put on
  // the role, so the policy is asked about the command's permissions.
  it('saves nothing when the actor cannot grant the permissions (ROLE_005)', async () => {
    policy.assertGrantable.mockRejectedValue(new AppError(RoleErrors.PERMISSION_NOT_GRANTABLE));

    await expect(execute()).rejects.toMatchObject({
      code: RoleErrors.PERMISSION_NOT_GRANTABLE.code,
    });
    expect(policy.assertGrantable).toHaveBeenCalledWith(ACTOR, [MANAGE_ALL]);
    expect(repo.edit).not.toHaveBeenCalled();
  });

  // No writing another tenant's or the platform's role: the policy is asked
  // about the role that was loaded, not the permissions.
  it('saves nothing when the actor cannot modify the loaded role (ROLE_006)', async () => {
    policy.assertCanModify.mockRejectedValue(new AppError(RoleErrors.CROSS_ORGANIZATION_ROLE));

    await expect(execute()).rejects.toMatchObject({
      code: RoleErrors.CROSS_ORGANIZATION_ROLE.code,
    });
    expect(policy.assertCanModify).toHaveBeenCalledWith(
      ACTOR,
      expect.objectContaining({ id: 'role-1' }),
    );
    expect(repo.edit).not.toHaveBeenCalled();
  });

  it('replaces the permission set on a custom role and returns its id', async () => {
    const id = await service.execute(
      new UpdateRolePermissionsCommand({
        roleId: 'role-1',
        permissions: [
          { action: 'read', subject: 'Article' },
          { action: 'update', subject: 'Article' },
        ],
      }),
    );

    expect(id).toBe('role-1');
    expect(role.updatedAt).toEqual(NOW);
    expect(role.permissions).toHaveLength(2);
    expect(repo.edit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'role-1' }),
      expect.any(Function),
    );
  });

  it('throws NOT_FOUND when the role does not exist', async () => {
    vi.mocked(repo.findOneById).mockResolvedValue(None);

    await expect(
      service.execute(
        new UpdateRolePermissionsCommand({
          roleId: 'missing',
          permissions: [],
        }),
      ),
    ).rejects.toMatchObject({ code: RoleErrors.NOT_FOUND.code });
    expect(repo.edit).not.toHaveBeenCalled();
  });

  it('throws ADMIN_LOCKOUT when stripping "manage all" from a full-access system role', async () => {
    role = makeRole({
      isSystem: true,
      permissions: [Permission.fromDefinition(MANAGE_ALL)],
    });

    await expect(
      service.execute(
        new UpdateRolePermissionsCommand({
          roleId: 'role-1',
          permissions: [{ action: 'read', subject: 'Article' }],
        }),
      ),
    ).rejects.toMatchObject({ code: RoleErrors.ADMIN_LOCKOUT.code });
    expect(role.hasFullAccess()).toBe(true);
  });

  it('keeps a full-access system role editable while "manage all" is retained', async () => {
    role = makeRole({
      isSystem: true,
      permissions: [Permission.fromDefinition(MANAGE_ALL)],
    });

    await service.execute(
      new UpdateRolePermissionsCommand({
        roleId: 'role-1',
        permissions: [MANAGE_ALL, { action: 'read', subject: 'Article' }],
      }),
    );

    expect(role.permissions).toHaveLength(2);
    expect(repo.edit).toHaveBeenCalledTimes(1);
  });

  it('lets a non-system role drop "manage all" without triggering the lockout guard', async () => {
    role = makeRole({
      isSystem: false,
      permissions: [Permission.fromDefinition(MANAGE_ALL)],
    });

    await service.execute(
      new UpdateRolePermissionsCommand({
        roleId: 'role-1',
        permissions: [{ action: 'read', subject: 'Article' }],
      }),
    );

    expect(role.hasFullAccess()).toBe(false);
    expect(repo.edit).toHaveBeenCalledTimes(1);
  });
});
