import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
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
import { oneOf } from '@oppenheimer/shared/json';
import { BotEntity } from '../domain/bot.entity';
import { BotOrmEntity } from './bot.orm-entity';

/** A stored channel the catalog still has; one it dropped reads as the Inbox alone. */
function urgentChannelOf(stored: string | null): BotUrgentChannel | null {
  return oneOf(BOT_URGENT_CHANNELS, stored);
}

/** A stored runtime, or `oppenheimer` for one this build does not know. */
function runtimeOf(stored: string): BotRuntime {
  return BOT_RUNTIMES.find((runtime) => runtime === stored) ?? 'oppenheimer';
}

/** The `CHECK`s on `bot` hold the unions, so a stored value is read as one. */
@Injectable()
export class BotMapper implements PersistenceMapper<BotEntity, BotOrmEntity> {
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
}
