import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { ormRepositoryFake } from '../../../__tests__/store-fakes.spec-support';
import { UserOrmEntity } from '../../../users/database/user.orm-entity';
import { MemberOrmEntity } from '../member.orm-entity';
import { MemberRepository } from '../member.repository';

/** A query builder that records what it was asked and answers `row`. */
function builderAnswering(row: unknown) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['innerJoin', 'select', 'addSelect', 'where', 'andWhere']) {
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    };
  }
  builder.getRawOne = vi.fn().mockResolvedValue(row);
  return { builder, calls };
}

/** The repository whose one members query is `builder`; the accounts are never read. */
function repositoryOver(builder: object) {
  const members = ormRepositoryFake(MemberOrmEntity, {
    createQueryBuilder: vi.fn().mockReturnValue(builder),
  });
  return {
    repository: new MemberRepository(members, ormRepositoryFake(UserOrmEntity, {})),
    members,
  };
}

const row = {
  id: 'm1',
  organizationId: 'org-b',
  userId: 'u1',
  role: 'owner',
  createdAt: new Date('2026-09-27T00:00:00Z'),
  userName: 'Ada Lovelace',
  userEmail: 'ada@example.com',
  userImage: null,
  userFirstName: 'Ada',
  userLastName: 'Lovelace',
  userIsActive: true,
  userEmailVerified: true,
};

describe('MemberRepository.findMembership', () => {
  it('reads the member row in exactly that organization joined to its account, in one query', async () => {
    const { builder, calls } = builderAnswering(row);
    const { repository, members } = repositoryOver(builder);

    const found = await repository.findMembership(testId('org-b'), testId('u1'));

    expect(members.createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(calls).toContainEqual({
      method: 'where',
      args: ['member.organizationId = :organizationId', { organizationId: 'org-b' }],
    });
    expect(calls).toContainEqual({
      method: 'andWhere',
      args: ['member.userId = :userId', { userId: 'u1' }],
    });
    expect(found.unwrap()).toEqual({
      id: 'm1',
      organizationId: 'org-b',
      userId: 'u1',
      role: 'owner',
      createdAt: row.createdAt,
      user: {
        id: 'u1',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        image: null,
        firstName: 'Ada',
        lastName: 'Lovelace',
        isActive: true,
        emailVerified: true,
      },
    });
  });

  it('answers None for someone who is not a member there', async () => {
    const { builder } = builderAnswering(undefined);
    const { repository } = repositoryOver(builder);

    expect((await repository.findMembership(testId('org-b'), testId('u1'))).isNone()).toBe(true);
  });
});
