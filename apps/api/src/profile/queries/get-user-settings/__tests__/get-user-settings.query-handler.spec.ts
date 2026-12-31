import { DEFAULT_USER_SETTINGS } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { userSettingsRepositoryFake } from '../../../__tests__/profile-ports.spec-support';
import type { UserSettingsRepositoryPort } from '../../../database/user-settings.repository.port';
import { UserSettingsEntity } from '../../../domain/user-settings.entity';
import { GetUserSettingsQuery } from '../get-user-settings.query';
import { GetUserSettingsQueryHandler } from '../get-user-settings.query-handler';

describe('GetUserSettingsQueryHandler', () => {
  let repo: Pick<UserSettingsRepositoryPort, 'findOneById'>;
  let handler: GetUserSettingsQueryHandler;

  beforeEach(() => {
    repo = { findOneById: vi.fn().mockResolvedValue(None) };
    handler = new GetUserSettingsQueryHandler(userSettingsRepositoryFake(repo));
  });

  it('answers with the defaults when nothing is saved', async () => {
    const settings = await handler.execute(new GetUserSettingsQuery(testId('user-uuid')));

    expect(settings.userId).toBe('user-uuid');
    expect(settings.theme).toBe(DEFAULT_USER_SETTINGS.theme);
    expect(settings.locale).toBe(DEFAULT_USER_SETTINGS.locale);
    expect(settings.density).toBe(DEFAULT_USER_SETTINGS.density);
  });

  it('returns the saved record when there is one', async () => {
    const saved = UserSettingsEntity.create({
      id: testId('user-uuid'),
      props: {
        theme: 'dark',
        locale: 'en',
        density: 'compact',
        weeklyDigest: false,
        productUpdates: true,
        claudeRemoteControl: false,
        attentionIdleSeconds: 60,
      },
    });
    vi.mocked(repo.findOneById).mockResolvedValue(Some(saved));

    await expect(handler.execute(new GetUserSettingsQuery(testId('user-uuid')))).resolves.toBe(
      saved,
    );
  });
});
