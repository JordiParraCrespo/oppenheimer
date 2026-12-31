import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { roleGrantPolicyFake } from '../../../__tests__/roles-collaborators.spec-support';
import { roleRepositoryFake } from '../../../__tests__/roles-ports.spec-support';
import type { RoleRepositoryPort } from '../../../database/role.repository.port';
import { RoleEntity } from '../../../domain/role.entity';
import { RoleErrors } from '../../../domain/role.errors';
import { CreateRoleCommand } from '../create-role.command';
import { CreateRoleCommandHandler } from '../create-role.command-handler';

describe('CreateRoleCommandHandler', () => {
  let service: CreateRoleCommandHandler;
  let repo: Pick<RoleRepositoryPort, 'findOneByName' | 'insert'>;
  let policy: ReturnType<typeof roleGrantPolicyFake>;

  beforeEach(() => {
    repo = {
      findOneByName: vi.fn().mockResolvedValue(None),
      insert: vi.fn().mockResolvedValue(undefined),
    };
    policy = roleGrantPolicyFake({
      assertGrantable: async () => undefined,
      assertCanCreateGlobal: async () => undefined,
    });
    service = new CreateRoleCommandHandler(roleRepositoryFake(repo), policy);
  });

  it('creates a non-system role with its permissions', async () => {
    await service.execute(
      new CreateRoleCommand({
        name: 'editor',
        description: 'Can edit articles',
        permissions: [{ action: 'update', subject: 'Article' }],
        organizationId: testId('organization-1'),
      }),
    );

    // The name is unique within the active organization, and the role belongs to it.
    expect(repo.findOneByName).toHaveBeenCalledWith('editor', 'organization-1');
    expect(repo.insert).toHaveBeenCalledTimes(1);
    const created = vi.mocked(repo.insert).mock.calls[0][0] as RoleEntity;
    expect(created.name).toBe('editor');
    expect(created.isSystem).toBe(false);
    expect(created.organizationId).toBe('organization-1');
    expect(created.permissions).toHaveLength(1);
  });

  it('writes nothing when the author cannot grant the permissions', async () => {
    policy.assertGrantable.mockRejectedValue(
      Object.assign(new Error('no'), { code: RoleErrors.PERMISSION_NOT_GRANTABLE.code }),
    );

    await expect(
      service.execute(
        new CreateRoleCommand({
          name: 'escalator',
          permissions: [{ action: 'manage', subject: 'all' }],
          actorId: testId('user-1'),
          organizationId: testId('organization-1'),
        }),
      ),
    ).rejects.toMatchObject({ code: RoleErrors.PERMISSION_NOT_GRANTABLE.code });
    expect(policy.assertGrantable).toHaveBeenCalledWith(
      { id: 'user-1', role: undefined, organizationId: 'organization-1' },
      [{ action: 'manage', subject: 'all' }],
    );
    expect(repo.insert).not.toHaveBeenCalled();
  });

  it('throws NAME_TAKEN when a role with the same name exists', async () => {
    vi.mocked(repo.findOneByName).mockResolvedValue(
      Some(
        RoleEntity.create({
          id: 'role-1',
          props: {
            name: 'editor',
            description: null,
            isSystem: false,
            organizationId: null,
            permissions: [],
          },
        }),
      ),
    );

    await expect(
      service.execute(
        new CreateRoleCommand({
          name: 'editor',
          permissions: [],
          organizationId: testId('organization-1'),
        }),
      ),
    ).rejects.toMatchObject({ code: RoleErrors.NAME_TAKEN.code });
    expect(repo.insert).not.toHaveBeenCalled();
  });

  describe('with no organization', () => {
    it.each([
      ['undefined', undefined],
      ['null', null],
    ])('refuses a %s tenant rather than creating a global role', async (_label, organizationId) => {
      await expect(
        service.execute(
          new CreateRoleCommand({
            name: 'editor',
            permissions: [],
            actorId: testId('user-1'),
            organizationId,
          }),
        ),
      ).rejects.toMatchObject({ code: RoleErrors.ORGANIZATION_REQUIRED.code });
      expect(policy.assertCanCreateGlobal).not.toHaveBeenCalled();
      expect(repo.insert).not.toHaveBeenCalled();
    });

    it('creates a global role only when asked explicitly, checking manage all', async () => {
      await service.execute(
        new CreateRoleCommand({
          name: 'auditor',
          permissions: [],
          actorId: testId('user-1'),
          actorRole: 'admin',
          organizationId: null,
          global: true,
        }),
      );

      expect(policy.assertCanCreateGlobal).toHaveBeenCalledWith({
        id: 'user-1',
        role: 'admin',
        organizationId: null,
      });
      expect(repo.findOneByName).toHaveBeenCalledWith('auditor', null);
      const created = vi.mocked(repo.insert).mock.calls[0][0] as RoleEntity;
      expect(created.organizationId).toBeNull();
    });

    it('does not create a global role when the actor lacks manage all', async () => {
      policy.assertCanCreateGlobal.mockRejectedValue(
        Object.assign(new Error('no'), { code: RoleErrors.PERMISSION_NOT_GRANTABLE.code }),
      );

      await expect(
        service.execute(
          new CreateRoleCommand({
            name: 'auditor',
            permissions: [],
            actorId: testId('user-1'),
            organizationId: null,
            global: true,
          }),
        ),
      ).rejects.toMatchObject({ code: RoleErrors.PERMISSION_NOT_GRANTABLE.code });
      expect(repo.insert).not.toHaveBeenCalled();
    });

    it('never creates a global role inside an organization, whatever `global` says', async () => {
      await service.execute(
        new CreateRoleCommand({
          name: 'editor',
          permissions: [],
          organizationId: testId('organization-1'),
          global: true,
        }),
      );

      expect(policy.assertCanCreateGlobal).not.toHaveBeenCalled();
      const created = vi.mocked(repo.insert).mock.calls[0][0] as RoleEntity;
      expect(created.organizationId).toBe('organization-1');
    });
  });
});
