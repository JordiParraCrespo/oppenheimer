import { AppError } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { outboxServiceFake } from '../../../__tests__/platform-fakes.spec-support';
import { entityManagerFake, ormRepositoryFake } from '../../../__tests__/store-fakes.spec-support';
import { UserEntity } from '../../domain/user.entity';
import { UserErrors } from '../../domain/user.errors';
import { Email } from '../../domain/value-objects/email.value-object';
import { UserMapper } from '../user.mapper';
import { UserOrmEntity } from '../user.orm-entity';
import { UserRepository } from '../user.repository';

function user(): UserEntity {
  return UserEntity.create({
    id: testId('user-1'),
    props: {
      email: new Email({ value: 'ada@example.com' }),
      firstName: 'Ada',
      lastName: 'Lovelace',
      phone: null,
      jobTitle: null,
      username: null,
      avatarUrl: null,
      role: 'user',
      isActive: true,
      emailVerified: true,
      banned: false,
      banExpires: null,
    },
  });
}

function repositoryWhoseSaveFails(error: unknown): UserRepository {
  const orm = ormRepositoryFake(UserOrmEntity, {
    findOne: vi.fn().mockResolvedValue(new UserMapper().toPersistence(user())),
    save: vi.fn().mockRejectedValue(error),
  });
  const manager = entityManagerFake({ getRepository: () => orm });
  return new UserRepository(
    orm,
    new UserMapper(),
    outboxServiceFake({ transaction: (work) => work(manager) }),
  );
}

describe('UserRepository.edit', () => {
  it('turns the username unique violation into the catalog error', async () => {
    const violation = Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: 'UQ_user_username',
    });
    const repository = repositoryWhoseSaveFails(violation);

    const saving = repository.edit(testId('user-1'), () => undefined);

    await expect(saving).rejects.toBeInstanceOf(AppError);
    await expect(saving).rejects.toMatchObject({
      code: UserErrors.USERNAME_TAKEN.code,
      cause: violation,
    });
  });

  it('lets any other failure through unchanged', async () => {
    const failure = { code: '23505', constraint: 'UQ_user_email' };
    const repository = repositoryWhoseSaveFails(failure);

    await expect(repository.edit(testId('user-1'), () => undefined)).rejects.toBe(failure);
  });
});
