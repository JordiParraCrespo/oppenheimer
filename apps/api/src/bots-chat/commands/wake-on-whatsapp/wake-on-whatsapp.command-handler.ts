import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { BotChannelWakeResolver } from '../../application/channels/bot-channel-wake.resolver';
import { whatsappTurn } from '../../domain/channels/bot-whatsapp-turn.policy';
import { WakeOnWhatsappCommand } from './wake-on-whatsapp.command';

/**
 * The owner's message to their linked number, for the Oppenheimer bot that
 * answers the chat there: a turn in
 * the chat's conversation that holds the message, the one starting at the
 * later of the owner's last `/new` and last switch by name before it (fixed
 * when the message was stored, by `whatsapp_message.seq`, so deliveries in
 * any order agree), keyed by the stored row so a delivery twice is one turn;
 * `/new` starts a conversation at itself; `/stop` asks the conversation's
 * running turn to stop (`BotChannelWakeResolver`). The resolver wakes
 * only a bot the owner made, so a switch by name never reaches someone
 * else's bot. A voice note's turn is queued with the note pending and reads
 * it when it runs: hearing one takes up to minutes, which an outbox listener
 * must not spend, and the turn keeps its place among the owner's messages
 * meanwhile. An image's turn is queued the same way, and fetches the image
 * from the host when it runs.
 */
@CommandHandler(WakeOnWhatsappCommand)
export class WakeOnWhatsappCommandHandler implements ICommandHandler<WakeOnWhatsappCommand, void> {
  constructor(private readonly channel: BotChannelWakeResolver) {}

  async execute(command: WakeOnWhatsappCommand): Promise<void> {
    const { organizationId, whatsappAccountId, chatId, messageRowId } = command;
    await this.channel.wake({
      chat: { kind: 'whatsapp', organizationId, botId: command.botId, whatsappAccountId, chatId },
      userId: command.userId,
      startsAt: command.conversationStartsAt,
      messageId: command.seq,
      command: command.command,
      correlationId: command.metadata.correlationId,
      turn: (props, conversationId) =>
        whatsappTurn(props, {
          conversationId,
          whatsappAccountId,
          messageRowId,
          text: command.text,
          voiceNote: command.command === 'message' && command.voiceNote,
          image: command.command === 'message' && command.image,
          repliesTo: command.repliesTo,
        }),
    });
  }
}
