import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import { botDefaultModel } from '@oppenheimer/shared';
import type { BotLookupPort } from '../../../bots/application/bot-lookup.port';
import {
  BOT_LOOKUP,
  MODEL_PROVIDER_CREDENTIAL_REPOSITORY,
  PROVIDER_KEY_SEALER,
} from '../../../bots/bots.di-tokens';
import type { ModelProviderCredentialRepositoryPort } from '../../../bots/database/model-provider-credential.repository.port';
import type { ProviderKeySealerPort } from '../../../bots/infrastructure/provider-key-sealer.port';
import { BotWaitingCardResolver } from '../../application/approvals/bot-waiting-card.resolver';
import {
  BotsChatAttachmentUnsendableError,
  BotsChatNotFoundError,
  BotsChatProviderKeyMissingError,
  BotsChatProvidersNotConfiguredError,
} from '../../application/bots-chat-errors.factory';
import { BotMessageAttachmentsResolver } from '../../application/messages/bot-message-attachments.resolver';
import { BotSentTurnResolver } from '../../application/turns/bot-sent-turn.resolver';
import { BOT_STREAM } from '../../bots-chat.di-tokens';
import { BotMessageEntity } from '../../domain/messages/bot-message.entity';
import { refuseConsoleCommand } from '../../domain/tools/bot-built-in.policy';
import { maySteer } from '../../domain/turns/bot-steer.policy';
import { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';
import { SendBotMessageCommand } from './send-bot-message.command';

/** The turn a send queued, and the message that opens it, which a steer's lookup follows. */
export interface SentBotMessage {
  turnId: string;
  messageId: string;
}

/**
 * A message to a bot: a queued turn on the bot's provider,
 * model and effort as they are now, with your message (its words, its images
 * or both) as its first. It runs when the bot's turn before it ends, unless
 * it is a steer the running turn takes first (`BotSteerPolicy`): words alone
 * steer (`maySteer`), since the running turn would not read images and a
 * `/<name>` runs its skill as a turn of its own. A provider with no key is
 * refused here, where the person can fix it. A card the bot is waiting on
 * expires. A built-in the console runs is refused (`refuseConsoleCommand`);
 * `/goal <condition>` and `/loop …` set the bot's goal or loop with the turn
 * (`BotSentTurnResolver`).
 */
@CommandHandler(SendBotMessageCommand)
export class SendBotMessageCommandHandler
  implements ICommandHandler<SendBotMessageCommand, SentBotMessage>
{
  constructor(
    @Inject(BOT_LOOKUP) private readonly lookup: BotLookupPort,
    @Inject(MODEL_PROVIDER_CREDENTIAL_REPOSITORY)
    private readonly credentials: ModelProviderCredentialRepositoryPort,
    @Inject(PROVIDER_KEY_SEALER) private readonly sealer: ProviderKeySealerPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
    private readonly cards: BotWaitingCardResolver,
    private readonly images: BotMessageAttachmentsResolver,
    private readonly sent: BotSentTurnResolver,
  ) {}

  async execute({
    scope,
    botId,
    content,
    attachmentIds,
    timeZone,
    credentialScopes,
    steer,
    metadata,
  }: SendBotMessageCommand): Promise<SentBotMessage> {
    refuseConsoleCommand(content);
    const bot = await this.lookup.bot(scope, botId);
    if (!this.sealer.isConfigured()) throw new BotsChatProvidersNotConfiguredError();
    requireFound(
      await this.credentials.findOne(scope, bot.provider),
      BotsChatProviderKeyMissingError,
      {
        detail: `The workspace has no ${bot.provider} key`,
        extensions: { provider: bot.provider },
      },
    );
    const attachments = await this.images.sendable(bot, attachmentIds);
    const turn = BotTurnEntity.queue({
      organizationId: bot.organizationId,
      botId: bot.id,
      requestedByUserId: scope.userId,
      provider: bot.provider,
      model: bot.model ?? botDefaultModel(bot.provider).id,
      effort: bot.effort,
      timeZone,
      credentialScopes,
      steer: maySteer(steer, content, attachments.length),
    });
    const message = BotMessageEntity.createNew({
      organizationId: bot.organizationId,
      botId: bot.id,
      turnId: turn.id,
      role: 'user',
      content,
      steps: [],
      position: 0,
      attachments,
    });
    const outcome = await this.sent.queue(turn, message, metadata.correlationId);
    if (outcome === 'missing') throw new BotsChatNotFoundError();
    if (outcome === 'attachments_taken') throw new BotsChatAttachmentUnsendableError();
    await this.stream.publish(bot.id, { type: 'turn', turnId: turn.id, status: 'queued' });
    await this.cards.retire(bot.organizationId, bot.id);
    return { turnId: turn.id, messageId: message.id };
  }
}
