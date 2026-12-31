import type { BotId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { BotEntity, type BotProps } from '../domain/bot.entity';

/**
 * A bot as a repository answers it: `bot-1` of `org-1`, made by `owner-1`, on
 * Claude. A spec names only what its case turns on.
 */
export function storedBot(overrides: Partial<BotProps> & { id?: BotId } = {}): BotEntity {
  const { id = testId<BotId>('bot-1'), ...props } = overrides;
  return BotEntity.create({
    id,
    props: {
      organizationId: testId('org-1'),
      createdByUserId: testId('owner-1'),
      name: 'Ada',
      description: '',
      avatarColor: 'mint',
      groupId: null,
      position: 0,
      homeHostId: null,
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
      effort: null,
      permission: 'auto',
      learnAutomatically: true,
      urgentNoticesTo: null,
      ...props,
    },
  });
}
