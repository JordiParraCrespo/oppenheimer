import type { AccessScope } from '@oppenheimer/backend-authz';
import { OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../../../__tests__/integration-services';
import { BotCopyRegistry } from '../../../../bots/application/bot-copy.registry';
import { BotMapper } from '../../../../bots/database/bot.mapper';
import { BotOrmEntity } from '../../../../bots/database/bot.orm-entity';
import { BotRepository } from '../../../../bots/database/bot.repository';
import { BotDocumentMapper } from '../../../../bots/database/bot-document.mapper';
import { BotDocumentOrmEntity } from '../../../../bots/database/bot-document.orm-entity';
import { BotDocumentRevisionOrmEntity } from '../../../../bots/database/bot-document-revision.orm-entity';
import { BotSkillMapper } from '../../../../bots/database/bot-skill.mapper';
import { BotEntity } from '../../../../bots/domain/bot.entity';
import {
  insertBot,
  insertOrganization,
  insertUser,
} from '../../../__tests__/bot-rows.spec-support';
import { BotNoticeMapper } from '../database/bot-notice.mapper';
import { BotNoticeOrmEntity } from '../database/bot-notice.orm-entity';
import { BotNoticeRepository } from '../database/bot-notice.repository';
import { BotNoticeEntity } from '../domain/notices/bot-notice.entity';

/**
 * A bot's notices against a real Postgres: one row per
 * bot, each new notice taking it under a new id (the Inbox keys an item by
 * that id, so a mark on the last never hides the next), its event staged with
 * it, the workspace read newest first and only the caller's workspace's, and
 * the row gone with the bot.
 */
describe('bot notices (integration)', () => {
  let dataSource: DataSource;
  let bots: BotRepository;
  let notices: BotNoticeRepository;
  let organizationId: OrganizationId;
  let userId: UserId;

  const scopeOf = (organization: OrganizationId): AccessScope => ({
    userId,
    organizationId: organization,
    teamIds: [],
    grants: new Map(),
    bypass: false,
  });

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        BotOrmEntity,
        BotDocumentOrmEntity,
        BotDocumentRevisionOrmEntity,
        BotNoticeOrmEntity,
        OutboxMessageSchema,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    bots = new BotRepository(
      dataSource.getRepository(BotOrmEntity),
      new BotMapper(),
      new BotDocumentMapper(),
      new BotSkillMapper(),
      new BotCopyRegistry(),
      new OutboxService(dataSource),
    );
    notices = new BotNoticeRepository(
      dataSource.getRepository(BotNoticeOrmEntity),
      new BotNoticeMapper(),
      new OutboxService(dataSource),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = await insertOrganization(dataSource);
    userId = await insertUser(dataSource);
  });

  const create = (name = 'Ops', organization = organizationId): Promise<BotEntity> =>
    insertBot(bots, { organizationId: organization, userId, name });

  const send = async (bot: BotEntity, text: string) => {
    const notice = BotNoticeEntity.send({
      organizationId: bot.organizationId,
      botId: bot.id,
      text,
    });
    await notices.put(notice);
    return notice;
  };

  // The regression: an upsert that kept the row's first id, so the Inbox's
  // mark on the first notice hid every later one.
  it('replaces the bot’s notice with the new one, under the new notice’s id', async () => {
    const bot = await create();
    const first = await send(bot, 'Tests pass.');
    const second = await send(bot, 'Deployed to staging.');

    const rows: { id: string; text: string }[] = await dataSource.query(
      `SELECT id, text FROM bot_notice WHERE "botId" = $1`,
      [bot.id],
    );
    expect(rows).toEqual([{ id: second.id, text: 'Deployed to staging.' }]);
    expect(second.id).not.toBe(first.id);
  });

  it('stages each notice’s event with its write', async () => {
    const bot = await create();
    const notice = await send(bot, 'Tests pass.');
    const staged: { count: string }[] = await dataSource.query(
      `SELECT count(*) FROM outbox_message
       WHERE "eventName" = 'BotNoticeChangedDomainEvent' AND "aggregateId" = $1`,
      [notice.id],
    );
    expect(staged[0].count).toBe('1');
    expect(notice.domainEvents).toEqual([]);
  });

  it('reads the workspace’s notices newest first, each with its bot’s name, and none of another workspace', async () => {
    const ops = await create('Ops');
    const docs = await create('Docs');
    const elsewhere = await create('Other', await insertOrganization(dataSource));
    await send(ops, 'Ops first.');
    await send(docs, 'Docs.');
    await send(elsewhere, 'Not yours.');
    await send(ops, 'Ops again.');

    const found = await notices.findInWorkspace(scopeOf(organizationId));
    // The name comes from the same read: a regression to a second roster
    // read, or a join that pairs rows wrongly, names the wrong bot.
    expect(found.map(({ notice, botName }) => [botName, notice.text])).toEqual([
      ['Ops', 'Ops again.'],
      ['Docs', 'Docs.'],
    ]);
  });

  it('refuses a blank line in the table too', async () => {
    const bot = await create();
    await expect(
      dataSource.query(
        `INSERT INTO bot_notice ("organizationId", "botId", text) VALUES ($1, $2, '   ')`,
        [bot.organizationId, bot.id],
      ),
    ).rejects.toMatchObject({ driverError: { constraint: 'CHK_bot_notice_text' } });
  });

  it('goes with its bot', async () => {
    const bot = await create();
    await send(bot, 'Tests pass.');
    await dataSource.query(`DELETE FROM bot WHERE id = $1`, [bot.id]);
    const rows: unknown[] = await dataSource.query(`SELECT 1 FROM bot_notice WHERE "botId" = $1`, [
      bot.id,
    ]);
    expect(rows).toEqual([]);
  });
});
