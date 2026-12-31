import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError, Duration, Time } from '@oppenheimer/backend-core';
import {
  type HostId,
  type OrganizationId,
  parseBotSlashCommand,
  type UserId,
} from '@oppenheimer/shared';
import { None, Option, Some } from 'oxide.ts';
import { testId } from '../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../__tests__/port-fake.spec-support';
import {
  botDocumentRepositoryFake,
  botMemoryFactRepositoryFake,
  botRepositoryFake,
  botSkillRepositoryFake,
  personMemoryRepositoryFake,
  turnCredentialsFake,
} from '../../../bots/__tests__/bots-ports.spec-support';
import type { TurnCredentialsPort } from '../../../bots/application/model-access/turn-credentials.port';
import type { BotRepositoryPort } from '../../../bots/database/bot.repository.port';
import type { BotSkillRepositoryPort } from '../../../bots/database/bot-skill.repository.port';
import { BotErrors } from '../../../bots/domain/bots.errors';
import { BotSkillEntity } from '../../../bots/domain/skills/bot-skill.entity';
import { flagEvaluatorFake } from '../../../feature-flags/__tests__/feature-flags-ports.spec-support';
import {
  botApprovalRepositoryFake,
  botConversationRepositoryFake,
  botConversationSummaryRepositoryFake,
  botMessageRepositoryFake,
  botTurnRepositoryFake,
} from '../../__tests__/bot-chat-ports.spec-support';
import { botOf } from '../../__tests__/bot-entities.spec-support';
import { botToolboxOver } from '../../__tests__/bot-toolbox.spec-support';
import {
  botApprovalRequestFactoryFake,
  botAutoReviewerFactoryFake,
  botHeldReplyResolverFake,
  botOwnerPermissionsResolverFake,
  botOwnerScopeResolverFake,
  botPermissionsResolverFake,
  botRuleReviewerFactoryFake,
  botSubagentRunnerFactoryFake,
  botTurnOpeningResolverFake,
} from '../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import type { BotChannelChat } from '../../database/bot-conversation.repository.port';
import type { BotHostConversationRepositoryPort } from '../../database/bot-host-conversation.repository.port';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import { BotApprovalEntity } from '../../domain/approvals/bot-approval.entity';
import {
  type BotPermissions,
  NO_PERMISSIONS,
} from '../../domain/approvals/bot-tool-permission.policy';
import { telegramTurn } from '../../domain/channels/bot-telegram-turn.policy';
import { whatsappContactTurn } from '../../domain/channels/bot-whatsapp-turn.policy';
import { BotConversationSummaryEntity } from '../../domain/memory/bot-conversation-summary.entity';
import { BotMessageEntity } from '../../domain/messages/bot-message.entity';
import { type BotTurnContext, BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import { offeredWhereTurnRuns } from '../../domain/turns/bot-turn-runtime.policy';
import type { OwnerHostsPort } from '../../infrastructure/owner-hosts.port';
import { BotApprovalStartedPolicy } from '../approvals/bot-approval-started.policy';
import { BotVoiceReplyResolver } from '../channels/bot-voice-reply.resolver';
import { BotModelAccessResolver } from '../turns/bot-model-access.resolver';
import { BotTurnChannelPolicy } from '../turns/bot-turn-channel.policy';
import { BotTurnContextResolver } from '../turns/bot-turn-context.resolver';
import { BotTurnHoldPolicy } from '../turns/bot-turn-hold.policy';

/**
 * How a turn's moment is read and where it goes: the owner's hosts in their
 * scope, the home host named among them, a refusal from the hosts module
 * read as "unknown" (the turn still runs), and any other failure failing the
 * turn rather than being hidden; all of it in the block that opens this
 * turn's message, so the system prompt is the same bytes on every turn of an
 * unchanged bot and the provider's prompt cache hits. The reads of the bot's
 * own rows are the integration spec's.
 */
const HOME = testId<HostId>('11111111-1111-4111-8111-111111111111');

const watched = watchUnexpectedCalls();

/** The WhatsApp chat a contact's turn answers in, on the linked number the contact turns name. */
function whatsappChat(
  chatId: string,
  whatsappAccountId = '0b3e2a1c-6666-4c5d-8e6f-70819203b4c5',
): BotChannelChat {
  return {
    kind: 'whatsapp',
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    whatsappAccountId,
    chatId,
  };
}

function skill(
  name: string,
  invocable: { userInvocable?: boolean; modelInvocable?: boolean } = {},
): BotSkillEntity {
  return BotSkillEntity.createNew({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    name,
    description: `Does ${name}.`,
    body: `Steps for ${name}.`,
    ...invocable,
    actor: { kind: 'user', userId: testId('owner-1') },
  });
}

function setup(
  hostsOf: OwnerHostsPort['hostsOf'],
  conversation: {
    summary?: BotConversationSummaryEntity;
    findHistory?: BotMessageRepositoryPort['findHistory'];
    lastContext?: BotTurnContext;
    /** What the person wrote; a `/<name>` runs that skill. */
    opening?: string;
    skills?: BotSkillEntity[];
    /** The tools the prompt lists, by name. */
    offered?: string[];
    /** What opened the turn, when it is not a message of yours. */
    message?: BotMessageEntity;
    /** The approval it names, as the worker reads it. */
    approval?: 'running' | 'ran';
    /** What the owner wrote about themselves in Settings → Memory. */
    about?: string;
    /** The bot's last turn that reached the provider or failed. */
    lastOnProvider?: BotTurnEntity;
    /** The channel chat a channel's turn answers in; none by default. */
    channelChat?: BotChannelChat;
    /** What the owner set for the bot's tools; nothing by default. */
    permissions?: BotPermissions;
    /** The GLM model the turn runs on; one the catalog does not list by default. */
    model?: string;
    /** Where the bot's owner turns run; in the API by default. */
    runtime?: 'oppenheimer' | 'host';
    /** Its home host; `HOME` by default. */
    homeHostId?: HostId | null;
    /** The Claude Code conversation its chat continues on the host; none by default. */
    hostConversation?: string;
    /** Whether the bot's owner can still act; they can by default. */
    ownerLeft?: boolean;
    /** The zone of the last message the owner sent with one; none by default. */
    lastTimeZone?: string;
    /** The loop `bot_engine` names for the workspace; the agent SDK by default. */
    engine?: 'sdk' | 'own';
    /** The bot as it is read; there by default. */
    findBot?: BotRepositoryPort['findForTurn'];
    /** The provider's credential as it is read; a key by default. */
    credentialOf?: TurnCredentialsPort['forTurn'];
    /** What the read of the owner waits on; nothing by default. */
    ownerRead?: Promise<void>;
  } = {},
) {
  const opening = conversation.opening ?? 'Hi';
  const skills = conversation.skills ?? [];
  const offered = (conversation.offered ?? []).map((name) => ({ name, description: `${name}.` }));
  const owner = emptyScope(testId('owner-1'), testId('org-1'));
  const bot = botOf({
    name: 'Ops',
    homeHostId: conversation.homeHostId === undefined ? HOME : conversation.homeHostId,
    permission: 'auto',
    runtime: conversation.runtime ?? 'oppenheimer',
  });
  const approval = BotApprovalEntity.request({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    turnId: 't-1',
    tool: 'archive_mail',
    input: {},
    summary: 'Archive 25 threads',
  });
  approval.approve(testId('owner-1'), new Date('2026-10-15T08:59:00Z'));
  if (conversation.approval === 'ran') approval.recordResult('Archived 25 threads.', false);
  const hostConversations = {
    find: vi.fn(async () => Option(conversation.hostConversation)),
    remember: vi.fn(async () => {}),
  } satisfies BotHostConversationRepositoryPort;
  const conversations = watched(
    botConversationRepositoryFake({
      findChannelChat: async () => Option(conversation.channelChat),
    }),
  );
  const access = new BotModelAccessResolver(
    botRepositoryFake({ findForTurn: conversation.findBot ?? (async () => Some(bot)) }),
    {
      ...turnCredentialsFake({ has: async () => true }),
      // Not a mock, which would take the rejection that nobody waits on yet.
      forTurn: conversation.credentialOf ?? (async () => ({ apiKey: 'key' })),
    },
  );
  const turns = watched(
    botTurnRepositoryFake({
      findLastContext: async () => Option(conversation.lastContext),
      findLastOnProvider: async () => Option(conversation.lastOnProvider),
      findLastTimeZone: async (_organizationId, userId) =>
        userId === 'owner-1' ? Option(conversation.lastTimeZone) : Some('Asia/Tokyo'),
    }),
  );
  const summaries = botConversationSummaryRepositoryFake({
    findForBot: async () => (conversation.summary ? Some(conversation.summary) : None),
  });
  const markUsed = vi.fn<BotSkillRepositoryPort['markUsed']>(async () => undefined);
  const resolver = new BotTurnContextResolver(
    access,
    botDocumentRepositoryFake({ findAllForTurn: async () => [] }),
    botMemoryFactRepositoryFake({ findAllForTurn: async () => [] }),
    botSkillRepositoryFake({
      findAllForTurn: async () => skills,
      markUsed,
    }),
    personMemoryRepositoryFake({
      find: async (organizationId: OrganizationId, userId: UserId) => ({
        organizationId,
        userId,
        about: userId === 'owner-1' ? (conversation.about ?? '') : 'Not the owner.',
        updatedAt: null,
      }),
    }),
    watched(
      botMessageRepositoryFake({ findHistory: conversation.findHistory ?? (async () => []) }),
    ),
    summaries,
    botOwnerScopeResolverFake({
      resolve: async () => {
        await conversation.ownerRead;
        return conversation.ownerLeft ? null : owner;
      },
    }),
    { hostsOf: vi.fn(hostsOf) },
    turns,
    new BotTurnChannelPolicy(conversations),
    Object.assign(botToolboxOver(), {
      tools: () => [
        {
          name: 'archive_mail',
          description: 'Archive.',
          inputSchema: { type: 'object' },
          run: async () => ({ content: 'Archived 25 threads.' }),
        },
      ],
      readOnlyTools: () => [],
      // The toolbox's own rule for a home's turn, so the prompt shows what it offers.
      catalog: (_granted: unknown, standing: { onHost?: boolean }) =>
        offered.filter((tool) => offeredWhereTurnRuns(tool.name, standing.onHost === true)),
    }),
    botApprovalRequestFactoryFake(),
    botOwnerPermissionsResolverFake({ heldScopes: async () => new Set() }),
    botTurnOpeningResolverFake({
      resolve: async () => ({
        prompt: opening,
        images: [],
        command: parseBotSlashCommand(opening),
        message: conversation.message ?? null,
      }),
    }),
    botSubagentRunnerFactoryFake({ create: () => ({ run: async () => [] }) }),
    botPermissionsResolverFake({
      forBot: async () => conversation.permissions ?? NO_PERMISSIONS,
    }),
    botRuleReviewerFactoryFake({
      create: () => ({ review: async () => ({ effect: 'none' }) }),
    }),
    botAutoReviewerFactoryFake({
      create: () => ({
        review: async () => ({
          outcome: 'ask',
          risk: 'low',
          authorization: 'none',
          reason: 'unused',
        }),
      }),
    }),
    new BotApprovalStartedPolicy(
      watched(
        botApprovalRepositoryFake({
          findForRun: async () => Some(approval),
        }),
      ),
    ),
    new BotTurnHoldPolicy(
      turns,
      turnCredentialsFake({
        keyLeftAfter: async () => false,
      }),
    ),
    new BotVoiceReplyResolver(
      conversations,
      botPermissionsResolverFake(),
      access,
      queryBusFake(async () => true),
      commandBusFake(),
    ),
    // No answer is held back here (`deliver-channel-reply.command-handler.spec.ts`).
    botHeldReplyResolverFake({ before: async () => null }),
    hostConversations,
    flagEvaluatorFake({}, { bot_engine: conversation.engine ?? 'sdk' }),
    CALL_CLOCK,
  );
  const turnFrom = (timeZone: string | null) =>
    BotTurnEntity.queue({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      requestedByUserId: testId('owner-1'),
      provider: 'glm',
      model: conversation.model ?? 'model-1',
      effort: null,
      timeZone,
    });
  const shape = (at = new Date('2026-10-15T09:00:00Z'), timeZone: string | null = null) =>
    resolver.resolve(turnFrom(timeZone), at);
  return {
    shape,
    resolver,
    summaries,
    markUsed,
    hostConversations,
    conversations,
    /** What the engine is sent, for a turn that runs. */
    resolve: async (at?: Date, timeZone: string | null = null) => {
      const shaped = await shape(at, timeZone);
      if (!shaped) throw new Error('the turn had nothing to say');
      return shaped.request;
    },
  };
}

describe('BotTurnContextResolver', () => {
  // What breaks this: a message from WhatsApp names no zone, the bot is told
  // UTC is yours, and "every day at 9" is saved two hours off.
  it('gives a message that names no zone the last one its owner sent', async () => {
    const at = new Date('2026-07-15T07:00:00Z');
    const conversation = { lastTimeZone: 'Europe/Madrid' };
    const usual = JSON.stringify(await setup(async () => [], conversation).resolve(at));
    expect(usual).toContain('09:00 (Europe/Madrid');

    const travelling = await setup(async () => [], conversation).resolve(at, 'America/New_York');
    expect(JSON.stringify(travelling)).toContain('03:00 (America/New_York');

    expect(JSON.stringify(await setup(async () => []).resolve(at))).toContain('07:00 (UTC');
  });

  // What breaks this: the turn a yes opens read like any other, so it acts
  // before the call it approved reports, or says "on it" after the report.
  it('hands every turn to the approval-started policy: a message of yours runs as read', async () => {
    const usual = await setup(async () => []).shape();
    expect(usual?.takesSteers).toBe(true);
    expect(usual?.request.maxSteps).toBeUndefined();

    const started = BotMessageEntity.createNew({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      turnId: 't-1',
      role: 'event',
      content: 'Ana approved: Archive 25 threads\nIt is running now.',
      event: {
        kind: 'approval',
        outcome: 'approved',
        tool: 'archive_mail',
        summary: 'Archive 25 threads',
        sessionId: null,
        approvalId: 'a-1',
        stage: 'started',
      },
      steps: [],
      position: 0,
    });
    const onIt = await setup(async () => [], { message: started }).shape();
    expect(onIt?.takesSteers).toBe(false);
    await expect(
      setup(async () => [], { message: started, approval: 'ran' }).shape(),
    ).resolves.toBe(null);
  });

  // What breaks this: the text the person wrote in Settings → Memory is saved
  // but never read, or read as someone else's, so every bot asks again who
  // they are.
  it('puts what the owner wrote about themselves in the system prompt, and nothing when they wrote nothing', async () => {
    const written = await setup(async () => [], {
      about: 'I am Jordi. Answer in short sentences.',
    }).resolve();
    expect(written.systemPrompt).toContain(
      '# About the person\n\nI am Jordi. Answer in short sentences.\n\nThey wrote this themselves',
    );

    const blank = await setup(async () => []).resolve();
    expect(blank.systemPrompt).not.toContain('# About the person');
  });

  // What breaks this: someone in a group the owner allowed driving the
  // owner's mail or sessions, reading what the owner wrote about themselves,
  // or running one of the bot's skills with a /command.
  // What breaks this: a host bot's turn sent to the engine in the API, which
  // answers as a bot with no shell or files; or a run on the host that
  // starts a new Claude Code conversation every turn, forgetting the chat.
  // What breaks this: a host turn offered `remember` beside the MEMORY.md it
  // keeps (two memories that drift), or offered none of Oppenheimer's tools
  // (a bot on its host that cannot reach the chat, its sessions or its mail).
  it('runs a host bot’s own turn in its folder on its home host, continuing its conversation there, with Oppenheimer’s tools but not the ones its home replaces', async () => {
    const { resolve, hostConversations } = setup(async () => [], {
      runtime: 'host',
      offered: ['archive_mail', 'remember', 'save_skill'],
      hostConversation: '5f0c6f3e-1111-4c5d-8e6f-70819203b4c5',
    });
    const request = await resolve();
    expect(request.host).toMatchObject({
      hostId: HOME,
      home: 'bot-1',
      conversation: '5f0c6f3e-1111-4c5d-8e6f-70819203b4c5',
    });
    expect(request.tools.map((tool) => tool.name)).toEqual(['archive_mail']);
    expect(request.systemPrompt).toContain('archive_mail');
    expect(request.systemPrompt).not.toContain('save_skill');
    await request.host?.remember('5f0c6f3e-2222-4c5d-8e6f-70819203b4c5');
    expect(hostConversations.remember).toHaveBeenCalledWith(
      expect.objectContaining({ botId: 'bot-1', hostId: HOME }),
      '5f0c6f3e-2222-4c5d-8e6f-70819203b4c5',
    );
  });

  // What breaks this: a home laid out without its manual, a manual that is
  // not the prompt the host turn was rendered with, or a new home that does
  // not start from what the bot already was.
  it('brings a host bot’s turn its home: the manual it was rendered with, USER.md and its record as seeds', async () => {
    const request = await setup(async () => [], {
      runtime: 'host',
      about: 'I am Jordi.',
    }).resolve();
    const files = request.host?.files;
    expect(files?.manual).toBe(request.systemPrompt);
    expect(files?.manual).toContain('# Your home');
    expect(files?.userFile).toContain('I am Jordi.');
    expect(files?.bot).toMatchObject({ id: 'bot-1', workspaceId: 'org-1' });
    expect(files?.turnId).toBeTruthy();
    expect(files?.seed.memory).toContain('# Memory');
  });

  it('sends a host bot with no home host to the host engine, which says so, never to the engine here', async () => {
    const request = await setup(async () => [], { runtime: 'host', homeHostId: null }).resolve();
    expect(request.host).toMatchObject({ hostId: null, home: 'bot-1' });
  });

  // What breaks this: a bot whose owner left still given a shell on the
  // owner's host, acting as someone who can no longer act.
  it('gives a host bot whose owner can no longer act no run on the host', async () => {
    expect(
      (await setup(async () => [], { runtime: 'host', ownerLeft: true }).resolve()).host,
    ).toBeUndefined();
  });

  it('runs a bot in the API unless it was set to run on its host', async () => {
    expect((await setup(async () => []).resolve()).host).toBeUndefined();
  });

  // What breaks this: the flag never reaches the request, so a targeted
  // workspace stays on the SDK; or the prompt keeps promising the SDK's web
  // search to a bot whose loop has none.
  it('runs the turn on the loop bot_engine names, and promises only what that loop offers', async () => {
    const sdk = await setup(async () => [], { offered: ['archive_mail'] }).resolve();
    expect(sdk.engine).toBe('sdk');
    expect(sdk.systemPrompt).toContain('Search the web');

    const own = await setup(async () => [], { offered: ['archive_mail'], engine: 'own' }).resolve();
    expect(own.engine).toBe('own');
    expect(own.systemPrompt).not.toContain('Search the web');
  });

  // What breaks this: a host turn in a workspace on `own` sent as an own-loop
  // turn, so its prompt is written for a loop with no web search though it
  // runs as Claude Code on its host.
  it('sends a host turn as an SDK turn whatever bot_engine names', async () => {
    const home = await setup(async () => [], {
      runtime: 'host',
      offered: ['archive_mail'],
      engine: 'own',
    }).resolve();
    expect(home.host).toBeDefined();
    expect(home.engine).toBe('sdk');
  });

  it('runs a contact’s turn with no tools, no skills and nothing the owner wrote about themselves', async () => {
    const findHistory = vi.fn(async () => []);
    const { resolver } = setup(async () => [], {
      about: 'I am Jordi. My bank is Ibercaja.',
      skills: [skill('triage', { userInvocable: true })],
      offered: ['archive_mail'],
      opening: '/triage',
      channelChat: whatsappChat('120363000000000001@g.us'),
      findHistory,
    });
    const { turn } = whatsappContactTurn(
      {
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        requestedByUserId: testId('owner-1'),
        provider: 'glm',
        model: 'model-1',
        effort: null,
      },
      {
        conversationId: '0b3e2a1c-5555-4c5d-8e6f-70819203b4c5',
        whatsappAccountId: '0b3e2a1c-6666-4c5d-8e6f-70819203b4c5',
        messageRowId: '0b3e2a1c-7777-4c5d-8e6f-70819203b4c5',
        chatKind: 'group',
        chatName: 'Family',
        senderName: 'Marta',
        sender: '+34600111333',
        text: '/triage',
      },
    );
    const shaped = await resolver.resolve(turn, new Date('2026-10-15T09:00:00Z'));
    if (!shaped) throw new Error('the contact’s turn did not run');
    expect(shaped.request.tools).toEqual([]);
    expect(shaped.request.engineTools).toBe(false);
    // Only contacts' turns, even in a chat that was once the owner's.
    expect(findHistory.mock.calls[0]).toContain(true);
    expect(shaped.request.systemPrompt).not.toContain('Ibercaja');
    expect(shaped.request.systemPrompt).not.toContain('archive_mail');
    expect(shaped.request.systemPrompt).not.toContain('Does triage.');
    expect(shaped.request.message).toContain('a WhatsApp group your owner allowed');
    expect(shaped.request.message).not.toContain('Steps for triage.');
  });

  // What breaks this: a contact reaching the home's shell, files or the
  // owner's memory through a bot that runs there (a guest turn sent with the
  // home's files, its tools, or the manual rendered for the owner), a
  // contact's turn still answered in the API, outside the bot's runtime, or a
  // guest resuming the Claude Code conversation a home turn stored for the
  // same chat (Claude Code resumes by id from any folder, so the contact would
  // read the owner's whole transcript: a chat that was the owner's, allowed
  // later as a contact, keeps its conversation id).
  it('runs a contact’s turn of a host bot on the host as a guest: no home, no tools, no manual of the owner’s, no conversation of the home’s', async () => {
    const { resolver, hostConversations } = setup(async () => [], {
      runtime: 'host',
      channelChat: whatsappChat('120363000000000001@g.us'),
      hostConversation: '5f0c6f3e-1111-4c5d-8e6f-70819203b4c5',
    });
    const { turn } = whatsappContactTurn(
      {
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        requestedByUserId: testId('owner-1'),
        provider: 'glm',
        model: 'model-1',
        effort: null,
      },
      {
        conversationId: '0b3e2a1c-5555-4c5d-8e6f-70819203b4c5',
        whatsappAccountId: '0b3e2a1c-6666-4c5d-8e6f-70819203b4c5',
        messageRowId: '0b3e2a1c-7777-4c5d-8e6f-70819203b4c5',
        chatKind: 'group',
        chatName: 'Family',
        senderName: 'Marta',
        sender: '+34600111333',
        text: 'hi',
      },
    );
    const shaped = await resolver.resolve(turn, new Date('2026-10-15T09:00:00Z'));
    if (!shaped) throw new Error('the contact’s turn did not run');
    expect(shaped.request.host).toMatchObject({ hostId: HOME, home: 'bot-1', guest: true });
    expect(shaped.request.host?.files).toBeUndefined();
    expect(shaped.request.tools).toEqual([]);
    expect(shaped.request.engineTools).toBe(false);
    expect(shaped.request.systemPrompt).not.toContain('MEMORY.md');
    expect(shaped.request.host?.conversation).toBeUndefined();
    await shaped.request.host?.remember('5f0c6f3e-2222-4c5d-8e6f-70819203b4c5');
    expect(hostConversations.remember).not.toHaveBeenCalled();
  });

  // What breaks this: a group whose bot is meant to answer by voice never
  // being told it may (the reported bug), or every group being told so
  // without the owner's yes for voice notes in that very chat.
  it('tells a contact’s turn it may answer by voice only in a chat the voice tool may reach without asking', async () => {
    const accountId = '0b3e2a1c-6666-4c5d-8e6f-70819203b4c5';
    const groupId = '120363000000000001@g.us';
    const grant = (chatId: string): BotPermissions => ({
      decisions: new Map(),
      grants: [
        {
          tool: 'send_whatsapp_voice_note',
          subject: { kind: 'whatsapp_chat', key: `${accountId}:${chatId}`, label: 'Test group' },
        },
      ],
      rules: [],
    });
    const greeting = (permissions: BotPermissions) => {
      const { resolver } = setup(async () => [], {
        channelChat: whatsappChat(groupId, accountId),
        permissions,
      });
      const { turn } = whatsappContactTurn(
        {
          organizationId: testId('org-1'),
          botId: testId('bot-1'),
          requestedByUserId: testId('owner-1'),
          provider: 'glm',
          model: 'model-1',
          effort: null,
        },
        {
          conversationId: '0b3e2a1c-5555-4c5d-8e6f-70819203b4c5',
          whatsappAccountId: accountId,
          messageRowId: '0b3e2a1c-7777-4c5d-8e6f-70819203b4c5',
          chatKind: 'group',
          chatName: 'Test group',
          senderName: 'Test sender',
          sender: '+34600000001',
          text: 'Hi!',
        },
      );
      return resolver.resolve(turn, new Date('2026-10-15T09:00:00Z'));
    };
    const allowed = await greeting(grant(groupId));
    expect(allowed?.request.message).toContain('start your reply with [voice]');
    expect(allowed?.request.tools).toEqual([]);
    const elsewhere = await greeting(grant('120363000000000002@g.us'));
    expect(elsewhere?.request.message).not.toContain('[voice]');
    const none = await greeting(NO_PERMISSIONS);
    expect(none?.request.message).not.toContain('[voice]');
  });

  // What breaks this: a Telegram turn queued before its Telegram bot was
  // disconnected running anyway, with the owner's tools, for nobody.
  it('ends a Telegram turn at once when its Telegram bot was disconnected', async () => {
    const { resolver, conversations } = setup(async () => []);
    const { turn } = telegramTurn(
      {
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        requestedByUserId: testId('owner-1'),
        provider: 'glm',
        model: 'model-1',
        effort: null,
      },
      {
        conversationId: '0b3e2a1c-5555-4c5d-8e6f-70819203b4c5',
        telegramAccountId: '0b3e2a1c-6666-4c5d-8e6f-70819203b4c5',
        chatId: '1',
        messageId: '2',
        text: 'Hi',
      },
    );
    expect(await resolver.resolve(turn, new Date())).toBeNull();
    expect(conversations.findChannelChat).toHaveBeenCalledWith(
      'org-1',
      '0b3e2a1c-5555-4c5d-8e6f-70819203b4c5',
    );
  });

  // What breaks this: a routine run or a wake reaching a provider that just
  // said the account is out of credit, one failure card each, while the
  // person's own message still has to get through to find it fixed.
  it('ends a routine run at once after the provider refused the account, but runs your message', async () => {
    const at = new Date('2026-10-15T09:00:00Z');
    const refused = BotTurnEntity.queue({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      requestedByUserId: testId('owner-1'),
      provider: 'glm',
      model: 'model-1',
      effort: null,
    });
    refused.start(Time.fromDate(at).subtract(Duration.minutes(1)).toDate());
    refused.end('failed', Time.fromDate(at).subtract(Duration.minutes(1)).toDate(), {
      error: 'Credit balance is too low',
      failure: 'usage_limit',
    });
    const { resolver, shape } = setup(async () => [], { lastOnProvider: refused });
    const routine = BotTurnEntity.queue({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      requestedByUserId: testId('owner-1'),
      provider: 'glm',
      model: 'model-1',
      effort: null,
      origin: 'routine',
    });
    expect(await resolver.resolve(routine, at)).toBeNull();
    expect(await shape(at)).not.toBeNull();
  });

  it('names the home host among the owner’s hosts', async () => {
    const { resolve } = setup(async () => [
      { id: HOME, name: 'build-01', online: true, runningSessions: 1 },
    ]);
    expect((await resolve()).message).toContain('Your home host is build-01 (online)');
  });

  it('opens the message with the turn context and ends it with what the person wrote', async () => {
    const { resolve } = setup(async () => []);
    const { message } = await resolve(new Date('2026-10-15T09:00:00Z'), 'Europe/Madrid');
    expect(message).toMatch(
      /^<turn_context>\nIt is Thursday, 15 October 2026, 11:00 \(Europe\/Madrid/,
    );
    expect(message.endsWith('</turn_context>\n\nHi')).toBe(true);
  });

  it('tells the turn how full its context was when the last turn ended, in the message, not the prompt', async () => {
    const { resolve } = setup(async () => [], {
      lastContext: { tokens: 120_000, window: 200_000 },
    });
    const { message, systemPrompt } = await resolve(new Date('2026-10-15T09:00:00Z'), null);
    expect(message).toContain('Your context was 60% full at the end of your last turn');
    expect(systemPrompt).not.toContain('Your context was');
  });

  // What breaks this: a GLM bot compacting within the small window Claude
  // Code assumes for a model it does not know, while the model holds 1M.
  it('compacts against the catalog window of its model over the one its last turn reported', async () => {
    const lastContext = { tokens: 120_000, window: 200_000 };
    const known = await setup(async () => [], { lastContext, model: 'glm-5.3' }).resolve();
    expect(known.contextWindow).toBe(1_000_000);
    const unlisted = await setup(async () => [], { lastContext }).resolve();
    expect(unlisted.contextWindow).toBe(200_000);
  });

  // What breaks this: a prompt or a cache key that moves between turns, so
  // the provider's prompt cache never holds the conversation's prefix.
  it('composes the same system prompt and cache key on two turns apart in time, zone and hosts', async () => {
    const hosts = vi
      .fn<OwnerHostsPort['hostsOf']>()
      .mockResolvedValueOnce([{ id: HOME, name: 'build-01', online: true, runningSessions: 1 }])
      .mockResolvedValueOnce([
        { id: HOME, name: 'build-01', online: false, runningSessions: 0 },
        { id: 'other', name: 'old-laptop', online: true, runningSessions: 2 },
      ]);
    const { resolve } = setup(hosts);
    const first = await resolve(new Date('2026-10-15T09:00:00Z'), 'Europe/Madrid');
    const second = await resolve(new Date('2026-10-16T21:37:00Z'), 'America/New_York');
    expect(second.systemPrompt).toBe(first.systemPrompt);
    expect(first.cacheKey).toBe('bot-1');
    expect(second.cacheKey).toBe(first.cacheKey);
    expect(second.message).not.toBe(first.message);
    expect(second.message).toContain('old-laptop');
  });

  it('runs the turn when the hosts module refuses, saying the hosts are unknown', async () => {
    const { resolve } = setup(async () => {
      throw new AppError({
        code: 'HOSTS_004',
        message: 'Hosts are not configured',
        httpStatus: 503,
      });
    });
    expect((await resolve()).message).toContain("The person's hosts could not be read just now");
  });

  it('fails the turn on any other failure, rather than hiding it', async () => {
    const { resolve } = setup(async () => {
      throw new TypeError('broken');
    });
    await expect(resolve()).rejects.toThrow('broken');
  });

  // What breaks this: a turn of a deleted bot failed as one with no provider
  // key, which sends its owner to Settings for nothing.
  it('fails for the bot that is gone before the key that is missing, both read at once', async () => {
    let finishBot = (): void => undefined;
    const botRead = new Promise<void>((resolve) => {
      finishBot = resolve;
    });
    let credentialReads = 0;
    const credentialOf: TurnCredentialsPort['forTurn'] = async () => {
      credentialReads += 1;
      throw new AppError(BotErrors.PROVIDER_KEY_MISSING);
    };
    const { resolve } = setup(async () => [], {
      findBot: async () => {
        await botRead;
        return None;
      },
      credentialOf,
    });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    onTestFinished(() => void process.off('unhandledRejection', unhandled));
    const failed = expect(resolve()).rejects.toMatchObject({ code: 'BOTS_001' });
    await vi.waitFor(() => expect(credentialReads).toBe(1));
    // The key is refused while the bot is still being read: nobody waits on it yet.
    await new Promise((resolve) => setImmediate(resolve));
    expect(unhandled).not.toHaveBeenCalled();
    finishBot();
    await failed;

    const { resolve: keyless } = setup(async () => [], { credentialOf });
    await expect(keyless()).rejects.toMatchObject({ code: 'BOTS_013' });
  });

  // What breaks this: the two reads put back one after the other, which adds
  // the slower one to the start of every turn.
  it('reads the summary while the owner is still being read', async () => {
    let finishOwner = (): void => undefined;
    const ownerRead = new Promise<void>((resolve) => {
      finishOwner = resolve;
    });
    const { resolve, summaries } = setup(async () => [], { ownerRead });
    const resolved = resolve();
    await vi.waitFor(() => expect(summaries.findForBot).toHaveBeenCalledWith('org-1', 'bot-1'));
    finishOwner();
    expect(await resolved).not.toBeNull();
  });

  it('sends the summary first, then the messages after its cutoff, read from there', async () => {
    const summary = BotConversationSummaryEntity.first({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      content: 'The person deploys from build-01.',
      through: { id: 'm-cut', createdAt: new Date('2026-10-14T09:00:00Z') },
    });
    const findHistory = vi.fn<BotMessageRepositoryPort['findHistory']>(async () => [
      BotMessageEntity.createNew({
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        turnId: 'turn-0',
        role: 'user',
        content: 'Deploy again?',
        steps: [],
        position: 0,
      }),
    ]);
    const { resolve } = setup(async () => [], { summary, findHistory });
    const { history } = await resolve();
    expect(findHistory).toHaveBeenCalledWith(
      'org-1',
      'bot-1',
      expect.any(String),
      'm-cut',
      expect.any(Number),
      false,
    );
    expect(history).toHaveLength(2);
    expect(history[0].text).toContain('The person deploys from build-01.');
    expect(history[1]).toEqual({ role: 'user', text: 'Deploy again?' });
  });

  describe('skills', () => {
    it('lists the skills the bot may use, by name and description and never their body, when it can read one', async () => {
      const { resolve } = setup(async () => [], {
        offered: ['use_skill'],
        skills: [
          skill('triage'),
          skill('release-notes'),
          skill('deploy', { modelInvocable: false }),
        ],
      });
      const { systemPrompt } = await resolve();
      expect(systemPrompt).toContain('# Your skills\n\nA skill is a saved way of doing a task');
      expect(systemPrompt).toContain(
        '- `release-notes`: Does release-notes.\n- `triage`: Does triage.',
      );
      expect(systemPrompt).not.toContain('Steps for');
      // Only the person runs it, so the bot is not offered it.
      expect(systemPrompt).not.toContain('`deploy`');
    });

    it('lists none when the turn cannot read a skill', async () => {
      const { resolve } = setup(async () => [], { skills: [skill('triage')] });
      expect((await resolve()).systemPrompt).not.toContain('# Your skills');
    });

    it('runs the skill a person names with /<name>: its body opens the message, their words after it', async () => {
      const { resolve, markUsed } = setup(async () => [], {
        opening: '/release-notes v2.3',
        skills: [skill('release-notes', { modelInvocable: false })],
      });
      const { message, systemPrompt } = await resolve();
      // The curator reads it as used now, so it is not archived for want of use.
      expect(markUsed).toHaveBeenCalledWith('org-1', 'bot-1', 'release-notes', CALL_AT);
      expect(message).toContain(
        'The person ran your skill /release-notes. Follow it for this request. What they wrote after the command is its input.\n\n<skill name="release-notes">\nSteps for release-notes.\n</skill>\n\n/release-notes v2.3',
      );
      // The prompt stays the same bytes: the skill rides this turn's message only.
      expect(systemPrompt).not.toContain('Steps for release-notes.');
    });

    it('says a command is no skill of its, and names the ones the person can run', async () => {
      const { resolve } = setup(async () => [], {
        opening: '/relase-notes',
        skills: [skill('release-notes'), skill('triage', { userInvocable: false })],
      });
      const { message } = await resolve();
      expect(message).toContain(
        'The message starts with /relase-notes, which is not one of your skills. The skills they can run are /recap, /release-notes.',
      );
      expect(message).not.toContain('<skill');
    });

    it('does not run a skill only the bot may use, from a command', async () => {
      const { resolve } = setup(async () => [], {
        opening: '/triage',
        skills: [skill('triage', { userInvocable: false })],
      });
      const { message } = await resolve();
      expect(message).not.toContain('<skill');
      expect(message).toContain('The skills they can run are /recap.');
    });

    it('runs the built-in /recap for a bot with no skills of its own, the person’s topic as its input', async () => {
      const { resolve } = setup(async () => [], { opening: '/recap the billing work' });
      const { message } = await resolve();
      expect(message).toContain(
        'The person ran your skill /recap. Follow it for this request. What they wrote after the command is its input.\n\n<skill name="recap">',
      );
      expect(message).toContain('/recap the billing work');
      expect(message).not.toContain('not one of your skills');
    });

    it('runs a skill of the bot’s own saved as recap before the name was reserved, not the built-in', async () => {
      const saved = skill('notes', { modelInvocable: false });
      const reserved = BotSkillEntity.create({
        id: saved.id,
        createdAt: saved.createdAt,
        updatedAt: saved.updatedAt,
        props: { ...saved.getProps(), name: 'recap', body: 'Steps for recap.' },
      });
      const { resolve } = setup(async () => [], { opening: '/recap', skills: [reserved] });
      const { message } = await resolve();
      expect(message).toContain('<skill name="recap">\nSteps for recap.\n</skill>');
    });
  });
});
