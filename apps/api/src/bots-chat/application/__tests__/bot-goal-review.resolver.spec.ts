import { Logger } from '@nestjs/common';
import { BotCompletionError } from '@oppenheimer/backend-agents';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import type { BotGoalEntity } from '../../domain/bot-goal.entity';
import type { BotCompletionResolver } from '../bot-completion.resolver';
import { BotGoalReviewResolver } from '../bot-goal-review.resolver';
import type { BotModelAccessResolver } from '../bot-model-access.resolver';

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
    const completions = {
      complete: vi
        .fn()
        .mockRejectedValue(new BotCompletionError('answered 400: fix the payroll for Ana', kind)),
    } satisfies Pick<BotCompletionResolver, 'complete'>;
    const access = {
      ownModel: vi.fn(async () => ({
        provider: 'glm' as const,
        model: 'glm-5.3',
        apiKey: 'workspace-key',
      })),
    } satisfies Pick<BotModelAccessResolver, 'ownModel'>;
    const messages = {
      findHistory: vi.fn(async () => []),
      findTurnTexts: vi.fn(async () => []),
    } satisfies Pick<BotMessageRepositoryPort, 'findHistory' | 'findTurnTexts'>;
    const resolver = new BotGoalReviewResolver(
      completions as unknown as BotCompletionResolver,
      messages as unknown as BotMessageRepositoryPort,
      access as unknown as BotModelAccessResolver,
    );
    const goal = { id: 'goal-1', organizationId: 'org-1', botId: 'bot-1', objective: 'ship it' };

    await expect(resolver.review(goal as BotGoalEntity, 'turn-1')).resolves.toBeNull();

    expect(completions.complete).toHaveBeenCalledOnce();
    expect(warn.mock.calls).toEqual([
      [
        { message: 'A goal review failed; the goal goes on', goalId: 'goal-1' },
        expect.stringMatching(new RegExp(`^BotCompletionError: ${said}\\n`)),
      ],
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('payroll for Ana');
    warn.mockRestore();
  });
});
