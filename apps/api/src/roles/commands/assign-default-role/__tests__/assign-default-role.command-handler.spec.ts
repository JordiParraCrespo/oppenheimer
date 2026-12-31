import { AppError } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  roleRepositoryFake,
  userRoleRepositoryFake,
} from '../../../__tests__/roles-ports.spec-support';
import type { RoleRepositoryPort } from '../../../database/role.repository.port';
import type { UserRoleRepositoryPort } from '../../../database/user-role.repository.port';
import { RoleErrors } from '../../../domain/role.errors';
import { AssignDefaultRoleCommand } from '../assign-default-role.command';
import { AssignDefaultRoleCommandHandler } from '../assign-default-role.command-handler';

const command = new AssignDefaultRoleCommand({ userId: testId('user-uuid') });

describe('AssignDefaultRoleCommandHandler', () => {
  let service: AssignDefaultRoleCommandHandler;
  let roles: Pick<RoleRepositoryPort, 'findOneByName'>;
  let userRoles: Pick<UserRoleRepositoryPort, 'assignRoleToUser' | 'setRolesForUser'>;

  beforeEach(() => {
    roles = { findOneByName: vi.fn().mockResolvedValue(Some({ id: 'user-role-uuid' })) };
    userRoles = {
      assignRoleToUser: vi.fn().mockResolvedValue(undefined),
      setRolesForUser: vi.fn().mockResolvedValue(undefined),
    };
    service = new AssignDefaultRoleCommandHandler(
      roleRepositoryFake(roles),
      userRoleRepositoryFake(userRoles),
    );
  });

  it('grants the default `user` role globally', async () => {
    await service.execute(command);

    expect(roles.findOneByName).toHaveBeenCalledWith('user', null);
    expect(userRoles.assignRoleToUser).toHaveBeenCalledWith('user-uuid', 'user-role-uuid', null);
  });

  it('never replaces the roles the account already holds', async () => {
    await service.execute(command);

    // `setRolesForUser` replaces a scope wholesale, which for a seeded admin
    // signing up would drop the elevation it was just given. The grant has to
    // be additive.
    expect(userRoles.setRolesForUser).not.toHaveBeenCalled();
  });

  it('is a no-op the second time, because the grant is', async () => {
    await service.execute(command);
    await service.execute(command);

    // The adapter inserts with `ON CONFLICT DO NOTHING`, so repeating the
    // command cannot fail — sign-up and the seed both run it for one account.
    expect(userRoles.assignRoleToUser).toHaveBeenCalledTimes(2);
  });

  it('reports a missing system role as a deployment fault, not a 404', async () => {
    vi.mocked(roles.findOneByName).mockResolvedValue(None);

    const error = await service.execute(command).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(RoleErrors.SYSTEM_ROLE_MISSING.code);
    expect((error as AppError).getStatus()).toBe(500);
    expect(userRoles.assignRoleToUser).not.toHaveBeenCalled();
  });
});
