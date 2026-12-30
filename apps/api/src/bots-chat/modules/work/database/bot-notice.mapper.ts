import { Injectable } from '@nestjs/common';
import { BotNoticeEntity } from '../domain/notices/bot-notice.entity';
import { BotNoticeOrmEntity } from './bot-notice.orm-entity';

@Injectable()
export class BotNoticeMapper {
  toPersistence(entity: BotNoticeEntity): BotNoticeOrmEntity {
    const record = new BotNoticeOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.text = entity.text;
    return record;
  }

  toDomain(record: BotNoticeOrmEntity): BotNoticeEntity {
    return BotNoticeEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        text: record.text,
      },
    });
  }
}
