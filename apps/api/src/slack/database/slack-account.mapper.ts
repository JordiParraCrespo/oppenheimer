import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { SlackAccountEntity } from '../domain/slack-account.entity';
import { SlackAccountOrmEntity } from './slack-account.orm-entity';

@Injectable()
export class SlackAccountMapper
  implements PersistenceMapper<SlackAccountEntity, SlackAccountOrmEntity>
{
  toPersistence(entity: SlackAccountEntity): SlackAccountOrmEntity {
    const record = new SlackAccountOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.userId = entity.userId;
    record.botId = entity.botId;
    record.status = entity.status;
    record.statusReason = entity.statusReason;
    record.teamId = entity.teamId;
    record.teamName = entity.teamName;
    record.botUserId = entity.botUserId;
    record.botName = entity.botName;
    record.sealedBotToken = entity.sealedBotToken;
    record.sealedSigningSecret = entity.sealedSigningSecret;
    record.tokenHint = entity.tokenHint;
    record.ownerSlackUserId = entity.ownerSlackUserId;
    record.ownerLinkCodeHash = entity.ownerLinkCodeHash;
    record.ownerLinkExpiresAt = entity.ownerLinkExpiresAt;
    return record;
  }

  toDomain(record: SlackAccountOrmEntity): SlackAccountEntity {
    return SlackAccountEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        userId: record.userId,
        botId: record.botId,
        status: record.status,
        statusReason: record.statusReason,
        teamId: record.teamId,
        teamName: record.teamName,
        botUserId: record.botUserId,
        botName: record.botName,
        sealedBotToken: record.sealedBotToken,
        sealedSigningSecret: record.sealedSigningSecret,
        tokenHint: record.tokenHint,
        ownerSlackUserId: record.ownerSlackUserId,
        ownerLinkCodeHash: record.ownerLinkCodeHash,
        ownerLinkExpiresAt: record.ownerLinkExpiresAt,
      },
    });
  }
}
