import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError, type AppErrorOptions, Duration, systemClock } from '@oppenheimer/backend-core';
import {
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  ArgumentOutOfRangeException,
  NotFoundException,
  VersionConflictException,
} from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import { z } from 'zod';
import { testId } from '../../../__tests__/ids.spec-support';
import { watchUnexpectedCalls } from '../../../__tests__/port-fake.spec-support';
import { AutomationErrors } from '../../../automations/domain/automations.errors';
import { BotErrors } from '../../../bots/domain/bots.errors';
import { GithubErrors } from '../../../github/domain/github.errors';
import { MailErrors } from '../../../mail/domain/mail.errors';
import { SessionErrors } from '../../../sessions/domain/sessions.errors';
import { TaskErrors } from '../../../tasks/domain/tasks.errors';
import { TelegramErrors } from '../../../telegram/domain/telegram.errors';
import { WhatsappErrors } from '../../../whatsapp/domain/whatsapp.errors';
import { approvedWriteFake } from '../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { codedCause } from '../../__tests__/coded-reason.spec-support';
import type { BotAutoVerdict } from '../../domain/approvals/bot-auto-review.policy';
import { AutoReviewIncompleteError } from '../../domain/approvals/bot-auto-review.policy';
import { BotPermissionRuleEntity } from '../../domain/approvals/bot-permission-rule.entity';
import type { BotRuleVerdict } from '../../domain/approvals/bot-rule-review.policy';
import { BotToolPermissionEntity } from '../../domain/approvals/bot-tool-permission.entity';
import { NO_PERMISSIONS, permissionsOf } from '../../domain/approvals/bot-tool-permission.policy';
import { causeOf } from '../../domain/messages/bot-step-cause.policy';
import {
  ASKED,
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../../domain/messages/bot-step-outcome.policy';
import { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import type { BotApprovalRequesterPort } from '../approvals/bot-approval-requester.port';
import type { BotAutoReviewer } from '../approvals/bot-auto-reviewer.factory';
import {
  type BotToolCallContext,
  type BotToolContext,
  BotToolRefusal,
  BotToolUnconfirmed,
  defineBotTool,
  describeToolFailure,
} from '../tools/bot-tool.factory';

const watch = watchUnexpectedCalls();

/**
 * How an asking tool asks: under Ask for approval its call is
 * checked, then becomes a Needs input card and never runs; the model is told
 * to end its turn, or to wait when a card is already up. Under Approve for
 * me a reviewer reads the call first and lets it run or raises that card.
 * Full access runs it, cards a tool would escalate to included; an approved
 * call is carried out through `runApproved`, which never asks.
 */
function setup(
  options: {
    waiting?: boolean;
    summarize?: () => string;
    asks?: true | 'always' | 'pinned';
    escalates?: boolean;
    /** Pins the call's host, as a merge pins the head it was read at. */
    pins?: string;
  } = {},
) {
  const run = vi.fn(
    async (input: { task: string; host?: string }, _context: BotToolCallContext) =>
      `Started ${input.task}`,
  );
  const tool = defineBotTool({
    name: 'start_thing',
    asks: options.asks ?? true,
    ...(options.escalates && { escalates: () => true }),
    ...(options.pins && {
      normalize: (input: { task: string; host?: string }) => ({ ...input, host: options.pins }),
    }),
    scope: 'sessions:write',
    description: 'Starts a thing.',
    input: z.object({ task: z.string().min(1), host: z.string().optional() }),
    summarize: options.summarize ?? ((input) => `Start ${input.task}`),
    subject: (input) =>
      input.host ? { kind: 'host', key: input.host, label: `host ${input.host}` } : null,
    run,
  });
  const approvals = {
    request: vi.fn<BotApprovalRequesterPort['request']>(async () =>
      options.waiting
        ? { status: 'waiting', summary: 'Stop the old thing' }
        : { status: 'requested', approvalId: 'approval-1' },
    ),
  };
  const context = (extra: Partial<BotToolContext> = {}): BotToolContext => ({
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'UTC',
    permission: 'ask',
    permissions: NO_PERMISSIONS,
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: null,
    approvals,
    ...extra,
  });
  const call = (
    input: unknown,
    extra?: Partial<BotToolContext>,
    signal: AbortSignal = new AbortController().signal,
  ) => tool.bind(context(extra)).run(input, { signal });
  return { run, approvals, call };
}

describe('defineBotTool, a read-only tool', () => {
  it('cannot also ask first: a child offered it would raise a card no one asked for', () => {
    expect(() =>
      defineBotTool({
        name: 'peek',
        scope: 'sessions:read',
        description: 'Peeks.',
        input: z.object({}),
        readOnly: true,
        asks: true,
        summarize: () => 'peek',
        run: async () => 'ok',
      }),
    ).toThrow('cannot both ask first and be read-only');
  });
});

/**
 * An error under a step. What breaks this: a send its host never answered,
 * which may have gone, told in the words of its code alone ("try again").
 */
describe('defineBotTool, a call that throws', () => {
  const unsent = (options: AppErrorOptions) => new AppError(TelegramErrors.SEND_FAILED, options);
  it.each<[string, Error, string | null]>([
    [
      'of our catalog, whatever it adds',
      new AppError(TaskErrors.NOT_FOUND, { detail: 'No task 7' }),
      'catalogError',
    ],
    [
      'that says the message may still have gone',
      unsent({ detail: 'The message may still have gone.' }),
      'sendUnconfirmed',
    ],
    [
      'with a host’s own words',
      unsent({ detail: 'chat not found', extensions: { upstreamCode: 'TG_009' } }),
      null,
    ],
    ['with a system’s own words', unsent({ upstreamMessage: 'chat not found' }), null],
    [
      'of a WhatsApp send that may have gone',
      new AppError(WhatsappErrors.SEND_FAILED, { detail: 'It may still have gone.' }),
      'sendUnconfirmed',
    ],
    ...[
      TaskErrors.VERSION_CONFLICT,
      TaskErrors.STALE_POSITION,
      BotErrors.DOCUMENT_CONFLICT,
      BotErrors.MEMORY_CONFLICT,
      AutomationErrors.VERSION_CONFLICT,
    ].map((definition): [string, Error, string] => [
      `of something that changed since (${definition.code})`,
      new AppError(definition),
      'changedMeanwhile',
    ]),
    ['of a stale write', new VersionConflictException('stale'), 'changedMeanwhile'],
    ['of nothing found', new NotFoundException('none'), 'notFound'],
    ['of a wrong argument', new ArgumentInvalidException('no'), 'inputInvalid'],
    ['of a missing argument', new ArgumentNotProvidedException('no'), 'inputInvalid'],
    ['of an argument out of range', new ArgumentOutOfRangeException('no'), 'inputInvalid'],
    [
      'of a session whose host is offline, never as a file not sent',
      new AppError(SessionErrors.HOST_OFFLINE, { detail: 'The prompt was not sent.' }),
      'sessionHostOffline',
    ],
    [
      'of a session that is stopped, never as a file it cannot take',
      new AppError(SessionErrors.NOT_RUNNING),
      'sessionStopped',
    ],
    ['that nobody foresaw', new Error('boom'), 'unexpected'],
    ['a tool refused with', new BotToolRefusal('Say where.'), null],
    [
      'of a write nothing confirmed',
      new BotToolUnconfirmed('Not confirmed.'),
      'commentUnconfirmed',
    ],
  ])('gives a code to an error %s, or leaves its words: %#', async (_, error, code) => {
    const { run, call } = setup();
    run.mockRejectedValueOnce(error);
    const result = await call({ task: 'deploy' }, { permission: 'full' });
    expect(result.isError).toBe(true);
    expect(codedCause(result.data)?.code ?? null).toBe(code);
  });
});

describe('defineBotTool, an asking tool', () => {
  it('raises a card for a valid call under Ask for approval, runs nothing, and tells the model to end its turn', async () => {
    const { run, approvals, call } = setup();
    const result = await call({ task: 'deploy', host: 'b2' });
    expect(approvals.request).toHaveBeenCalledWith({
      organizationId: 'org-1',
      botId: 'bot-1',
      turnId: 'turn-1',
      tool: 'start_thing',
      input: { task: 'deploy', host: 'b2' },
      summary: 'Start deploy',
      subject: { kind: 'host', key: 'b2', label: 'host b2' },
      sharesOutside: false,
      perCallOnly: false,
      because: null,
    });
    expect(result.isError).toBeUndefined();
    expect(result.content).toContain('"Start deploy"');
    expect(result.content).toContain('End your turn now');
    expect(stepOutcomeOfData(result.data?.[STEP_OUTCOME_DATA_KEY])).toEqual(ASKED);
    expect(run).not.toHaveBeenCalled();
  });

  it('checks the input before asking: a bad call is an error and raises no card', async () => {
    const { approvals, call } = setup();
    const result = await call({ task: '' });
    expect(result).toMatchObject({ isError: true });
    expect(result.content).toContain('Invalid input');
    expect(stepOutcomeOfData(result.data?.[STEP_OUTCOME_DATA_KEY])?.cause?.code).toBe(
      'inputInvalid',
    );
    expect(approvals.request).not.toHaveBeenCalled();
  });

  it('tells the model to wait when a card is already up, naming it, and runs nothing', async () => {
    const { run, call } = setup({ waiting: true });
    const result = await call({ task: 'deploy' });
    expect(result.content).toContain('"Stop the old thing"');
    expect(result.content).toContain('only one can wait at a time');
    // Drawn as asked, the person would look for a card that is not there.
    expect(stepOutcomeOfData(result.data?.[STEP_OUTCOME_DATA_KEY])).toMatchObject({
      kind: 'failed',
      reason: 'Another card is still waiting for an answer',
      cause: { code: 'cardWaiting', values: {} },
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('still raises the card when the summary cannot be built, saying what would run', async () => {
    const { approvals, call } = setup({
      summarize: () => {
        throw new Error('host lookup failed');
      },
    });
    await call({ task: 'deploy' });
    expect(approvals.request.mock.calls[0][0].summary).toBe('start_thing {"task":"deploy"}');
  });

  it('runs under Full access without asking', async () => {
    const { run, approvals, call } = setup();
    const result = await call({ task: 'deploy' }, { permission: 'full' });
    expect(result.content).toBe('Started deploy');
    expect(run).toHaveBeenCalledOnce();
    expect(approvals.request).not.toHaveBeenCalled();
  });

  it('carries out an approved call straight to its run: no asking, its approval id passed on', async () => {
    const { run, approvals } = setup();
    const tool = defineBotTool({
      name: 'start_thing',
      asks: true,
      scope: 'sessions:write',
      description: 'Starts a thing.',
      input: z.object({ task: z.string().min(1) }),
      run,
    });
    const answer = await tool.runApproved(
      { task: 'deploy' },
      {
        owner: emptyScope(testId('owner-1'), testId('org-1')),
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        conversationId: 'bot-1',
        turnId: 'turn-1',
        homeHostId: null,
        timeZone: 'UTC',
        permission: 'auto',
        budget: new BotTurnBudget(),
        clock: CALL_CLOCK,
        credentialScopes: null,
        approvalId: 'approval-1',
        ...watch(approvedWriteFake()),
      },
      new AbortController().signal,
    );
    expect(answer).toEqual({ content: 'Started deploy', isError: false });
    expect(run.mock.calls[0][1]).toMatchObject({ approvalId: 'approval-1' });
    expect(approvals.request).not.toHaveBeenCalled();
  });
});

describe('defineBotTool, a call that starts a session', () => {
  const tool = defineBotTool({
    name: 'start_thing',
    scope: 'sessions:write',
    description: 'Starts a thing.',
    input: z.object({}),
    run: async () => ({ content: 'The agent is on it.', sessionId: testId('s-1') }),
  });
  const context = {
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId<OrganizationId>('org-1'),
    botId: testId<BotId>('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'UTC',
    permission: 'full' as const,
    permissions: NO_PERMISSIONS,
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: null,
  };

  it('hands the engine the session as data, apart from the words the model reads', async () => {
    const approvals = { request: vi.fn<BotApprovalRequesterPort['request']>() };
    const result = await tool
      .bind({ ...context, approvals })
      .run({}, { signal: new AbortController().signal });
    expect(result).toEqual({
      content: 'The agent is on it.',
      isError: false,
      data: { sessionId: 's-1' },
    });
  });

  it('answers an approved call with the session it started', async () => {
    const answer = await tool.runApproved(
      {},
      { ...context, approvalId: 'approval-1', ...watch(approvedWriteFake()) },
      new AbortController().signal,
    );
    expect(answer).toEqual({ content: 'The agent is on it.', isError: false, sessionId: 's-1' });
  });
});

describe('defineBotTool, what the owner set for an asking tool', () => {
  const owner = {
    organizationId: testId<OrganizationId>('org-1'),
    botId: testId<BotId>('bot-1'),
    userId: testId<UserId>('owner-1'),
    tool: 'start_thing',
  };
  const granted = permissionsOf(
    [
      BotToolPermissionEntity.grant({
        ...owner,
        subject: { kind: 'host', key: 'b2', label: 'host b2' },
      }),
    ],
    [],
  );

  it('runs a call on a granted subject without a card, and says why on its step', async () => {
    const { run, approvals, call } = setup();
    const result = await call({ task: 'deploy', host: 'b2' }, { permissions: granted });
    expect(run).toHaveBeenCalledTimes(1);
    expect(approvals.request).not.toHaveBeenCalled();
    expect(result.data).toMatchObject({ allowedBy: 'Always allowed for host b2' });
  });

  it('still asks for the same tool on another subject, or on none, offering the subject', async () => {
    const { run, approvals, call } = setup();
    await call({ task: 'deploy', host: 'b3' }, { permissions: granted });
    await call({ task: 'deploy' }, { permissions: granted });
    expect(run).not.toHaveBeenCalled();
    expect(approvals.request.mock.calls.map(([request]) => request.subject)).toEqual([
      { kind: 'host', key: 'b3', label: 'host b3' },
      null,
    ]);
  });

  it('runs every call without a card once the owner set the tool to Allow, and asks again on Ask', async () => {
    const allow = permissionsOf(
      [BotToolPermissionEntity.decide({ ...owner, decision: 'allow' })],
      [],
    );
    const ask = permissionsOf([BotToolPermissionEntity.decide({ ...owner, decision: 'ask' })], []);
    const { run, approvals, call } = setup();
    await call({ task: 'deploy' }, { permissions: allow });
    expect(run).toHaveBeenCalledTimes(1);
    await call({ task: 'deploy' }, { permission: 'full', permissions: ask });
    expect(run).toHaveBeenCalledTimes(1);
    expect(approvals.request).toHaveBeenCalledTimes(1);
  });
});

describe('defineBotTool, the owner’s rules', () => {
  const rule = (effect: 'allow' | 'ask', text: string) =>
    BotPermissionRuleEntity.write({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      userId: testId('owner-1'),
      effect,
      text,
    });
  const allowDocs = rule('allow', 'Deploys are fine');
  const askProd = rule('ask', 'Ask before prod');
  const reviewer = (verdict: () => Promise<BotRuleVerdict>) => ({ review: vi.fn(verdict) });

  it('lets a call that would ask run when an allow rule matches, saying which rule', async () => {
    const { run, approvals, call } = setup();
    const review = reviewer(async () => ({
      effect: 'allow',
      rule: { id: allowDocs.id, text: allowDocs.text },
    }));
    const result = await call(
      { task: 'deploy' },
      { permissions: permissionsOf([], [allowDocs]), reviewer: review },
    );
    expect(review.review).toHaveBeenCalledWith(
      { tool: 'start_thing', summary: 'Start deploy', input: { task: 'deploy' } },
      [expect.objectContaining({ effect: 'allow', text: 'Deploys are fine' })],
    );
    expect(run).toHaveBeenCalledTimes(1);
    expect(approvals.request).not.toHaveBeenCalled();
    expect(result.data).toMatchObject({
      allowedBy: 'Auto-approved by your rule “Deploys are fine”',
    });
  });

  it('pauses a call that would run under Full access when an ask rule matches, saying why on the card', async () => {
    const { run, approvals, call } = setup();
    const review = reviewer(async () => ({
      effect: 'ask',
      rule: { id: askProd.id, text: askProd.text },
    }));
    await call(
      { task: 'deploy' },
      { permission: 'full', permissions: permissionsOf([], [askProd]), reviewer: review },
    );
    expect(run).not.toHaveBeenCalled();
    expect(approvals.request).toHaveBeenCalledWith(
      expect.objectContaining({ because: causeOf('rulePaused', { rule: 'Ask before prod' }) }),
    );
  });

  it('asks when the review fails, whichever way the call stood', async () => {
    const { run, approvals, call } = setup();
    const broken = reviewer(async () => {
      throw new Error('provider down');
    });
    await call({ task: 'a' }, { permissions: permissionsOf([], [allowDocs]), reviewer: broken });
    await call(
      { task: 'b' },
      { permission: 'full', permissions: permissionsOf([], [askProd]), reviewer: broken },
    );
    expect(run).not.toHaveBeenCalled();
    expect(approvals.request.mock.calls.map(([request]) => request.because)).toEqual([
      causeOf('rulesUnchecked'),
      causeOf('rulesUnchecked'),
    ]);
  });

  it('spends no review where no rule could change the outcome', async () => {
    const { run, approvals, call } = setup();
    const review = reviewer(async () => ({ effect: 'none' }));
    // Only ask rules, on a call that asks anyway; only allow rules, on one that runs.
    await call({ task: 'a' }, { permissions: permissionsOf([], [askProd]), reviewer: review });
    await call(
      { task: 'b' },
      { permission: 'full', permissions: permissionsOf([], [allowDocs]), reviewer: review },
    );
    expect(review.review).not.toHaveBeenCalled();
    expect(approvals.request).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('defineBotTool, Auto’s reviewer', () => {
  const allow: BotAutoVerdict = {
    outcome: 'allow',
    risk: 'medium',
    authorization: 'high',
    reason: 'You asked to deploy.',
  };
  const ask: BotAutoVerdict = {
    outcome: 'ask',
    risk: 'high',
    authorization: 'none',
    reason: 'Nothing you said asks for this.',
  };
  const reviewer = (verdict: () => Promise<BotAutoVerdict>) => ({
    review: vi.fn<BotAutoReviewer['review']>(verdict),
  });

  it('runs a call the reviewer clears, without a card, saying why on its line', async () => {
    const { run, approvals, call } = setup();
    const auto = reviewer(async () => allow);
    const result = await call({ task: 'deploy' }, { permission: 'auto', autoReviewer: auto });
    expect(auto.review).toHaveBeenCalledWith(
      { tool: 'start_thing', summary: 'Start deploy', input: { task: 'deploy' } },
      expect.any(AbortSignal),
    );
    expect(run).toHaveBeenCalledTimes(1);
    expect(approvals.request).not.toHaveBeenCalled();
    expect(result.data).toMatchObject({ allowedBy: 'Auto-approved: You asked to deploy.' });
  });

  it('runs the call as the reviewer read it, normalized, never the model’s input again', async () => {
    // A merge is normalized to the head it was read at; running the raw input
    // instead would merge whatever was pushed while the review ran.
    const { run, call } = setup({ pins: 'head-at-review' });
    const auto = reviewer(async () => allow);
    await call({ task: 'deploy' }, { permission: 'auto', autoReviewer: auto });
    expect(auto.review.mock.calls[0][0]).toMatchObject({ input: { host: 'head-at-review' } });
    expect(run.mock.calls[0][0]).toEqual({ task: 'deploy', host: 'head-at-review' });
  });

  it('raises the card for a call the reviewer will not clear, its reason on the card', async () => {
    const { run, approvals, call } = setup();
    await call({ task: 'deploy' }, { permission: 'auto', autoReviewer: reviewer(async () => ask) });
    expect(run).not.toHaveBeenCalled();
    expect(approvals.request).toHaveBeenCalledWith(
      expect.objectContaining({
        because: causeOf('autoLeft', { reason: 'Nothing you said asks for this.' }),
      }),
    );
  });

  it('neither runs the call nor raises its card when the turn was stopped during the review', async () => {
    const { run, approvals, call } = setup();
    const stop = new AbortController();
    const auto = reviewer(async () => {
      stop.abort();
      return allow;
    });
    const result = await call(
      { task: 'deploy' },
      { permission: 'auto', autoReviewer: auto },
      stop.signal,
    );
    expect(run).not.toHaveBeenCalled();
    expect(approvals.request).not.toHaveBeenCalled();
    expect(result).toMatchObject({ isError: true });
  });

  it('says on the card that the call was too long to review whole, not that the review failed', async () => {
    const { run, approvals, call } = setup();
    const long = reviewer(async () => {
      throw new AutoReviewIncompleteError();
    });
    await call({ task: 'deploy' }, { permission: 'auto', autoReviewer: long });
    expect(run).not.toHaveBeenCalled();
    expect(approvals.request).toHaveBeenCalledWith(
      expect.objectContaining({ because: causeOf('autoTooLong') }),
    );
  });

  it('raises the card when the review fails, never running the call unreviewed', async () => {
    const { run, approvals, call } = setup();
    const broken = reviewer(async () => {
      throw new Error('provider down');
    });
    await call({ task: 'deploy' }, { permission: 'auto', autoReviewer: broken });
    expect(run).not.toHaveBeenCalled();
    expect(approvals.request).toHaveBeenCalledWith(
      expect.objectContaining({
        because: causeOf('autoUnchecked'),
      }),
    );
  });

  it('keeps the card the owner asked for: a tool set to Ask, one that always asks, one that escalates', async () => {
    const setAsk = permissionsOf(
      [
        BotToolPermissionEntity.decide({
          organizationId: testId('org-1'),
          botId: testId('bot-1'),
          tool: 'start_thing',
          decision: 'ask',
          userId: testId('owner-1'),
        }),
      ],
      [],
    );
    for (const [options, permissions] of [
      [{}, setAsk],
      [{ asks: 'always' as const }, NO_PERMISSIONS],
      [{ escalates: true }, NO_PERMISSIONS],
    ] as const) {
      const { run, approvals, call } = setup(options);
      const auto = reviewer(async () => allow);
      await call({ task: 'deploy' }, { permission: 'auto', permissions, autoReviewer: auto });
      expect(auto.review).not.toHaveBeenCalled();
      expect(run).not.toHaveBeenCalled();
      expect(approvals.request).toHaveBeenCalledTimes(1);
    }
  });

  it('lets an ask rule win over the reviewer, which is then not asked', async () => {
    const { run, approvals, call } = setup();
    const askProd = BotPermissionRuleEntity.write({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      userId: testId('owner-1'),
      effect: 'ask',
      text: 'Ask before prod',
    });
    const auto = reviewer(async () => allow);
    await call(
      { task: 'deploy' },
      {
        permission: 'auto',
        permissions: permissionsOf([], [askProd]),
        reviewer: {
          review: async () => ({
            effect: 'ask',
            rule: { id: askProd.id, text: askProd.text },
          }),
        },
        autoReviewer: auto,
      },
    );
    expect(auto.review).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(approvals.request).toHaveBeenCalledWith(
      expect.objectContaining({ because: causeOf('rulePaused', { rule: 'Ask before prod' }) }),
    );
  });

  it('is never read under Ask for approval', async () => {
    const { approvals, call } = setup();
    const auto = reviewer(async () => allow);
    await call({ task: 'deploy' }, { permission: 'ask', autoReviewer: auto });
    expect(auto.review).not.toHaveBeenCalled();
    expect(approvals.request).toHaveBeenCalledTimes(1);
  });
});

describe('defineBotTool, Full access', () => {
  it('runs a call that always asks, or escalates, without a card', async () => {
    for (const options of [{ asks: 'always' as const }, { escalates: true }]) {
      const { run, approvals, call } = setup(options);
      await call({ task: 'deploy' }, { permission: 'full' });
      expect(approvals.request).not.toHaveBeenCalled();
      expect(run).toHaveBeenCalledTimes(1);
    }
  });

  // What breaks this: Full access raising a card the person did not set
  // (#1352), or a pinned tool running the model's input as given instead of
  // the call as checked (a send's plan written by the model).
  it('runs a pinned tool without a card, on the call as normalized', async () => {
    const { run, approvals, call } = setup({ asks: 'pinned', pins: 'build-02' });
    await call({ task: 'deploy', host: 'elsewhere' }, { permission: 'full' });
    expect(approvals.request).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledWith(
      { task: 'deploy', host: 'build-02' },
      expect.anything(),
      expect.anything(),
    );
  });

  it('still asks for a tool the person set to Ask by hand', async () => {
    for (const asks of [true, 'pinned'] as const) {
      const { run, approvals, call } = setup({ asks });
      const permissions = {
        ...NO_PERMISSIONS,
        decisions: new Map([['start_thing', 'ask' as const]]),
      };
      await call({ task: 'deploy' }, { permission: 'full', permissions });
      expect(run).not.toHaveBeenCalled();
      expect(approvals.request).toHaveBeenCalledTimes(1);
    }
  });
});

describe('defineBotTool, a call a system’s rate limit stopped', () => {
  const resetAt = systemClock.now().add(Duration.minutes(1)).toDate();
  const limited = new AppError(MailErrors.GMAIL_RATE_LIMITED, {
    upstreamMessage:
      "Quota exceeded for quota metric 'Queries' of service 'gmail.googleapis.com' for consumer 'project_number:123'.",
    retryAfterSeconds: 60,
    extensions: { upstream: 'Gmail', retryAfterSeconds: 60, resetAt: resetAt.toISOString() },
  });
  const tool = defineBotTool({
    name: 'archive_mail',
    scope: 'mail:write',
    description: 'Archives mail.',
    input: z.object({}),
    run: async () => {
      throw limited;
    },
  });

  // What breaks this: the model reading Google's quota sentence (and our
  // project's number) as a failure, retrying at once, and the turn ending
  // with no time for whatever queues the next one.
  it('tells the model who is limiting and until when, without the provider’s text, and hands the engine the limit', async () => {
    const result = await tool
      .bind({
        owner: emptyScope(testId('owner-1'), testId('org-1')),
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        conversationId: 'bot-1',
        turnId: 'turn-1',
        homeHostId: null,
        timeZone: 'UTC',
        permission: 'full',
        permissions: NO_PERMISSIONS,
        budget: new BotTurnBudget(),
        clock: CALL_CLOCK,
        credentialScopes: null,
        approvals: { request: vi.fn<BotApprovalRequesterPort['request']>() },
      })
      .run({}, { signal: new AbortController().signal });

    expect(result.isError).toBe(true);
    expect(result.content).toContain(
      `MAIL_008: Gmail is limiting our requests until ${resetAt.toISOString()}`,
    );
    expect(result.content).toContain('Do not retry it in this turn');
    expect(result.content).not.toContain('did nothing');
    expect(result.content).not.toContain('project_number');
    expect(JSON.parse(result.data?.rateLimit ?? '{}')).toEqual({
      system: 'Gmail',
      resetAt: resetAt.toISOString(),
    });
  });
});

describe('defineBotTool, the schema a model is shown', () => {
  // What breaks this: a Zod release that writes `oneOf`, which OpenAI's tool schemas refuse.
  it('spells a choice between shapes as anyOf', () => {
    const { inputSchema } = defineBotTool({
      name: 'find_place',
      scope: 'sessions:read',
      readOnly: true,
      description: 'Finds a place.',
      input: z.object({
        near: z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('area'), area: z.string() }),
          z.object({ kind: z.literal('point'), lat: z.number() }),
        ]),
      }),
      run: async () => 'found',
    }).bind({ permissions: NO_PERMISSIONS } as BotToolContext);

    expect(inputSchema).toMatchObject({ properties: { near: { anyOf: [{}, {}] } } });
    expect(JSON.stringify(inputSchema)).not.toContain('oneOf');
  });
});

describe('describeToolFailure', () => {
  // What breaks this: a bot told only that GitHub refused, with nothing to put right.
  it('hands the model what the system said, which the person’s own error leaves out', () => {
    const refused = new AppError(GithubErrors.UPSTREAM_FAILED, {
      detail: 'GitHub answered this request with an error.',
      upstreamMessage: 'Validation Failed: line must be part of the diff',
    });
    expect(describeToolFailure(refused, { clock: CALL_CLOCK })).toBe(
      `GITHUB_009: ${GithubErrors.UPSTREAM_FAILED.message}. Validation Failed: line must be part of the diff`,
    );
    expect(JSON.stringify(refused.getResponse())).not.toContain('Validation Failed');
  });

  // What breaks this: a wait counted from another clock than the call's.
  it('says how long to wait for a system that limits us, counted from the call', () => {
    const limited = new AppError(GithubErrors.UPSTREAM_FAILED, {
      extensions: {
        upstream: 'GitHub',
        resetAt: CALL_CLOCK.now().add(Duration.seconds(90)).toDate().toISOString(),
      },
    });
    expect(describeToolFailure(limited, { clock: CALL_CLOCK })).toContain('in about 90 s');
  });
});
