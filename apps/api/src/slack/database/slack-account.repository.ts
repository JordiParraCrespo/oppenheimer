import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import {
  type AggregateID,
  type DomainEvent,
  OutboxService,
  uniqueViolationOf,
} from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { Repository } from 'typeorm';
import {
  byInstant,
  type ListPage,
  type ListPageRequest,
  readListPage,
} from '../../config/list-page';
import type { SlackAccountEntity } from '../domain/slack-account.entity';
import { SlackResource } from '../slack.resource';
import { SlackAccountMapper } from './slack-account.mapper';
import { SlackAccountOrmEntity } from './slack-account.orm-entity';
import type { SlackAccountRepositoryPort } from './slack-account.repository.port';

/** What connecting writes over a bot's app: never its id, its Slack owner or its open code. */
const CREDENTIAL_COLUMNS = [
  'userId',
  'status',
  'statusReason',
  'teamId',
  'teamName',
  'botUserId',
  'botName',
  'sealedBotToken',
  'sealedSigningSecret',
  'tokenHint',
  'updatedAt',
] as const satisfies readonly (keyof SlackAccountOrmEntity)[];

/** Once, and once more over the row a rival connect just stored. */
const PUT_ATTEMPTS = 2;

const ACCOUNTS_ORDER = byInstant('account', 'ASC');

@Injectable()
export class SlackAccountRepository
  extends ScopedRepositoryBase<SlackAccountOrmEntity>
  implements SlackAccountRepositoryPort
{
  protected readonly resource = SlackResource;
  protected readonly alias = 'account';

  constructor(
    @InjectRepository(SlackAccountOrmEntity)
    protected readonly repository: Repository<SlackAccountOrmEntity>,
    private readonly mapper: SlackAccountMapper,
    private readonly outbox: OutboxService,
  ) {
    super();
  }

  async findAllOwn(scope: AccessScope): Promise<SlackAccountEntity[]> {
    const records = await this.ownQuery(scope)
      .orderBy('account.createdAt', 'ASC')
      .addOrderBy('account.id', 'ASC')
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  findOwnPage(
    scope: AccessScope,
    filter: { botId?: BotId },
    page: ListPageRequest,
  ): Promise<ListPage<SlackAccountEntity>> {
    // IDX_slack_account_owner; one bot's app by UQ_slack_account_bot.
    const query = this.ownQuery(scope);
    if (filter.botId) query.andWhere('account.botId = :botId', { botId: filter.botId });
    return readListPage(query, ACCOUNTS_ORDER, page, (record) => this.mapper.toDomain(record));
  }

  async findOwnById(scope: AccessScope, id: string): Promise<Option<SlackAccountEntity>> {
    const record = await this.ownQuery(scope).andWhere('account.id = :id', { id }).getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findOwnByBot(scope: AccessScope, botId: BotId): Promise<Option<SlackAccountEntity>> {
    const record = await this.ownQuery(scope)
      .andWhere('account.botId = :botId', { botId })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findByBotForSystem(botId: BotId): Promise<Option<SlackAccountEntity>> {
    // UQ_slack_account_bot.
    const record = await this.repository.findOneBy({ botId });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findByIdForSystem(
    organizationId: OrganizationId,
    id: string,
  ): Promise<Option<SlackAccountEntity>> {
    const record = await this.repository.findOneBy({ organizationId, id });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async put(account: SlackAccountEntity): Promise<{ id: AggregateID } | 'taken'> {
    const record = this.mapper.toPersistence(account);
    for (let tries = 1; ; tries += 1) {
      try {
        return await this.writeOver(record);
      } catch (error) {
        if (uniqueViolationOf(error) !== 'UQ_slack_account_app') throw error;
        // Two first connects of one bot can meet on this index before
        // UQ_slack_account_bot. The one that won has committed by now, so the
        // next try writes over its row; another bot's app refuses it again.
        if (tries === PUT_ATTEMPTS) return 'taken';
      }
    }
  }

  private writeOver(record: SlackAccountOrmEntity): Promise<{ id: AggregateID }> {
    return this.repository.manager.transaction(async (manager) => {
      // By the app and the person the row holds now, not the ones the caller loaded.
      const ofBot = '"botId" = :botId AND "organizationId" = :organizationId';
      await manager
        .createQueryBuilder()
        .update(SlackAccountOrmEntity)
        .set({ ownerSlackUserId: null })
        .where(ofBot, record)
        .andWhere('("teamId" <> :teamId OR "botUserId" <> :botUserId)', record)
        .execute();
      await manager
        .createQueryBuilder()
        .update(SlackAccountOrmEntity)
        .set({ ownerSlackUserId: null, ownerLinkCodeHash: null, ownerLinkExpiresAt: null })
        .where(ofBot, record)
        .andWhere('"userId" <> :userId', record)
        .execute();
      // UQ_slack_account_bot: a bot's app is written over, never doubled.
      const result = await manager
        .createQueryBuilder()
        .insert()
        .into(SlackAccountOrmEntity)
        .values(record)
        .orUpdate([...CREDENTIAL_COLUMNS], ['botId', 'organizationId'])
        .returning(['id'])
        .execute();
      const [{ id }] = result.raw as [{ id: AggregateID }];
      return { id };
    });
  }

  async saveStatus(account: SlackAccountEntity): Promise<void> {
    await this.outbox.transaction(async (manager) => {
      const result = await manager
        .createQueryBuilder()
        .update(SlackAccountOrmEntity)
        .set({ status: account.status, statusReason: account.statusReason })
        .where('"id" = :id AND "organizationId" = :organizationId', {
          id: account.id,
          organizationId: account.organizationId,
        })
        .andWhere(`"status" = 'connected' AND "sealedBotToken" = :refused`, {
          refused: account.sealedBotToken,
        })
        .execute();
      if (result.affected === 1) await this.outbox.stageEvents(manager, account.domainEvents);
    });
    account.clearEvents();
  }

  async saveOwnerLink(account: SlackAccountEntity): Promise<void> {
    await this.repository.update(
      { id: account.id, organizationId: account.organizationId, userId: account.userId },
      {
        ownerLinkCodeHash: account.ownerLinkCodeHash,
        ownerLinkExpiresAt: account.ownerLinkExpiresAt,
      },
    );
  }

  async saveOwner(account: SlackAccountEntity, usedCodeHash: string): Promise<boolean> {
    // PK, conditional on the code it used.
    const result = await this.repository.update(
      { id: account.id, organizationId: account.organizationId, ownerLinkCodeHash: usedCodeHash },
      {
        ownerSlackUserId: account.ownerSlackUserId,
        ownerLinkCodeHash: null,
        ownerLinkExpiresAt: null,
      },
    );
    return result.affected === 1;
  }

  async publish(events: readonly DomainEvent[]): Promise<void> {
    if (events.length === 0) return;
    await this.outbox.transaction((manager) => this.outbox.stageEvents(manager, [...events]));
  }

  async delete(account: SlackAccountEntity): Promise<void> {
    await this.outbox.writeWithEvents([account], (manager) =>
      manager.delete(SlackAccountOrmEntity, {
        id: account.id,
        organizationId: account.organizationId,
        userId: account.userId,
      }),
    );
  }

  /**
   * The workspace clause is the scope's; the owner is this repository's, so
   * even a caller who can read every row of the workspace reads only their own.
   */
  private ownQuery(scope: AccessScope) {
    return this.scopedQuery(scope).andWhere('account.userId = :userId', {
      userId: scope.userId,
    });
  }
}
