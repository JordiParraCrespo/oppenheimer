import { Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { botRepositoryFake } from '../../bots/__tests__/bots-ports.spec-support';
import { BotSkillReviewTriggerPolicy } from '../application/skills/bot-skill-review-trigger.policy';
import { BotTurnEntity, type BotTurnProps } from '../domain/turns/bot-turn.entity';
import { botSkillReviewsFake } from './bot-chat-ports.spec-support';
import { botOf } from './bot-entities.spec-support';
import { sentTurn } from './bot-rows.spec-support';

/**
 * Which ended turns a bot reviews its skills after. What breaks this: a review,
 * and the model call it may cost, after every routine nobody was in; or none
 * after the turns its owner was in, so the bot never learns from them.
 */
describe('BotSkillReviewTriggerPolicy', () => {
  const { turn } = sentTurn(botOf(), testId('user-1'), 'Not like that: squash them');

  async function isReviewed(props: Partial<BotTurnProps>, learnAutomatically = true) {
    const reviews = botSkillReviewsFake({ stage: async () => undefined });
    const policy = new BotSkillReviewTriggerPolicy(
      botRepositoryFake({ findForTurn: async () => Some(botOf({ learnAutomatically })) }),
      reviews,
    );
    const ended = BotTurnEntity.create({
      id: turn.id,
      props: { ...turn.getProps(), status: 'completed', ...props },
    });
    const answer = await policy.afterTurn(ended, null);
    expect(reviews.stage).toHaveBeenCalledTimes(answer ? 1 : 0);
    return answer;
  }

  it('reviews a completed turn its person was in, and no other', async () => {
    expect(await isReviewed({})).toBe(true);
    expect(await isReviewed({ status: 'failed' })).toBe(false);
    expect(await isReviewed({ origin: 'routine' })).toBe(false);
    expect(await isReviewed({ origin: 'whatsapp', contact: 'direct' })).toBe(false);
    expect(await isReviewed({}, false)).toBe(false);
  });
});
