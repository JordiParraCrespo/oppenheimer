import { randomUUID } from 'node:crypto';
import { OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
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
import { RenameBotTools1797300000000 } from '../database/migrations/1797300000000-RenameBotTools';
import { insertBot, insertOrganization, insertUser } from './bot-rows.spec-support';

/**
 * What the rename migration does to rows stored under the tools' old names
 * (issue #1352), against a real Postgres: the rows are written under the old
 * names after the schema is built, then the migration runs over them again.
 * What breaks this: a setting the owner turned Off opened by a merge, the
 * ledger losing an old tool's calls, or a waiting card the new tool cannot
 * read.
 */
describe('RenameBotTools (integration)', () => {
  let dataSource: DataSource;
  let bots: BotRepository;
  let organizationId: OrganizationId;
  let botId: BotId;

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
    bots = new BotRepository(
      dataSource.getRepository(BotOrmEntity),
      new BotMapper(),
      new BotDocumentMapper(),
      new BotSkillMapper(),
      new BotCopyRegistry(),
      new OutboxService(dataSource),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = await insertOrganization(dataSource);
    const userId = await insertUser(dataSource);
    botId = (await insertBot(bots, { organizationId, userId, name: 'Ops' })).id;
  });

  async function migrate(): Promise<void> {
    const runner = dataSource.createQueryRunner();
    try {
      await new RenameBotTools1797300000000().up(runner);
    } finally {
      await runner.release();
    }
  }

  const setting = (tool: string, decision: string, subject: string | null = null) =>
    dataSource.query(
      `INSERT INTO bot_tool_permission ("organizationId", "botId", tool, decision, "subjectKind", "subjectKey", "subjectLabel")
       VALUES ($1, $2, $3, $4, $5, $5, $5)`,
      [organizationId, botId, tool, decision, subject],
    );

  const settings = (): Promise<{ tool: string; decision: string; subjectKey: string | null }[]> =>
    dataSource.query(
      `SELECT tool, decision, "subjectKey" FROM bot_tool_permission WHERE "botId" = $1 ORDER BY tool, "subjectKey"`,
      [botId],
    );

  it('keeps the strictest of two old tools’ settings on their one new tool, a grant both had once, and each place apart', async () => {
    await setting('start_session', 'allow');
    await setting('start_cloud_session', 'off');
    await setting('start_cloud_sessions', 'ask');
    await setting('send_mail', 'allow', 'acme/docs');
    await setting('send_draft', 'allow', 'acme/docs');
    await setting('get_session', 'off');

    await migrate();

    expect(await settings()).toEqual([
      { tool: 'get_session', decision: 'off', subjectKey: null },
      { tool: 'mail_send', decision: 'allow', subjectKey: 'acme/docs' },
      { tool: 'sessions_start:cloud', decision: 'off', subjectKey: null },
      { tool: 'sessions_start:host', decision: 'allow', subjectKey: null },
    ]);
  });

  // What breaks this: an Allow for one old tool carried onto the merged one,
  // so calls the other old tool asked for (it had no setting, so it followed
  // the preset) now run unasked.
  it('drops an Allow only some of the merged tools had, and keeps an Ask or an Off any had', async () => {
    await setting('start_cloud_session', 'allow');
    await setting('start_cloud_session', 'allow', 'project-1');
    await setting('list_sessions', 'allow');
    await setting('search_sessions', 'ask');
    await setting('watch_project', 'off');

    await migrate();

    expect(await settings()).toEqual([
      { tool: 'plan_watch', decision: 'off', subjectKey: null },
      { tool: 'sessions_list', decision: 'ask', subjectKey: null },
    ]);
  });

  it('adds an old tool’s hour of calls into its new tool’s, and renames the cards it decided', async () => {
    const hour = new Date('2026-12-01T10:00:00Z');
    for (const [tool, calls, errors] of [
      ['list_sessions', 3, 1],
      ['search_sessions', 2, 0],
      ['sessions_list', 4, 1],
    ] as const) {
      await dataSource.query(
        `INSERT INTO bot_tool_usage ("organizationId", "botId", "hourStart", tool, calls, errors)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [organizationId, botId, hour, tool, calls, errors],
      );
    }
    await dataSource.query(
      `INSERT INTO bot_decision ("id", "organizationId", "botId", "kind", "tool", "outcome", "askedAt", "decidedAt")
       VALUES ($1, $2, $3, 'approval', 'send_mail', 'approved', $4, $4)`,
      [randomUUID(), organizationId, botId, hour],
    );

    await migrate();

    expect(
      await dataSource.query(`SELECT tool, calls, errors FROM bot_tool_usage WHERE "botId" = $1`, [
        botId,
      ]),
    ).toEqual([{ tool: 'sessions_list', calls: 9, errors: 2 }]);
    expect(
      await dataSource.query(`SELECT tool FROM bot_decision WHERE "botId" = $1`, [botId]),
    ).toEqual([{ tool: 'mail_send' }]);
  });

  it('moves a waiting card whose input carries over, a batch of cloud starts as sessions_start’s batch, and leaves one whose input changed for the code to adapt', async () => {
    // One waiting card per bot: the second goes to a bot of its own.
    const other = (
      await insertBot(bots, { organizationId, userId: await insertUser(dataSource), name: 'Two' })
    ).id;
    const card = async (tool: string, input: Record<string, unknown>, onBot = botId) => {
      const botId = onBot;
      const [turn] = await dataSource
        .query(
          `INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
         VALUES ($1, $2, $1, 'console') ON CONFLICT (id) DO NOTHING;`,
          [botId, organizationId],
        )
        .then(() =>
          dataSource.query(
            `INSERT INTO bot_turn ("organizationId", "botId", "conversationId", status, provider, model)
           VALUES ($1, $2, $2, 'completed', 'glm', 'glm-5') RETURNING id`,
            [organizationId, botId],
          ),
        );
      await dataSource.query(
        `INSERT INTO bot_approval ("organizationId", "botId", "turnId", tool, summary, input)
         VALUES ($1, $2, $3, $4, 'card', $5::jsonb)`,
        [organizationId, botId, turn.id, tool, JSON.stringify(input)],
      );
    };
    const third = (
      await insertBot(bots, { organizationId, userId: await insertUser(dataSource), name: 'Three' })
    ).id;
    await card('start_cloud_session', { task: 'a', project_id: 'p' });
    await card('start_cloud_sessions', { sessions: [{ task: 'b', project_id: 'p' }] }, other);
    await card('read_session_transcript', { session_id: 's', from: 'start' }, third);

    await migrate();

    const rows: { tool: string; input: Record<string, unknown> }[] = await dataSource.query(
      `SELECT tool, input FROM bot_approval WHERE "botId" IN ($1, $2, $3) ORDER BY "botId" = $1 DESC, tool`,
      [botId, other, third],
    );
    expect(rows).toEqual([
      { tool: 'sessions_start', input: { task: 'a', project_id: 'p', where: 'cloud' } },
      {
        tool: 'read_session_transcript',
        input: { session_id: 's', from: 'start' },
      },
      {
        tool: 'sessions_start',
        input: { sessions: [{ task: 'b', project_id: 'p' }], where: 'cloud' },
      },
    ]);
  });
});
