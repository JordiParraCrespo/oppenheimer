import { OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { BotCopyRegistry } from '../../bots/application/bot-copy.registry';
import { BotMapper } from '../../bots/database/bot.mapper';
import { BotOrmEntity } from '../../bots/database/bot.orm-entity';
import { BotRepository } from '../../bots/database/bot.repository';
import { BotDocumentMapper } from '../../bots/database/bot-document.mapper';
import { BotDocumentOrmEntity } from '../../bots/database/bot-document.orm-entity';
import { BotDocumentRevisionOrmEntity } from '../../bots/database/bot-document-revision.orm-entity';
import { BotSkillMapper } from '../../bots/database/bot-skill.mapper';
import { AddBotTurnHostBlockedFailure1798709802948 } from '../database/migrations/1798709802948-AddBotTurnHostBlockedFailure';
import { insertBot, insertOrganization, insertUser } from './bot-rows.spec-support';

/**
 * The revert of the `host_blocked` failure on a database with rows, against a
 * real Postgres. What breaks this: the ledger's key holds the failure, so an
 * hour with both a blocked and an unnamed failure has two buckets for one key,
 * and a plain rename of the kind is refused; or a table is left with a blocked
 * row, which the old check refuses. Either stops the revert.
 */
describe('AddBotTurnHostBlockedFailure down (integration)', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        BotOrmEntity,
        BotDocumentOrmEntity,
        BotDocumentRevisionOrmEntity,
        OutboxMessageSchema,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  it('makes blocked turns unnamed failures in all three tables, adding up an hour that had both', async () => {
    const organizationId = await insertOrganization(dataSource);
    const userId = await insertUser(dataSource);
    const bots = new BotRepository(
      dataSource.getRepository(BotOrmEntity),
      new BotMapper(),
      new BotDocumentMapper(),
      new BotSkillMapper(),
      new BotCopyRegistry(),
      new OutboxService(dataSource),
    );
    const { id: botId } = await insertBot(bots, { organizationId, userId, name: 'Ops' });
    const runner = dataSource.createQueryRunner();
    await runner.startTransaction();
    try {
      const bucket = (hour: string, failure: string, n: number) =>
        runner.query(
          `INSERT INTO bot_usage
             ("organizationId", "botId", "hourStart", "origin", "status", "failure", "provider", "model",
              "turns", "messages", "activeMs", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens")
           VALUES ($1, $2, $3, 'message', 'failed', $4, 'anthropic', 'm', $5::int, $5::int, $5::int, $5::int, $5::int, $5::int, $5::int)`,
          [organizationId, botId, hour, failure, n],
        );
      await bucket('2026-12-30T09:00:00Z', 'other', 2);
      await bucket('2026-12-30T09:00:00Z', 'host_blocked', 3);
      await bucket('2026-12-30T10:00:00Z', 'host_blocked', 4);

      const [turn] = await runner.query(
        `WITH chat AS (
           INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
           VALUES ($2, $1, $2, 'console') RETURNING id)
         INSERT INTO bot_turn ("organizationId", "botId", "conversationId", provider, model, status, failure)
         SELECT $1, $2, id, 'anthropic', 'm', 'failed', 'host_blocked' FROM chat RETURNING id`,
        [organizationId, botId],
      );
      await runner.query(
        `INSERT INTO bot_turn_time ("turnId", "organizationId", "botId", origin, status, failure, "endedAt")
         VALUES ($1, $2, $3, 'message', 'failed', 'host_blocked', now())`,
        [turn.id, organizationId, botId],
      );

      await new AddBotTurnHostBlockedFailure1798709802948().down(runner);

      const summed = (n: number) => ({ failure: 'other', turns: n, messages: n, tokens: 5 * n });
      expect(
        await runner.query(
          `SELECT "failure", "turns", "messages",
                  ("activeMs" + "inputTokens" + "outputTokens" + "cacheReadTokens" + "cacheWriteTokens")::int AS tokens
           FROM bot_usage WHERE "botId" = $1 ORDER BY "hourStart"`,
          [botId],
        ),
      ).toEqual([summed(5), summed(4)]);
      expect(
        await runner.query(
          `SELECT t.failure AS turn, tt.failure AS time
           FROM bot_turn t JOIN bot_turn_time tt ON tt."turnId" = t.id WHERE t.id = $1`,
          [turn.id],
        ),
      ).toEqual([{ turn: 'other', time: 'other' }]);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });
});
