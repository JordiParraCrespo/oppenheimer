import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { outboxServiceFake } from '../../../__tests__/platform-fakes.spec-support';
import { entityManagerFake, ormRepositoryFake } from '../../../__tests__/store-fakes.spec-support';
import { UserSettingsEntity } from '../../domain/user-settings.entity';
import { ProfileMapper } from '../profile.mapper';
import { UserSettingsOrmEntity } from '../user-settings.orm-entity';
import { UserSettingsRepository } from '../user-settings.repository';

/** The adapter over a stubbed ORM repository and an outbox that runs the write as given. */
function harness() {
  const orm = ormRepositoryFake(UserSettingsOrmEntity, {
    findOneBy: vi.fn().mockResolvedValue(null),
    delete: vi.fn().mockResolvedValue({ affected: 1 }),
  });
  const manager = entityManagerFake({ getRepository: () => orm });
  const repository = new UserSettingsRepository(
    orm,
    new ProfileMapper(),
    outboxServiceFake({
      transaction: (work) => work(manager),
      stageEvents: async () => undefined,
    }),
  );
  return { repository, orm };
}

describe('UserSettingsRepository', () => {
  it('looks a row up by its userId key', async () => {
    const { repository, orm } = harness();

    const found = await repository.findOneById('user-1');

    expect(found.isNone()).toBe(true);
    expect(orm.findOneBy).toHaveBeenCalledWith({ userId: 'user-1' });
  });

  it('deletes by its userId key', async () => {
    const { repository, orm } = harness();

    await expect(
      repository.delete(UserSettingsEntity.createDefault(testId('user-1'))),
    ).resolves.toBe(true);
    expect(orm.delete).toHaveBeenCalledWith({ userId: 'user-1' });
  });
});
