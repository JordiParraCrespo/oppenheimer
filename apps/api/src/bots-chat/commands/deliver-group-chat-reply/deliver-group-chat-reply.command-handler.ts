import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { BotGroupChatRoomResolver } from '../../application/bot-group-chat-room.resolver';
import { BOT_TURN_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import { DeliverGroupChatReplyCommand } from './deliver-group-chat-reply.command';

/**
 * A group chat member's turn ended: its answer, or why it could not answer,
 * goes to the room, and the next member that owes the room an answer is
 * queued (`BotGroupChatRoomResolver.answered`). The job is not retried, so a
 * line is not posted twice.
 */
@CommandHandler(DeliverGroupChatReplyCommand)
export class DeliverGroupChatReplyCommandHandler
  implements ICommandHandler<DeliverGroupChatReplyCommand, void>
{
  constructor(
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    private readonly room: BotGroupChatRoomResolver,
  ) {}

  async execute({ turnId, metadata }: DeliverGroupChatReplyCommand): Promise<void> {
    const found = await this.turns.findForRun(turnId);
    if (found.isNone()) return;
    const turn = found.unwrap();
    if (turn.origin !== 'group_chat' || !turn.ended) return;
    await this.room.answered(turn, metadata.correlationId ?? null);
  }
}
