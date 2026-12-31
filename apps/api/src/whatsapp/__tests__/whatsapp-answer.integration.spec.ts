import { randomUUID } from 'node:crypto';
import { ResourceRegistry } from '@oppenheimer/backend-authz';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import {
  type HostId,
  type OrganizationId,
  type UserId,
  WHATSAPP_ACCOUNTS_MAX,
} from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../__tests__/port-fake.spec-support';
import { planOf, sentStatements } from '../../__tests__/sent-statements.spec-support';
import { ScopeResolver } from '../../authz/application/scope.resolver';
import { AccessGrantOrmEntity } from '../../authz/database/access-grant.orm-entity';
import { AccessGrantRepository } from '../../authz/database/access-grant.repository';
import { AccessGrantMapper } from '../../authz/database/authz.mapper';
import { PrincipalRepository } from '../../authz/database/principal.repository';
import { BotCopyRegistry } from '../../bots/application/bot-copy.registry';
import { BotResource } from '../../bots/bots.resource';
import { BotMapper } from '../../bots/database/bot.mapper';
import { BotOrmEntity } from '../../bots/database/bot.orm-entity';
import { BotRepository } from '../../bots/database/bot.repository';
import { BotDocumentMapper } from '../../bots/database/bot-document.mapper';
import { BotGroupOrmEntity } from '../../bots/database/bot-group.orm-entity';
import { BotSkillMapper } from '../../bots/database/bot-skill.mapper';
import { FindBotsQuery } from '../../bots/queries/find-bots/find-bots.query';
import { FindBotsQueryHandler } from '../../bots/queries/find-bots/find-bots.query-handler';
import { FindSoleBotsByNameQuery } from '../../bots/queries/find-sole-bots-by-name/find-sole-bots-by-name.query';
import { FindSoleBotsByNameQueryHandler } from '../../bots/queries/find-sole-bots-by-name/find-sole-bots-by-name.query-handler';
import { MemberOrmEntity } from '../../organizations/database/member.orm-entity';
import { TeamOrmEntity } from '../../organizations/database/team.orm-entity';
import { TeamMemberOrmEntity } from '../../organizations/database/team-member.orm-entity';
import { RoleOrmEntity } from '../../roles/database/role.orm-entity';
import { RoleMapper } from '../../roles/database/roles.mapper';
import { UserRoleOrmEntity } from '../../roles/database/user-role.orm-entity';
import { UserRoleRepository } from '../../roles/database/user-role.repository';
import { WhatsappAnswerResolver } from '../application/whatsapp-answer.resolver';
import { WhatsappAccountMapper } from '../database/whatsapp-account.mapper';
import { WhatsappAccountOrmEntity } from '../database/whatsapp-account.orm-entity';
import { WhatsappAccountRepository } from '../database/whatsapp-account.repository';
import { WhatsappMessageMapper } from '../database/whatsapp-message.mapper';
import { WhatsappMessageOrmEntity } from '../database/whatsapp-message.orm-entity';
import { WhatsappMessageRepository } from '../database/whatsapp-message.repository';
import { WhatsappAccountEntity } from '../domain/whatsapp-account.entity';
import type { WhatsappMessageDraft } from '../domain/whatsapp-message.types';
import { whatsappReplyResolverFake } from './whatsapp-collaborators.spec-support';
import { whatsappChatGrantRepositoryFake } from './whatsapp-ports.spec-support';

/**
 * What deciding a batch of the owner's messages reads from a real Postgres,
 * the scope and the bots' own repository included: which bot each "Name:"
 * switches to and which words each reply quotes, in a number of statements
 * that does not grow with the names or the quotes. What the messages come to
 * otherwise is `whatsapp-handlers.spec.ts`.
 */
