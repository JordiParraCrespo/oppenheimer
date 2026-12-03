import {
  type BotGroupChatLineResponseDto,
  type BotGroupChatLinesResponseDto,
  type BotGroupChatResponseDto,
  heyApiSdk,
} from '@oppenheimer/api-client';
import { callApi } from '@oppenheimer/frontend-core';
import { injectable } from 'inversify';
import {
  BotGroupChatEntity,
  BotGroupChatLineEntity,
  type BotGroupChatTranscript,
} from './bot-group-chat.entity';
import { BotsErrors } from './bots.errors';

function toGroupChat(dto: BotGroupChatResponseDto): BotGroupChatEntity {
  return new BotGroupChatEntity(
    dto.id,
    dto.name,
    dto.botIds,
    new Date(dto.lastLineAt),
    new Date(dto.createdAt),
  );
}

function toLine(dto: BotGroupChatLineResponseDto): BotGroupChatLineEntity {
  return new BotGroupChatLineEntity(
    dto.id,
    dto.author,
    dto.kind,
    dto.botId,
    dto.content,
    dto.mentions,
    new Date(dto.createdAt),
  );
}

function toTranscript(dto: BotGroupChatLinesResponseDto): BotGroupChatTranscript {
  return {
    lines: dto.data.map(toLine),
    hasOlder: dto.hasMore,
    workingBotIds: dto.workingBotIds,
  };
}

/** What a room is changed to: its name, its members in their new order, or both. */
export interface UpdateBotGroupChatInput {
  name?: string;
  botIds?: readonly string[];
}

/**
 * The reader's group chats: the rooms, their lines, and a line said in one.
 * Every call is the API's, so there is no service; the room's live news
 * arrives on its members' own streams (`BotsRepository.openStream`).
 */
@injectable()
export class BotGroupChatsRepository {
  /** The reader's rooms, the one with the newest line first. */
  findAll(): Promise<BotGroupChatEntity[]> {
    return callApi(BotsErrors.FETCH_GROUP_CHATS_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findBotGroupChats());
      return data.data.map(toGroupChat);
    });
  }

  findById(id: string): Promise<BotGroupChatEntity> {
    return callApi(BotsErrors.FETCH_GROUP_CHATS_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findBotGroupChat({ path: { id } }));
      return toGroupChat(data);
    });
  }

  create(name: string, botIds: readonly string[]): Promise<BotGroupChatEntity> {
    return callApi(BotsErrors.SAVE_GROUP_CHAT_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.createBotGroupChat({ body: { name, botIds: [...botIds] } }),
      );
      return toGroupChat(data);
    });
  }

  update(id: string, input: UpdateBotGroupChatInput): Promise<BotGroupChatEntity> {
    return callApi(BotsErrors.SAVE_GROUP_CHAT_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.updateBotGroupChat({
          path: { id },
          body: { name: input.name, botIds: input.botIds ? [...input.botIds] : undefined },
        }),
      );
      return toGroupChat(data);
    });
  }

  /** The room, its lines and every member's conversation in it. */
  remove(id: string): Promise<void> {
    return callApi(BotsErrors.DELETE_GROUP_CHAT_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteBotGroupChat({ path: { id } }));
    });
  }

  /**
   * The room's newest lines, oldest first, and who is answering now; with
   * `before` (a line of the room), the page just older than it.
   */
  findLines(id: string, before?: string): Promise<BotGroupChatTranscript> {
    return callApi(BotsErrors.FETCH_GROUP_CHAT_LINES_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findBotGroupChatLines({ path: { id }, query: before ? { before } : undefined }),
      );
      return toTranscript(data);
    });
  }

  /** Says `content` in the room, naming `mentions` (members, by id); answers with its newest lines. */
  postLine(
    id: string,
    content: string,
    mentions: readonly string[],
  ): Promise<BotGroupChatTranscript> {
    return callApi(BotsErrors.POST_GROUP_CHAT_LINE_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.postBotGroupChatLine({
          path: { id },
          body: { content, mentions: [...mentions] },
        }),
      );
      return toTranscript(data);
    });
  }
}
