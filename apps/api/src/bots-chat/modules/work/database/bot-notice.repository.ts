import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { Repository } from 'typeorm';
import { BotResource } from '../../../../bots/bots.resource';
import {
  byInstant,
  type ListPage,
  type ListPageRequest,
  readListPage,
} from '../../../../config/list-page';
import type { BotNoticeEntity } from '../domain/notices/bot-notice.entity';
import { BotNoticeMapper } from './bot-notice.mapper';
import { BotNoticeOrmEntity } from './bot-notice.orm-entity';
import type { BotNoticeRepositoryPort, NamedBotNotice } from './bot-notice.repository.port';

/** Newest first: a notice that replaces a bot's last one goes to the top. */
const NOTICES_ORDER = byInstant('notice', 'DESC', 'updatedAt');

@Injectable()
export class BotNoticeRepository
  extends ScopedRepositoryBase<BotNoticeOrmEntity>
  implements BotNoticeRepositoryPort
{
  protected readonly resource = BotResource;
  protected readonly alias = 'notice';

  constructor(
    @InjectRepository(BotNoticeOrmEntity)
    protected readonly repository: Repository<BotNoticeOrmEntity>,
    private readonly mapper: BotNoticeMapper,
    private readonly outbox: OutboxService,
  ) {
    super();
  }

  async put(notice: BotNoticeEntity): Promise<void> {
    const record = this.mapper.toPersistence(notice);
    await this.outbox.transaction(async (manager) => {
      // UQ_bot_notice_bot: the bot's one row takes the new notice's id and line.
      await manager.query(
        `INSERT INTO bot_notice (id, "organizationId", "botId", text)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT ("organizationId", "botId")
         DO UPDATE SET id = EXCLUDED.id, text = EXCLUDED.text, "updatedAt" = now()`,
        [record.id, record.organizationId, record.botId, record.text],
      );
      await this.outbox.stageEvents(manager, notice.domainEvents);
    });
    notice.clearEvents();
  }

  async findInWorkspace(scope: AccessScope): Promise<NamedBotNotice[]> {
    const { entities, raw } = await this.namedQuery(scope)
      .orderBy('notice.updatedAt', 'DESC')
      .addOrderBy('notice.id', 'DESC')
      .getRawAndEntities<{ botName: string }>();
    return entities.map((record, index) => this.toNamed(record, raw[index]));
  }

  findWorkspacePage(scope: AccessScope, page: ListPageRequest): Promise<ListPage<NamedBotNotice>> {
    return readListPage(this.namedQuery(scope), NOTICES_ORDER, page, (record, raw) =>
      this.toNamed(record, raw),
    );
  }

  /**
   * The notices the caller may read, by IDX_bot_notice_org_updated, each with
   * its bot's name by PK_bot, the composite key the notice already holds (and
   * a notice whose bot is gone is gone with it).
   */
  private namedQuery(scope: AccessScope) {
    return this.scopedQuery(scope)
      .innerJoin(
        'bot',
        'bot',
        'bot."organizationId" = notice."organizationId" AND bot.id = notice."botId"',
      )
      .addSelect('bot.name', 'botName');
  }

  private toNamed(
    record: BotNoticeOrmEntity,
    raw: { botName?: unknown } | undefined,
  ): NamedBotNotice {
    return { notice: this.mapper.toDomain(record), botName: String(raw?.botName ?? '') };
  }
}
