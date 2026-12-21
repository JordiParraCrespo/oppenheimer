import type { CommandBus, QueryBus } from '@nestjs/cqrs';
import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { parseBotSlashCommand } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import type { Mock } from 'vitest';
import type { TurnCredentialsPort } from '../../../bots/application/turn-credentials.port';
import type { BotRepositoryPort } from '../../../bots/database/bot.repository.port';
import type { BotDocumentRepositoryPort } from '../../../bots/database/bot-document.repository.port';
import type { BotMemoryFactRepositoryPort } from '../../../bots/database/bot-memory-fact.repository.port';
import type { BotSkillRepositoryPort } from '../../../bots/database/bot-skill.repository.port';
import type { PersonMemoryRepositoryPort } from '../../../bots/database/person-memory.repository.port';
import { BotSkillEntity } from '../../../bots/domain/bot-skill.entity';
import type { FlagEvaluatorPort } from '../../../feature-flags/application/flag-evaluator.port';
import type { BotApprovalRepositoryPort } from '../../database/bot-approval.repository.port';
import type {
  BotChannelChat,
  BotConversationRepositoryPort,
} from '../../database/bot-conversation.repository.port';
import type { BotConversationSummaryRepositoryPort } from '../../database/bot-conversation-summary.repository.port';
import type { BotHostConversationRepositoryPort } from '../../database/bot-host-conversation.repository.port';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import type { BotApprovalEntity } from '../../domain/bot-approval.entity';
import { BotConversationSummaryEntity } from '../../domain/bot-conversation-summary.entity';
import { BotMessageEntity } from '../../domain/bot-message.entity';
import { telegramTurn } from '../../domain/bot-telegram-turn.policy';
import { type BotPermissions, NO_PERMISSIONS } from '../../domain/bot-tool-permission.policy';
import {
  BOT_TURN_MAX_STEPS,
  type BotTurnContext,
  BotTurnEntity,
} from '../../domain/bot-turn.entity';
import { offeredWhereTurnRuns } from '../../domain/bot-turn-runtime.policy';
import { whatsappContactTurn } from '../../domain/bot-whatsapp-turn.policy';
import type { OwnerHostsPort } from '../../infrastructure/owner-hosts.port';
import type { BotApprovalRequestFactory } from '../bot-approval-request.factory';
import { BotApprovalStartedPolicy } from '../bot-approval-started.policy';
import type { BotAutoReviewerFactory } from '../bot-auto-reviewer.factory';
import type { BotHeldReplyResolver } from '../bot-held-reply.resolver';
import { BotModelAccessResolver } from '../bot-model-access.resolver';
import type { BotOwnerPermissionsResolver } from '../bot-owner-permissions.resolver';
import type { BotOwnerScopeResolver } from '../bot-owner-scope.resolver';
import type { BotPermissionsResolver } from '../bot-permissions.resolver';
import type { BotRuleReviewerFactory } from '../bot-rule-reviewer.factory';
import type { BotSubagentRunnerFactory } from '../bot-subagent-runner.factory';
import type { BotToolboxFactory } from '../bot-toolbox.factory';
import { BotTurnChannelPolicy } from '../bot-turn-channel.policy';
import { BotTurnContextResolver } from '../bot-turn-context.resolver';
import { BotTurnHoldPolicy } from '../bot-turn-hold.policy';
import type { BotTurnOpeningResolver } from '../bot-turn-opening.resolver';
import { BotVoiceReplyResolver } from '../bot-voice-reply.resolver';

/**
 * How a turn's moment is read and where it goes: the owner's hosts in their
 * scope, the home host named among them, a refusal from the hosts module
 * read as "unknown" (the turn still runs), and any other failure failing the
 * turn rather than being hidden; all of it in the block that opens this
 * turn's message, so the system prompt is the same bytes on every turn of an
 * unchanged bot and the provider's prompt cache hits. The reads of the bot's
 * own rows are the integration spec's.
 */
const HOME = '11111111-1111-4111-8111-111111111111';

/**
 * A `BotConversationRepositoryPort` whose every method is a `vi.fn` of that
 * method's own signature. The type names every method of the port, so one
 * added there does not compile here until it is listed.
 */
type BotConversationRepositoryFake = {
  [K in keyof BotConversationRepositoryPort]: Mock<BotConversationRepositoryPort[K]>;
};

