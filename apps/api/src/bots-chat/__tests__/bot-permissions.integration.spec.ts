import type { AccessScope } from '@oppenheimer/backend-authz';
import { OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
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
import { BotEntity } from '../../bots/domain/bot.entity';
import { BotPermissionRuleMapper } from '../database/bot-permission-rule.mapper';
import { BotPermissionRuleOrmEntity } from '../database/bot-permission-rule.orm-entity';
import { BotPermissionRuleRepository } from '../database/bot-permission-rule.repository';
import { BotToolPermissionMapper } from '../database/bot-tool-permission.mapper';
import { BotToolPermissionOrmEntity } from '../database/bot-tool-permission.orm-entity';
import {
  BotToolPermissionRepository,
  insertGrantWithin,
  upsertDecisionWithin,
} from '../database/bot-tool-permission.repository';
import { BotPermissionRuleEntity } from '../domain/approvals/bot-permission-rule.entity';
import { BotToolPermissionEntity } from '../domain/approvals/bot-tool-permission.entity';
import { insertBot, insertOrganization, insertUser } from './bot-rows.spec-support';

/**
 * A bot's tool settings, grants and rules against a real Postgres: one decision
 * per tool however often it is set (`NULLS NOT DISTINCT`), a decision and a
 * grant side by side, the grant and rule caps counted under the bot's lock so
 * two racing writes cannot pass them, deletes reaching only the caller's
 * workspace and only grants, and everything gone with the bot. How a setting
 * decides a call is the policy spec's.
 */
describe('bot permissions (integration)', () => {
  let dataSource: DataSource;
  let bots: BotRepository;
  let settings: BotToolPermissionRepository;
  let rules: BotPermissionRuleRepository;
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
        BotToolPermissionOrmEntity,
        BotPermissionRuleOrmEntity,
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
    settings = new BotToolPermissionRepository(
      dataSource.getRepository(BotToolPermissionOrmEntity),
      dataSource,
      new BotToolPermissionMapper(),
    );
    rules = new BotPermissionRuleRepository(
      dataSource.getRepository(BotPermissionRuleOrmEntity),
      dataSource,
      new BotPermissionRuleMapper(),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = await insertOrganization(dataSource);
    userId = await insertUser(dataSource);
  });

  const create = (organization = organizationId): Promise<BotEntity> =>
    insertBot(bots, { organizationId: organization, userId, name: 'Ops' });

  const decision = (bot: BotEntity, tool: string, value: 'allow' | 'ask' | 'off') =>
    BotToolPermissionEntity.decide({
      organizationId: bot.organizationId,
      botId: bot.id,
      tool,
      decision: value,
      userId,
    });
  const grant = (bot: BotEntity, key: string, tool = 'comment_on_pull_request') =>
    BotToolPermissionEntity.grant({
      organizationId: bot.organizationId,
      botId: bot.id,
      tool,
      subject: { kind: 'repository', key, label: key },
      userId,
    });
  /** A grant given the way an approval gives it: `insertGrantWithin`, in a transaction of its own. */
  const insertGrant = (given: BotToolPermissionEntity, max: number) =>
    dataSource.transaction((manager) =>
      insertGrantWithin(manager, new BotToolPermissionMapper().toPersistence(given), max),
    );
  const rule = (bot: BotEntity, text: string) =>
    BotPermissionRuleEntity.write({
      organizationId: bot.organizationId,
      botId: bot.id,
      effect: 'ask',
      text,
      userId,
    });

  it('keeps one decision per tool however often it is set, beside the tool’s grants', async () => {
    const bot = await create();
    expect(await settings.setDecision(decision(bot, 'comment_on_pull_request', 'allow'))).toBe(
      'saved',
    );
    expect(await settings.setDecision(decision(bot, 'comment_on_pull_request', 'off'))).toBe(
      'saved',
    );
    expect(await insertGrant(grant(bot, 'acme/docs'), 10)).toBe('inserted');

    const rows = await settings.findAllForTurn(organizationId, bot.id);
    expect(rows.map((row) => [row.tool, row.decision, row.subject?.key ?? null])).toEqual([
      ['comment_on_pull_request', 'allow', 'acme/docs'],
      ['comment_on_pull_request', 'off', null],
    ]);

    await settings.clearDecision(organizationId, bot.id, 'comment_on_pull_request');
    const left = await settings.findAll(scopeOf(organizationId), bot.id);
    expect(left.map((row) => row.subject?.key)).toEqual(['acme/docs']);
  });

  it('refuses a second null-subject row for a tool at the database, not only in the upsert', async () => {
    const bot = await create();
    await settings.setDecision(decision(bot, 'recall', 'off'));
    await expect(
      dataSource.query(
        `INSERT INTO bot_tool_permission ("organizationId", "botId", "tool", "decision")
         VALUES ($1, $2, 'recall', 'ask')`,
        [organizationId, bot.id],
      ),
    ).rejects.toThrow(/UQ_bot_tool_permission/);
  });

  it('writes nothing for a bot that is gone, or in another workspace', async () => {
    const bot = await create();
    const elsewhere = BotToolPermissionEntity.decide({
      organizationId: await insertOrganization(dataSource),
      botId: bot.id,
      tool: 'recall',
      decision: 'off',
      userId,
    });
    expect(await settings.setDecision(elsewhere)).toBe('missing');
    await bots.delete(bot);
    expect(await settings.setDecision(decision(bot, 'recall', 'off'))).toBe('missing');
    expect(await insertGrant(grant(bot, 'acme/docs'), 10)).toBe('missing');
    expect(await rules.insert(rule(bot, 'Ask before payments'), 10)).toBe('missing');
  });

  it('keeps a grant given twice once, and stops at the cap', async () => {
    const bot = await create();
    expect(await insertGrant(grant(bot, 'acme/docs'), 2)).toBe('inserted');
    expect(await insertGrant(grant(bot, 'acme/docs'), 2)).toBe('exists');
    expect(await insertGrant(grant(bot, 'acme/api'), 2)).toBe('inserted');
    expect(await insertGrant(grant(bot, 'acme/web'), 2)).toBe('full');
    // A tool's own decision is not a grant and does not count.
    await settings.setDecision(decision(bot, 'recall', 'off'));
    expect(await settings.findAllForTurn(organizationId, bot.id)).toHaveLength(3);
  });

  it('lets one of two racing grants take the last place', async () => {
    const bot = await create();
    await insertGrant(grant(bot, 'acme/docs'), 2);
    const outcomes = await Promise.all([
      insertGrant(grant(bot, 'acme/api'), 2),
      insertGrant(grant(bot, 'acme/web'), 2),
    ]);
    expect(outcomes.sort()).toEqual(['full', 'inserted']);
  });

  it('lets one of two racing rules take the last place, and reads rules oldest first', async () => {
    const bot = await create();
    expect(await rules.insert(rule(bot, 'Ask before payments'), 2)).toBe('inserted');
    const outcomes = await Promise.all([
      rules.insert(rule(bot, 'Ask before deleting'), 2),
      rules.insert(rule(bot, 'Ask before merging'), 2),
    ]);
    expect(outcomes.sort()).toEqual(['full', 'inserted']);
    const read = await rules.findAll(scopeOf(organizationId), bot.id);
    expect(read[0].text).toBe('Ask before payments');
    expect(read).toHaveLength(2);
  });

  it('deletes a grant or a rule only in the caller’s workspace, and never a decision as a grant', async () => {
    const bot = await create();
    const given = grant(bot, 'acme/docs');
    await insertGrant(given, 10);
    const decided = decision(bot, 'recall', 'off');
    await settings.setDecision(decided);
    const written = rule(bot, 'Ask before payments');
    await rules.insert(written, 10);
    const stranger = scopeOf(await insertOrganization(dataSource));

    expect(await settings.deleteGrant(stranger, bot.id, given.id)).toBe(false);
    expect(await rules.delete(stranger, bot.id, written.id)).toBe(false);
    expect(await settings.deleteGrant(scopeOf(organizationId), bot.id, decided.id)).toBe(false);

    expect(await settings.deleteGrant(scopeOf(organizationId), bot.id, given.id)).toBe(true);
    expect(await rules.delete(scopeOf(organizationId), bot.id, written.id)).toBe(true);
    const left = await settings.findAllForTurn(organizationId, bot.id);
    expect(left.map((row) => row.tool)).toEqual(['recall']);
    expect(await rules.findAllForTurn(organizationId, bot.id)).toEqual([]);
  });

  // What breaks this: a tool of the group left as it was, another group's or a
  // grant swept away with it, or a write into another workspace's bot.
  it('puts a group’s decisions in place of the ones its tools had, and touches nothing else', async () => {
    const bot = await create();
    await settings.setDecision(decision(bot, 'comment_on_pull_request', 'off'));
    await settings.setDecision(decision(bot, 'create_issue', 'off'));
    await settings.setDecision(decision(bot, 'recall', 'off'));
    await insertGrant(grant(bot, 'acme/docs'), 10);
    const group = ['comment_on_pull_request', 'create_issue', 'get_issue'];
    const own = { organizationId, botId: bot.id };
    const standing = async () =>
      (await settings.findAllForTurn(organizationId, bot.id))
        .map((row) => `${row.tool} ${row.decision} ${row.subject?.key ?? ''}`.trim())
        .sort();

    expect(
      await settings.replaceDecisions(own, group, (held) => {
        expect(held).toHaveLength(4);
        return [decision(bot, 'comment_on_pull_request', 'ask')];
      }),
    ).toBe('saved');
    expect(await standing()).toEqual([
      'comment_on_pull_request allow acme/docs',
      'comment_on_pull_request ask',
      'recall off',
    ]);

    const stranger = { organizationId: await insertOrganization(dataSource), botId: bot.id };
    expect(await settings.replaceDecisions(stranger, ['recall'], () => [])).toBe('missing');
    expect(await standing()).toContain('recall off');
  });

  /** Until `count` connections wait on a lock another holds. */
  const waiting = (count: number) =>
    vi.waitFor(async () => {
      const [{ held }]: { held: number }[] = await dataSource.query(
        `SELECT count(*)::int AS held FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      expect(held).toBe(count);
    });

  // What breaks this: a tool set on its own, by a person or an “Always allow”, without the bot's lock.
  it('reads a tool of the group that was set on its own meanwhile, and replaces it', async () => {
    const bot = await create();
    const holder = dataSource.createQueryRunner();
    await holder.startTransaction();
    await upsertDecisionWithin(
      holder.manager,
      new BotToolPermissionMapper().toPersistence(decision(bot, 'create_issue', 'off')),
    );
    const chosen = settings.replaceDecisions(
      { organizationId, botId: bot.id },
      ['create_issue'],
      (held) => held.map((row) => decision(bot, row.tool, row.decision === 'off' ? 'ask' : 'off')),
    );
    await waiting(1);
    await holder.commitTransaction();
    await holder.release();
    expect(await chosen).toBe('saved');
    const rows = await settings.findAllForTurn(organizationId, bot.id);
    expect(rows.map((row) => row.decision)).toEqual(['ask']);
  });

  // What breaks this: a clear without the bot's lock, which a group's choice under way writes back.
  it('puts one tool back to its default after a group’s choice under way, not in its middle', async () => {
    const bot = await create();
    const holder = dataSource.createQueryRunner();
    await holder.startTransaction();
    await upsertDecisionWithin(
      holder.manager,
      new BotToolPermissionMapper().toPersistence(decision(bot, 'create_issue', 'ask')),
    );
    const cleared = settings.clearDecision(organizationId, bot.id, 'create_issue');
    await waiting(1);
    await holder.commitTransaction();
    await holder.release();
    await cleared;
    expect(await settings.findAllForTurn(organizationId, bot.id)).toEqual([]);
  });

  // What breaks this: no lock on the bot, so both clear before either writes and
  // the longer choice's extra tools outlive the shorter one.
  it('leaves one of two racing choices for a group whole, never some of each', async () => {
    const bot = await create();
    const group = ['comment_on_pull_request', 'create_issue', 'get_issue'];
    const own = { organizationId, botId: bot.id };
    const holder = dataSource.createQueryRunner();
    await holder.startTransaction();
    await holder.query(`SELECT id FROM bot WHERE id = $1 FOR NO KEY UPDATE`, [bot.id]);
    const both = Promise.all([
      settings.replaceDecisions(own, group, () => group.map((tool) => decision(bot, tool, 'ask'))),
      settings.replaceDecisions(own, group, () => [decision(bot, 'create_issue', 'allow')]),
    ]);
    await waiting(2);
    await holder.commitTransaction();
    await holder.release();
    expect(await both).toEqual(['saved', 'saved']);
    const rows = (await settings.findAllForTurn(organizationId, bot.id)).map(
      (row) => `${row.tool} ${row.decision}`,
    );
    expect([group.map((tool) => `${tool} ask`), ['create_issue allow']]).toContainEqual(
      rows.sort(),
    );
  });

  it('goes with its bot', async () => {
    const bot = await create();
    await settings.setDecision(decision(bot, 'recall', 'off'));
    await insertGrant(grant(bot, 'acme/docs'), 10);
    await rules.insert(rule(bot, 'Ask before payments'), 10);
    await bots.delete(bot);
    const [{ count }]: { count: number }[] = await dataSource.query(
      `SELECT (SELECT count(*) FROM bot_tool_permission WHERE "botId" = $1)
            + (SELECT count(*) FROM bot_permission_rule WHERE "botId" = $1) AS count`,
      [bot.id],
    );
    expect(Number(count)).toBe(0);
  });
});
