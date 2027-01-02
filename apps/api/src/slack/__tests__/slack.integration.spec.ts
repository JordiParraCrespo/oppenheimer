import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { SlackAccountMapper } from '../database/slack-account.mapper';
import { SlackAccountOrmEntity } from '../database/slack-account.orm-entity';
import { SlackAccountRepository } from '../database/slack-account.repository';
import { SlackAccessLostDomainEvent } from '../domain/events/slack-access-lost.domain-event';
import { hashSlackOwnerCode, SlackAccountEntity } from '../domain/slack-account.entity';

/**
 * Who a bot's Slack app belongs to and answers, against a real Postgres: an
 * app is read, given a code and removed only by the bot's maker in their
 * workspace; one Slack app is one bot; a `link` code records one owner however
 * many send it, and none once replaced; and new credentials, a claimed code
 * and a refused token that land at once each keep what the others wrote.
 */
describe('slack (integration)', () => {
  let dataSource: DataSource;
  let accounts: SlackAccountRepository;
  let organizationId: OrganizationId;
  let ana: UserId;
  let ben: UserId;
  let botId: BotId;

  const scopeOf = (user: UserId, organization = organizationId, bypass = false): AccessScope => ({
    userId: user,
    organizationId: organization,
    teamIds: [],
    grants: new Map(),
    bypass,
  });

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [SlackAccountOrmEntity, OutboxMessageSchema],
      synchronize: false,
    });
    await dataSource.initialize();
    accounts = new SlackAccountRepository(
      dataSource.getRepository(SlackAccountOrmEntity),
      new SlackAccountMapper(),
      new OutboxService(dataSource),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  async function insertUser(): Promise<UserId> {
    const id = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName") VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [id, `${id}@example.com`],
    );
    return id;
  }

  async function insertOrganization(): Promise<OrganizationId> {
    const id = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [id, `acme-${id.slice(0, 8)}`],
    );
    return id;
  }

  async function insertBot(): Promise<BotId> {
    const [{ id }]: { id: BotId }[] = await dataSource.query(
      `INSERT INTO bot ("organizationId", "name") VALUES ($1, 'Juno') RETURNING id`,
      [organizationId],
    );
    return id;
  }

  beforeEach(async () => {
    organizationId = await insertOrganization();
    ana = await insertUser();
    ben = await insertUser();
    botId = await insertBot();
  });

  /** A Slack app no other test has: `UQ_slack_account_app` is across workspaces. */
  const slackApp = () => ({
    teamId: `T${randomUUID().slice(0, 8)}`,
    teamName: 'Acme',
    botUserId: 'U0JUNO',
    botName: 'juno',
  });

  const credentials = (token: string, identity = slackApp()) => ({
    identity,
    sealedBotToken: Buffer.from(`sealed:${token}`),
    sealedSigningSecret: Buffer.from('sealed:secret'),
    tokenHint: token.slice(-4),
  });

  const connect = (token = 'first', identity = slackApp(), bot = botId, userId = ana) =>
    SlackAccountEntity.connect({
      organizationId,
      userId,
      botId: bot,
      ...credentials(token, identity),
    });

  const identityOf = ({ teamId, teamName, botUserId, botName }: SlackAccountEntity) => ({
    teamId,
    teamName,
    botUserId,
    botName,
  });

  const stored = async () => (await accounts.findByBotForSystem(botId)).unwrap();

  const lost = async (accountId: string): Promise<number> => {
    const rows: unknown[] = await dataSource.query(
      `SELECT 1 FROM outbox_message WHERE "aggregateId" = $1 AND "eventName" = $2`,
      [accountId, SlackAccessLostDomainEvent.name],
    );
    return rows.length;
  };

  describe('whose app it is', () => {
    // What breaks this: a read that trusts the workspace alone, or the id alone.
    it('is its maker’s in their workspace, not a workspace-wide reader’s nor another workspace’s', async () => {
      const mine = connect();
      await accounts.put(mine);
      const elsewhere = await insertOrganization();

      expect((await accounts.findOwnById(scopeOf(ana), mine.id)).isSome()).toBe(true);
      expect((await accounts.findOwnByBot(scopeOf(ana), botId)).isSome()).toBe(true);
      for (const scope of [scopeOf(ben, organizationId, true), scopeOf(ana, elsewhere)]) {
        expect((await accounts.findOwnById(scope, mine.id)).isNone()).toBe(true);
        expect((await accounts.findOwnByBot(scope, botId)).isNone()).toBe(true);
        expect(await accounts.findAllOwn(scope)).toEqual([]);
      }
      expect((await accounts.findByIdForSystem(elsewhere, mine.id)).isNone()).toBe(true);
    });

    it('stays one bot’s: another bot connecting the same Slack app is told it is taken', async () => {
      const mine = connect();
      await accounts.put(mine);
      const other = await insertBot();

      expect(await accounts.put(connect('other', identityOf(mine), other))).toBe('taken');
      expect((await accounts.findByBotForSystem(other)).isNone()).toBe(true);
      expect((await stored()).id).toBe(mine.id);
    });

    // What breaks this: the app left with who connected it first, so the
    // colleague who just did is told it does not exist.
    it('becomes a colleague’s who connects the same bot, with no owner and no open code', async () => {
      const mine = connect();
      await accounts.put(mine);
      const { code } = mine.openOwnerLink(new Date());
      await accounts.saveOwnerLink(mine);
      const claiming = await stored();
      claiming.claimOwner(code, 'U0ANA', new Date());
      await accounts.saveOwner(claiming, hashSlackOwnerCode(code));
      const reopened = await stored();
      reopened.openOwnerLink(new Date());
      await accounts.saveOwnerLink(reopened);

      expect(await accounts.put(connect('bens', identityOf(mine), botId, ben))).toEqual({
        id: mine.id,
      });

      expect((await accounts.findOwnById(scopeOf(ana), mine.id)).isNone()).toBe(true);
      expect((await accounts.findOwnById(scopeOf(ben), mine.id)).unwrap()).toMatchObject({
        ownerSlackUserId: null,
        ownerLinkCodeHash: null,
        ownerLinkExpiresAt: null,
      });
    });

    // What breaks this: a caught unique violation read as "taken" whatever it names.
    it('throws any other refused write as it is', async () => {
      await expect(accounts.put(connect('first', slackApp(), newId()))).rejects.toThrow(
        /foreign key/,
      );
    });
  });

  describe('the owner a code records', () => {
    async function withOpenCode() {
      const account = connect();
      await accounts.put(account);
      const { code } = account.openOwnerLink(new Date());
      await accounts.saveOwnerLink(account);
      return { account, code };
    }

    it('is the first of two who send it at once, and the code is used up', async () => {
      const { code } = await withOpenCode();
      const [first, second] = [await stored(), await stored()];
      expect(first.claimOwner(code, 'U0ANA', new Date())).toBe(true);
      expect(second.claimOwner(code, 'U0BEN', new Date())).toBe(true);

      const won = await Promise.all(
        [first, second].map((claim) => accounts.saveOwner(claim, hashSlackOwnerCode(code))),
      );

      expect([...won].sort()).toEqual([false, true]);
      expect(await stored()).toMatchObject({
        ownerSlackUserId: won[0] ? 'U0ANA' : 'U0BEN',
        ownerLinkCodeHash: null,
        ownerLinkExpiresAt: null,
      });
    });

    it('is nobody from a code a newer one replaced, and the newer one still works', async () => {
      const { code } = await withOpenCode();
      const late = await stored();
      late.claimOwner(code, 'U0BEN', new Date());
      const renewed = await stored();
      const next = renewed.openOwnerLink(new Date());
      await accounts.saveOwnerLink(renewed);

      expect(await accounts.saveOwner(late, hashSlackOwnerCode(code))).toBe(false);
      const now = await stored();
      expect(now.ownerSlackUserId).toBeNull();
      expect(now.claimOwner(next.code, 'U0ANA', new Date())).toBe(true);
      expect(await accounts.saveOwner(now, hashSlackOwnerCode(next.code))).toBe(true);
    });

    // What breaks this: new credentials writing back the owner and the code as
    // they were loaded, so the owner is unlinked and the used code opens again.
    it('stays when new credentials of the same app, loaded before the claim, land after it', async () => {
      const { account, code } = await withOpenCode();
      const reconnecting = await stored();
      const claiming = await stored();
      claiming.claimOwner(code, 'U0ANA', new Date());
      expect(await accounts.saveOwner(claiming, hashSlackOwnerCode(code))).toBe(true);

      reconnecting.replaceCredentials(credentials('second', identityOf(account)), new Date());
      await accounts.put(reconnecting);

      expect(await stored()).toMatchObject({
        tokenHint: 'cond',
        ownerSlackUserId: 'U0ANA',
        ownerLinkCodeHash: null,
      });
    });

    it('is forgotten when the credentials are another Slack app’s, even one claimed meanwhile', async () => {
      const { code } = await withOpenCode();
      const reconnecting = await stored();
      const claiming = await stored();
      claiming.claimOwner(code, 'U0ANA', new Date());
      await accounts.saveOwner(claiming, hashSlackOwnerCode(code));

      reconnecting.replaceCredentials(credentials('second'), new Date());
      await accounts.put(reconnecting);

      expect((await stored()).ownerSlackUserId).toBeNull();
    });
  });

  // What breaks this: the app taking the id of whichever connect wrote last, so
  // the other request's answer, and what already points at the app, name no row;
  // or the second connect losing to the first on `UQ_slack_account_app`, and the
  // bot being told its own app is another's. Which index refuses the second is
  // up to timing, so many pairs race.
  it('keeps one id when a bot’s first two connects land at once, and tells both', async () => {
    for (let pair = 0; pair < 250; pair += 1) {
      const bot = await insertBot();
      const identity = slackApp();
      const put = await Promise.all(
        ['first', 'second'].map((token) => accounts.put(connect(token, identity, bot))),
      );
      const { id } = (await accounts.findByBotForSystem(bot)).unwrap();
      expect(put).toEqual([{ id }, { id }]);
    }
  });

  describe('a token Slack refused', () => {
    it('reads revoked, and tells the routines once however many calls it refused', async () => {
      const account = connect();
      await accounts.put(account);
      const calls = [await stored(), await stored()];
      for (const call of calls) call.revoke('token_revoked', new Date());

      await Promise.all(calls.map((call) => accounts.saveStatus(call)));

      expect(await stored()).toMatchObject({ status: 'revoked', statusReason: 'token_revoked' });
      expect(await lost(account.id)).toBe(1);
    });

    // What breaks this: a slow call on the old token failing after the person
    // pasted a new one, which then reads revoked and pauses every routine.
    it('leaves the app connected when new credentials replaced that token meanwhile', async () => {
      const account = connect();
      await accounts.put(account);
      const slow = await stored();
      const reconnecting = await stored();
      reconnecting.replaceCredentials(credentials('second', identityOf(account)), new Date());
      await accounts.put(reconnecting);

      slow.revoke('token_revoked', new Date());
      await accounts.saveStatus(slow);

      expect(await stored()).toMatchObject({ status: 'connected', statusReason: null });
      expect(await lost(account.id)).toBe(0);
    });
  });

  it('is forgotten when its maker disconnects it, telling its routines', async () => {
    const account = connect();
    await accounts.put(account);
    account.remove();
    await accounts.delete(account);
    expect((await accounts.findByBotForSystem(botId)).isNone()).toBe(true);
    expect(await lost(account.id)).toBe(1);
  });
});
