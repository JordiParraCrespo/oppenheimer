import { FakeClock, Time } from '@oppenheimer/backend-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { userSettingsRepositoryFake } from '../../../__tests__/profile-ports.spec-support';
import type { UserSettingsRepositoryPort } from '../../../database/user-settings.repository.port';
import { UserSettingsEntity } from '../../../domain/user-settings.entity';
import { UpdateUserSettingsCommand } from '../update-user-settings.command';
import { UpdateUserSettingsCommandHandler } from '../update-user-settings.command-handler';

const NOW = new Date('2027-01-01T12:00:00.000Z');

const COMMAND = new UpdateUserSettingsCommand({
  userId: testId('user-uuid'),
  theme: 'dark',
  locale: 'en',
  density: 'compact',
  weeklyDigest: false,
  productUpdates: true,
});

describe('UpdateUserSettingsCommandHandler', () => {
  let service: UpdateUserSettingsCommandHandler;
  let repo: Pick<UserSettingsRepositoryPort, 'edit'>;
  /** The account's row as the repository hands it to an edit: its own, or the defaults. */
  let stored: UserSettingsEntity;

  beforeEach(() => {
    stored = UserSettingsEntity.createDefault(testId('user-uuid'));
    repo = {
      edit: vi.fn(async (_userId, change) => {
        change(stored);
        return stored;
      }),
    };
    service = new UpdateUserSettingsCommandHandler(
      userSettingsRepositoryFake(repo),
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  it('replaces every preference the pane shows, and answers the account’s id', async () => {
    const id = await service.execute(COMMAND);

    expect(id).toBe('user-uuid');
    expect(repo.edit).toHaveBeenCalledWith('user-uuid', expect.any(Function));
    expect(stored.theme).toBe('dark');
    expect(stored.locale).toBe('en');
    expect(stored.density).toBe('compact');
    expect(stored.weeklyDigest).toBe(false);
    expect(stored.productUpdates).toBe(true);
    expect(stored.updatedAt).toEqual(NOW);
  });

  it('writes defaults back over saved non-default preferences', async () => {
    // The reset path: switching back to comfortable, or opting out of product
    // updates, must replace the saved value rather than leave it stuck.
    stored = UserSettingsEntity.create({
      id: testId('user-uuid'),
      props: {
        theme: 'light',
        locale: 'es',
        density: 'compact',
        weeklyDigest: true,
        productUpdates: true,
        claudeRemoteControl: false,
        attentionIdleSeconds: 60,
      },
    });

    await service.execute(
      new UpdateUserSettingsCommand({
        userId: testId('user-uuid'),
        theme: 'system',
        locale: 'es',
        density: 'comfortable',
        weeklyDigest: false,
        productUpdates: false,
      }),
    );

    expect(stored.density).toBe('comfortable');
    expect(stored.weeklyDigest).toBe(false);
    expect(stored.productUpdates).toBe(false);
  });
});
