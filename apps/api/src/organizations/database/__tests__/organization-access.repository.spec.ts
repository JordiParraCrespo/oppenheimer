import type { OrganizationId } from '@oppenheimer/shared';
import { Not } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { outboxServiceFake } from '../../../__tests__/platform-fakes.spec-support';
import { entityManagerFake } from '../../../__tests__/store-fakes.spec-support';
import { sessionSelectionRepositoryFake } from '../../../auth/__tests__/auth-ports.spec-support';
import { accessGrantRepositoryFake } from '../../../authz/__tests__/authz-ports.spec-support';
import { userRoleRepositoryFake } from '../../../roles/__tests__/roles-ports.spec-support';
import { OrganizationAccessRepository } from '../organization-access.repository';

function repositoryWith(fallback: { organizationId: OrganizationId } | null) {
  const manager = entityManagerFake({
    findOne: vi.fn().mockResolvedValue(fallback),
  });
  const outbox = outboxServiceFake({
    transaction: (work) => work(manager),
    stageEvents: async () => undefined,
  });
  vi.spyOn(outbox, 'transaction');
  const userRoles = { setRolesForUser: vi.fn().mockResolvedValue(undefined) };
  const grants = accessGrantRepositoryFake({ deleteForUser: async () => undefined });
  const sessions = sessionSelectionRepositoryFake({ moveFrom: async () => undefined });
  const repository = new OrganizationAccessRepository(
    userRoleRepositoryFake(userRoles),
    grants,
    sessions,
    outbox,
  );
  return { repository, manager, outbox, userRoles, grants, sessions };
}

describe('OrganizationAccessRepository.revokeFor', () => {
  it('takes the roles, grants and session selection in one transaction', async () => {
    const { repository, manager, outbox, userRoles, grants, sessions } = repositoryWith(null);

    await repository.revokeFor(testId('u1'), testId('org1'));

    expect(outbox.transaction).toHaveBeenCalledOnce();
    // Each module writes its own table, on this transaction's manager.
    expect(userRoles.setRolesForUser).toHaveBeenCalledWith('u1', [], 'org1', manager);
    expect(grants.deleteForUser).toHaveBeenCalledWith('org1', 'u1', manager);
    expect(sessions.moveFrom).toHaveBeenCalledWith('u1', 'org1', null, manager);
  });

  // Staged on the revocation's own transaction: a listener that revokes the
  // person's pinned tokens hears of every ended membership, and of none that
  // rolled back.
  it('stages the ended membership on the outbox, in the same transaction', async () => {
    const { repository, manager, outbox } = repositoryWith(null);

    await repository.revokeFor(testId('u1'), testId('org1'));

    expect(outbox.stageEvents).toHaveBeenCalledWith(manager, [
      expect.objectContaining({ aggregateId: 'org1', userId: 'u1' }),
    ]);
    expect(outbox.stageEvents.mock.calls[0][1][0].constructor.name).toBe(
      'MembershipEndedDomainEvent',
    );
  });

  it('moves a session to the organization joined first, never the one being left', async () => {
    const { repository, manager, sessions } = repositoryWith({
      organizationId: testId('org-first'),
    });

    await repository.revokeFor(testId('u1'), testId('org1'));

    expect(manager.findOne).toHaveBeenCalledWith(expect.anything(), {
      // Excluded by id, not by trusting Better Auth's delete to have landed.
      where: { userId: 'u1', organizationId: Not('org1') },
      order: { createdAt: 'ASC' },
    });

    expect(sessions.moveFrom).toHaveBeenCalledWith('u1', 'org1', 'org-first', manager);
  });
});