describe('deciding a WhatsApp batch (integration)', () => {
  const OWNER = '34600999888@s.whatsapp.net';
  const SPARE = '34600111222@s.whatsapp.net';
  const guarded = watchUnexpectedCalls();

  let dataSource: DataSource;
  let accounts: WhatsappAccountRepository;
  let messages: WhatsappMessageRepository;
  let resolver: WhatsappAnswerResolver;
  let organizationId: OrganizationId;
  let ana: UserId;
  let account: WhatsappAccountEntity;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        AccessGrantOrmEntity,
        BotGroupOrmEntity,
        BotOrmEntity,
        MemberOrmEntity,
        OutboxMessageSchema,
        RoleOrmEntity,
        TeamMemberOrmEntity,
        TeamOrmEntity,
        UserRoleOrmEntity,
        WhatsappAccountOrmEntity,
        WhatsappMessageOrmEntity,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    accounts = new WhatsappAccountRepository(
      dataSource.getRepository(WhatsappAccountOrmEntity),
      new WhatsappAccountMapper(),
      new OutboxService(dataSource),
    );
    messages = new WhatsappMessageRepository(
      dataSource.getRepository(WhatsappMessageOrmEntity),
      new WhatsappMessageMapper(),
      new OutboxService(dataSource),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    const registry = new ResourceRegistry();
    registry.register(BotResource);
    const scopes = new ScopeResolver(
      new PrincipalRepository(
        dataSource.getRepository(MemberOrmEntity),
        dataSource.getRepository(TeamOrmEntity),
        dataSource.getRepository(TeamMemberOrmEntity),
        dataSource.getRepository(RoleOrmEntity),
      ),
      new AccessGrantRepository(
        dataSource.getRepository(AccessGrantOrmEntity),
        new AccessGrantMapper(),
      ),
      new UserRoleRepository(
        dataSource.getRepository(UserRoleOrmEntity),
        dataSource.getRepository(RoleOrmEntity),
        new RoleMapper(),
      ),
      registry,
    );
    const bots = new BotRepository(
      dataSource.getRepository(BotOrmEntity),
      new BotMapper(),
      new BotDocumentMapper(),
      new BotSkillMapper(),
      new BotCopyRegistry(),
      new OutboxService(dataSource),
    );
    const findBots = new FindBotsQueryHandler(bots);
    const findSoleBots = new FindSoleBotsByNameQueryHandler(bots);
    resolver = new WhatsappAnswerResolver(
      guarded(
        queryBusFake(async (query: unknown) => {
          if (query instanceof FindBotsQuery) return findBots.execute(query);
          if (query instanceof FindSoleBotsByNameQuery) return findSoleBots.execute(query);
          throw new Error('The resolver asked something else of the bus');
        }),
      ),
      scopes,
      guarded(whatsappReplyResolverFake()),
      guarded(whatsappChatGrantRepositoryFake()),
      accounts,
      messages,
    );

    organizationId = await insertOrganization();
    ana = await insertUser();
    account = await link(ana);
  });

  async function insertOrganization(): Promise<OrganizationId> {
    const id = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [id, `acme-${id}`],
    );
    return id;
  }

  async function insertUser(): Promise<UserId> {
    const id = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [id, `${id}@example.com`],
    );
    return id;
  }

  /** A number of `userId`'s on a host of its own, its owner confirmed. */
  async function link(userId: UserId): Promise<WhatsappAccountEntity> {
    const hostId = newId<HostId>();
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [hostId, userId, randomUUID()],
    );
    const linked = WhatsappAccountEntity.link({ organizationId, userId, hostId, label: 'Spare' });
    linked.report({ state: 'connected', phone: SPARE }, new Date());
    const now = new Date();
    linked.confirmOwner(linked.nameOwner(OWNER, now)?.code ?? '', now);
    await accounts.insert(linked, WHATSAPP_ACCOUNTS_MAX);
    return linked;
  }

  /** Bots of these names, in the Employees order they are given in; answers their ids. */
  async function insertBots(
    names: readonly string[],
    of: { organizationId?: OrganizationId; userId?: UserId | null } = {},
  ): Promise<string[]> {
    const ids = names.map(() => randomUUID());
    await dataSource.query(
      `INSERT INTO bot ("id", "organizationId", "createdByUserId", "name", "position")
       SELECT b.id, $1, $2, b.name, b.at - 1
         FROM unnest($3::uuid[], $4::varchar[]) WITH ORDINALITY AS b(id, name, at)`,
      [of.organizationId ?? organizationId, of.userId === undefined ? ana : of.userId, ids, names],
    );
    return ids;
  }

  function fromOwner(
    externalId: string,
    text: string,
    overrides: Partial<WhatsappMessageDraft> = {},
  ): WhatsappMessageDraft {
    return {
      accountId: account.id,
      organizationId,
      externalId,
      chatId: OWNER,
      chatKind: 'direct',
      chatName: 'Me',
      senderId: OWNER,
      senderName: 'Ana',
      fromMe: false,
      text,
      media: null,
      quotedId: null,
      sentAt: new Date(),
      sentByBotId: null,
      voiceSeconds: null,
      transcript: null,
      switchesToBotId: null,
      isReply: false,
      mentions: [],
      quotedSenderId: null,
      ...overrides,
    };
  }

  /** A "Name: hi" each: the bot it switched the chat to, by the message's own words. */
  async function switches(names: readonly string[]): Promise<Array<[string, string | null]>> {
    const { drafts } = await resolver.decide(
      account,
      names.map((name, at) => fromOwner(`M${at}`, `${name}: hi`)),
      new Date(),
    );
    return drafts.map((draft, at) => [names[at] ?? '', draft.switchesToBotId]);
  }

  describe('the bot a "Name:" switches to', () => {
    // What breaks this: a name two bots share picking one of them, a bot past a
    // page read as nobody's, a bot of another person or workspace answering, or
    // names that compare alike resolved to different bots.
    it('is the owner’s one bot of that name, wherever it is in their list, and nobody for the rest', async () => {
      const ben = await insertUser();
      const elsewhere = await insertOrganization();
      const [juno] = await insertBots(['Juno']);
      await insertBots(Array.from({ length: 1_200 }, (_, at) => `Filler ${at}`));
      // Heavily skewed: one name on hundreds of bots, beside names on one or two.
      await insertBots(Array.from({ length: 300 }, () => 'Desk'));
      await insertBots(['Shop', 'shop']);
      const [feynman, cafe] = await insertBots(['Feynman-2', ' Café  ☕ ']);
      await insertBots(['Juno', 'Bens Own'], { userId: ben });
      await insertBots(['Nobodys Own'], { userId: null });
      await insertBots(['Juno', 'Elsewhere'], { organizationId: elsewhere });

      const names = [
        'feynman 2',
        'Desk',
        'Juno',
        'Note',
        'FEYNMAN_2',
        'Shop',
        'Bens own',
        'café ☕',
        'Nobodys own',
        'Elsewhere',
        'juno',
        'Juno',
      ];
      expect(await switches(names)).toEqual([
        ['feynman 2', feynman],
        ['Desk', null],
        ['Juno', juno],
        ['Note', null],
        ['FEYNMAN_2', feynman],
        ['Shop', null],
        ['Bens own', null],
        ['café ☕', cafe],
        ['Nobodys own', null],
        ['Elsewhere', null],
        ['juno', juno],
        ['Juno', juno],
      ]);
    });

    // What breaks this: a name looked up by itself, its scope, page and count
    // again for each, or every bot of a shared name read to learn it is shared.
    it('takes as many statements for 20 names as for one, and reads a row a name at most', async () => {
      const names = Array.from({ length: 20 }, (_, at) => `Bot ${at}`);
      await insertBots(names);
      await insertBots(Array.from({ length: 300 }, () => 'Bot 7'));

      const one = await sentStatements(() => switches(names.slice(0, 1)));
      const twenty = await sentStatements(() => switches(names));
      expect(twenty).toHaveLength(one.length);

      const lookups = twenty.filter(({ sql }) => sql.includes('FROM "bot"'));
      expect(lookups).toHaveLength(1);
      const [lookup] = lookups;
      const rows: unknown[] = await dataSource.query(lookup?.sql ?? '', lookup?.parameters);
      expect(rows).toHaveLength(19);
    });

    it('asks nothing of the database for a batch that names nobody', async () => {
      const sent = await sentStatements(() =>
        resolver.decide(account, [fromOwner('M0', 'what sold?')], new Date()),
      );
      expect(sent).toEqual([]);
    });
  });

  describe('the words a reply quotes', () => {
    const quoting = (externalId: string, quotedId: string) =>
      fromOwner(externalId, `about ${quotedId}`, { quotedId });

    const repliesTo = async (drafts: WhatsappMessageDraft[]) => {
      const batch = await resolver.decide(account, drafts, new Date());
      return drafts.map((draft) => {
        const action = batch.actionOf(draft);
        return action.kind === 'owner' ? action.repliesTo : action.kind;
      });
    };

    // What breaks this: a reply given another reply's words, a voice note's
    // transcript or the batch's own copy passed over, or the words of another
    // chat's or another number's message of the same id.
    it('are its own chat’s, from the batch first and else as stored', async () => {
      const other = await link(ana);
      await messages.insertMany([
        fromOwner('TEXT', '  Three flights  '),
        fromOwner('BOTH', 'as stored'),
        fromOwner('BLANK', ' '),
        fromOwner('VOICE', '', { media: 'audio', voiceSeconds: 3, transcript: 'the 13:40 one' }),
        fromOwner('THEIRS', 'in Marta’s chat', { chatId: '34600333444@s.whatsapp.net' }),
        fromOwner('OTHER', 'on the other number', { accountId: other.id }),
      ]);
      expect(
        await repliesTo([
          quoting('M0', 'VOICE'),
          quoting('M1', 'TEXT'),
          fromOwner('BOTH', 'as sent again'),
          quoting('M2', 'BOTH'),
          quoting('M3', 'GONE'),
          quoting('M4', 'TEXT'),
          quoting('M5', 'THEIRS'),
          quoting('M6', 'OTHER'),
          quoting('M7', 'BLANK'),
          fromOwner('VOICE', '', { media: 'audio', voiceSeconds: 3 }),
        ]),
      ).toEqual([
        'the 13:40 one',
        'Three flights',
        null,
        'as sent again',
        null,
        'Three flights',
        null,
        null,
        null,
        null,
      ]);
    });

    // What breaks this: one read per reply, or one read of everything the number
    // holds, which a plain join is planned as while the table has no statistics.
    it('take one statement for 20 replies, as for one, probing for each quoted message', async () => {
      const ids = Array.from({ length: 20 }, (_, at) => `Q${at}`);
      await messages.insertMany(ids.map((id) => fromOwner(id, `said ${id}`)));
      const replies = ids.map((id) => quoting(`R-${id}`, id));

      expect(await sentStatements(() => repliesTo(replies.slice(0, 1)))).toHaveLength(1);
      const [read, ...others] = await sentStatements(() => repliesTo(replies));
      expect(others).toEqual([]);
      if (!read) throw new Error('The replies read nothing');
      expect(await planOf(dataSource, read)).not.toContain('Hash Join');
      await dataSource.query('ANALYZE whatsapp_message');
      expect(await planOf(dataSource, read)).toMatch(
        /UQ_whatsapp_message_external.*\n\s*Index Cond: .*"chatId".*"externalId"/,
      );
      expect(await repliesTo(replies)).toEqual(ids.map((id) => `said ${id}`));
    });
  });
});
