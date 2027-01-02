import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type AccessScope,
  applyAccessScope,
  ScopedRepositoryBase,
} from '@oppenheimer/backend-authz';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { uniqueViolationOf } from '@oppenheimer/backend-ddd/persistence';
import type { BotDocumentName, BotId, OrganizationId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import type { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { BotResource } from '../bots.resource';
import type { BotDocumentRevision } from '../domain/bot.types';
import type { BotDocumentEntity } from '../domain/documents/bot-document.entity';
import { BotDocumentMapper } from './bot-document.mapper';
import { BotDocumentOrmEntity } from './bot-document.orm-entity';
import type {
  BotDocumentRepositoryPort,
  BotDocumentRevisionPage,
  BotDocumentWriteOutcome,
} from './bot-document.repository.port';
import { BotDocumentRevisionOrmEntity } from './bot-document-revision.orm-entity';

const INT4_MAX = 2_147_483_647;

@Injectable()
export class BotDocumentRepository
  extends ScopedRepositoryBase<BotDocumentOrmEntity>
  implements BotDocumentRepositoryPort
{
  protected readonly resource = BotResource;
  protected readonly alias = 'document';

  constructor(
    @InjectRepository(BotDocumentOrmEntity)
    protected readonly repository: Repository<BotDocumentOrmEntity>,
    @InjectRepository(BotDocumentRevisionOrmEntity)
    private readonly revisions: Repository<BotDocumentRevisionOrmEntity>,
    private readonly outbox: OutboxService,
    private readonly mapper: BotDocumentMapper,
  ) {
    super();
  }

  async findAll(scope: AccessScope, botId: BotId): Promise<BotDocumentEntity[]> {
    return this.soulFirst(this.scopedQuery(scope).andWhere('document.botId = :botId', { botId }));
  }

  async findAllForTurn(organizationId: OrganizationId, botId: BotId): Promise<BotDocumentEntity[]> {
    return this.soulFirst(
      this.repository
        .createQueryBuilder('document')
        .where('document.organizationId = :organizationId AND document.botId = :botId', {
          organizationId,
          botId,
        }),
    );
  }

  private async soulFirst(
    query: SelectQueryBuilder<BotDocumentOrmEntity>,
  ): Promise<BotDocumentEntity[]> {
    // PK_bot_document. `soul` sorts after `instructions`, so the order is spelled out.
    const records = await query
      .orderBy(`CASE document.name WHEN 'soul' THEN 0 ELSE 1 END`)
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findOne(
    scope: AccessScope,
    botId: BotId,
    name: BotDocumentName,
  ): Promise<Option<BotDocumentEntity>> {
    const record = await this.scopedQuery(scope)
      .andWhere('document.botId = :botId AND document.name = :name', { botId, name })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async save(document: BotDocumentEntity): Promise<BotDocumentWriteOutcome> {
    const revision = document.pendingRevision;
    if (!revision) return 'saved';
    let outcome: BotDocumentWriteOutcome;
    try {
      // The document's events are staged only when the write won.
      outcome = await this.outbox.transaction(async (manager) => {
        const won = await this.writeOverExpected(manager, document, revision);
        if (won === 'saved') await this.outbox.stageEvents(manager, document.domainEvents);
        return won;
      });
    } catch (error) {
      // A writer that slipped past the conditional update loses on
      // UQ_bot_document_revision, and the throw rolls its update back.
      if (uniqueViolationOf(error) === 'UQ_bot_document_revision') return 'conflict';
      throw error;
    }
    if (outcome === 'saved') {
      document.written();
      document.clearEvents();
    }
    return outcome;
  }

  /**
   * The document over the revision its writer read, then its history row. The
   * conditional update goes first and the insert runs only when it won, so a
   * writer that lost has written nothing and answers `conflict`.
   */
  private async writeOverExpected(
    manager: EntityManager,
    document: BotDocumentEntity,
    revision: BotDocumentRevision,
  ): Promise<BotDocumentWriteOutcome> {
    const result = await manager
      .createQueryBuilder()
      .update(BotDocumentOrmEntity)
      .set({
        content: document.content,
        revision: document.revision,
        updatedBy: document.updatedBy,
        updatedByUserId: document.updatedByUserId,
      })
      .where('"organizationId" = :organizationId AND "botId" = :botId AND name = :name', {
        organizationId: document.organizationId,
        botId: document.botId,
        name: document.name,
      })
      .andWhere('revision = :expected', { expected: document.expectedRevision })
      .execute();
    if (result.affected !== 1) return 'conflict';
    await manager
      .getRepository(BotDocumentRevisionOrmEntity)
      .insert(this.mapper.revisionToRecord(revision));
    return 'saved';
  }

  async findRevisions(
    scope: AccessScope,
    botId: BotId,
    name: BotDocumentName,
    limit: number,
    before?: number,
  ): Promise<BotDocumentRevisionPage> {
    // UQ_bot_document_revision, scanned backwards from the cursor.
    const query = this.revisionQuery(scope, botId, name)
      .orderBy('revision.revision', 'DESC')
      // One more than asked for, so "is there another page" needs no count.
      .limit(limit + 1);
    if (before !== undefined) query.andWhere('revision.revision < :before', { before });
    const records = await query.getMany();
    const items = records.slice(0, limit).map((record) => this.mapper.revisionToDomain(record));
    const last = items[items.length - 1];
    return { items, next: records.length > limit && last ? last.revision : null };
  }

  async findRevision(
    scope: AccessScope,
    botId: BotId,
    name: BotDocumentName,
    revision: number,
  ): Promise<Option<BotDocumentRevision>> {
    // A number the column cannot hold names no revision, rather than a driver error.
    if (!Number.isInteger(revision) || revision < 1 || revision > INT4_MAX) return None;
    const record = await this.revisionQuery(scope, botId, name)
      .andWhere('revision.revision = :revision', { revision })
      .getOne();
    return record ? Some(this.mapper.revisionToDomain(record)) : None;
  }

  /** Revisions carry the workspace too, so they are scoped by the same predicate. */
  private revisionQuery(scope: AccessScope, botId: BotId, name: BotDocumentName) {
    return applyAccessScope(
      this.revisions.createQueryBuilder('revision'),
      this.resource,
      scope,
    ).andWhere('revision.botId = :botId AND revision.name = :name', { botId, name });
  }
}
