import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { BotEntity } from '../domain/bot.entity';
import { BotGroupEntity } from '../domain/sidebar/bot-group.entity';
import { BotGroupResponseMapper } from '../dtos/bot-group-response.mapper';
import { BotResponseMapper } from '../dtos/bot-response.mapper';

const BOT = BotEntity.create({
  id: testId('bot-1'),
  props: {
    organizationId: testId('org-1'),
    createdByUserId: testId('owner-1'),
    name: 'Ada',
    description: '',
    avatarColor: 'mint',
    groupId: null,
    position: 0,
    homeHostId: null,
    provider: 'glm',
    model: null,
    effort: null,
    permission: 'auto',
    learnAutomatically: true,
    urgentNoticesTo: null,
  },
});
const GROUP = BotGroupEntity.createNew({ organizationId: testId('org-1'), name: 'Engineering' });

describe('a page of bots or of their groups', () => {
  // What breaks this: a client that pages is told there is one page, and never sees the later rows.
  it('counts its pages by the whole list, not by the rows it carries', () => {
    const meta = { total: 3, page: 2, limit: 1, totalPages: 3 };
    expect(
      new BotResponseMapper().toPageResponse({ items: [BOT], total: 3 }, 2, 1).meta,
    ).toMatchObject(meta);
    expect(
      new BotGroupResponseMapper().toPageResponse({ items: [GROUP], total: 3 }, 2, 1).meta,
    ).toMatchObject(meta);
  });
});
