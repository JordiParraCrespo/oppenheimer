import { Duration } from '@oppenheimer/backend-core';
import type { OutboxService } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { outboxServiceFake } from '../../../__tests__/platform-fakes.spec-support';
import { entityManagerFake } from '../../../__tests__/store-fakes.spec-support';
import { CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { BOT_SKILL_REVIEW_DELAY_MS } from '../../domain/skills/bot-skill-review.policy';
import { OutboxBotSkillReviewsAdapter } from '../outbox-bot-skill-reviews.adapter';

describe('OutboxBotSkillReviewsAdapter', () => {
  // What breaks this: a review run the moment a turn ends, while the person is still writing.
  it('stages a turn’s review for once the chat has been quiet', async () => {
    const stageJob = vi.fn<OutboxService['stageJob']>(async () => undefined);
    const manager = entityManagerFake({});
    const reviews = new OutboxBotSkillReviewsAdapter(
      outboxServiceFake({ transaction: (work) => work(manager), stageJob }),
      CALL_CLOCK,
    );
    const review = {
      organizationId: testId<OrganizationId>('org-1'),
      botId: testId<BotId>('bot-1'),
      turnId: 'turn-1',
    };

    await reviews.stage(review, 'c-1');

    expect(stageJob).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        payload: review,
        aggregateId: 'turn-1',
        correlationId: 'c-1',
        availableAt: CALL_CLOCK.now()
          .add(Duration.milliseconds(BOT_SKILL_REVIEW_DELAY_MS))
          .toDate(),
      }),
    );
  });
});
