import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { systemClock } from '@oppenheimer/backend-core';
import {
  type KeysetCursor,
  newId,
  OutboxMessageSchema,
  OutboxService,
} from '@oppenheimer/backend-ddd';
import {
  type BotId,
  type BotMemoryScope,
  type HostId,
  MODEL_PROVIDER_KEYS_MAX,
  type OrganizationId,
  type SaveBotMemoryDto,
  type UserId,
} from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { memoryClears } from '../../bots-chat/__tests__/bot-rows.spec-support';
import { BotPermissionCopyRepository } from '../../bots-chat/database/bot-permission-copy.repository';
import { hostAccessFake } from '../../hosts/__tests__/hosts-ports.spec-support';
import { allowWhatsappChat } from '../../whatsapp/__tests__/whatsapp-chat-grant.spec-support';
import { BotCopyRegistry } from '../application/bot-copy.registry';
import { BotLookupResolver } from '../application/bot-lookup.resolver';
import { botMemoryCursors } from '../application/memory/bot-memory-cursor.policy';
import { ModelProviderResolver } from '../application/model-access/model-provider.resolver';
import { NewBotProviderResolver } from '../application/model-access/new-bot-provider.resolver';
import { CreateBotCommand } from '../commands/create-bot/create-bot.command';
import { CreateBotCommandHandler } from '../commands/create-bot/create-bot.command-handler';
import { DeleteBotCommand } from '../commands/delete-bot/delete-bot.command';
import { DeleteBotCommandHandler } from '../commands/delete-bot/delete-bot.command-handler';
import { DeleteModelProviderCredentialCommand } from '../commands/delete-model-provider-credential/delete-model-provider-credential.command';
import { DeleteModelProviderCredentialCommandHandler } from '../commands/delete-model-provider-credential/delete-model-provider-credential.command-handler';
import { BotMapper } from '../database/bot.mapper';
import { BotOrmEntity } from '../database/bot.orm-entity';
import { BotRepository } from '../database/bot.repository';
import { BotChatStateRepository } from '../database/bot-chat-state.repository';
import { BotDocumentMapper } from '../database/bot-document.mapper';
import { BotDocumentOrmEntity } from '../database/bot-document.orm-entity';
import { BotDocumentRepository } from '../database/bot-document.repository';
import { BotDocumentRevisionOrmEntity } from '../database/bot-document-revision.orm-entity';
import { BotGroupMapper } from '../database/bot-group.mapper';
import { BotGroupOrmEntity } from '../database/bot-group.orm-entity';
import { BotGroupRepository } from '../database/bot-group.repository';
import { BotMemoryFactMapper } from '../database/bot-memory-fact.mapper';
import { BotMemoryFactOrmEntity } from '../database/bot-memory-fact.orm-entity';
import { BotMemoryFactRepository } from '../database/bot-memory-fact.repository';
import { BotSkillMapper } from '../database/bot-skill.mapper';
import { BotSkillOrmEntity } from '../database/bot-skill.orm-entity';
import { BotSkillRepository } from '../database/bot-skill.repository';
import { AddMemoryFactPosition1798727065319 } from '../database/migrations/1798727065319-AddMemoryFactPosition';
import { ModelProviderCredentialMapper } from '../database/model-provider-credential.mapper';
import { ModelProviderCredentialOrmEntity } from '../database/model-provider-credential.orm-entity';
import { ModelProviderCredentialRepository } from '../database/model-provider-credential.repository';
import { PersonMemoryMapper } from '../database/person-memory.mapper';
import { PersonMemoryOrmEntity } from '../database/person-memory.orm-entity';
import { PersonMemoryRepository } from '../database/person-memory.repository';
import { UtilityModelSettingsOrmEntity } from '../database/utility-model-settings.orm-entity';
import { UtilityModelSettingsRepository } from '../database/utility-model-settings.repository';
import { BotEntity } from '../domain/bot.entity';
import { userActor } from '../domain/bot.types';
import { BotDocumentEntity } from '../domain/documents/bot-document.entity';
import { BotMemoryFactEntity } from '../domain/memory/bot-memory-fact.entity';
import { factsNamedBy, memoryWritesOf } from '../domain/memory/memory-save.policy';
import { ModelProviderCredentialEntity } from '../domain/model-access/model-provider-credential.entity';
import { BotGroupEntity } from '../domain/sidebar/bot-group.entity';
import { BotSkillEntity } from '../domain/skills/bot-skill.entity';
import { botRepositoryFake, providerKeySealerFake } from './bots-ports.spec-support';

/**
 * Bots against a real Postgres: the migration's keys and checks, the sidebar
 * order a move and a group delete leave, the document's conditional write under
 * two writers, the memory cap under two adders, a skill's unique name and cap,
 * and the workspace boundary on every read; a bot made by a bot, its composite
 * "created by" link and the key that makes its creation happen once, under two
 * racing creations. The schema is the migrations', so a wrong key fails here.
 */
