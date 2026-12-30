import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { isChannelOrigin } from '@oppenheimer/shared';
import { BotChannelReplyResolver } from '../../application/channels/bot-channel-reply.resolver';
import { BotHeldReplyResolver } from '../../application/channels/bot-held-reply.resolver';
import { BotVoiceReplyResolver } from '../../application/channels/bot-voice-reply.resolver';
import { BOT_MESSAGE_REPOSITORY, BOT_TURN_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import { contactReplyOf, unsentTexts } from '../../domain/channels/bot-channel-turn.policy';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import { DeliverChannelReplyCommand } from './deliver-channel-reply.command';

/**
 * A channel turn's answer goes back to the chat it was asked in: its last
 * text not sent yet (a turn that sends as it goes has sent what it wrote
 * before its last tool calls), or what happened to it, as a reply to the
 * message that opened it (`BotChannelReplyResolver`). A turn that ended on
 * a card (an approval, a form, questions) adds the bot's address in the
 * console, where the card is answered. On the owner's chat, an answer the person wrote again before
 * (and the turn never took) is held for the turn their new message opened,
 * which sends first what it did not say it replaces (`BotHeldReplyResolver`).
 * A contact's reply the bot marked to be heard goes as a voice
 * note where the chat allows one, and then never also as text
 * (`sendContactReply`). The job is not retried, so an answer is not sent twice. Either
 * way the chat stops showing the turn as being worked on.
 */
@CommandHandler(DeliverChannelReplyCommand)
export class DeliverChannelReplyCommandHandler
  implements ICommandHandler<DeliverChannelReplyCommand, void>
{
  constructor(
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_MESSAGE_REPOSITORY) private readonly messages: BotMessageRepositoryPort,
    private readonly channel: BotChannelReplyResolver,
    private readonly held: BotHeldReplyResolver,
    private readonly voiceReplies: BotVoiceReplyResolver,
  ) {}

  async execute({ turnId, metadata }: DeliverChannelReplyCommand): Promise<void> {
    const found = await this.turns.findForRun(turnId);
    if (found.isNone()) return;
    const turn = found.unwrap();
    if (!isChannelOrigin(turn.origin) || !turn.ended) return;
    try {
      // A contact is told no failure's reason, and nothing when the bot said nothing;
      // a contact's turn has nothing to approve, so only the owner's points at a card.
      if (turn.contact) {
        const lines = await this.messages.findTurnLines(turn.organizationId, turn.id);
        const text = contactReplyOf(turn, unsentTexts(lines, false));
        if (text) await this.sendContactReply(turn, text, metadata.correlationId);
        return;
      }
      if (this.held.held(turn)) return;
      const reply = await this.held.replyOf(turn);
      for (const earlier of await this.held.released(turn, reply.replaces)) {
        await this.channel.send(turn, earlier, metadata.correlationId);
      }
      if (reply.text) await this.channel.send(turn, reply.text, metadata.correlationId);
    } finally {
      // The turn is over whether its answer went or not.
      await this.channel.ended(turn).catch(() => undefined);
    }
  }

  /**
   * A contact's reply: spoken where the bot marked it and the chat allows
   * it (`BotVoiceReplyResolver`), else its words, the mark off. Words go
   * only when no voice note went, so the chat hears the answer once.
   */
  private async sendContactReply(
    turn: BotTurnEntity,
    reply: string,
    correlationId: string | undefined,
  ): Promise<void> {
    if (turn.status === 'failed') {
      await this.channel.send(turn, reply, correlationId);
      return;
    }
    const { text, voice } = await this.voiceReplies.prepare(turn, reply);
    if (voice && (await this.channel.sendVoice(turn, text, correlationId, voice)) > 0) return;
    if (text) await this.channel.send(turn, text, correlationId);
  }
}
