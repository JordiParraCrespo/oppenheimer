import { emptyScope } from '@oppenheimer/backend-authz';
import type { Scope, SessionId, UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { z } from 'zod';
import { testId } from '../../../../__tests__/ids.spec-support';
import { watchUnexpectedCalls } from '../../../../__tests__/port-fake.spec-support';
import { botRepositoryFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import type { BotRepositoryPort } from '../../../../bots/database/bot.repository.port';
import { BotEntity } from '../../../../bots/domain/bot.entity';
import {
  botApprovalRepositoryFake,
  botStreamFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { botToolboxOver } from '../../../__tests__/bot-toolbox.spec-support';
import {
  botApprovalRequestFactoryFake,
  botOwnerPermissionsResolverFake,
  botOwnerScopeResolverFake,
  botPermissionsResolverFake,
} from '../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_CLOCK } from '../../../__tests__/call-clock.spec-support';
import { BotApprovedCallResolver } from '../../../application/approvals/bot-approved-call.resolver';
import {
  type BotToolArea,
  type BotToolCallContext,
  defineBotTool,
  notDone,
} from '../../../application/tools/bot-tool.factory';
import type { BotApprovalEffects } from '../../../database/bot-approval.repository.port';
import { BotApprovalEntity } from '../../../domain/approvals/bot-approval.entity';
import { NO_PERMISSIONS } from '../../../domain/approvals/bot-tool-permission.policy';
import { causeOf } from '../../../domain/messages/bot-step-cause.policy';
import { BotTurnEntity } from '../../../domain/turns/bot-turn.entity';
import { RunApprovedCallCommand } from '../run-approved-call.command';
import { RunApprovedCallCommandHandler } from '../run-approved-call.command-handler';

/**
 * Carrying out an approved call, through the real resolver and toolbox over a
 * stand-in `sessions_start`. It runs exactly the stored input, as the owner,
 * keyed by the approval, only when both the asking turn's and the deciding
 * credential's scopes cover the tool; the answer and the turn that reports it
 * are one write, and that turn gets the same intersection. A token limited to
 * `bots:write` approving a card raised in the browser runs nothing. A job
 * retried after the result landed does nothing. The session the call says
 * it started is kept as data, beside words that never name it.
 */
const OWNER = testId<UserId>('owner-1');
const SCREEN_OFF = causeOf('hostRefused', { host: 'build-02', because: causeOf('COMPUTER_001') });
const TOKEN: readonly Scope[] = ['sessions:write', 'bots:write'];
const SESSION = testId<SessionId>('0b6c3f0e-5a7d-4c1e-9f2a-1d2e3f4a5b6c');

const watched = watchUnexpectedCalls();

function setup(
  options: {
    askedWith?: readonly Scope[] | null;
    decidedWith?: readonly Scope[] | null;
    alreadyRan?: boolean;
    fails?: boolean;
    /** The host refuses the call over a switch another tool turns on. */
    blocked?: boolean;
    /** The call answers, and says it did not do its work. */
    notDone?: boolean;
    /** A system's limit stops the call after part of it. */
    limited?: boolean;
    /** The bot's owner left the workspace. */
    ownerGone?: boolean;
    /** The stored call says no place to run in. */
    noPlace?: boolean;
    tool?: string;
  } = {},
) {
  const bot = BotEntity.createNew({
    organizationId: testId('org-1'),
    createdByUserId: OWNER,
    name: 'Glm Bot',
    description: '',
    avatarColor: 'mint',
    groupId: null,
    homeHostId: null,
    provider: 'glm',
  });
  const asked = BotTurnEntity.queue({
    organizationId: bot.organizationId,
    botId: bot.id,
    requestedByUserId: OWNER,
    provider: 'glm',
    model: 'glm-5.3',
    effort: null,
    timeZone: 'Europe/Madrid',
    credentialScopes: options.askedWith ?? null,
  });
  const approval = BotApprovalEntity.request({
    organizationId: bot.organizationId,
    botId: bot.id,
    turnId: asked.id,
    tool: options.tool ?? 'sessions_start',
    input: options.tool
      ? { computer: 'on' }
      : { task: 'Fix the test', ...(!options.noPlace && { where: 'host' }) },
    summary: 'Start Claude Code on build-02: Fix the test',
  });
  approval.approve(OWNER, new Date(), options.decidedWith ?? null);
  approval.markPersisted();
  if (options.alreadyRan) approval.recordResult('Started session s-0.', false);

  const run = vi.fn(async (input: { task: string }, _context: BotToolCallContext) => {
    if (options.fails) throw new Error('boom');
    if (options.blocked) {
      return {
        content: 'build-02 refused.',
        fix: { tool: 'set_host_settings', input: { computer: 'on' }, why: SCREEN_OFF },
      };
    }
    if (options.limited) {
      return {
        content: 'Archived 3 of 10.',
        rateLimit: { system: 'Gmail', resetAt: new Date() },
      };
    }
    if (options.notDone) return notDone('It ran.\nExit code 1', causeOf('exitCode', { exit: '1' }));
    return { content: `Started session for ${input.task}.`, sessionId: SESSION };
  });
  const changeHost = vi.fn(async () => 'on');
  const area: BotToolArea = {
    group: 'sessions',
    definitions: () => [
      defineBotTool({
        name: 'sessions_start',
        scope: 'sessions:write',
        asks: true,
        description: 'Starts a session.',
        input: z.object({ task: z.string() }),
        run,
      }),
      defineBotTool({
        name: 'set_host_settings',
        scope: 'sessions:write',
        asks: true,
        perCallOnly: true,
        ownerOnlyOn: ['message'],
        description: 'Changes a host.',
        input: z.object({ computer: z.enum(['on', 'off']) }),
        summarize: () => 'Turn the screen on',
        run: changeHost,
      }),
    ],
  };
  const toolbox = botToolboxOver(area);
  const cards = botApprovalRequestFactoryFake({
    request: vi.fn(async () => ({ status: 'requested' as const, approvalId: 'a-2' })),
  });
  const owners = botOwnerScopeResolverFake({
    resolve: vi.fn(async () => (options.ownerGone ? null : emptyScope(OWNER, testId('org-1')))),
  });

  const approvals = watched(
    botApprovalRepositoryFake({
      findForRun: async () => Some(approval),
      saveTransition: async () => true,
    }),
  );
  const bots = { findForTurn: vi.fn(async () => Some(bot)) } satisfies Partial<BotRepositoryPort>;
  const turns = watched(botTurnRepositoryFake({ findForRun: async () => Some(asked) }));
  const stream = watched(botStreamFake({ publish: async () => undefined }));
  const handler = new RunApprovedCallCommandHandler(
    approvals,
    botRepositoryFake(bots),
    turns,
    stream,
    new BotApprovedCallResolver(
      owners,
      toolbox,
      botOwnerPermissionsResolverFake({
        // The owner's roles cover the tool: what runs is the scopes' call.
        heldScopes: async () => new Set<Scope>(['sessions:read', 'sessions:write']),
      }),
      botPermissionsResolverFake({
        forBot: async () => NO_PERMISSIONS,
      }),
      approvals,
      cards,
      CALL_CLOCK,
    ),
  );
  const execute = () =>
    handler.execute(new RunApprovedCallCommand({ approvalId: approval.id, by: 'Ana' }));
  const effects = () => approvals.saveTransition.mock.calls[0]?.[1] as BotApprovalEffects;
  return { approval, approvals, turns, run, changeHost, stream, cards, execute, effects };
}

describe('RunApprovedCallCommandHandler', () => {
  it('runs exactly the stored call, keyed by the approval, and reports it and its session in the same write', async () => {
    const { approval, run, execute, effects } = setup();
    await execute();
    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.calls[0][0]).toEqual({ task: 'Fix the test', where: 'host' });
    expect(run.mock.calls[0][1]).toMatchObject({
      approvalId: approval.id,
      owner: { userId: OWNER },
    });
    expect(approval).toMatchObject({
      status: 'approved',
      result: 'Started session for Fix the test.',
      sessionId: SESSION,
    });
    const { continuation } = effects();
    expect(continuation?.turn).toMatchObject({
      requestedByUserId: OWNER,
      timeZone: 'Europe/Madrid',
      credentialScopes: null,
    });
    expect(continuation?.opening).toMatchObject({
      role: 'event',
      event: { outcome: 'approved', tool: 'sessions_start', sessionId: SESSION, stage: 'finished' },
      content:
        'Ana approved a call, and it finished: Start Claude Code on build-02: Fix the test\nIt ran: Started session for Fix the test.',
    });
  });

  it('runs nothing when a bots:write token approves a card raised in the browser, and the report gets bots:write only', async () => {
    const { approval, run, execute, effects } = setup({ decidedWith: ['bots:write'] });
    await execute();
    expect(run).not.toHaveBeenCalled();
    expect(approval).toMatchObject({
      status: 'failed',
      result: 'Not run: your credential does not cover sessions:write.',
      sessionId: null,
    });
    expect(effects().continuation?.turn.credentialScopes).toEqual(['bots:write']);
    expect(effects().continuation?.opening.event).toMatchObject({ outcome: 'failed' });
  });

  it('runs nothing when the asking turn’s token did not cover the tool', async () => {
    const { run, approval, execute, effects } = setup({ askedWith: ['bots:write'] });
    await execute();
    expect(run).not.toHaveBeenCalled();
    expect(approval.status).toBe('failed');
    // Our own refusal, said as a code: a Spanish chat had it in English.
    expect(effects().continuation?.opening.event).toMatchObject({
      cause: { code: 'credentialLacksScope' },
    });
  });

  it('runs under a token that covers the tool on both sides', async () => {
    const { run, execute, effects } = setup({
      askedWith: ['sessions:write', 'bots:write'],
      decidedWith: ['sessions:write'],
    });
    await execute();
    expect(run).toHaveBeenCalledOnce();
    expect(effects().continuation?.turn.credentialScopes).toEqual([
      'sessions:read',
      'sessions:write',
    ]);
  });

  // What breaks this: a yes to "look at the screen" that ends on a host whose
  // screen is off, with nothing for the person to press (the report's turn is
  // not offered `set_host_settings`).
  it('asks for the switch an approved call was refused over, and says so in the report', async () => {
    const { approval, cards, execute, effects } = setup({ blocked: true });
    await execute();
    expect(cards.request).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        turnId: approval.turnId,
        tool: 'set_host_settings',
        input: { computer: 'on' },
        summary: 'Turn the screen on',
        because: SCREEN_OFF,
        perCallOnly: true,
      }),
    );
    expect(effects().continuation?.opening.content).toContain('("Turn the screen on")');
  });

  // A token could approve the card itself, reaching a change kept to the owner's own turns.
  it('asks for no switch when a token sent or approved the call', async () => {
    for (const scopes of [{ askedWith: TOKEN }, { decidedWith: TOKEN }]) {
      const { approval, cards, execute } = setup({ blocked: true, ...scopes });
      await execute();
      expect(cards.request).not.toHaveBeenCalled();
      expect(approval.result).toBe('build-02 refused.');
    }
  });

  // What breaks this: a token firing a routine, then approving the card its
  // refusal raised, which switches a host's screen on.
  it('runs no tool kept to the owner’s own turns on a token’s yes', async () => {
    const byToken = setup({ tool: 'set_host_settings', decidedWith: TOKEN });
    await byToken.execute();
    expect(byToken.changeHost).not.toHaveBeenCalled();
    expect(byToken.approval.status).toBe('failed');
    expect(byToken.effects().continuation?.opening.event).toMatchObject({
      cause: { code: 'needsOwner' },
    });
    const byOwner = setup({ tool: 'set_host_settings' });
    await byOwner.execute();
    expect(byOwner.changeHost).toHaveBeenCalledOnce();
  });

  it('ends failed, and says so, when the call throws', async () => {
    const { approval, execute, effects } = setup({ fails: true });
    await execute();
    expect(approval.status).toBe('failed');
    const opening = effects().continuation?.opening;
    expect(opening?.event).toMatchObject({
      outcome: 'failed',
      reason: expect.any(String),
      cause: { code: 'unexpected' },
    });
    expect(opening?.content).toContain('It ran and failed');
  });

  // What breaks this: a mailbox half archived, told as done.
  it('ends failed, naming the system, when a limit stopped the call partway', async () => {
    const { approval, execute, effects } = setup({ limited: true });
    await execute();
    expect(approval.status).toBe('failed');
    expect(effects().continuation?.opening.event).toMatchObject({
      outcome: 'failed',
      reason: expect.stringContaining('Gmail'),
      cause: {
        code: 'rateLimited',
        values: { system: 'Gmail', until: expect.stringMatching(/T.*Z$/) },
      },
    });
  });

  // What breaks this: the chat says "Done: Run pnpm test" over tests that failed.
  it('ends failed, and tells the chat why, when the call answered that it did not do its work', async () => {
    const { approval, execute, effects } = setup({ notDone: true });
    await execute();
    expect(approval.status).toBe('failed');
    expect(effects().continuation?.opening).toMatchObject({
      event: {
        outcome: 'failed',
        stage: 'finished',
        reason: 'Exit code 1',
        cause: { code: 'exitCode', values: { exit: '1' } },
      },
      content: expect.stringContaining('It ran: It ran.\nExit code 1'),
    });
  });

  it.each([
    [{ ownerGone: true }, 'ownerGone'],
    [{ noPlace: true }, 'toolNoPlace'],
  ])('runs nothing for %j, and says why as a code', async (options, code) => {
    const { run, execute, effects } = setup(options);
    await execute();
    expect(run).not.toHaveBeenCalled();
    expect(effects().continuation?.opening.event).toMatchObject({
      outcome: 'failed',
      cause: { code },
    });
  });

  it('gives a call that did its work no reason', async () => {
    const { execute, effects } = setup();
    await execute();
    expect(effects().continuation?.opening.event).not.toHaveProperty('reason');
  });

  it('does nothing when the job is retried after the result landed', async () => {
    const { run, approvals, stream, execute } = setup({ alreadyRan: true });
    await execute();
    expect(run).not.toHaveBeenCalled();
    expect(approvals.saveTransition).not.toHaveBeenCalled();
    expect(stream.publish).not.toHaveBeenCalled();
  });

  it('does nothing for an approval that is gone', async () => {
    const { approvals, run, execute } = setup();
    approvals.findForRun.mockResolvedValueOnce(None);
    await execute();
    expect(run).not.toHaveBeenCalled();
  });
});