describe('bots (integration)', () => {
  let dataSource: DataSource;
  let bots: BotRepository;
  let groups: BotGroupRepository;
  let documents: BotDocumentRepository;
  let memory: BotMemoryFactRepository;
  let skills: BotSkillRepository;
  let credentials: ModelProviderCredentialRepository;
  let organizationId: OrganizationId;
  let userId: UserId;

  const scopeOf = (organization: OrganizationId | null): AccessScope => ({
    userId,
    organizationId: organization,
    teamIds: [],
    grants: new Map(),
    bypass: false,
  });
  const scope = () => scopeOf(organizationId);

  beforeAll(async () => {
    const db = await useTestDatabase();

    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        BotOrmEntity,
        BotGroupOrmEntity,
        BotDocumentOrmEntity,
        BotDocumentRevisionOrmEntity,
        BotMemoryFactOrmEntity,
        BotSkillOrmEntity,
        ModelProviderCredentialOrmEntity,
        PersonMemoryOrmEntity,
        UtilityModelSettingsOrmEntity,
        OutboxMessageSchema,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    const documentMapper = new BotDocumentMapper();
    // The chat's contribution, as BotsChatModule registers it: a duplicate's
    // tool decisions and rules are written on its insert.
    const copies = new BotCopyRegistry();
    copies.registerAll([new BotPermissionCopyRepository()]);
    bots = new BotRepository(
      dataSource.getRepository(BotOrmEntity),
      new BotMapper(),
      documentMapper,
      new BotSkillMapper(),
      copies,
      new OutboxService(dataSource),
    );
    groups = new BotGroupRepository(
      dataSource.getRepository(BotGroupOrmEntity),
      dataSource,
      new BotGroupMapper(),
    );
    documents = new BotDocumentRepository(
      dataSource.getRepository(BotDocumentOrmEntity),
      dataSource.getRepository(BotDocumentRevisionOrmEntity),
      new OutboxService(dataSource),
      documentMapper,
    );
    memory = new BotMemoryFactRepository(
      dataSource.getRepository(BotMemoryFactOrmEntity),
      dataSource,
      new BotMemoryFactMapper(),
      memoryClears(),
    );
    skills = new BotSkillRepository(
      dataSource.getRepository(BotSkillOrmEntity),
      dataSource,
      new BotSkillMapper(),
    );
    credentials = new ModelProviderCredentialRepository(
      dataSource.getRepository(ModelProviderCredentialOrmEntity),
      new ModelProviderCredentialMapper(),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = await insertOrganization();
    userId = await insertUser();
  });

  async function insertUser(): Promise<UserId> {
    const id = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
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

  async function insertHost(): Promise<HostId> {
    const hostId = newId<HostId>();
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [hostId, userId, randomUUID()],
    );
    return hostId;
  }

  async function create(
    name: string,
    options: {
      groupId?: string | null;
      homeHostId?: HostId | null;
      organization?: OrganizationId;
      createdBy?: UserId;
    } = {},
  ): Promise<BotEntity> {
    const bot = BotEntity.createNew({
      organizationId: options.organization ?? organizationId,
      createdByUserId: options.createdBy ?? userId,
      name,
      description: '',
      avatarColor: 'mint',
      groupId: options.groupId ?? null,
      homeHostId: options.homeHostId ?? null,
      provider: 'anthropic',
    });
    const docs = (['soul', 'instructions'] as const).map((documentName) =>
      BotDocumentEntity.initial(
        {
          organizationId: bot.organizationId,
          botId: bot.id,
          name: documentName,
          content: documentName === 'soul' ? `You are ${name}.` : '',
          actor: userActor(userId),
        },
        new Date(),
      ),
    );
    expect(await bots.insert(bot, docs)).toBe('saved');
    return bot;
  }

  async function addGroup(name: string): Promise<BotGroupEntity> {
    const group = BotGroupEntity.createNew({ organizationId, name });
    expect(await groups.insert(group)).toBe('saved');
    return group;
  }

  const order = async (groupId: string | null) =>
    (await bots.findAll(scope()))
      .filter((bot) => bot.groupId === groupId)
      .map((bot) => [bot.name, bot.position]);

  it('stores a bot that comes with no documents', async () => {
    const bot = BotEntity.createNew({
      organizationId,
      createdByUserId: userId,
      name: 'Ada',
      description: '',
      avatarColor: 'mint',
      groupId: null,
      homeHostId: null,
      provider: 'anthropic',
    });
    expect(await bots.insert(bot, [])).toBe('saved');
    expect(await documents.findAll(scope(), bot.id)).toEqual([]);
  });

  // What breaks this: a write of the sidebar's line that names the workspace
  // or the bot, not both, so one bot's words show on another's row.
  it('writes the sidebar’s line on the one bot of the one workspace it is asked for', async () => {
    const [ada, grace] = [await create('Ada'), await create('Grace')];
    const state = new BotChatStateRepository();
    const lines = async () =>
      (await bots.findAll(scope())).map((bot) => [bot.name, bot.lastMessagePreview]);
    const said = { role: 'user', content: 'Ship it' } as const;
    const manager = dataSource.manager;

    await state.recordWordsWithin(manager, { organizationId, botId: ada.id }, said);
    await state.recordWordsWithin(manager, { organizationId: newId(), botId: grace.id }, said);
    expect(await lines()).toEqual([
      ['Ada', 'Ship it'],
      ['Grace', null],
    ]);

    await state.clearWordsWithin(manager, { organizationId, botId: grace.id });
    await state.clearWordsWithin(manager, { organizationId: newId(), botId: ada.id });
    await state.replaceWordsWithin(
      manager,
      { organizationId: newId(), botId: ada.id },
      { last: null, lastReplyAt: null },
    );
    expect(await lines()).toEqual([
      ['Ada', 'Ship it'],
      ['Grace', null],
    ]);
  });

  it('creates a bot last in its group, with both documents and their first revisions', async () => {
    await create('Ana');
    const bea = await create('Bea');
    expect(await order(null)).toEqual([
      ['Ana', 0],
      ['Bea', 1],
    ]);
    const stored = await documents.findAll(scope(), bea.id);
    expect(stored.map((document) => [document.name, document.revision])).toEqual([
      ['soul', 1],
      ['instructions', 1],
    ]);
    const history = await documents.findRevisions(scope(), bea.id, 'soul', 50);
    expect(history.next).toBeNull();
    expect(history.items).toMatchObject([
      { revision: 1, content: 'You are Bea.', author: 'user', authorUserId: userId },
    ]);
  });

  // What breaks this: a write from a stale copy landing over the one that won.
  it('lands the first write of a document and refuses a rival from the same copy', async () => {
    const blank = await create('Cleo');
    const instructions = await documents.findOne(scope(), blank.id, 'instructions');
    const document = instructions.unwrap();
    document.write(
      { content: 'Review PRs.', baseRevision: 1, actor: userActor(userId) },
      new Date(),
    );
    expect(await documents.save(document)).toBe('saved');

    const stale = (await documents.findOne(scope(), blank.id, 'instructions')).unwrap();
    const rival = BotDocumentEntity.create({
      id: stale.id,
      props: { ...stale.getProps(), content: '', revision: 1 },
    });
    rival.write(
      { content: 'Something else.', baseRevision: 1, actor: userActor(userId) },
      new Date(),
    );
    expect(await documents.save(rival)).toBe('conflict');
    expect((await documents.findOne(scope(), blank.id, 'instructions')).unwrap().content).toBe(
      'Review PRs.',
    );
  });

  it('moves a bot into a group at an index and closes up both lists', async () => {
    const group = await addGroup('Engineering');
    const ana = await create('Ana');
    await create('Bea');
    await create('Cid', { groupId: group.id });
    await create('Dee', { groupId: group.id });

    const moved = (await bots.findOneById(scope(), ana.id)).unwrap();
    moved.moveTo(group.id, 1);
    expect(await bots.save(moved)).toBe('saved');
    expect(moved.position).toBe(1);
    expect(await order(group.id)).toEqual([
      ['Cid', 0],
      ['Ana', 1],
      ['Dee', 2],
    ]);
    // The list it left keeps its order; the gap is harmless and closes on the next move.
    expect((await order(null)).map(([name]) => name)).toEqual(['Bea']);
  });

  it('keeps both of two edits made from the same copy: each writes only what it changed', async () => {
    const group = await addGroup('Engineering');
    const ana = await create('Ana');
    const recoloured = (await bots.findOneById(scope(), ana.id)).unwrap();
    const regrouped = (await bots.findOneById(scope(), ana.id)).unwrap();

    recoloured.edit({ avatarColor: 'coral' }, new Date());
    regrouped.moveTo(group.id, undefined);
    regrouped.edit({ model: 'claude-opus-5-5', effort: 'high' }, new Date());
    expect(await bots.save(recoloured)).toBe('saved');
    expect(await bots.save(regrouped)).toBe('saved');

    expect((await bots.findOneById(scope(), ana.id)).unwrap()).toMatchObject({
      avatarColor: 'coral',
      groupId: group.id,
      model: 'claude-opus-5-5',
      effort: 'high',
    });
  });

  it("keeps a picked face, and drops it again so the bot wears its id's face", async () => {
    const ana = await create('Ana');
    const face = { hat: 'tophat', eyes: 'wink', mouth: 'grin' } as const;
    const picked = (await bots.findOneById(scope(), ana.id)).unwrap();
    picked.edit({ avatarFace: face }, new Date());
    expect(await bots.save(picked)).toBe('saved');
    expect((await bots.findOneById(scope(), ana.id)).unwrap().avatarFace).toEqual(face);

    const dropped = (await bots.findOneById(scope(), ana.id)).unwrap();
    dropped.edit({ avatarFace: null }, new Date());
    expect(await bots.save(dropped)).toBe('saved');
    expect((await bots.findOneById(scope(), ana.id)).unwrap().avatarFace).toBeNull();
  });

  it('answers group-missing for a move into a group deleted under it, and writes nothing', async () => {
    const group = await addGroup('Gone');
    const ana = await create('Ana');
    await groups.delete(group);
    const moved = (await bots.findOneById(scope(), ana.id)).unwrap();
    moved.moveTo(group.id, undefined);
    expect(await bots.save(moved)).toBe('group-missing');
    expect((await bots.findOneById(scope(), ana.id)).unwrap().groupId).toBeNull();
  });

  it('deleting a group appends its bots, in order, after the ungrouped ones', async () => {
    const group = await addGroup('Ops');
    await create('Ana');
    await create('Cid', { groupId: group.id });
    await create('Dee', { groupId: group.id });
    await groups.delete(group);
    expect(await order(null)).toEqual([
      ['Ana', 0],
      ['Cid', 1],
      ['Dee', 2],
    ]);
    expect((await groups.findOneById(scope(), group.id)).isNone()).toBe(true);
  });

  it('keeps group names unique in a workspace whatever their case, and not across workspaces', async () => {
    await addGroup('Engineering');
    expect(
      await groups.insert(BotGroupEntity.createNew({ organizationId, name: 'engineering' })),
    ).toBe('name-taken');
    const other = await insertOrganization();
    expect(
      await groups.insert(BotGroupEntity.createNew({ organizationId: other, name: 'Engineering' })),
    ).toBe('saved');
  });

  it('reorders groups, renumbering the sidebar', async () => {
    const a = await addGroup('A');
    await addGroup('B');
    const c = await addGroup('C');
    c.moveTo(0);
    expect(await groups.save(c)).toBe('saved');
    expect((await groups.findAll(scope())).map((group) => [group.name, group.position])).toEqual([
      ['C', 0],
      ['A', 1],
      ['B', 2],
    ]);
    expect((await groups.findOneById(scope(), a.id)).unwrap().position).toBe(1);
  });

  it('lists the bots in the Employees order: groups by position, then Ungrouped', async () => {
    const ops = await addGroup('Ops');
    const design = await addGroup('Design');
    await create('Una');
    await create('Ola', { groupId: ops.id });
    await create('Dot', { groupId: design.id });
    await create('Oz', { groupId: ops.id });
    design.moveTo(0);
    expect(await groups.save(design)).toBe('saved');
    // A section's Bots heading narrows this list, so its order is the sidebar's.
    expect((await bots.findAll(scope())).map((bot) => bot.name)).toEqual([
      'Dot',
      'Ola',
      'Oz',
      'Una',
    ]);
  });

  it('pages the bots in the same order, searches their names literally and narrows by id and by name', async () => {
    const ops = await addGroup('Ops_team');
    const made = [
      await create('50% off'),
      await create('50x off'),
      await create('snake_case', { groupId: ops.id }),
      await create('snakeXcase'),
      await create('Café ☕'),
    ];
    const everyName = (await bots.findAll(scope())).map((bot) => bot.name);

    // Page after page, in the Employees order, each bot once.
    const paged: string[] = [];
    for (let offset = 0; offset < made.length; offset += 2) {
      const page = await bots.findPage(scope(), {}, offset, 2);
      expect(page.total).toBe(made.length);
      paged.push(...page.items.map((bot) => bot.name));
    }
    expect(paged).toEqual(everyName);

    const named = async (filter: { q?: string; ids?: string[]; names?: string[] }) =>
      (await bots.findPage(scope(), filter, 0, 50)).items.map((bot) => bot.name);
    // `%` and `_` are letters, not wildcards.
    expect(await named({ q: '50%' })).toEqual(['50% off']);
    expect(await named({ q: 'snake_' })).toEqual(['snake_case']);
    expect(await named({ q: '☕' })).toEqual(['Café ☕']);
    expect(await named({ q: 'CAFÉ' })).toEqual(['Café ☕']);
    expect(await named({ ids: [made[1].id] })).toEqual(['50x off']);
    expect(await named({ ids: [] })).toEqual([]);
    // A name as people write it, whichever page the bot is on: case, ends and separators aside.
    expect(await named({ names: [' SNAKE-case '] })).toEqual(['snake_case']);
    expect(await named({ names: ['50%   OFF', 'café ☕'] })).toEqual(['50% off', 'Café ☕']);
    expect(await named({ names: ['snake'] })).toEqual([]);
    expect(await named({ names: [] })).toEqual([]);

    const groupNames = async (q: string) =>
      (await groups.findPage(scope(), { q }, 0, 50)).items.map((group) => group.name);
    await addGroup('OpsXteam');
    expect(await groupNames('ops_')).toEqual(['Ops_team']);
    // A group by its id or its name in any case, as the unique index compares names.
    const groupsBy = async (filter: { ids?: string[]; names?: string[] }) =>
      (await groups.findPage(scope(), filter, 0, 50)).items.map((group) => group.name);
    expect(await groupsBy({ names: ['OPS_TEAM'] })).toEqual(['Ops_team']);
    expect(await groupsBy({ ids: [ops.id] })).toEqual(['Ops_team']);
    expect(await groupsBy({ names: [] })).toEqual([]);
  });

  it('lets one of two writers that read the same revision win, and records only its revision', async () => {
    const bot = await create('Ana');
    const first = (await documents.findOne(scope(), bot.id, 'instructions')).unwrap();
    const second = (await documents.findOne(scope(), bot.id, 'instructions')).unwrap();
    first.write(
      { content: 'Ship on Thursdays.', baseRevision: 1, actor: userActor(userId) },
      new Date(),
    );
    second.write(
      { content: 'Ship on Fridays.', baseRevision: 1, actor: userActor(userId) },
      new Date(),
    );

    expect(await documents.save(first)).toBe('saved');
    expect(await documents.save(second)).toBe('conflict');

    const current = (await documents.findOne(scope(), bot.id, 'instructions')).unwrap();
    expect([current.content, current.revision]).toEqual(['Ship on Thursdays.', 2]);
    const history = await documents.findRevisions(scope(), bot.id, 'instructions', 50);
    expect(history.items.map((revision) => [revision.revision, revision.content])).toEqual([
      [2, 'Ship on Thursdays.'],
      [1, ''],
    ]);
  });

  it('reverts by appending, and keeps the history newest first and bounded', async () => {
    const bot = await create('Ana');
    for (const content of ['one', 'two']) {
      const document = (await documents.findOne(scope(), bot.id, 'soul')).unwrap();
      document.write(
        { content, baseRevision: document.revision, actor: userActor(userId) },
        new Date(),
      );
      expect(await documents.save(document)).toBe('saved');
    }
    const document = (await documents.findOne(scope(), bot.id, 'soul')).unwrap();
    const target = (await documents.findRevision(scope(), bot.id, 'soul', 2)).unwrap();
    expect(document.revertTo(target, userActor(userId), new Date())).toBe('written');
    expect(await documents.save(document)).toBe('saved');

    const history = await documents.findRevisions(scope(), bot.id, 'soul', 2);
    expect(
      history.items.map((revision) => [revision.revision, revision.content, revision.revertedFrom]),
    ).toEqual([
      [4, 'one', 2],
      [3, 'two', null],
    ]);
    expect(history.next).toBe(3);
    expect((await documents.findRevision(scope(), bot.id, 'soul', 2 ** 40)).isNone()).toBe(true);
  });

  // What breaks this: the history read as one capped page (the newest 50,
  // and nothing older reachable), or a cursor that skips or repeats a revision.
  it('walks a history longer than a page down to the first revision, each once, newest first', async () => {
    const bot = await create('Ana');
    for (let index = 2; index <= 7; index += 1) {
      const document = (await documents.findOne(scope(), bot.id, 'soul')).unwrap();
      document.write(
        {
          content: `soul ${index}`,
          baseRevision: document.revision,
          actor: userActor(userId),
        },
        new Date(),
      );
      expect(await documents.save(document)).toBe('saved');
    }

    const walked: number[] = [];
    const pages: number[] = [];
    let before: number | undefined;
    do {
      const page = await documents.findRevisions(scope(), bot.id, 'soul', 3, before);
      walked.push(...page.items.map((revision) => revision.revision));
      pages.push(page.items.length);
      before = page.next ?? undefined;
    } while (before !== undefined && pages.length < 5);

    expect(walked).toEqual([7, 6, 5, 4, 3, 2, 1]);
    expect(pages).toEqual([3, 3, 1]);
  });

  it('lets only one of two adders take the last memory place', async () => {
    const bot = await create('Ana');
    const fact = (content: string) =>
      BotMemoryFactEntity.createNew({
        organizationId,
        botId: bot.id,
        content,
        actor: userActor(userId),
      });
    const outcomes = await Promise.all([
      memory.insert(fact('Releases go out on Thursdays.'), 1),
      memory.insert(fact('The staging host is devbox.'), 1),
    ]);
    expect(outcomes.sort()).toEqual(['full', 'inserted']);
    expect(await memory.findAll(scope(), bot.id)).toHaveLength(1);
  });

  // What breaks this: a bot that saves as it goes refused once full, its
  // newest entry dropped instead of its oldest, or a profile fact (a standing
  // instruction) let go to make room.
  it('makes room for a bot’s own save by dropping its oldest log fact, never a profile one', async () => {
    const bot = await create('Ana');
    const fact = (content: string, tier: 'profile' | 'log') =>
      BotMemoryFactEntity.createNew({
        organizationId,
        botId: bot.id,
        content,
        actor: { kind: 'bot' },
        tier,
      });
    await memory.insert(fact('Always squash merge.', 'profile'), 3);
    await memory.insert(fact('Staging moved to devbox.', 'log'), 3);
    await memory.insert(fact('Ticket 412 was the login race.', 'log'), 3);

    expect(await memory.insert(fact('Shipped 0.4.', 'log'), 3)).toBe('full');
    expect(await memory.insert(fact('Shipped 0.4.', 'log'), 3, true)).toBe('inserted');
    expect((await memory.findAll(scope(), bot.id)).map((kept) => kept.content).sort()).toEqual([
      'Always squash merge.',
      'Shipped 0.4.',
      'Ticket 412 was the login race.',
    ]);

    const profileOnly = await create('Bea');
    const own = (content: string) =>
      BotMemoryFactEntity.createNew({
        organizationId,
        botId: profileOnly.id,
        content,
        actor: { kind: 'bot' },
        tier: 'profile',
      });
    await memory.insert(own('Always squash merge.'), 1);
    expect(await memory.insert(own('Reviews in Spanish.'), 1, true)).toBe('full');
  });

  it('edits, forgets and clears memory', async () => {
    const bot = await create('Ana');
    const first = BotMemoryFactEntity.createNew({
      organizationId,
      botId: bot.id,
      content: 'one',
      actor: { kind: 'bot' },
    });
    const second = BotMemoryFactEntity.createNew({
      organizationId,
      botId: bot.id,
      content: 'two',
      actor: userActor(userId),
    });
    await memory.insert(first, 10);
    await memory.insert(second, 10);
    first.edit({ content: 'uno' }, userActor(userId), new Date());
    expect(await memory.save(first)).toBe('saved');
    expect((await memory.findOneById(scope(), bot.id, first.id)).unwrap()).toMatchObject({
      content: 'uno',
      source: 'user',
    });
    await memory.delete(second);
    expect((await memory.findAll(scope(), bot.id)).map((fact) => fact.content)).toEqual(['uno']);
    await memory.clear(bot);
    expect(await memory.findAll(scope(), bot.id)).toEqual([]);
  });

  const document = async (botId: BotId, limit = 50) => {
    const facts: BotMemoryFactEntity[] = [];
    let after: KeysetCursor | undefined;
    do {
      const page = await memory.findPageForBot(scope(), botId, 'placed', { limit, after });
      facts.push(...page.items);
      after = page.next
        ? botMemoryCursors.placed.decode(botMemoryCursors.placed.encode(page.next))
        : undefined;
    } while (after);
    return facts;
  };

  // What breaks this: a line that the person put somewhere back on top, or
  // among others, once the document is opened again; one that has no room left
  // under the line it was put under; what the bot learns next below it.
  it('keeps each line of the document where the person put it', async () => {
    const [bot, sibling] = [await create('Ana'), await create('Bea')];
    const learn = async (content: string, botId = bot.id, about: BotMemoryScope = 'bot') => {
      const fact = BotMemoryFactEntity.createNew({
        organizationId,
        botId,
        content,
        actor: { kind: 'bot' },
        scope: about,
      });
      expect(await memory.insert(fact, 100)).toBe('inserted');
      return fact.id;
    };
    const [one, shared, three] = [
      await learn('one'),
      await learn('shared', sibling.id, 'person'),
      await learn('three'),
    ];
    const by = { organizationId, botId: bot.id, actor: userActor(userId), now: new Date() };
    const put = async (lines: Partial<SaveBotMemoryDto>) => {
      const save = { changed: [], added: [], removed: [], ...lines };
      expect(
        await memory.saveTogether(bot, factsNamedBy(save), 100, (kept) =>
          memoryWritesOf(save, kept, by),
        ),
      ).toBe('saved');
    };
    const line = (content: string, after: string | null) => ({
      id: randomUUID(),
      content,
      tier: 'log' as const,
      after,
    });
    const order = async (limit?: number) =>
      (await document(bot.id, limit)).map((fact) => fact.content);
    expect(await order()).toEqual(['three', 'shared', 'one']);

    const under = line('under shared', shared);
    await put({ added: [under, line('under that', under.id), line('last', one)] });
    await put({ added: [line('top', null)] });
    await learn('four');
    const read = ['four', 'top', 'three', 'shared', 'under shared', 'under that', 'one', 'last'];
    expect(await order()).toEqual(read);
    // A page at a time, on a place between two others.
    expect(await order(1)).toEqual(read);

    const seenAt = (await document(bot.id)).find(({ id }) => id === three)?.updatedAt as Date;
    const moved = {
      id: three,
      content: 'three',
      tier: 'log' as const,
      seenAt: seenAt.toISOString(),
    };
    await put({ changed: [{ ...moved, after: one }] });
    expect(await order()).toEqual([
      'four',
      'top',
      'shared',
      'under shared',
      'under that',
      'one',
      'three',
      'last',
    ]);
    // Read by date, as the bot and older clients do, no line moved.
    const byDate = (await memory.findAll(scope(), bot.id)).map((fact) => fact.content);
    expect(byDate).toEqual([
      'four',
      'top',
      'under shared',
      'under that',
      'last',
      'three',
      'shared',
      'one',
    ]);
    for (let nth = 0; nth < 60; nth += 1) await put({ added: [line(`n${nth}`, one)] });
    const crowded = await order(7);
    expect(crowded.slice(6, 66)).toEqual(Array.from({ length: 60 }, (_, nth) => `n${59 - nth}`));
    // Over a line that is dated ahead, as one is when a clock was set back.
    await dataSource.query('UPDATE bot_memory_fact SET position = position + 100 WHERE id = $1', [
      three,
    ]);
    await put({ added: [line('over it', null)] });
    expect((await order()).slice(0, 2)).toEqual(['over it', 'three']);
    // Under lines that were forgotten meanwhile: on top of what is dated before, as they were written.
    await put({ added: [line('lost one', randomUUID()), line('lost two', randomUUID())] });
    expect((await order()).slice(2, 5)).toEqual(['lost one', 'lost two', 'four']);
  });

  // What breaks this: every memory shuffled on the day the column comes, or two facts of one instant with no room between them.
  it('gives the facts that were there the place their dates gave them', async () => {
    const bot = await create('Ana');
    await dataSource.query(
      `INSERT INTO bot_memory_fact ("organizationId", "botId", content, "createdAt")
       SELECT $1, $2, 'fact ' || g, timestamptz '2026-01-01' - make_interval(days => g / 2)
         FROM generate_series(1, 6) g`,
      [organizationId, bot.id],
    );
    const runner = dataSource.createQueryRunner();
    onTestFinished(async () => {
      await runner.rollbackTransaction();
      await runner.release();
    });
    await runner.startTransaction();
    const migration = new AddMemoryFactPosition1798727065319();
    await migration.down(runner);
    await migration.up(runner);
    const read = async (order: string): Promise<{ id: string; position: string }[]> =>
      runner.query(
        `SELECT id, position FROM bot_memory_fact WHERE "botId" = $1 ORDER BY ${order}`,
        [bot.id],
      );
    const placed = await read('position DESC');
    expect(placed).toEqual(await read('"createdAt" DESC, id DESC'));
    expect(new Set(placed.map(({ position }) => position)).size).toBe(6);
  });

  // What breaks this: a save of the memory's document that lands in part, that
  // writes over a line the bot changed meanwhile, or takes away one it added.
  it('saves the lines of the memory’s document together, or none of them', async () => {
    const bot = await create('Ana');
    const fact = (content: string) =>
      BotMemoryFactEntity.createNew({
        organizationId,
        botId: bot.id,
        content,
        actor: { kind: 'bot' },
      });
    for (const each of ['one', 'two', 'three']) await memory.insert(fact(each), 10);
    const read = () => document(bot.id);
    const [, two, one] = await read();
    const by = { organizationId, botId: bot.id, actor: userActor(userId), now: new Date() };
    const run = (lines: Partial<SaveBotMemoryDto>, max = 10) => {
      const save = { changed: [], added: [], removed: [], ...lines };
      return memory.saveTogether(bot, factsNamedBy(save), max, (kept) =>
        memoryWritesOf(save, kept, by),
      );
    };
    const added = ['four', 'five', 'six'].map((content) => ({
      id: randomUUID(),
      content,
      tier: 'log' as const,
      after: null,
    }));
    const edit = {
      changed: [
        { id: one.id, content: 'uno', tier: one.tier, seenAt: one.updatedAt.toISOString() },
      ],
      added,
      removed: [{ id: two.id, seenAt: two.updatedAt.toISOString() }],
    };
    expect(await run(edit, 4)).toBe('full');
    expect((await read()).map((each) => each.content)).toEqual(['three', 'two', 'one']);
    expect(await run(edit, 5)).toBe('saved');
    const after = await read();
    // The new lines on top, in the order they were written in.
    expect(after.map((each) => [each.content, each.tier, each.source])).toEqual([
      ['four', 'log', 'user'],
      ['five', 'log', 'user'],
      ['six', 'log', 'user'],
      ['three', 'profile', 'bot'],
      ['uno', 'profile', 'user'],
    ]);
    expect(after[4].updatedAt.getTime()).toBeGreaterThan(one.updatedAt.getTime());
    // The same save again, its answer lost.
    expect(await run({ ...edit, removed: [] }, 5)).toBe('saved');
    expect(await read()).toHaveLength(5);
    // `one` as it was first read: the whole save is refused, its new line with it.
    expect(
      await run({
        changed: [{ ...edit.changed[0], content: 'ein' }],
        added: [{ id: randomUUID(), content: 'seven', tier: 'log', after: null }],
      }),
    ).toEqual({ conflicts: [one.id] });
    expect((await read()).map((each) => each.content)).toEqual([
      'four',
      'five',
      'six',
      'three',
      'uno',
    ]);
  });

  it('moves a fact to the other part as whose it was', async () => {
    const bot = await create('Ana');
    const fact = BotMemoryFactEntity.createNew({
      organizationId,
      botId: bot.id,
      content: 'Staging is devbox.',
      actor: { kind: 'bot' },
      scope: 'person',
    });
    await memory.insert(fact, 10);
    await memory.saveTogether(bot, [fact.id], 10, ([kept]) => {
      kept.edit({ content: kept.content, tier: 'log' }, userActor(userId), new Date());
      return { added: [], edited: [kept], removed: [], places: [] };
    });
    expect((await memory.findOneById(scope(), bot.id, fact.id)).unwrap()).toMatchObject({
      tier: 'log',
      source: 'bot',
      scope: 'person',
    });
  });

  // What breaks this: the row locks gone, so a save decides on words that an edit under way is changing.
  it('waits for an edit of a fact it is saving, and never passes the cap beside an insert', async () => {
    const bot = await create('Ana');
    const fact = (content: string) =>
      BotMemoryFactEntity.createNew({
        organizationId,
        botId: bot.id,
        content,
        actor: { kind: 'bot' },
      });
    const first = fact('one');
    await memory.insert(first, 10);
    const read: string[] = [];
    let saving: Promise<unknown> = Promise.resolve();
    await dataSource.transaction(async (manager) => {
      await manager.query(`UPDATE bot_memory_fact SET content = 'elsewhere' WHERE id = $1`, [
        first.id,
      ]);
      saving = memory.saveTogether(bot, [first.id], 10, ([kept]) => {
        read.push(kept.content);
        return { added: [], edited: [], removed: [], places: [] };
      });
      // Long enough for a save that does not wait to have read the old words.
      await manager.query('SELECT pg_sleep(0.3)');
    });
    await saving;
    expect(read).toEqual(['elsewhere']);

    const outcomes = await Promise.all([
      memory.insert(fact('two'), 2),
      memory.saveTogether(bot, [], 2, () => ({
        added: [fact('three')],
        edited: [],
        removed: [],
        places: [],
      })),
    ]);
    expect(outcomes.filter((outcome) => outcome === 'full')).toHaveLength(1);
    expect(await memory.findAll(scope(), bot.id)).toHaveLength(2);
  });

  it('refuses a new line whose id another bot’s fact has, and says no more', async () => {
    const [ana, bea] = [await create('Ana'), await create('Bea')];
    const line = (botId: BotId, id?: string) =>
      BotMemoryFactEntity.createNew({
        id,
        organizationId,
        botId,
        content: 'Taken.',
        actor: { kind: 'bot' },
      });
    const theirs = line(bea.id);
    await memory.insert(theirs, 10);
    expect(
      await memory.saveTogether(ana, [theirs.id], 10, () => ({
        added: [line(ana.id, theirs.id)],
        edited: [],
        removed: [],
        places: [],
      })),
    ).toEqual({ conflicts: [theirs.id] });
  });

  it('never writes a fact of another bot through a save of this one', async () => {
    const [ana, bea] = [await create('Ana'), await create('Bea')];
    const theirs = BotMemoryFactEntity.createNew({
      organizationId,
      botId: bea.id,
      content: 'Bea keeps this.',
      actor: { kind: 'bot' },
    });
    await memory.insert(theirs, 10);
    theirs.edit({ content: 'Taken.' }, userActor(userId), new Date());
    const handed: string[] = [];
    await memory.saveTogether(ana, [theirs.id], 10, (kept) => {
      handed.push(...kept.map((fact) => fact.id));
      return { added: [], edited: [theirs], removed: [theirs.id], places: [] };
    });
    expect(handed).toEqual([]);
    expect((await memory.findOneById(scope(), bea.id, theirs.id)).unwrap().content).toBe(
      'Bea keeps this.',
    );
  });

  it('keeps both of two edits of a fact made from the same copy: its words and its tier', async () => {
    const bot = await create('Ana');
    const fact = BotMemoryFactEntity.createNew({
      organizationId,
      botId: bot.id,
      content: 'Releases go out on Thursdays.',
      actor: { kind: 'bot' },
    });
    await memory.insert(fact, 10);
    const read = async () => (await memory.findOneById(scope(), bot.id, fact.id)).unwrap();
    const [reworded, moved, shared] = [await read(), await read(), await read()];
    reworded.edit({ content: 'Releases go out on Fridays.' }, userActor(userId), new Date());
    // The console sends the words as it read them along with the tier: that is no change of them.
    moved.edit({ content: moved.content, tier: 'log' }, userActor(userId), new Date());
    shared.edit({ scope: 'person' }, userActor(userId), new Date());
    for (const edited of [reworded, moved, shared]) expect(await memory.save(edited)).toBe('saved');
    expect(await read()).toMatchObject({
      content: 'Releases go out on Fridays.',
      source: 'user',
      tier: 'log',
      scope: 'person',
    });
  });

  it("shares a fact about the person with the person's other bots, and nothing else", async () => {
    const ana = await create('Ana');
    const bea = await create('Bea');
    const otherUserId = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Eva', $2, 'Eva', 'Ruiz')`,
      [otherUserId, `${otherUserId}@example.com`],
    );
    const evas = await create('Evas', { createdBy: otherUserId });
    const keep = (bot: BotEntity, content: string, kept: { tier?: 'log'; scope?: 'person' } = {}) =>
      memory.insert(
        BotMemoryFactEntity.createNew({
          organizationId,
          botId: bot.id,
          content,
          ...kept,
          actor: { kind: 'bot' },
        }),
        10,
      );
    await keep(ana, 'Ana prefers squash merges.', { scope: 'person' });
    await keep(ana, 'The flaky test is the relay one.', { tier: 'log' });
    await keep(evas, 'Eva works in Lisbon.', { scope: 'person' });

    const seen = (facts: BotMemoryFactEntity[]) =>
      facts.map((fact) => [fact.content, fact.tier, fact.scope, fact.botId === ana.id]);
    expect(seen(await memory.findAll(scope(), bea.id))).toEqual([
      ['Ana prefers squash merges.', 'profile', 'person', true],
    ]);
    expect(seen(await memory.findAllForTurn(organizationId, bea.id))).toEqual([
      ['Ana prefers squash merges.', 'profile', 'person', true],
    ]);
    expect(
      (await memory.findAll(scope(), ana.id)).map((fact) => [fact.tier, fact.scope]).sort(),
    ).toEqual([
      ['log', 'bot'],
      ['profile', 'person'],
    ]);
    expect((await memory.findAll(scope(), evas.id)).map((fact) => fact.content)).toEqual([
      'Eva works in Lisbon.',
    ]);
    // Settings → Memory: every bot of the caller's, nobody else's, about them only.
    expect(seen((await memory.findAboutPerson(scope(), 50)).items)).toEqual([
      ['Ana prefers squash merges.', 'profile', 'person', true],
    ]);
    expect(await memory.countAboutPerson(scope())).toBe(1);
  });

  // What breaks this: Settings → Memory read as every fact of every bot at
  // once (up to 500 a bot, times the bots), or a walk across the bots that
  // pages each bot apart, keys on a `Date` (dropping microseconds) or breaks
  // a tie on the time by anything but the id, so a fact is read twice or never.
  it('walks the facts about the person past one page across their bots, newest first, each once', async () => {
    const ana = await create('Ana');
    const bea = await create('Bea');
    const cy = await create('Cy');
    const otherUserId = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Eva', $2, 'Eva', 'Ruiz')`,
      [otherUserId, `${otherUserId}@example.com`],
    );
    const evas = await create('Evas', { createdBy: otherUserId });
    const keep = async (bot: BotEntity, at: string, kept: { scope?: 'person' } = {}) => {
      const fact = BotMemoryFactEntity.createNew({
        organizationId,
        botId: bot.id,
        content: `${bot.name} at ${at}`,
        ...kept,
        actor: { kind: 'bot' },
      });
      expect(await memory.insert(fact, 10)).toBe('inserted');
      // Microseconds, which no `Date` carries, set by hand.
      await dataSource.query(`UPDATE bot_memory_fact SET "createdAt" = $2 WHERE id = $1`, [
        fact.id,
        at,
      ]);
      return fact.id;
    };
    const oldest = await keep(cy, '2026-10-01 08:00:00+00', { scope: 'person' });
    const tied = [
      await keep(ana, '2026-10-02 08:00:00+00', { scope: 'person' }),
      await keep(bea, '2026-10-02 08:00:00+00', { scope: 'person' }),
    ]
      .sort()
      .reverse();
    const older = await keep(bea, '2026-10-03 08:00:00.0001+00', { scope: 'person' });
    const newer = await keep(ana, '2026-10-03 08:00:00.0002+00', { scope: 'person' });
    const newest = await keep(cy, '2026-10-04 08:00:00+00', { scope: 'person' });
    await keep(ana, '2026-10-05 08:00:00+00');
    await keep(evas, '2026-10-05 09:00:00+00', { scope: 'person' });

    const walked: string[] = [];
    const pages: number[] = [];
    let after: Awaited<ReturnType<typeof memory.findAboutPerson>>['next'] = null;
    do {
      const page = await memory.findAboutPerson(scope(), 2, after ?? undefined);
      walked.push(...page.items.map((fact) => fact.id));
      pages.push(page.items.length);
      after = page.next;
    } while (after && pages.length < 10);

    expect(walked).toEqual([newest, newer, older, ...tied, oldest]);
    expect(pages).toEqual([2, 2, 2]);
    expect(await memory.countAboutPerson(scope())).toBe(6);
  });

  // What breaks this: a save that writes a second row, or keeps the old text,
  // or one person's text read for another, so a bot reads the wrong person.
  it('keeps one text per person per workspace, written over by each save', async () => {
    const people = new PersonMemoryRepository(
      dataSource.getRepository(PersonMemoryOrmEntity),
      new PersonMemoryMapper(),
    );
    expect(await people.find(organizationId, userId)).toEqual({
      organizationId,
      userId,
      about: '',
      updatedAt: null,
    });
    await people.put(organizationId, userId, 'I am Jordi.');
    const saved = await people.put(organizationId, userId, 'I am Jordi, in Barcelona.');
    expect(saved.about).toBe('I am Jordi, in Barcelona.');
    expect(saved.updatedAt).toBeInstanceOf(Date);
    expect((await people.find(organizationId, userId)).about).toBe('I am Jordi, in Barcelona.');

    const other = await insertOrganization();
    expect((await people.find(other, userId)).about).toBe('');
    await expect(people.put(organizationId, userId, 'x'.repeat(4001))).rejects.toThrow(
      /CHK_person_memory_about/,
    );
  });

  it('reads nothing of another workspace’s bot', async () => {
    const other = await insertOrganization();
    const theirs = await create('Theirs', { organization: other });
    expect((await bots.findOneById(scope(), theirs.id)).isNone()).toBe(true);
    expect(await bots.findAll(scope())).toEqual([]);
    expect([...(await bots.namesById(scope()))]).toEqual([]);
    expect([...(await bots.namesById(scopeOf(other)))]).toEqual([[theirs.id, 'Theirs']]);
    expect(await documents.findAll(scope(), theirs.id)).toEqual([]);
    expect((await documents.findRevisions(scope(), theirs.id, 'soul', 50)).items).toEqual([]);
    expect(await memory.findAll(scope(), theirs.id)).toEqual([]);
    expect(await bots.findAll(scopeOf(null))).toEqual([]);
  });

  // What breaks this: a read, or a list's total, without the workspace's clause.
  it('names, pages and finds by key no other workspace’s bot, and narrows a page by creator', async () => {
    const other = await insertOrganization();
    const colleague = await insertUser();
    const theirs = await create('Theirs', { organization: other });
    await dataSource.query(`UPDATE bot SET "idempotencyKey" = 'key' WHERE id = $1`, [theirs.id]);
    await create('Ana');
    await create('Bea', { createdBy: colleague });

    expect(await bots.namesIn(scope())).toEqual(['Ana', 'Bea']);
    expect((await bots.findOneByIdempotencyKey(scope(), 'key')).isNone()).toBe(true);
    expect((await bots.findOneByIdempotencyKey(scopeOf(other), 'key')).unwrap().id).toBe(theirs.id);

    const page = await bots.findPage(scope(), { createdByUserId: userId }, 0, 50);
    expect([page.total, page.items.map((bot) => bot.name)]).toEqual([1, ['Ana']]);
    expect((await bots.findPage(scope(), {}, 0, 50)).total).toBe(2);
    expect((await bots.findPage(scope(), { ids: [theirs.id] }, 0, 50)).total).toBe(0);
  });

  it('finds a bot for its home host alone', async () => {
    const [home, another] = [await insertHost(), await insertHost()];
    const ana = await create('Ana', { homeHostId: home });
    expect((await bots.findForHomeHost(home, ana.id)).unwrap().id).toBe(ana.id);
    expect((await bots.findForHomeHost(another, ana.id)).isNone()).toBe(true);
  });

  // What breaks this: a write that goes by the bot's id alone.
  it('writes and deletes a bot only in the workspace the caller loaded it from', async () => {
    const theirs = await create('Theirs', { organization: await insertOrganization() });
    const claimed = () =>
      BotEntity.create({ id: theirs.id, props: { ...theirs.getProps(), organizationId } });
    const renamed = claimed();
    renamed.edit({ name: 'Mine' }, new Date());
    expect(await bots.save(renamed)).toBe('missing');
    await bots.delete(claimed());
    expect([...(await bots.namesById(scopeOf(theirs.organizationId)))]).toEqual([
      [theirs.id, 'Theirs'],
    ]);
  });

  it('renumbers no other workspace’s ungrouped bots when one is placed', async () => {
    const other = await insertOrganization();
    await create('First of theirs', { organization: other });
    await create('Second of theirs', { organization: other });
    await create('Ana');
    const bea = await create('Bea');
    bea.moveTo(null, 0);
    expect(await bots.save(bea)).toBe('saved');
    expect(await order(null)).toEqual([
      ['Bea', 0],
      ['Ana', 1],
    ]);
    expect((await bots.findAll(scopeOf(other))).map((bot) => [bot.name, bot.position])).toEqual([
      ['First of theirs', 0],
      ['Second of theirs', 1],
    ]);
  });

  it('makes no bot from a creator or a source of another workspace', async () => {
    const theirs = await create('Theirs', { organization: await insertOrganization() });
    const made = () =>
      BotEntity.createNew({
        organizationId,
        createdByUserId: userId,
        name: 'Ana',
        description: '',
        avatarColor: 'mint',
        groupId: null,
        homeHostId: null,
        provider: 'anthropic',
      });
    const creator = { botId: theirs.id, permission: theirs.permission };
    expect(await bots.insert(made(), [], { creator })).toBe('creator-changed');
    expect(await bots.insert(made(), [], { copyOf: theirs.id })).toBe('missing');
    expect(await bots.findAll(scope())).toEqual([]);
  });

  it('deletes a bot with its documents, history and memory', async () => {
    const bot = await create('Ana');
    await memory.insert(
      BotMemoryFactEntity.createNew({
        organizationId,
        botId: bot.id,
        content: 'one',
        actor: userActor(userId),
      }),
      10,
    );
    await bots.delete(bot);
    const [left] = await dataSource.query(
      `SELECT (SELECT count(*) FROM bot_document WHERE "botId" = $1)::int AS documents,
              (SELECT count(*) FROM bot_document_revision WHERE "botId" = $1)::int AS revisions,
              (SELECT count(*) FROM bot_memory_fact WHERE "botId" = $1)::int AS facts`,
      [bot.id],
    );
    expect(left).toEqual({ documents: 0, revisions: 0, facts: 0 });
  });

  // What breaks this: a bot deleted while a channel answers with it, or the
  // refusal naming the wrong setting (the console's message comes from the
  // code). FK_telegram_account_answering_bot and
  // FK_whatsapp_account_answering_bot are the guard; the code is the handler's.
  it('refuses to delete a bot a channel answers with: BOTS_042 for Telegram, BOTS_043 for WhatsApp', async () => {
    const remove = new DeleteBotCommandHandler(new BotLookupResolver(bots), bots);
    const deleting = (bot: BotEntity) =>
      remove.execute(new DeleteBotCommand({ scope: scope(), botId: bot.id }));
    const host = async () => {
      const hostId = randomUUID();
      await dataSource.query(
        `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
         VALUES ($1, $2, 'devbox', 'key', $3)`,
        [hostId, userId, randomUUID()],
      );
      return hostId;
    };
    const onTelegram = await create('Juno');
    const onWhatsapp = await create('Shop');
    await dataSource.query(
      `INSERT INTO telegram_account ("organizationId", "userId", "hostId", label, "answeringBotId")
       VALUES ($1, $2, $3, 'Bot', $4)`,
      [organizationId, userId, await host(), onTelegram.id],
    );
    await dataSource.query(
      `INSERT INTO whatsapp_account ("organizationId", "userId", "hostId", label, "answeringBotId")
       VALUES ($1, $2, $3, 'Spare', $4)`,
      [organizationId, userId, await host(), onWhatsapp.id],
    );

    await expect(deleting(onTelegram)).rejects.toMatchObject({
      code: 'BOTS_042',
      detail: expect.stringContaining('Settings → Telegram'),
    });
    await expect(deleting(onWhatsapp)).rejects.toMatchObject({
      code: 'BOTS_043',
      detail: expect.stringContaining('Settings → WhatsApp'),
    });
    expect((await bots.findOneById(scope(), onWhatsapp.id)).isSome()).toBe(true);

    await dataSource.query(`UPDATE whatsapp_account SET "answeringBotId" = NULL`);
    expect(await deleting(onWhatsapp)).toBe(onWhatsapp.id);
  });

  it('refuses to delete a bot that answers in an allowed WhatsApp chat: BOTS_043', async () => {
    const { botId } = await allowWhatsappChat(dataSource, { userId, organizationId });
    const remove = new DeleteBotCommandHandler(new BotLookupResolver(bots), bots);

    await expect(
      remove.execute(new DeleteBotCommand({ scope: scope(), botId })),
    ).rejects.toMatchObject({ code: 'BOTS_043' });
    expect((await bots.findOneById(scope(), botId)).isSome()).toBe(true);
  });

  describe('skills', () => {
    const skill = (botId: BotId, name: string, organization = organizationId) =>
      BotSkillEntity.createNew({
        organizationId: organization,
        botId,
        name,
        description: `Does ${name}.`,
        body: `Steps for ${name}.`,
        actor: userActor(userId),
      });

    it('keeps a bot’s skills by name, and reads them back whole', async () => {
      const bot = await create('Ana');
      expect(await skills.insert(skill(bot.id, 'triage'), 10)).toBe('inserted');
      expect(await skills.insert(skill(bot.id, 'release-notes'), 10)).toBe('inserted');
      const kept = await skills.findAll(scope(), bot.id);
      expect(kept.map((found) => found.name)).toEqual(['release-notes', 'triage']);
      expect(kept[1]).toMatchObject({
        description: 'Does triage.',
        body: 'Steps for triage.',
        userInvocable: true,
        modelInvocable: true,
        source: 'user',
      });
      expect((await skills.findOneByName(scope(), bot.id, 'triage')).isSome()).toBe(true);
      expect(await skills.findAllForTurn(organizationId, bot.id)).toHaveLength(2);
    });

    it('answers taken for a second skill of one name on a bot, and not on another bot', async () => {
      const ana = await create('Ana');
      const ben = await create('Ben');
      await skills.insert(skill(ana.id, 'triage'), 10);
      expect(await skills.insert(skill(ana.id, 'triage'), 10)).toBe('taken');
      expect(await skills.insert(skill(ben.id, 'triage'), 10)).toBe('inserted');
      const deploy = skill(ana.id, 'deploy');
      await skills.insert(deploy, 10);
      deploy.edit({ name: 'triage' }, userActor(userId), new Date());
      expect(await skills.save(deploy)).toBe('taken');
      expect((await skills.findOneById(scope(), ana.id, deploy.id)).unwrap().name).toBe('deploy');
    });

    it('writes a change made on a body only while the skill still holds it, and is the bot’s', async () => {
      const bot = await create('Ana');
      const read = skill(bot.id, 'deploy');
      read.edit({ body: 'Pull, then deploy.' }, { kind: 'bot' }, new Date());
      await skills.insert(read, 10);
      const expected = { body: 'Pull, then deploy.', source: 'bot' as const };
      const person = (await skills.findOneById(scope(), bot.id, read.id)).unwrap();
      person.edit({ body: 'Pull, migrate, then deploy.' }, userActor(userId), new Date());
      expect(await skills.save(person)).toBe('saved');
      read.edit({ body: 'Pull, build, then deploy.' }, { kind: 'bot' }, new Date());
      expect(await skills.save(read, expected)).toBe('changed');
      const kept = (await skills.findOneById(scope(), bot.id, read.id)).unwrap();
      expect(kept).toMatchObject({ body: 'Pull, migrate, then deploy.', source: 'user' });
      const fresh = (await skills.findOneById(scope(), bot.id, read.id)).unwrap();
      fresh.edit({ body: 'Pull, migrate, build, then deploy.' }, { kind: 'bot' }, new Date());
      expect(await skills.save(fresh, { body: kept.body, source: 'user' })).toBe('saved');
    });

    // What breaks this: an edit made over a revision that is no longer there, a
    // rewrite that keeps its number, or a pin that makes a person's draft stale.
    it('counts a revision for new words alone, and writes over the one that was read', async () => {
      const bot = await create('Ana');
      const read = skill(bot.id, 'deploy');
      await skills.insert(read, 10);
      const stored = async () => (await skills.findOneById(scope(), bot.id, read.id)).unwrap();
      const [person, curator, pin] = [await stored(), await stored(), await stored()];
      pin.edit({ pinned: true, modelInvocable: false }, userActor(userId), new Date());
      expect(await skills.save(pin)).toBe('saved');
      expect((await stored()).revision).toBe(1);
      curator.edit({ body: 'Rewritten.' }, { kind: 'bot' }, new Date());
      expect(await skills.save(curator)).toBe('saved');
      expect((await stored()).revision).toBe(2);
      person.edit({ description: 'Deploys.' }, userActor(userId), new Date());
      expect(await skills.save(person, { revision: 1 })).toBe('changed');
      expect(await stored()).toMatchObject({ description: 'Does deploy.', body: 'Rewritten.' });
      const again = await stored();
      again.edit({ name: 'ship' }, userActor(userId), new Date());
      expect(await skills.save(again, { revision: 2 })).toBe('saved');
      expect(await stored()).toMatchObject({ name: 'ship', revision: 3 });
    });

    it('keeps an archived skill and its pin, leaves it out of a turn, and marks a use without moving it back', async () => {
      const bot = await create('Ana');
      const archived = skill(bot.id, 'old-deploy');
      const kept = skill(bot.id, 'triage');
      await skills.insert(archived, 10);
      await skills.insert(kept, 10);
      archived.edit({ archived: true }, { kind: 'bot' }, new Date());
      kept.edit({ pinned: true }, userActor(userId), new Date());
      expect(await skills.save(archived)).toBe('saved');
      expect(await skills.save(kept)).toBe('saved');
      expect(
        (await skills.findAllForTurn(organizationId, bot.id)).map((each) => each.name),
      ).toEqual(['triage']);
      const all = await skills.findAll(scope(), bot.id);
      expect(all.find((each) => each.name === 'old-deploy')?.archivedAt).toBeInstanceOf(Date);
      expect(all.find((each) => each.name === 'triage')?.pinned).toBe(true);
      const before = (await skills.findOneByName(scope(), bot.id, 'triage')).unwrap();
      const later = new Date('2026-12-19T10:00:00Z');
      await skills.markUsed(organizationId, bot.id, 'triage', later);
      await skills.markUsed(organizationId, bot.id, 'triage', new Date('2026-12-01T10:00:00Z'));
      const used = (await skills.findOneByName(scope(), bot.id, 'triage')).unwrap();
      expect(used.lastUsedAt).toEqual(later);
      expect(used.updatedAt).toEqual(before.updatedAt);
    });

    it('writes a bot’s change only while the skill is unpinned, when asked to check it', async () => {
      const bot = await create('Ana');
      const read = skill(bot.id, 'deploy');
      read.edit({ body: 'Pull, then deploy.' }, { kind: 'bot' }, new Date());
      await skills.insert(read, 10);
      const person = (await skills.findOneById(scope(), bot.id, read.id)).unwrap();
      person.edit({ pinned: true }, userActor(userId), new Date());
      expect(await skills.save(person)).toBe('saved');
      read.edit({ body: 'Merged steps.' }, { kind: 'bot' }, new Date());
      const expected = { body: 'Pull, then deploy.', source: 'bot' as const, pinned: false };
      expect(await skills.save(read, expected)).toBe('changed');
      expect((await skills.findOneById(scope(), bot.id, read.id)).unwrap().body).toBe(
        'Pull, then deploy.',
      );
    });

    // What breaks this: the curator archiving as unused a skill a turn used
    // while it waited on the model (Codex review of #1387).
    it('archives a skill as unused only while nothing used it since the curator read it', async () => {
      const bot = await create('Ana');
      const used = skill(bot.id, 'deploy');
      const idle = skill(bot.id, 'triage');
      await skills.insert(used, 10);
      await skills.insert(idle, 10);
      const readAt = new Date('2026-12-19T10:00:00Z');
      await skills.markUsed(organizationId, bot.id, 'deploy', new Date('2026-12-19T10:00:05Z'));
      const expected = {
        body: used.body,
        source: used.source,
        pinned: false,
        unusedSince: readAt,
      };
      used.edit({ archived: true }, { kind: 'bot' }, new Date());
      idle.edit({ archived: true }, { kind: 'bot' }, new Date());
      expect(await skills.save(used, expected)).toBe('changed');
      expect(await skills.save(idle, { ...expected, body: idle.body, source: idle.source })).toBe(
        'saved',
      );
      const all = await skills.findAll(scope(), bot.id);
      expect(all.find((each) => each.name === 'deploy')?.archivedAt).toBeNull();
      expect(all.find((each) => each.name === 'triage')?.archivedAt).toBeInstanceOf(Date);
    });

    /** A stored skill as two requests read it at once. */
    async function readTwice(): Promise<
      [BotSkillEntity, BotSkillEntity, () => Promise<BotSkillEntity>]
    > {
      const bot = await create('Ana');
      const stored = skill(bot.id, 'deploy');
      await skills.insert(stored, 10);
      const read = async () => (await skills.findOneById(scope(), bot.id, stored.id)).unwrap();
      return [await read(), await read(), read];
    }

    it('keeps both of two edits made from the same copy: the bot’s new steps and its owner’s pin and rename', async () => {
      const [improved, renamed, read] = await readTwice();
      improved.edit({ body: 'Pull, then deploy.' }, { kind: 'bot' }, new Date());
      renamed.edit({ name: 'ship', pinned: true }, userActor(userId), new Date());
      expect(await skills.save(improved)).toBe('saved');
      expect(await skills.save(renamed)).toBe('saved');
      expect(await read()).toMatchObject({
        name: 'ship',
        body: 'Pull, then deploy.',
        pinned: true,
        source: 'user',
      });
    });

    it('counts a revision for each of two rewrites made from the same copy', async () => {
      const [one, other, read] = await readTwice();
      one.edit({ body: 'Pull, then deploy.' }, userActor(userId), new Date());
      other.edit({ description: 'Ships it.' }, userActor(userId), new Date());
      await skills.save(one);
      await skills.save(other);
      expect((await read()).revision).toBe(3);
    });

    // What breaks this: a tidy-up over words that only one of its two checks can see.
    it.each([
      ['a person reworded its description', { description: 'Ships it.' }, 'user'],
      ['the bot rewrote its steps', { body: 'Pull, then deploy.' }, 'bot'],
    ] as const)('writes nothing over a skill once %s', async (_, change, kind) => {
      const [tidied, changed, read] = await readTwice();
      await dataSource.query("UPDATE bot_skill SET source = 'bot' WHERE id = $1", [tidied.id]);
      const { body } = tidied;
      changed.edit(change, kind === 'user' ? userActor(userId) : { kind }, new Date());
      expect(await skills.save(changed)).toBe('saved');
      tidied.edit({ pinned: true }, { kind: 'bot' }, new Date());
      expect(await skills.save(tidied, { body, source: 'bot' })).toBe('changed');
      expect(await read()).toMatchObject({ ...change, pinned: false });
    });

    // What breaks this: `source` written only when it differs from the copy
    // read, so the person's words stay under the bot's name and the curator
    // may rewrite them.
    it('names the person as the source of words they wrote over a bot’s edit made at once', async () => {
      const [improved, reworded, read] = await readTwice();
      improved.edit({ description: 'Ships it.' }, { kind: 'bot' }, new Date());
      reworded.edit({ body: 'Ask first.' }, userActor(userId), new Date());
      await skills.save(improved);
      await skills.save(reworded);
      expect(await read()).toMatchObject({
        description: 'Ships it.',
        body: 'Ask first.',
        source: 'user',
      });
    });

    // What breaks this: the bot named as the source whatever the row holds, so
    // words its owner wrote just before are the bot's and the curator rewrites them.
    it.each(['bot', 'user'] as const)(
      'keeps a person as the source of words they wrote just before a bot’s edit of a skill of the %s landed',
      async (source) => {
        const [stored, , read] = await readTwice();
        await dataSource.query('UPDATE bot_skill SET source = $2 WHERE id = $1', [
          stored.id,
          source,
        ]);
        const [reworded, improved] = [await read(), await read()];
        reworded.edit({ body: 'Ask first.' }, userActor(userId), new Date());
        // `save_skill` sends every field, the ones it leaves alone included.
        improved.edit(
          { description: 'Ships it.', body: improved.body },
          { kind: 'bot' },
          new Date(),
        );
        await skills.save(reworded);
        await skills.save(improved);
        expect(await read()).toMatchObject({
          description: 'Ships it.',
          body: 'Ask first.',
          source: 'user',
        });
      },
    );

    it('names the bot as the source of a person’s skill it reworded with nothing written in between', async () => {
      const [improved, pinned, read] = await readTwice();
      improved.edit({ body: 'Pull, then deploy.' }, { kind: 'bot' }, new Date());
      pinned.edit({ pinned: true }, userActor(userId), new Date());
      await skills.save(pinned);
      await skills.save(improved);
      expect(await read()).toMatchObject({
        body: 'Pull, then deploy.',
        source: 'bot',
        pinned: true,
      });
    });

    it('stays a skill someone can run when two edits each turn off one of the two', async () => {
      const [byPerson, byBot, read] = await readTwice();
      byPerson.edit({ userInvocable: false }, userActor(userId), new Date());
      byBot.edit({ modelInvocable: false }, userActor(userId), new Date());
      await skills.save(byPerson);
      expect(await skills.save(byBot)).toBe('saved');
      expect(await read()).toMatchObject({ userInvocable: true, modelInvocable: false });
    });

    it('is archived or pinned, whichever came last, when both are asked for at once', async () => {
      const [pinned, archived, read] = await readTwice();
      pinned.edit({ pinned: true }, userActor(userId), new Date());
      archived.edit({ archived: true }, userActor(userId), new Date());
      await skills.save(pinned);
      expect(await skills.save(archived)).toBe('saved');
      expect(await read()).toMatchObject({ pinned: false, archived: true });
    });

    it('saves an edit that changes nothing', async () => {
      const [same, , read] = await readTwice();
      same.edit({ name: same.name, userInvocable: true }, userActor(userId), new Date());
      expect(await skills.save(same)).toBe('saved');
      expect((await read()).name).toBe('deploy');
    });

    it('refuses a skill both pinned and archived', async () => {
      const bot = await create('Ana');
      const both = skill(bot.id, 'triage');
      await skills.insert(both, 10);
      await expect(
        dataSource.query(`UPDATE bot_skill SET pinned = true, "archivedAt" = now() WHERE id = $1`, [
          both.id,
        ]),
      ).rejects.toThrow(/CHK_bot_skill_pinned_not_archived/);
    });

    it('lets only one of two adders take the last skill place', async () => {
      const bot = await create('Ana');
      const outcomes = await Promise.all([
        skills.insert(skill(bot.id, 'triage'), 1),
        skills.insert(skill(bot.id, 'deploy'), 1),
      ]);
      expect(outcomes.sort()).toEqual(['full', 'inserted']);
      expect(await skills.findAll(scope(), bot.id)).toHaveLength(1);
    });

    it('answers missing for a skill of a bot that is gone', async () => {
      expect(await skills.insert(skill(newId(), 'triage'), 10)).toBe('missing');
    });

    it('reads no other workspace’s skill, and refuses one pointing into it', async () => {
      const bot = await create('Ana');
      const added = skill(bot.id, 'triage');
      await skills.insert(added, 10);
      const elsewhere = await insertOrganization();
      expect(await skills.findAll(scopeOf(elsewhere), bot.id)).toEqual([]);
      expect((await skills.findOneById(scopeOf(elsewhere), bot.id, added.id)).isNone()).toBe(true);
      await expect(
        dataSource.query(`UPDATE bot_skill SET "organizationId" = $1 WHERE id = $2`, [
          elsewhere,
          added.id,
        ]),
      ).rejects.toMatchObject({ constraint: 'FK_bot_skill_bot' });
    });

    it('refuses a name the command could not be typed as', async () => {
      const bot = await create('Ana');
      const added = skill(bot.id, 'triage');
      await skills.insert(added, 10);
      await expect(
        dataSource.query(`UPDATE bot_skill SET name = 'Has Spaces' WHERE id = $1`, [added.id]),
      ).rejects.toMatchObject({ constraint: 'CHK_bot_skill_name' });
    });

    it('writes a duplicate with its documents and skills, right after its source', async () => {
      const group = await addGroup('Engineering');
      const ana = await create('Ana', { groupId: group.id });
      await create('Ben', { groupId: group.id });
      const kept = skill(ana.id, 'triage');
      await skills.insert(kept, 10);
      const copy = BotEntity.duplicateOf((await bots.findOneById(scope(), ana.id)).unwrap(), {
        createdByUserId: userId,
        name: 'Ana 2',
        avatarColor: 'sky',
        homeHostId: null,
      });
      const docs = BotDocumentEntity.firstOf(
        copy,
        userActor(userId),
        {
          soul: 'You are Ana.',
          instructions: 'Be brief.',
        },
        new Date(),
      );

      expect(await bots.insert(copy, docs, { skills: [kept.copyFor(copy.id)] })).toBe('saved');

      expect(await order(group.id)).toEqual([
        ['Ana', 0],
        ['Ana 2', 1],
        ['Ben', 2],
      ]);
      expect((await documents.findAll(scope(), copy.id)).map((d) => d.content)).toEqual([
        'You are Ana.',
        'Be brief.',
      ]);
      expect((await skills.findAll(scope(), copy.id)).map((s) => s.name)).toEqual(['triage']);
      expect(await skills.findAll(scope(), ana.id)).toHaveLength(1);
    });

    it('copies a duplicate’s tool decisions and rules, never a grant for one subject', async () => {
      const ana = await create('Ana');
      await dataSource.query(
        `INSERT INTO bot_tool_permission ("organizationId", "botId", tool, decision, "subjectKind", "subjectKey", "subjectLabel")
         VALUES ($1, $2, 'merge_pull_request', 'off', NULL, NULL, NULL),
                ($1, $2, 'mail_send', 'ask', NULL, NULL, NULL),
                ($1, $2, 'merge_pull_request', 'allow', 'repository', 'acme/app', 'acme/app')`,
        [organizationId, ana.id],
      );
      await dataSource.query(
        `INSERT INTO bot_permission_rule ("organizationId", "botId", effect, text)
         VALUES ($1, $2, 'ask', 'Ask before merging anything.')`,
        [organizationId, ana.id],
      );
      const copy = BotEntity.duplicateOf(ana, {
        createdByUserId: userId,
        name: 'Ana 2',
        avatarColor: 'sky',
        homeHostId: null,
      });

      expect(
        await bots.insert(
          copy,
          BotDocumentEntity.firstOf(copy, userActor(userId), {}, new Date()),
          {
            copyOf: ana.id,
          },
        ),
      ).toBe('saved');

      const decisions = await dataSource.query(
        `SELECT tool, decision, "subjectKey" FROM bot_tool_permission WHERE "botId" = $1 ORDER BY tool`,
        [copy.id],
      );
      expect(decisions).toEqual([
        { tool: 'mail_send', decision: 'ask', subjectKey: null },
        { tool: 'merge_pull_request', decision: 'off', subjectKey: null },
      ]);
      const rules = await dataSource.query(
        `SELECT effect, text FROM bot_permission_rule WHERE "botId" = $1`,
        [copy.id],
      );
      expect(rules).toEqual([{ effect: 'ask', text: 'Ask before merging anything.' }]);
    });

    // Regression: the copy was stored without the source's tool decisions and
    // rules, so it could do what the source had to ask for.
    it('answers missing for a duplicate whose source was deleted before the write, writing nothing', async () => {
      const ana = await create('Ana');
      const copy = BotEntity.duplicateOf(ana, {
        createdByUserId: userId,
        name: 'Ana 2',
        avatarColor: 'sky',
        homeHostId: null,
      });
      expect(await bots.delete(ana)).toBe('deleted');

      expect(
        await bots.insert(
          copy,
          BotDocumentEntity.firstOf(copy, userActor(userId), {}, new Date()),
          {
            copyOf: ana.id,
          },
        ),
      ).toBe('missing');
      expect((await bots.findOneById(scope(), copy.id)).isNone()).toBe(true);
    });

    it('writes nothing of a duplicate whose skill cannot be stored', async () => {
      const ana = await create('Ana');
      const copy = BotEntity.duplicateOf(ana, {
        createdByUserId: userId,
        name: 'Ana 2',
        avatarColor: 'sky',
        homeHostId: null,
      });
      const twice = skill(copy.id, 'triage');
      await expect(
        bots.insert(copy, BotDocumentEntity.firstOf(copy, userActor(userId), {}, new Date()), {
          skills: [twice, twice.copyFor(copy.id)],
        }),
      ).rejects.toThrow();
      expect((await bots.findOneById(scope(), copy.id)).isNone()).toBe(true);
    });

    it('goes with its bot', async () => {
      const bot = await create('Ana');
      await skills.insert(skill(bot.id, 'triage'), 10);
      await bots.delete(bot);
      const [left] = await dataSource.query(
        `SELECT count(*)::int AS skills FROM bot_skill WHERE "botId" = $1`,
        [bot.id],
      );
      expect(left).toEqual({ skills: 0 });
    });
  });

  it('keeps a bot whose home host is removed, with no home host', async () => {
    const hostId = await insertHost();
    const bot = await create('Ana', { homeHostId: hostId });
    await dataSource.query(`DELETE FROM host WHERE id = $1`, [hostId]);
    expect((await bots.findOneById(scope(), bot.id)).unwrap().homeHostId).toBeNull();
  });

  it('refuses rows the checks forbid: a colour off the palette, a hat off the list, a bot revision with a person', async () => {
    const bot = await create('Ana');
    await expect(
      dataSource.query(`UPDATE bot SET "avatarColor" = 'teal' WHERE id = $1`, [bot.id]),
    ).rejects.toMatchObject({ constraint: 'CHK_bot_avatar_color' });
    await expect(
      dataSource.query(
        `UPDATE bot SET "avatarFace" = '{"hat":"crown","eyes":"dots","mouth":"o"}' WHERE id = $1`,
        [bot.id],
      ),
    ).rejects.toMatchObject({ constraint: 'CHK_bot_avatar_face' });
    await expect(
      dataSource.query(`UPDATE bot SET "avatarFace" = '{}' WHERE id = $1`, [bot.id]),
    ).rejects.toMatchObject({ constraint: 'CHK_bot_avatar_face' });
    await expect(
      dataSource.query(
        `UPDATE bot_document SET "updatedBy" = 'bot' WHERE "botId" = $1 AND name = 'soul'`,
        [bot.id],
      ),
    ).rejects.toMatchObject({ constraint: 'CHK_bot_document_bot_has_no_user' });
  });

  it('grants the workspace owner the Bot subject, through the migration', async () => {
    const [owner] = await dataSource.query(
      `SELECT permissions FROM "role" WHERE name = 'owner' AND "organizationId" IS NULL`,
    );
    expect(owner.permissions).toContainEqual({
      action: 'manage',
      subject: 'Bot',
      conditions: { organizationId: '${activeOrganizationId}' },
    });
  });

  function credential(
    key: string,
    organization = organizationId,
    provider: 'glm' | 'openai' | 'chatgpt' = 'glm',
  ) {
    return ModelProviderCredentialEntity.createNew({
      organizationId: organization,
      provider,
      sealedKey: Buffer.from(`sealed:${key}`),
      keyHint: key.slice(-4),
      updatedByUserId: userId,
    });
  }

  it('keeps one key per workspace and provider: a second put replaces the first', async () => {
    await credentials.put(credential('first-key-1111'));
    await credentials.put(credential('second-key-2222'));
    const stored = await credentials.findAll(scope());
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ provider: 'glm', keyHint: '2222' });
    expect(stored[0].sealedKey.toString()).toBe('sealed:second-key-2222');
  });

  // What breaks this: a provider's second key replaces the first, or two adds at nine keys store eleven.
  it('adds keys after the first, in order, up to the cap, and a put replaces only the first', async () => {
    await credentials.put(credential('first-key-1111'));
    expect(await credentials.add(credential('second-key-2222'))).toBe('added');
    await credentials.put(credential('first-again-3333'));
    const ordered = (await credentials.findAllForRun(organizationId, 'glm')).map(
      (row) => row.keyHint,
    );
    expect(ordered).toEqual(['3333', '2222']);

    const adds = await Promise.all(
      Array.from({ length: MODEL_PROVIDER_KEYS_MAX }, (_, index) =>
        credentials.add(credential(`more-key-${String(index).padStart(4, '0')}`)),
      ),
    );
    expect(adds.filter((outcome) => outcome === 'added')).toHaveLength(MODEL_PROVIDER_KEYS_MAX - 2);
    expect(await credentials.findAllForRun(organizationId, 'glm')).toHaveLength(
      MODEL_PROVIDER_KEYS_MAX,
    );
  });

  it('moves on from a key marked spent, and only while it still holds the key that was spent', async () => {
    await credentials.put(credential('first-key-1111'));
    await credentials.add(credential('second-key-2222'));
    const first = (await credentials.findForRun(organizationId, 'glm')).unwrap();
    expect(await credentials.markSpent(first, new Date())).toBe(true);
    expect((await credentials.findForRun(organizationId, 'glm')).unwrap().keyHint).toBe('2222');

    // A key replaced since it was read is a new key: the old read marks nothing.
    await credentials.replaceKey(
      scope(),
      'glm',
      first.id,
      Buffer.from('sealed:fresh-5555'),
      '5555',
    );
    expect(await credentials.markSpent(first, new Date())).toBe(false);
    expect((await credentials.findForRun(organizationId, 'glm')).unwrap().keyHint).toBe('5555');
  });

  it("hands the default mark to the provider's next key when its first is removed", async () => {
    await credentials.put(credential('first-key-1111'));
    await credentials.add(credential('second-key-2222'));
    await credentials.put(credential('openai-key-3333', organizationId, 'openai'));
    expect(await credentials.setDefault(scope(), 'glm')).toBe(true);
    const first = (await credentials.findForRun(organizationId, 'glm')).unwrap();
    expect(await credentials.deleteKey(scope(), 'glm', first.id)).toBe(true);
    expect(await credentials.defaultProvider(scope())).toBe('glm');
    expect(await credentials.deleteKey(scope(), 'openai', first.id)).toBe(false);
  });

  // What breaks this: removing a provider's key that takes another provider's, or leaves its spares.
  it("forgets every key of the provider removed and no other's, and refuses one that is not a provider", async () => {
    await credentials.put(credential('first-key-1111'));
    await credentials.add(credential('second-key-2222'));
    await credentials.put(credential('openai-key-3333', organizationId, 'openai'));
    const remove = new DeleteModelProviderCredentialCommandHandler(
      new ModelProviderResolver(providerKeySealerFake()),
      credentials,
    );
    const removing = (provider: string) =>
      remove.execute(new DeleteModelProviderCredentialCommand({ scope: scope(), provider }));

    await removing('glm');
    await removing('glm');
    await expect(removing('nobody')).rejects.toMatchObject({ code: 'BOTS_012' });

    expect((await credentials.findAll(scope())).map((key) => key.provider)).toEqual(['openai']);
  });

  it("reads and deletes no other workspace's key", async () => {
    const other = await insertOrganization();
    await credentials.put(credential('theirs-9999', other));
    expect(await credentials.findAll(scope())).toEqual([]);
    expect(await credentials.hasKey(scope(), 'glm')).toBe(false);
    expect(await credentials.hasKey(scopeOf(other), 'glm')).toBe(true);
    expect(await credentials.hasKey(scopeOf(other), 'openai')).toBe(false);
    expect(await credentials.delete(scope(), 'glm')).toBe(false);
    expect(await credentials.findAll(scopeOf(other))).toHaveLength(1);
  });

  it('forgets a key on delete, and with its workspace', async () => {
    await credentials.put(credential('mine-1234'));
    expect(await credentials.delete(scope(), 'glm')).toBe(true);
    expect(await credentials.findAll(scope())).toEqual([]);
    await credentials.put(credential('mine-5678'));
    await dataSource.query(`DELETE FROM organization WHERE id = $1`, [organizationId]);
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM model_provider_credential WHERE "organizationId" = $1`,
      [organizationId],
    );
    expect(count).toBe(0);
  });

  it('marks one default per workspace, keeps it across a key replace, and refuses a provider with no key', async () => {
    await credentials.put(credential('glm-key-1111'));
    await credentials.put(credential('openai-key-2222', organizationId, 'openai'));
    expect(await credentials.defaultProvider(scope())).toBe('openai');
    expect(await credentials.setDefault(scope(), 'glm')).toBe(true);
    expect(await credentials.defaultProvider(scope())).toBe('glm');
    expect(await credentials.setDefault(scope(), 'openai')).toBe(true);
    await credentials.put(credential('openai-key-3333', organizationId, 'openai'));
    const marked = (await credentials.findAll(scope())).filter((row) => row.markedDefault);
    expect(marked.map((row) => row.provider)).toEqual(['openai']);
    expect(await credentials.defaultProvider(scope())).toBe('openai');

    expect(await credentials.setDefault(scope(), 'anthropic')).toBe(false);
    const after = (await credentials.findAll(scope())).filter((row) => row.markedDefault);
    expect(after.map((row) => row.provider)).toEqual(['openai']);
  });

  it('lets a switch of default wait out one in flight instead of colliding on the index', async () => {
    await credentials.put(credential('glm-key-1111'));
    await credentials.put(credential('openai-key-2222', organizationId, 'openai'));
    // A first switch to GLM, held open between its set and its commit.
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    await runner.query(
      `UPDATE model_provider_credential SET "markedDefault" = true WHERE "organizationId" = $1 AND provider = 'glm'`,
      [organizationId],
    );
    const second = credentials.setDefault(scope(), 'openai');
    await new Promise((resolve) => setTimeout(resolve, 200));
    await runner.commitTransaction();
    await runner.release();

    await expect(second).resolves.toBe(true);
    const marked = (await credentials.findAll(scope())).filter((row) => row.markedDefault);
    expect(marked.map((row) => row.provider)).toEqual(['openai']);
  });

  it('refuses a second default in a workspace', async () => {
    await credentials.put(credential('glm-key-1111'));
    await credentials.put(credential('openai-key-2222', organizationId, 'openai'));
    await expect(
      dataSource.query(
        `UPDATE model_provider_credential SET "markedDefault" = true WHERE "organizationId" = $1`,
        [organizationId],
      ),
    ).rejects.toMatchObject({ constraint: 'UQ_model_provider_credential_default' });
  });

  it('refuses a provider the check does not list', async () => {
    await credentials.put(credential('mine-1234'));
    await expect(
      dataSource.query(`UPDATE model_provider_credential SET provider = 'mistral'`),
    ).rejects.toMatchObject({ constraint: 'CHK_model_provider_credential_provider' });
  });

  it("rotates a sign-in's secret only over the one it read: a second refresh loses", async () => {
    await credentials.put(credential('signin-aaaa', organizationId, 'chatgpt'));
    const read = (await credentials.findForRun(organizationId, 'chatgpt')).unwrap();
    const raced = (await credentials.findForRun(organizationId, 'chatgpt')).unwrap();

    expect(
      await credentials.replaceSecretIfUnchanged(read, Buffer.from('sealed:signin-bbbb'), 'bbbb'),
    ).toBe(true);
    expect(
      await credentials.replaceSecretIfUnchanged(raced, Buffer.from('sealed:signin-cccc'), 'cccc'),
    ).toBe(false);
    const stored = (await credentials.findForRun(organizationId, 'chatgpt')).unwrap();
    expect(stored.sealedKey.toString()).toBe('sealed:signin-bbbb');
    expect(stored.keyHint).toBe('bbbb');
  });

  it('removes a refused sign-in only while it is the one read, never a newer one', async () => {
    await credentials.put(credential('signin-aaaa', organizationId, 'chatgpt'));
    const stale = (await credentials.findForRun(organizationId, 'chatgpt')).unwrap();
    await credentials.put(credential('signin-dddd', organizationId, 'chatgpt'));

    expect(await credentials.deleteIfUnchanged(stale)).toBe(false);
    expect((await credentials.findForRun(organizationId, 'chatgpt')).isSome()).toBe(true);
    const current = (await credentials.findForRun(organizationId, 'chatgpt')).unwrap();
    expect(await credentials.deleteIfUnchanged(current)).toBe(true);
    expect((await credentials.findForRun(organizationId, 'chatgpt')).isNone()).toBe(true);
  });

  it('keeps one utility model choice per workspace, automatic until it is made', async () => {
    const settings = new UtilityModelSettingsRepository(
      dataSource.getRepository(UtilityModelSettingsOrmEntity),
    );
    const elsewhere = await insertOrganization();
    expect(await settings.find(organizationId)).toEqual({ provider: null, model: null });

    await settings.put(organizationId, { provider: 'glm', model: 'glm-5.3' });
    await settings.put(organizationId, { provider: 'off', model: null });

    expect(await settings.find(organizationId)).toEqual({ provider: 'off', model: null });
    expect(await settings.find(elsewhere)).toEqual({ provider: null, model: null });
  });

  describe('made by a bot', () => {
    async function madeBy(
      creator: BotEntity,
      name: string,
      idempotencyKey: string | null = null,
    ): Promise<{ bot: BotEntity; outcome: string }> {
      const bot = BotEntity.createNew({
        organizationId,
        createdByUserId: userId,
        name,
        description: '',
        avatarColor: 'mint',
        groupId: null,
        homeHostId: null,
        provider: 'glm',
        createdByBotId: creator.id,
        idempotencyKey,
      });
      const docs = (['soul', 'instructions'] as const).map((documentName) =>
        BotDocumentEntity.initial(
          {
            organizationId,
            botId: bot.id,
            name: documentName,
            content: '',
            actor: userActor(userId),
          },
          new Date(),
        ),
      );
      return { bot, outcome: await bots.insert(bot, docs) };
    }

    const handler = () =>
      new CreateBotCommandHandler(
        bots,
        groups,
        hostAccessFake({ assertUsable: async () => ({ probedTools: null }) }),
        new NewBotProviderResolver({ defaultProvider: async () => 'anthropic' }),
        systemClock,
      );

    it('marks it as its creator’s, and keeps it, unmarked, when the creator is deleted', async () => {
      const ada = await create('Ada');
      const { bot, outcome } = await madeBy(ada, 'Scout');
      expect(outcome).toBe('saved');
      expect((await bots.findOneById(scope(), bot.id)).unwrap().createdByBotId).toBe(ada.id);

      await bots.delete(ada);
      const kept = (await bots.findOneById(scope(), bot.id)).unwrap();
      expect(kept.createdByBotId).toBeNull();
      expect(kept.organizationId).toBe(organizationId);
    });

    it('refuses a creator in another workspace (the composite key)', async () => {
      const theirs = await create('Theirs', { organization: await insertOrganization() });
      const mine = await create('Mine');
      await expect(
        dataSource.query(`UPDATE bot SET "createdByBotId" = $1 WHERE id = $2`, [
          theirs.id,
          mine.id,
        ]),
      ).rejects.toMatchObject({ constraint: 'FK_bot_created_by_bot' });
    });

    it('answers taken for a second creation with the same key, writing none of it', async () => {
      const ada = await create('Ada');
      const first = await madeBy(ada, 'Scout', 'bot:approval:a-1');
      const second = await madeBy(ada, 'Scout 2', 'bot:approval:a-1');
      expect([first.outcome, second.outcome]).toEqual(['saved', 'taken']);
      expect((await bots.findOneByIdempotencyKey(scope(), 'bot:approval:a-1')).unwrap().id).toBe(
        first.bot.id,
      );
      const [{ count }] = await dataSource.query(
        `SELECT count(*)::int AS count FROM bot_document WHERE "botId" = $1`,
        [second.bot.id],
      );
      expect(count).toBe(0);
      // The key is the workspace's: another workspace may use it.
      expect((await bots.findOneByIdempotencyKey(scopeOf(null), 'bot:approval:a-1')).isNone()).toBe(
        true,
      );
    });

    it('creates no looser child when the creator is lowered between the check and the write', async () => {
      const ada = await create('Ada');
      await dataSource.query(`UPDATE bot SET permission = 'full' WHERE id = $1`, [ada.id]);
      // The owner lowers Ada to Auto after the handler checked her
      // level (it reads the names it numbers by after the check), before the insert.
      const lowering = botRepositoryFake({
        findOneById: (...asked) => bots.findOneById(...asked),
        findOneByIdempotencyKey: (...asked) => bots.findOneByIdempotencyKey(...asked),
        insert: (...asked) => bots.insert(...asked),
        namesIn: async (caller) => {
          await dataSource.query(`UPDATE bot SET permission = 'auto' WHERE id = $1`, [ada.id]);
          return bots.namesIn(caller);
        },
      });
      const racing = new CreateBotCommandHandler(
        lowering,
        groups,
        hostAccessFake({ assertUsable: async () => ({ probedTools: null }) }),
        new NewBotProviderResolver({ defaultProvider: async () => 'anthropic' }),
        systemClock,
      );
      await expect(
        racing.execute(
          new CreateBotCommand({
            scope: scope(),
            input: { name: 'Scout', provider: 'glm' },
            creatorBotId: ada.id,
            permission: 'full',
          }),
        ),
      ).rejects.toMatchObject({ code: 'GENERIC.ARGUMENT_INVALID' });
      expect((await bots.findAll(scope())).map((bot) => bot.name)).toEqual(['Ada']);
    });

    it('creates one bot for two racing creations with the same key, and both answer it', async () => {
      const ada = await create('Ada');
      const command = () =>
        new CreateBotCommand({
          scope: scope(),
          input: { name: 'Scout', provider: 'glm' },
          creatorBotId: ada.id,
          idempotencyKey: 'bot:approval:race',
          model: null,
          effort: null,
          permission: 'auto',
          instructions: 'Read papers.',
        });
      const ids = await Promise.all([handler().execute(command()), handler().execute(command())]);
      expect(ids[0]).toBe(ids[1]);
      const made = await dataSource.query(
        `SELECT id, "createdByBotId", "createdByUserId" FROM bot WHERE "organizationId" = $1 AND "idempotencyKey" = $2`,
        [organizationId, 'bot:approval:race'],
      );
      expect(made).toEqual([{ id: ids[0], createdByBotId: ada.id, createdByUserId: userId }]);
      const stored = await documents.findAll(scope(), ids[0]);
      expect(stored.map((document) => [document.name, document.content])).toEqual([
        ['soul', expect.stringContaining('Scout')],
        ['instructions', 'Read papers.'],
      ]);
      // A retry after both landed answers the same bot and writes nothing.
      expect(await handler().execute(command())).toBe(ids[0]);
      expect((await bots.findAll(scope())).map((bot) => bot.name)).toEqual(['Ada', 'Scout']);
    });
  });
});
