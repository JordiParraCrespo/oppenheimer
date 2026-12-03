import { Injectable } from '@nestjs/common';
import { storableText } from '@oppenheimer/backend-core';
import { BotGroupChatOrmEntity } from './database/bot-group-chat.orm-entity';
import { BotGroupChatLineOrmEntity } from './database/bot-group-chat-line.orm-entity';
import { BotGroupChatEntity } from './domain/bot-group-chat.entity';
import type { BotGroupChatLine } from './domain/bot-group-chat.policy';
import {
  BotGroupChatLineResponseDto,
  BotGroupChatLinesResponseDto,
  BotGroupChatListResponseDto,
  BotGroupChatResponseDto,
} from './dtos/bot-group-chat.response.dto';

/** A room's members as read: its bots, by position. */
export interface BotGroupChatRecord {
  chat: BotGroupChatOrmEntity;
  memberIds: string[];
}

@Injectable()
export class BotGroupChatMapper {
  toPersistence(entity: BotGroupChatEntity): BotGroupChatOrmEntity {
    const record = new BotGroupChatOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.name = entity.name;
    record.createdByUserId = entity.createdByUserId;
    record.lastLineAt = entity.lastLineAt;
    return record;
  }

  toDomain({ chat, memberIds }: BotGroupChatRecord): BotGroupChatEntity {
    return BotGroupChatEntity.create({
      id: chat.id,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
      props: {
        organizationId: chat.organizationId,
        name: chat.name,
        createdByUserId: chat.createdByUserId,
        memberIds,
        lastLineAt: chat.lastLineAt,
      },
    });
  }

  toResponse(entity: BotGroupChatEntity): BotGroupChatResponseDto {
    const dto = new BotGroupChatResponseDto();
    dto.id = entity.id;
    dto.name = entity.name;
    dto.botIds = [...entity.memberIds];
    dto.lastLineAt = entity.lastLineAt.toISOString();
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  toListResponse(entities: readonly BotGroupChatEntity[]): BotGroupChatListResponseDto {
    const dto = new BotGroupChatListResponseDto();
    dto.data = entities.map((entity) => this.toResponse(entity));
    return dto;
  }

  lineToPersistence(line: BotGroupChatLine): BotGroupChatLineOrmEntity {
    const record = new BotGroupChatLineOrmEntity();
    record.id = line.id;
    record.organizationId = line.organizationId;
    record.groupChatId = line.groupChatId;
    record.author = line.author;
    record.kind = line.kind;
    record.authorBotId = line.authorBotId;
    record.authorUserId = line.authorUserId;
    // Postgres refuses NUL in text: what a model wrote is made storable.
    record.content = storableText(line.content);
    record.mentions = [...line.mentions];
    record.turnId = line.turnId;
    record.credentialScopes = line.credentialScopes ? [...line.credentialScopes] : null;
    // When it was written is Postgres's clock, the one a turn's time is on.
    return record;
  }

  lineToDomain(record: BotGroupChatLineOrmEntity): BotGroupChatLine {
    return {
      id: record.id,
      organizationId: record.organizationId,
      groupChatId: record.groupChatId,
      author: record.author,
      kind: record.kind,
      authorBotId: record.authorBotId,
      authorUserId: record.authorUserId,
      content: record.content,
      mentions: Array.isArray(record.mentions) ? record.mentions.map(String) : [],
      turnId: record.turnId,
      credentialScopes: record.credentialScopes,
      createdAt: record.createdAt,
    };
  }

  lineToResponse(line: BotGroupChatLine): BotGroupChatLineResponseDto {
    const dto = new BotGroupChatLineResponseDto();
    dto.id = line.id;
    dto.author = line.author;
    dto.kind = line.kind;
    dto.botId = line.authorBotId;
    dto.content = line.content;
    dto.mentions = [...line.mentions];
    dto.createdAt = line.createdAt.toISOString();
    return dto;
  }

  /** A page of lines, read newest first, answered oldest first. */
  toLinesResponse(page: {
    newestFirst: readonly BotGroupChatLine[];
    hasMore: boolean;
    workingBotIds: readonly string[];
  }): BotGroupChatLinesResponseDto {
    const dto = new BotGroupChatLinesResponseDto();
    dto.data = [...page.newestFirst].reverse().map((line) => this.lineToResponse(line));
    dto.hasMore = page.hasMore;
    dto.workingBotIds = [...page.workingBotIds];
    return dto;
  }
}
