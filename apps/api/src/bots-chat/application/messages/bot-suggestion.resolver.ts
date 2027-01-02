import { Injectable, Logger } from '@nestjs/common';
import { CacheService, cacheKey } from '@oppenheimer/backend-cache';
import { Clock, Duration } from '@oppenheimer/backend-core';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import {
  BOT_SUGGESTER_PROMPT,
  composeSuggestionRequest,
  type SuggestionMessage,
  suggestionText,
} from '../../domain/messages/bot-suggestion.policy';
import { BotCompletionResolver } from '../turns/bot-completion.resolver';
import { BotModelAccessResolver } from '../turns/bot-model-access.resolver';
import { noSuggestionLog } from './bot-suggestion-log.factory';

/** A suggestion answers one message of the bot's, which never changes: kept a day. */
const SUGGESTION_TTL_SECONDS = Duration.days(1).toSeconds();
/** The composer waits this long for the model before it shows no suggestion. */
const SUGGESTION_TIMEOUT_MS = 20_000;

/**
 * The one place a suggestion costs anything: the call to the bot's own
 * model, with no tools, whose spend `BotCompletionResolver` records against
 * the bot (`suggestion` in `/usage`). The answer is kept per message it
 * answers (`bot-suggestion:` in the cache), so asking again for the same
 * message spends nothing; a failure is logged, not kept, and is no
 * suggestion. A bot whose provider has no credential gets none.
 */
@Injectable()
export class BotSuggestionResolver {
  private readonly logger = new Logger(BotSuggestionResolver.name);

  constructor(
    private readonly access: BotModelAccessResolver,
    private readonly completions: BotCompletionResolver,
    private readonly cache: CacheService,
    private readonly clock: Clock,
  ) {}

  /** The suggestion answering `anchor`, the bot's last message in `messages`. */
  async suggest(
    bot: { organizationId: OrganizationId; id: BotId },
    messages: readonly SuggestionMessage[],
    anchor: SuggestionMessage,
  ): Promise<string | null> {
    const key = cacheKey<{ text: string | null }>(
      'bot-suggestion',
      bot.organizationId,
      bot.id,
      anchor.id,
    );
    try {
      const kept = await this.cache.getOrSet(key, SUGGESTION_TTL_SECONDS, async () => ({
        text: await this.ask(bot, messages),
      }));
      return kept.text;
    } catch (error) {
      this.logger.warn(noSuggestionLog({ botId: bot.id, error }));
      return null;
    }
  }

  private async ask(
    { organizationId, id }: { organizationId: OrganizationId; id: BotId },
    messages: readonly SuggestionMessage[],
  ): Promise<string | null> {
    const target = await this.access.ownModel(organizationId, id, this.clock.now().toDate());
    if (!target) return null;
    const answer = await this.completions.complete(
      {
        ...target,
        systemPrompt: BOT_SUGGESTER_PROMPT,
        message: composeSuggestionRequest(messages),
        signal: AbortSignal.timeout(SUGGESTION_TIMEOUT_MS),
      },
      { organizationId, botId: id, purpose: 'suggestion' },
    );
    return suggestionText(answer);
  }
}