/** A fresh fake for one setup: a method it was not given throws, naming itself. */
function conversationRepositoryFake(
  answers: Partial<BotConversationRepositoryPort> = {},
): BotConversationRepositoryFake {
  return {
    deleteWithin: vi.fn(answers.deleteWithin ?? unexpected('deleteWithin')),
    conversationAt: vi.fn(answers.conversationAt ?? unexpected('conversationAt')),
    findChannelChat: vi.fn(answers.findChannelChat ?? unexpected('findChannelChat')),
  };
}

function unexpected(method: keyof BotConversationRepositoryPort) {
  return (): never => {
    throw new Error(
      `BotConversationRepositoryPort.${method} was called, and this test did not expect it`,
    );
  };
}

/** The WhatsApp chat a contact's turn answers in, on the linked number the contact turns name. */
function whatsappChat(
  chatId: string,
  whatsappAccountId = '0b3e2a1c-6666-4c5d-8e6f-70819203b4c5',
): BotChannelChat {
  return { kind: 'whatsapp', organizationId: 'org-1', botId: 'bot-1', whatsappAccountId, chatId };
}

function skill(
  name: string,
  invocable: { userInvocable?: boolean; modelInvocable?: boolean } = {},
): BotSkillEntity {
  return BotSkillEntity.createNew({
    organizationId: 'org-1',
    botId: 'bot-1',
    name,
    description: `Does ${name}.`,
    body: `Steps for ${name}.`,
    ...invocable,
    actor: { kind: 'user', userId: 'owner-1' },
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
    homeHostId?: string | null;
    /** The Claude Code conversation its chat continues on the host; none by default. */
    hostConversation?: string;
    /** Whether the bot's owner can still act; they can by default. */
    ownerLeft?: boolean;
    /** The loop `bot_engine` names for the workspace; the agent SDK by default. */
    engine?: 'sdk' | 'own';
  } = {},
) {
  const opening = conversation.opening ?? 'Hi';
  const skills = conversation.skills ?? [];
  const offered = (conversation.offered ?? []).map((name) => ({ name, description: `${name}.` }));
  const owner = emptyScope('owner-1', 'org-1');
  const bot = {
    id: 'bot-1',
    name: 'Ops',
    description: '',
    createdByUserId: 'owner-1',
    homeHostId: conversation.homeHostId === undefined ? HOME : conversation.homeHostId,
    permission: 'auto',
    runtime: conversation.runtime ?? 'oppenheimer',
  };
  const hostConversations = {
    find: vi.fn(async () => conversation.hostConversation ?? null),
    remember: vi.fn(async () => {}),
  } satisfies BotHostConversationRepositoryPort;
  const conversations = conversationRepositoryFake({
    findChannelChat: async () => conversation.channelChat ?? null,
  });
  const access = new BotModelAccessResolver(
    { findForTurn: async () => Some(bot) } as unknown as BotRepositoryPort,
    {
      forTurn: async () => ({ apiKey: 'key' }),
      has: async () => true,
    } satisfies TurnCredentialsPort,
  );
  const turns = {
    findLastContext: async () => conversation.lastContext ?? null,
    findLastOnProvider: async () => conversation.lastOnProvider ?? null,
  } satisfies Pick<
    BotTurnRepositoryPort,
    'findLastContext' | 'findLastOnProvider'
  > as unknown as BotTurnRepositoryPort;
  const resolver = new BotTurnContextResolver(
    access,
    { findAllForTurn: async () => [] } as unknown as BotDocumentRepositoryPort,
    { findAllForTurn: async () => [] } as unknown as BotMemoryFactRepositoryPort,
    {
      findAllForTurn: async () => skills,
      markUsed: async () => undefined,
    } as unknown as BotSkillRepositoryPort,
    {
      find: async (organizationId: string, userId: string) => ({
        organizationId,
        userId,
        about: userId === 'owner-1' ? (conversation.about ?? '') : 'Not the owner.',
        updatedAt: null,
      }),
    } as unknown as PersonMemoryRepositoryPort,
    {
      findHistory: conversation.findHistory ?? (async () => []),
    } as unknown as BotMessageRepositoryPort,
    {
      findForBot: async () => (conversation.summary ? Some(conversation.summary) : None),
    } as unknown as BotConversationSummaryRepositoryPort,
    {
      resolve: async () => (conversation.ownerLeft ? null : owner),
    } as unknown as BotOwnerScopeResolver,
    { hostsOf: vi.fn(hostsOf) },
    turns,
    new BotTurnChannelPolicy(conversations),
    {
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
    } as unknown as BotToolboxFactory,
    {} as BotApprovalRequestFactory,
    { heldScopes: async () => new Set() } as unknown as BotOwnerPermissionsResolver,
    {
      resolve: async () => ({
        prompt: opening,
        images: [],
        command: parseBotSlashCommand(opening),
        message: conversation.message ?? null,
      }),
    } as unknown as BotTurnOpeningResolver,
    { create: () => ({ run: async () => [] }) } as unknown as BotSubagentRunnerFactory,
    {
      forBot: async () => conversation.permissions ?? NO_PERMISSIONS,
    } as unknown as BotPermissionsResolver,
    {
      create: () => ({ review: async () => ({ effect: 'none' }) }),
    } as unknown as BotRuleReviewerFactory,
    {
      create: () => ({ review: async () => ({ outcome: 'ask', reason: 'unused' }) }),
    } as unknown as BotAutoReviewerFactory,
    new BotApprovalStartedPolicy({
      findForRun: async () =>
        Some({ running: conversation.approval !== 'ran' } as BotApprovalEntity),
    } as unknown as BotApprovalRepositoryPort),
    new BotTurnHoldPolicy(turns, {
      keyLeftAfter: async () => false,
    } as unknown as TurnCredentialsPort),
    new BotVoiceReplyResolver(
      conversations,
      {} as BotPermissionsResolver,
      access,
      { execute: async () => true } as unknown as QueryBus,
      {} as CommandBus,
    ),
    // No answer is held back here (`deliver-channel-reply.command-handler.spec.ts`).
    { before: async () => null } as unknown as BotHeldReplyResolver,
    hostConversations,
    { valueOf: () => conversation.engine ?? 'sdk' } as unknown as FlagEvaluatorPort,
  );
  const turnFrom = (timeZone: string | null) =>
    BotTurnEntity.queue({
      organizationId: 'org-1',
      botId: 'bot-1',
      requestedByUserId: 'owner-1',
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
  // What breaks this: the turn a yes opens read like any other, so it acts
  // before the call it approved reports, or says "on it" after the report.
  it('hands every turn to the approval-started policy: a message of yours runs as read', async () => {
    const usual = await setup(async () => []).shape();
    expect(usual?.takesSteers).toBe(true);
    expect(usual?.request.maxSteps).toBe(BOT_TURN_MAX_STEPS);

    const started = BotMessageEntity.createNew({
      organizationId: 'org-1',
      botId: 'bot-1',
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
        organizationId: 'org-1',
        botId: 'bot-1',
        requestedByUserId: 'owner-1',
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
        organizationId: 'org-1',
        botId: 'bot-1',
        requestedByUserId: 'owner-1',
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
          organizationId: 'org-1',
          botId: 'bot-1',
          requestedByUserId: 'owner-1',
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
        organizationId: 'org-1',
        botId: 'bot-1',
        requestedByUserId: 'owner-1',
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
      organizationId: 'org-1',
      botId: 'bot-1',
      requestedByUserId: 'owner-1',
      provider: 'glm',
      model: 'model-1',
      effort: null,
    });
    refused.start(new Date(at.getTime() - 60_000));
    refused.end('failed', new Date(at.getTime() - 60_000), {
      error: 'Credit balance is too low',
      failure: 'usage_limit',
    });
    const { resolver, shape } = setup(async () => [], { lastOnProvider: refused });
    const routine = BotTurnEntity.queue({
      organizationId: 'org-1',
      botId: 'bot-1',
      requestedByUserId: 'owner-1',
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
  it('sends the summary first, then the messages after its cutoff, read from there', async () => {
    const summary = BotConversationSummaryEntity.first({
      organizationId: 'org-1',
      botId: 'bot-1',
      content: 'The person deploys from build-01.',
      through: { id: 'm-cut', createdAt: new Date('2026-10-14T09:00:00Z') },
    });
    const findHistory = vi.fn<BotMessageRepositoryPort['findHistory']>(async () => [
      BotMessageEntity.createNew({
        organizationId: 'org-1',
        botId: 'bot-1',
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
      const { resolve } = setup(async () => [], {
        opening: '/release-notes v2.3',
        skills: [skill('release-notes', { modelInvocable: false })],
      });
      const { message, systemPrompt } = await resolve();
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
