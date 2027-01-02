import { Logger } from '@nestjs/common';
import { BotCompletionError } from '@oppenheimer/backend-agents';
import { testId } from '../../../__tests__/ids.spec-support';
import { botMessageRepositoryFake } from '../../__tests__/bot-chat-ports.spec-support';
import {
  botCompletionResolverFake,
  botModelAccessResolverFake,
} from '../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { BotGoalEntity } from '../../domain/follow-ups/bot-goal.entity';
import { BotGoalReviewResolver } from '../follow-ups/bot-goal-review.resolver';

/**
 * How a goal review that fails is reported: no verdict, one warning, the kind
 * of the failure. What breaks this: the provider's answer, which can repeat
 * the conversation it was sent, reaching the log through the stack.
 */
describe('BotGoalReviewResolver', () => {
  it.each([
    [null, 'unnamed'],
    ['usage_limit' as const, 'usage_limit'],
  ])('logs a review a model refused (%s) once by its kind, never its words', async (kind, said) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const completions = botCompletionResolverFake({
      complete: async () => {
        throw new BotCompletionError('answered 400: fix the payroll for Ana', kind);
      },
    });
    const access = botModelAccessResolverFake({
      ownModel: async () => ({ provider: 'glm', model: 'glm-5.3', apiKey: 'workspace-key' }),
    });
    const resolver = new BotGoalReviewResolver(
      completions,
      botMessageRepositoryFake({ findHistory: async () => [], findTurnTexts: async () => [] }),
      access,
      CALL_CLOCK,
    );
    const goal = BotGoalEntity.set({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      originTurnId: 'turn-0',
      objective: 'ship it',
      tokenBudget: null,
      credentialScopes: null,
      timeZone: null,
    });

    await expect(resolver.review(goal, 'turn-1')).resolves.toBeNull();

    expect(access.ownModel).toHaveBeenCalledWith('org-1', 'bot-1', CALL_AT);
    expect(completions.complete).toHaveBeenCalledOnce();
    expect(warn.mock.calls).toEqual([
      [
        { message: 'A goal review failed; the goal goes on', goalId: goal.id },
        expect.stringMatching(new RegExp(`^BotCompletionError: ${said}\\n`)),
      ],
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('payroll for Ana');
    warn.mockRestore();
  });
});
