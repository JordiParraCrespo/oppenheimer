import { type BotTurnRequest, FakeBotEngine } from '@oppenheimer/backend-agents';
import { Duration, Time } from '@oppenheimer/backend-core';
import { LlmRateLimitError } from '@oppenheimer/backend-llm';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  botMessageRepositoryFake,
  botUsageRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { botModelAccessResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../__tests__/call-clock.spec-support';
import { BotCompletionResolver } from '../../../application/turns/bot-completion.resolver';
import type { BotModelAccessResolver } from '../../../application/turns/bot-model-access.resolver';
import type { BotConversationSummaryRepositoryPort } from '../../../database/bot-conversation-summary.repository.port';
import type { BotMessageRepositoryPort } from '../../../database/bot-message.repository.port';
import { BotConversationSummaryEntity } from '../../../domain/memory/bot-conversation-summary.entity';
import {
  BOT_SUMMARIZER_PROMPT,
  planSummary,
  type SummarizableMessage,
} from '../../../domain/memory/bot-summary.policy';
import { SummarizeBotConversationCommand } from '../summarize-bot-conversation.command';
import { SummarizeBotConversationCommandHandler } from '../summarize-bot-conversation.command-handler';

/**
 * One summarizing job: it folds the oldest uncovered messages with the bot's
 * own provider, model and key and no tools, stores the result conditioned
 * on the version it read, and on losing that race writes nothing more. It
 * decides again on what it reads, so a job with nothing to fold calls no
 * model, and a bot with no key is left alone. A refusal for rate reaches the
 * worker as an `LlmRateLimitError`, which delays the job (the processor's
 * spec). The write's SQL is the integration spec's.
 */
let clock = Time.fromDate(new Date('2026-10-15T09:00:00Z'));
function stored(content: string, role: 'user' | 'assistant' = 'user'): SummarizableMessage {
  clock = clock.add(Duration.seconds(1));
  return {
    id: `m-${clock.toEpochMilliseconds()}`,
    createdAt: clock.toDate(),
    role,
    content,
    turnEnded: true,
  };
}
/** Forty messages of about a thousand tokens each: past the trigger. */
const long = () =>
  Array.from({ length: 40 }, (_, index) =>
    stored('x'.repeat(4_000), index % 2 ? 'assistant' : 'user'),
  );

function setup(
  options: {
    uncovered?: SummarizableMessage[];
    summary?: BotConversationSummaryEntity | null;
    wins?: boolean;
    target?: boolean;
    answer?: string;
    rateLimitedUntil?: Date | null;
  } = {},
) {
  const requests: BotTurnRequest[] = [];
  const engine = new FakeBotEngine((request) => {
    requests.push(request);
    if (options.rateLimitedUntil !== undefined) {
      return [
        {
          type: 'done',
          reason: 'failed',
          error: '429 rate limit reached',
          rateLimit: { resetAt: options.rateLimitedUntil },
        },
      ];
    }
    return [{ type: 'text.done', text: options.answer ?? 'The person ships on Fridays.' }];
  });
  const complete = vi.spyOn(engine, 'completeWithUsage');
  const summaries = {
    findForBot: vi.fn(async () => (options.summary ? Some(options.summary) : None)),
    save: vi.fn(async (summary: BotConversationSummaryEntity) => {
      if (options.wins === false) return false;
      summary.markPersisted();
      return true;
    }),
    stageSummarize: vi.fn(async () => undefined),
  } satisfies BotConversationSummaryRepositoryPort;
  const messages = {
    findUncovered: vi.fn(async () => options.uncovered ?? long()),
  } satisfies Pick<BotMessageRepositoryPort, 'findUncovered'>;
  const access = {
    ownModel: vi.fn(async () =>
      options.target === false
        ? null
        : { provider: 'glm' as const, model: 'glm-5.3', apiKey: 'workspace-key' },
    ),
  } satisfies Pick<BotModelAccessResolver, 'ownModel'>;
  const handler = new SummarizeBotConversationCommandHandler(
    summaries,
    botMessageRepositoryFake(messages),
    new BotCompletionResolver(
      engine,
      botUsageRepositoryFake({ recordCall: async () => undefined }),
    ),
    botModelAccessResolverFake(access),
    CALL_CLOCK,
  );
  const run = () =>
    handler.execute(
      new SummarizeBotConversationCommand({
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
      }),
    );
  return { run, summaries, messages, requests, complete, access };
}

describe('SummarizeBotConversationCommandHandler', () => {
  it('writes a first summary of the oldest messages with the bot’s model, key and no tools', async () => {
    const uncovered = long();
    const { run, summaries, requests, access } = setup({ uncovered });
    await run();
    expect(access.ownModel).toHaveBeenCalledWith('org-1', 'bot-1', CALL_AT);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      provider: 'glm',
      model: 'glm-5.3',
      apiKey: 'workspace-key',
      systemPrompt: BOT_SUMMARIZER_PROMPT,
      tools: [],
      history: [],
      engineTools: false,
    });
    expect(requests[0].message).toContain('<summary_so_far>\n(none yet)\n</summary_so_far>');
    const [written] = summaries.save.mock.calls[0];
    expect(written).toMatchObject({
      content: 'The person ships on Fridays.',
      coversThroughMessageId: planSummary(uncovered)?.through.id,
    });
    expect(summaries.stageSummarize).not.toHaveBeenCalled();
  });

  it('revises the summary it read, folding the old one into the new', async () => {
    const summary = BotConversationSummaryEntity.create({
      id: 'bot-1',
      props: {
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        content: 'Staging is devbox.',
        coversThroughMessageId: 'm-0',
        coversThroughCreatedAt: new Date('2026-10-01T00:00:00Z'),
        version: 3,
      },
    });
    const uncovered = long();
    const { run, summaries, messages, requests } = setup({ summary, uncovered });
    await run();
    expect(messages.findUncovered).toHaveBeenCalledWith(
      'org-1',
      'bot-1',
      'm-0',
      expect.any(Number),
    );
    expect(requests[0].message).toContain(
      '<summary_so_far>\nStaging is devbox.\n</summary_so_far>',
    );
    expect(summaries.save).toHaveBeenCalledWith(summary);
    expect(summary).toMatchObject({
      versionAtLoad: 4,
      coversThroughMessageId: planSummary(uncovered)?.through.id,
    });
  });

  it('writes nothing more when another job stored a summary first', async () => {
    const { run, summaries } = setup({ wins: false });
    await run();
    expect(summaries.save).toHaveBeenCalledTimes(1);
    expect(summaries.stageSummarize).not.toHaveBeenCalled();
  });

  it('calls no model and writes nothing when there is nothing to fold', async () => {
    const { run, summaries, complete } = setup({ uncovered: [stored('Hi'), stored('Hello')] });
    await run();
    expect(complete).not.toHaveBeenCalled();
    expect(summaries.save).not.toHaveBeenCalled();
  });

  it('leaves a bot that is gone, or has no key, as it is', async () => {
    const { run, summaries, messages, complete } = setup({ target: false });
    await run();
    expect(messages.findUncovered).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect(summaries.save).not.toHaveBeenCalled();
  });

  it('throws on an empty answer, so the queue retries, and writes nothing', async () => {
    const { run, summaries } = setup({ answer: '   ' });
    await expect(run()).rejects.toThrow('came back empty');
    expect(summaries.save).not.toHaveBeenCalled();
  });

  it('lets a refusal for rate reach the worker as one, with the reset, and writes nothing', async () => {
    const resetAt = new Date('2026-10-15T10:00:00Z');
    const { run, summaries } = setup({ rateLimitedUntil: resetAt });
    const failure = await run().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LlmRateLimitError);
    expect(failure).toMatchObject({ resetAt });
    expect(summaries.save).not.toHaveBeenCalled();
    expect(summaries.stageSummarize).not.toHaveBeenCalled();
  });

  it('stages the next fold when the conversation is still past the threshold', async () => {
    const uncovered = Array.from({ length: 100 }, () => stored('x'.repeat(4_000)));
    const { run, summaries } = setup({ uncovered });
    await run();
    expect(summaries.save).toHaveBeenCalledTimes(1);
    expect(summaries.stageSummarize).toHaveBeenCalledWith('org-1', 'bot-1', expect.any(String));
  });
});
