import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import type { BotAuthor, BotDocumentName } from '@oppenheimer/shared';
import type { BotDocumentRevision } from '../domain/bot.types';
import { BotDocumentEntity } from '../domain/documents/bot-document.entity';
import { BotDocumentOrmEntity } from './bot-document.orm-entity';
import { BotDocumentRevisionOrmEntity } from './bot-document-revision.orm-entity';

/** A document and its revisions. The `CHECK`s on both tables hold the unions read here. */
@Injectable()
export class BotDocumentMapper
  implements PersistenceMapper<BotDocumentEntity, BotDocumentOrmEntity>
{
  toPersistence(entity: BotDocumentEntity): BotDocumentOrmEntity {
    const record = new BotDocumentOrmEntity();
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.name = entity.name;
    record.content = entity.content;
    record.revision = entity.revision;
    record.updatedBy = entity.updatedBy;
    record.updatedByUserId = entity.updatedByUserId;
    return record;
  }

  toDomain(record: BotDocumentOrmEntity): BotDocumentEntity {
    return BotDocumentEntity.create({
      id: `${record.botId}:${record.name}`,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        name: record.name as BotDocumentName,
        content: record.content,
        revision: record.revision,
        updatedBy: record.updatedBy as BotAuthor,
        updatedByUserId: record.updatedByUserId ?? null,
      },
    });
  }

  revisionToRecord(revision: BotDocumentRevision): BotDocumentRevisionOrmEntity {
    const record = new BotDocumentRevisionOrmEntity();
    record.id = revision.id;
    record.organizationId = revision.organizationId;
    record.botId = revision.botId;
    record.name = revision.name;
    record.revision = revision.revision;
    record.content = revision.content;
    record.author = revision.author;
    record.authorUserId = revision.authorUserId;
    record.note = revision.note;
    record.revertedFrom = revision.revertedFrom;
    return record;
  }

  revisionToDomain(record: BotDocumentRevisionOrmEntity): BotDocumentRevision {
    return {
      id: record.id,
      organizationId: record.organizationId,
      botId: record.botId,
      name: record.name as BotDocumentName,
      revision: record.revision,
      content: record.content,
      author: record.author as BotAuthor,
      authorUserId: record.authorUserId ?? null,
      note: record.note,
      revertedFrom: record.revertedFrom ?? null,
      createdAt: record.createdAt,
    };
  }
}
