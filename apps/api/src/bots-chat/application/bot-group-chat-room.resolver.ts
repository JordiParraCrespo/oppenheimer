import { Inject, Injectable } from '@nestjs/common';
import { botDefaultModel } from '@oppenheimer/shared';
import type { BotEntity } from '../../bots/domain/bot.entity';
import {
  BOT_GROUP_CHAT_REPOSITORY,
  BOT_MESSAGE_REPOSITORY,
  BOT_STREAM,
  BOT_TURN_REPOSITORY,
} from '../bots-chat.di-tokens';
import type { BotGroupChatRepositoryPort } from '../database/bot-group-chat.repository.port';
import type { BotMessageRepositoryPort } from '../database/bot-message.repository.port';
import type { BotTurnRepositoryPort } from '../database/bot-turn.repository.port';
import { checkBotChain } from '../domain/bot-chain.policy';
import { unsentTexts } from '../domain/bot-channel-turn.policy';
import type { BotGroupChatEntity } from '../domain/bot-group-chat.entity';
import {
  type BotGroupChatLine,
  botLine,
  type GroupChatMember,
  type GroupChatNext,
  type GroupChatRoom,
  groupChatOpening,
  groupChatReplyOf,
  groupChatSourceKey,
  mentionsIn,
  owedAnswers,
} from '../domain/bot-group-chat.policy';
import { BotMessageEntity } from '../domain/bot-message.entity';
import { BotTurnEntity } from '../domain/bot-turn.entity';
import type { BotStreamPort } from '../infrastructure/bot-stream.port';
import { BotModelAccessResolver } from './bot-model-access.resolver';

/** How many of a room's newest lines who-answers-next is worked out over. */
const ROOM_LINES_READ = 100;

/**
 * A group chat's room at work: who answers next (`owedAnswers`), queued one
 * at a time, so each member reads what the ones before it said; and what a
 * member's ended turn posts. Every change that could owe the room an answer
 * (a line of the person's, a member's turn ending) asks `advance`, which reads
 * the room as it stands: while a member's turn is queued or running it waits
 * for that turn, else it queues the first member that owes an answer and may
 * be asked. A member is a bot the person who made the room made, as every
 * bot answers only its maker.
 */
