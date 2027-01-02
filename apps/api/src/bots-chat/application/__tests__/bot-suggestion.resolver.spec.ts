import { Logger } from '@nestjs/common';
import { type BotTurnRequest, FakeBotEngine } from '@oppenheimer/backend-agents';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { memoryCacheFake } from '../../../__tests__/cache-fake.spec-support';
import { testId } from '../../../__tests__/ids.spec-support';
import { botUsageRepositoryFake } from '../../__tests__/bot-chat-ports.spec-support';
import { botModelAccessResolverFake } from '../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import type { BotUsageRepositoryPort } from '../../database/bot-usage.repository.port';
import {
  BOT_SUGGESTER_PROMPT,
  type SuggestionMessage,
} from '../../domain/messages/bot-suggestion.policy';
import { BotSuggestionResolver } from '../messages/bot-suggestion.resolver';
import { BotCompletionResolver } from '../turns/bot-completion.resolver';
import type { BotModelAccessResolver } from '../turns/bot-model-access.resolver';

/**
 * Where a suggestion spends: the bot's own model, with no tools, once per
 * message of the bot's it answers (the cache), its spend recorded as
 * `suggestion`; none with no key, NONE or a failure, and a failure is not
 * kept. Which message it answers, and when it is asked at all, is the query
 * handler's spec; what is sent and shown is the policy's.
 */
const recent: SuggestionMessage[] = [
  { id: 'm-1', role: 'user', content: 'run the tests' },
  { id: 'm-2', role: 'assistant', content: 'All green. Open the pull request?' },
];
const bot = { organizationId: testId<OrganizationId>('org-1'), id: testId<BotId>('bot-1') };
const KEY = 'bot-suggestion:org-1:bot-1:m-2';

function setup(options: { target?: boolean; answer?: string; fails?: boolean } = {}) {
  const requests: BotTurnRequest[] = [];
  const engine = new FakeBotEngine((request) => {
    requests.push(request);
    if (options.fails) return [{ type: 'done', reason: 'failed', error: 'upstream down' }];
    return [{ type: 'text.done', text: options.answer ?? 'yes, open the pull request' }];
  });
  const recordCall = vi.fn<BotUsageRepositoryPort['recordCall']>(async () => undefined);
  const cache = memoryCacheFake();
  const access = {
    ownModel: vi.fn(async () =>
      options.target === false
        ? null
        : { provider: 'glm' as const, model: 'glm-5.3', apiKey: 'workspace-key' },
    ),
  } satisfies Pick<BotModelAccessResolver, 'ownModel'>;
  const resolver = new BotSuggestionResolver(
    botModelAccessResolverFake(access),
    new BotCompletionResolver(engine, botUsageRepositoryFake({ recordCall })),
    cache,
    CALL_CLOCK,
  );
  const suggest = () => resolver.suggest(bot, recent, recent[1]);
  return { suggest, requests, cache, recordCall, access };
}

describe('BotSuggestionResolver', () => {
  it('asks the bot’s own model, with no tools, and records the spend as a suggestion', async () => {
    const { suggest, requests, recordCall, access } = setup();
    await expect(suggest()).resolves.toBe('yes, open the pull request');
    expect(access.ownModel).toHaveBeenCalledWith('org-1', 'bot-1', CALL_AT);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      provider: 'glm',
      model: 'glm-5.3',
      apiKey: 'workspace-key',
      systemPrompt: BOT_SUGGESTER_PROMPT,
      tools: [],
    });
    expect(requests[0].message).toContain('All green. Open the pull request?');
    expect(recordCall.mock.calls.every(([call]) => call.purpose === 'suggestion')).toBe(true);
  });

  it('asks once per message of the bot’s, however often the composer reads it', async () => {
    const { suggest, requests, cache } = setup();
    await suggest();
    await expect(suggest()).resolves.toBe('yes, open the pull request');
    expect(requests).toHaveLength(1);
    expect(cache.getOrSet.mock.calls.map(([key]) => key)).toEqual([KEY, KEY]);
    await expect(cache.get(KEY)).resolves.toEqual({ text: 'yes, open the pull request' });
  });

  it('suggests nothing, and calls no model, when the bot’s provider has no credential', async () => {
    const { suggest, requests } = setup({ target: false });
    await expect(suggest()).resolves.toBeNull();
    expect(requests).toHaveLength(0);
  });

  it('suggests nothing when the model says NONE', async () => {
    await expect(setup({ answer: 'NONE' }).suggest()).resolves.toBeNull();
  });

  it('suggests nothing when the model fails, and keeps no answer, so the next read asks again', async () => {
    const { suggest, cache } = setup({ fails: true });
    await expect(suggest()).resolves.toBeNull();
    await expect(cache.get(KEY)).resolves.toBeUndefined();
  });

  it('warns once with the bot and the kind of the failure, never the provider’s words', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await setup({ fails: true }).suggest();
    expect(warn.mock.calls).toStrictEqual([
      [{ message: 'No suggestion for the composer', botId: 'bot-1', reason: 'unnamed' }],
    ]);
    warn.mockRestore();
  });
});
