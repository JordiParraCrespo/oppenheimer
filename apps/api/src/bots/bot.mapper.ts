import { Injectable } from '@nestjs/common';
import type { Mapper } from '@oppenheimer/backend-ddd';
import {
  BOT_RUNTIMES,
  BOT_URGENT_CHANNELS,
  type BotAvatarColor,
  type BotFace,
  type BotPermission,
  type BotProvider,
  type BotRuntime,
  type BotSection,
  type BotUrgentChannel,
} from '@oppenheimer/shared';
import type { SessionEffort } from '@oppenheimer/shared/agents';
import { BotOrmEntity } from './database/bot.orm-entity';
import { BotEntity } from './domain/bot.entity';
import { BotResponseDto } from './dtos/bot.response.dto';
import { BotPageResponseDto, botListMetaOf } from './dtos/bot-page.response.dto';

/** The `CHECK`s on `bot` hold the unions, so a stored value is read as one. */
@Injectable()
export class BotMapper implements Mapper<BotEntity, BotOrmEntity, BotResponseDto> {
  toPersistence(entity: BotEntity): BotOrmEntity {
    const record = new BotOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.createdByUserId = entity.createdByUserId;
    record.createdByBotId = entity.createdByBotId;
    record.idempotencyKey = entity.idempotencyKey;
    record.name = entity.name;
    record.description = entity.description;
    record.avatarColor = entity.avatarColor;
    record.avatarFace = entity.avatarFace;
    record.groupId = entity.groupId;
    record.position = entity.position;
    record.homeHostId = entity.homeHostId;
    record.provider = entity.provider;
    record.model = entity.model;
    record.effort = entity.effort;
    record.permission = entity.permission;
    record.learnAutomatically = entity.learnAutomatically;
    record.runtime = entity.runtime;
    record.urgentNoticesTo = entity.urgentNoticesTo;
    record.sections = [...entity.sections];
    return record;
  }

  toDomain(record: BotOrmEntity): BotEntity {
    return BotEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        createdByUserId: record.createdByUserId ?? null,
        createdByBotId: record.createdByBotId ?? null,
        idempotencyKey: record.idempotencyKey ?? null,
        name: record.name,
        description: record.description,
        avatarColor: record.avatarColor as BotAvatarColor,
        avatarFace: (record.avatarFace ?? null) as BotFace | null,
        groupId: record.groupId ?? null,
        position: record.position,
        homeHostId: record.homeHostId ?? null,
        provider: record.provider as BotProvider,
        model: record.model ?? null,
        effort: (record.effort ?? null) as SessionEffort | null,
        permission: record.permission as BotPermission,
        learnAutomatically: record.learnAutomatically,
        runtime: runtimeOf(record.runtime),
        urgentNoticesTo: urgentChannelOf(record.urgentNoticesTo),
        sections: (record.sections ?? []) as BotSection[],
        lastMessageAt: record.lastMessageAt ?? null,
        lastMessagePreview: record.lastMessagePreview ?? null,
        lastReplyAt: record.lastReplyAt ?? null,
        acknowledgedAt: record.acknowledgedAt ?? null,
      },
    });
  }

  /** Page `page` of the list, `limit` rows each. */
  toPageResponse(
    found: { items: readonly BotEntity[]; total: number },
    page: number,
    limit: number,
  ): BotPageResponseDto {
    const dto = new BotPageResponseDto();
    dto.data = found.items.map((row) => this.toResponse(row));
    dto.meta = botListMetaOf(found.total, page, limit);
    return dto;
  }

  toResponse(entity: BotEntity): BotResponseDto {
    const dto = new BotResponseDto();
    dto.id = entity.id;
    dto.name = entity.name;
    dto.description = entity.description;
    dto.avatarColor = entity.avatarColor;
    dto.avatarFace = entity.avatarFace ? { ...entity.avatarFace } : null;
    dto.groupId = entity.groupId;
    dto.position = entity.position;
    dto.homeHostId = entity.homeHostId;
    dto.provider = entity.provider;
    dto.model = entity.model;
    dto.effort = entity.effort;
    dto.permission = entity.permission;
    dto.createdByBotId = entity.createdByBotId;
    dto.learnAutomatically = entity.learnAutomatically;
    dto.runtime = entity.runtime;
    dto.urgentNoticesTo = entity.urgentNoticesTo;
    dto.sections = [...entity.sections];
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    dto.lastActivityAt = (entity.lastMessageAt ?? entity.updatedAt).toISOString();
    dto.lastMessagePreview = entity.lastMessagePreview;
    dto.unread = entity.hasUnreadMessage;
    return dto;
  }
}

/** A stored channel the catalog still has; one it dropped reads as the Inbox alone. */
function urgentChannelOf(stored: string | null): BotUrgentChannel | null {
  return BOT_URGENT_CHANNELS.find((channel) => channel === stored) ?? null;
}

/** A stored runtime, or `oppenheimer` for one this build does not know. */
function runtimeOf(stored: string): BotRuntime {
  return BOT_RUNTIMES.find((runtime) => runtime === stored) ?? 'oppenheimer';
}