@Injectable()
export class BotGroupChatRoomResolver {
  constructor(
    @Inject(BOT_GROUP_CHAT_REPOSITORY) private readonly chats: BotGroupChatRepositoryPort,
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_MESSAGE_REPOSITORY) private readonly messages: BotMessageRepositoryPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
    private readonly access: BotModelAccessResolver,
  ) {}

  /**
   * A line into the room, then every member's stream told, so a room the
   * console shows reads it. False, and nothing told, when the room is gone.
   */
  async post(chat: BotGroupChatEntity, line: BotGroupChatLine): Promise<boolean> {
    if (!(await this.chats.insertLine(line))) return false;
    for (const botId of chat.memberIds) {
      await this.stream.publish(botId, {
        type: 'group_chat_line',
        groupChatId: chat.id,
        lineId: line.id,
      });
    }
    return true;
  }

  /** Queue the next member that owes the room an answer, unless one is answering now. */
  async advance(
    organizationId: string,
    groupChatId: string,
    correlationId: string | null,
  ): Promise<void> {
    await this.chats.withRoomLock(organizationId, groupChatId, () =>
      this.advanceLocked(organizationId, groupChatId, correlationId),
    );
  }

  private async advanceLocked(
    organizationId: string,
    groupChatId: string,
    correlationId: string | null,
  ): Promise<void> {
    const chat = await this.chats.findForRun(organizationId, groupChatId);
    if (!chat) return;
    const turns = await this.chats.findTurns(organizationId, groupChatId);
    if (turns.some((turn) => turn.working && chat.hasMember(turn.botId))) return;
    const bots = await this.botsOf(chat);
    const room: GroupChatRoom = {
      memberIds: bots.map((bot) => bot.id),
      lines: await this.chats.findRecentLines(organizationId, groupChatId, ROOM_LINES_READ),
      lastTurnAt: new Map(turns.map((turn) => [turn.botId, turn.lastTurnAt])),
    };
    for (const owed of owedAnswers(room)) {
      const bot = bots.find((each) => each.id === owed.botId);
      if (bot && (await this.queue(chat, bots, bot, owed, room, correlationId))) return;
    }
  }

  /**
   * A member's turn ended: its answer, or why it could not answer, posted to
   * the room, naming the members its words name; then the room goes on.
   */
  async answered(turn: BotTurnEntity, correlationId: string | null): Promise<void> {
    const chat = await this.chats.findByConversation(turn.organizationId, turn.conversationId);
    if (!chat) return;
    try {
      if (!chat.hasMember(turn.botId)) return;
      const lines = await this.messages.findTurnLines(turn.organizationId, turn.id);
      const reply = groupChatReplyOf(turn, unsentTexts(lines, false));
      if (!reply) return;
      const members = membersOf(await this.botsOf(chat));
      await this.post(
        chat,
        botLine({
          organizationId: chat.organizationId,
          groupChatId: chat.id,
          botId: turn.botId,
          turnId: turn.id,
          kind: reply.kind,
          content: reply.content,
          mentions: reply.kind === 'message' ? mentionsIn(reply.content, members, turn.botId) : [],
          now: new Date(),
        }),
      );
    } finally {
      await this.advance(chat.organizationId, chat.id, correlationId);
    }
  }

  /** The room's members that may answer in it, in its order: bots still there, made by its maker. */
  async botsOf(chat: BotGroupChatEntity): Promise<BotEntity[]> {
    // Read together: this runs under the room's lock, which every answer,
    // edit and delete of the room waits on.
    const found = await Promise.all(
      chat.memberIds.map((botId) => this.access.findBot(chat.organizationId, botId)),
    );
    return found.filter(
      (bot): bot is BotEntity => bot !== null && bot.createdByUserId === chat.createdByUserId,
    );
  }

  /**
   * The member's turn for the line it owes, opened with what it has not read
   * yet. A bot's naming queues it on that bot's chain, which may refuse it.
   * Whether a turn is now the room's to wait on.
   */
  private async queue(
    chat: BotGroupChatEntity,
    bots: readonly BotEntity[],
    bot: BotEntity,
    owed: NonNullable<GroupChatNext>,
    room: GroupChatRoom,
    correlationId: string | null,
  ): Promise<boolean> {
    const namedBy =
      owed.namedByBot && owed.line.turnId ? await this.namingTurn(owed.line.turnId) : null;
    if (owed.namedByBot && !namedBy) return false;
    const conversationId = await this.chats.conversationFor(chat.organizationId, chat.id, bot.id);
    const last = room.lastTurnAt.get(bot.id);
    const turn = BotTurnEntity.queueInGroupChat(
      {
        organizationId: chat.organizationId,
        botId: bot.id,
        conversationId,
        requestedByUserId: chat.createdByUserId,
        provider: bot.provider,
        model: bot.model ?? botDefaultModel(bot.provider).id,
        effort: bot.effort,
        sourceKey: groupChatSourceKey(owed.line.id),
        credentialScopes: owed.line.credentialScopes,
      },
      namedBy,
    );
    const opening = BotMessageEntity.createNew({
      organizationId: chat.organizationId,
      botId: bot.id,
      conversationId,
      turnId: turn.id,
      role: 'user',
      content: groupChatOpening({
        room: chat.name,
        you: { id: bot.id, name: bot.name },
        members: membersOf(bots),
        lines: room.lines.filter((line) => last === undefined || line.createdAt > last),
      }),
      steps: [],
      position: 0,
    });
    const queued = namedBy
      ? await this.turns.enqueueFromBot(turn, opening, correlationId, (state) =>
          checkBotChain(namedBy, bot.id, state),
        )
      : await this.turns.enqueueOnce(turn, opening, correlationId, null);
    // `existing`: the member had its turn for this line, which has ended (a
    // working one would have held the room), so the next member is asked.
    if (queued.outcome !== 'staged' && queued.outcome !== 'waiting') return false;
    await this.stream.publish(bot.id, { type: 'turn', turnId: turn.id, status: 'queued' });
    return true;
  }

  /** The turn that wrote a naming line, while it is still there. */
  private async namingTurn(turnId: string): Promise<BotTurnEntity | null> {
    const found = await this.turns.findForRun(turnId);
    return found.isSome() ? found.unwrap() : null;
  }
}

function membersOf(bots: readonly BotEntity[]): GroupChatMember[] {
  return bots.map((bot) => ({ id: bot.id, name: bot.name }));
}
