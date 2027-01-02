import { Inject, Injectable, Logger } from '@nestjs/common';
import type { BotCompletionRequest, BotEngine } from '@oppenheimer/backend-agents';
import { loggedStack } from '@oppenheimer/backend-core';
import type { BotId, BotModelCallPurpose, OrganizationId } from '@oppenheimer/shared';
import { BOT_ENGINE, BOT_USAGE_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotUsageRepositoryPort } from '../../database/bot-usage.repository.port';

/** Whose call it is and why: what its spend is recorded against (`/usage`). */
export interface BotCompletionFor {
  organizationId: OrganizationId;
  botId: BotId;
  purpose: BotModelCallPurpose;
}

/**
 * The prompt cache key of a bot's calls for one purpose: each purpose has a
 * fixed system prompt of its own, so its calls share a prefix with each
 * other and with nothing the chat sends. Under 64 characters, a bot's id
 * and the purpose's name.
 */
function completionCacheKey(call: Pick<BotCompletionFor, 'botId' | 'purpose'>): string {
  return `${call.botId}:${call.purpose}`;
}

/**
 * One model call for a bot with no tools (a summary, a review of the owner's
 * rules, a goal's verdict).
 *
 * Its requests carry the bot's key for the purpose (`completionCacheKey`),
 * so the provider sends them to the server that holds the purpose's prompt.
 *
 * What the call spent is recorded against the bot (what `/usage` reads),
 * when the provider said. The record is best-effort: one that
 * fails is logged, and the call's answer stands.
 */
@Injectable()
export class BotCompletionResolver {
  private readonly logger = new Logger(BotCompletionResolver.name);

  constructor(
    @Inject(BOT_ENGINE) private readonly engine: BotEngine,
    @Inject(BOT_USAGE_REPOSITORY) private readonly usage: BotUsageRepositoryPort,
  ) {}

  async complete(request: BotCompletionRequest, call: BotCompletionFor): Promise<string> {
    const { text, usage } = await this.engine.completeWithUsage({
      ...request,
      cacheKey: completionCacheKey(call),
    });
    if (usage) {
      await this.usage
        .recordCall({ ...call, provider: request.provider, model: request.model, ...usage })
        .catch((error: unknown) =>
          this.logger.warn(
            { message: "A bot's call spend was not recorded", ...call },
            loggedStack(error),
          ),
        );
    }
    return text;
  }
}
