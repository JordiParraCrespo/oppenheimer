import { emptyScope } from '@oppenheimer/backend-authz';
import { type AutomationId, triggerInputSchema } from '@oppenheimer/shared';
import { z } from 'zod';
import { testId } from '../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../__tests__/port-fake.spec-support';
import {
  routine as storedRoutine,
  triggers,
} from '../../../automations/__tests__/automation-rows.spec-support';
import { SaveBotRoutineCommand } from '../../../automations/commands/save-bot-routine/save-bot-routine.command';
import { AutomationEntity } from '../../../automations/domain/automation.entity';
import type { ScheduleTriggerConfig } from '../../../automations/domain/automation.types';
import { GmailConnectionEntity } from '../../../mail/domain/gmail-connection.entity';
import { FindGmailConnectionsQuery } from '../../../mail/queries/find-gmail-connections/find-gmail-connections.query';
import { approvedWriteFake } from '../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { NO_PERMISSIONS } from '../../domain/approvals/bot-tool-permission.policy';
import { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import type { BotApprovalRequesterPort } from '../approvals/bot-approval-requester.port';
import { describeTrigger } from '../follow-ups/bot-automation-tools.factory';
import { BotRoutineToolsFactory } from '../follow-ups/bot-routine-tools.factory';
import { routineTriggers } from '../follow-ups/bot-routine-triggers.factory';
import { BotMailAccountsResolver } from '../tools/bot-mail-accounts.resolver';
import type { BotToolContext } from '../tools/bot-tool.factory';

const watch = watchUnexpectedCalls();

/** The stored triggers of a card that watches mail, as `routineTriggers` takes them. */
const MAIL_TRIGGERS = z.array(
  z.strictObject({
    source: z.literal('gmail'),
    account: z.string(),
    query: z.string().optional(),
    track: z
      .strictObject({
        key_after: z.string(),
        states: z.array(z.string()),
        reconcile_days: z.number().optional(),
      })
      .optional(),
  }),
);

/**
 * `update_routine`, as Grok Bot's one routine tool: what it asks for and what
 * it runs as it comes. What breaks this: a pause or a list raising a card the
 * owner has to click, a save or a run the bot starts going ahead without one, a
 * routine saved with a broader credential than the turn's, another bot's
 * routine touched, or a mail trigger's card storing an account name that could
 * later mean another account; a /schedule's own routine asking again for what
 * the person just asked for, or that consent reaching past its create.
 */
const ROUTINE = testId<AutomationId>('0d9f6a4e-0000-4000-8000-000000000001');

const routine = AutomationEntity.create({
  id: ROUTINE,
  props: {
    ...storedRoutine().getProps(),
    name: 'Morning PR digest',
    triggers: [triggers().schedule],
    target: {
      kind: 'bot',
      botId: testId('bot-1'),
      credentialScopes: null,
      revision: {
        kind: 'bot',
        id: 'revision-1',
        number: 1,
        prompt: 'List the open pull requests.',
        createdByUserId: testId('owner-1'),
        createdAt: new Date('2026-12-01T08:00:00Z'),
      },
    },
  },
});

const ACCOUNT = GmailConnectionEntity.connect({
  organizationId: testId('org-1'),
  userId: testId('owner-1'),
  googleSubject: 'sub-1',
  accountEmail: 'ana@gmail.test',
  label: 'Personal',
  refreshTokenSealed: Buffer.from('sealed'),
  scopes: [],
});

function setup(ranCommand: string | null = null) {
  const execute = vi.fn(async (_command: unknown) => ROUTINE);
  const commandBus = commandBusFake(execute);
  const queryBus = queryBusFake(
    vi.fn(async (query: unknown) =>
      query instanceof FindGmailConnectionsQuery
        ? [{ connection: ACCOUNT, readAt: new Date() }]
        : { automations: [routine], digests: new Map() },
    ),
  );
  const [tool] = new BotRoutineToolsFactory(
    commandBus,
    queryBus,
    new BotMailAccountsResolver(queryBus),
  ).definitions();
  const approvals = {
    request: vi.fn<BotApprovalRequesterPort['request']>(async () => ({
      status: 'requested',
      approvalId: 'approval-1',
    })),
  };
  const context: BotToolContext = {
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'Europe/Madrid',
    permission: 'auto',
    permissions: NO_PERMISSIONS,
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: ['automations:write'],
    ranCommand,
    approvals,
  };
  const call = (input: unknown) =>
    tool.bind(context).run(input, { signal: new AbortController().signal });
  return { call, execute, approvals };
}

const create = {
  action: 'create',
  name: 'Morning PR digest',
  prompt: 'List the open pull requests.',
  triggers: [{ source: 'schedule', frequency: 'weekdays', hour: 9, minute: 0 }],
};

describe('update_routine', () => {
  it('saves the routine a /schedule asked for at once, with no card', async () => {
    const { call, execute, approvals } = setup('schedule');
    await call(create);
    expect(approvals.request).not.toHaveBeenCalled();
    expect(execute.mock.calls[0][0]).toBeInstanceOf(SaveBotRoutineCommand);
  });

  it('still asks in a /schedule turn before anything but that create', async () => {
    const { call, execute, approvals } = setup('schedule');
    await call({ action: 'delete', routine_id: ROUTINE });
    expect(approvals.request).toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it('asks before saving a routine, with what it will do, and saves nothing yet', async () => {
    const { call, execute, approvals } = setup();
    await call(create);
    expect(approvals.request).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: 'update_routine',
        summary: expect.stringContaining('Save routine "Morning PR digest": weekdays at 09:00'),
      }),
    );
    expect(execute).not.toHaveBeenCalled();
  });

  // What breaks this: "daily at 09:00" is approved as the person's 09:00 when
  // it is saved in another zone's.
  it('says whose clock a schedule is on in what it asks', async () => {
    const asked = async (trigger: Record<string, unknown>) => {
      const { call, approvals } = setup();
      await call({ ...create, triggers: [{ source: 'schedule', ...trigger }] });
      return approvals.request.mock.calls[0][0].summary;
    };
    expect(await asked({ frequency: 'daily', hour: 9, minute: 0 })).toContain(
      'daily at 09:00 (Europe/Madrid)',
    );
    expect(
      await asked({ frequency: 'daily', hour: 9, minute: 0, timezone: 'Asia/Tokyo' }),
    ).toContain('daily at 09:00 (Asia/Tokyo)');
    expect(await asked({ frequency: 'cron', cron: '0 9,18 * * *' })).toContain('(Europe/Madrid)');
  });

  it('asks before saving a mail routine, storing the account by its id and naming its address', async () => {
    const { call, execute, approvals } = setup();
    await call({
      ...create,
      triggers: [{ source: 'gmail', account: 'personal', query: 'from:billing@x.test' }],
    });
    expect(approvals.request).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          triggers: [{ source: 'gmail', account: ACCOUNT.id, query: 'from:billing@x.test' }],
        }),
        summary: expect.stringContaining('new mail in'),
      }),
    );
    expect(approvals.request.mock.calls[0][0].summary).toContain('ana@gmail.test');
    expect(approvals.request.mock.calls[0][0].summary).toContain('matching "from:billing@x.test"');
    expect(execute).not.toHaveBeenCalled();
  });

  it('asks before saving a tracked mail routine, naming what it follows, and stores the track as the trigger says it', async () => {
    const { call, approvals } = setup();
    const track = { key_after: 'Shipment', states: ['delivered', 'shipped'], reconcile_days: 5 };
    await call({
      ...create,
      triggers: [{ source: 'gmail', account: 'personal', query: 'from:carrier.test', track }],
    });
    const [request] = approvals.request.mock.calls[0];
    expect(request.summary).toContain('the state of each Shipment in');
    expect(request.summary).toContain('(delivered, shipped)');
    expect(routineTriggers(MAIL_TRIGGERS.parse(request.input.triggers), 'Europe/Madrid')).toEqual({
      triggers: [
        {
          source: 'gmail',
          event: 'mail_received',
          connectionId: ACCOUNT.id,
          query: 'from:carrier.test',
          track: { keyAfter: 'Shipment', states: ['delivered', 'shipped'], reconcileDays: 5 },
        },
      ],
    });
  });

  it('refuses a mail routine on an account the person has not connected, before any card', async () => {
    const { call, execute, approvals } = setup();
    const result = await call({ ...create, triggers: [{ source: 'gmail', account: 'Work' }] });
    expect(result.content).toContain('No connected Gmail account is "Work"');
    expect(approvals.request).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it('pauses at once, with no card, and answers the list again', async () => {
    const { call, execute, approvals } = setup();
    const result = await call({ action: 'pause', routine_id: ROUTINE });
    expect(approvals.request).not.toHaveBeenCalled();
    expect(execute).toHaveBeenCalledWith(expect.any(SaveBotRoutineCommand));
    expect(execute.mock.calls[0][0]).toMatchObject({
      botId: 'bot-1',
      routineId: ROUTINE,
      changes: { enabled: false },
    });
    expect(result.content).toContain(`${ROUTINE} "Morning PR digest"`);
  });

  it('asks before resuming, deleting or running one now, which spend or lose something', async () => {
    const { call, approvals, execute } = setup();
    await call({ action: 'resume', routine_id: ROUTINE });
    await call({ action: 'delete', routine_id: ROUTINE });
    await call({ action: 'run_now', routine_id: ROUTINE });
    expect(approvals.request).toHaveBeenCalledTimes(3);
    expect(approvals.request.mock.calls[1][0].summary).toBe('Delete routine "Morning PR digest"');
    expect(approvals.request.mock.calls[2][0].summary).toBe('Run routine "Morning PR digest"');
    expect(execute).not.toHaveBeenCalled();
  });

  it("saves an approved routine with the turn's zone and the turn's credential scopes", async () => {
    const { execute } = setup();
    const queryBus = queryBusFake(vi.fn(async () => ({ automations: [], digests: new Map() })));
    const [tool] = new BotRoutineToolsFactory(
      commandBusFake(execute),
      queryBus,
      new BotMailAccountsResolver(queryBus),
    ).definitions();
    await tool.runApproved(
      create,
      {
        owner: emptyScope(testId('owner-1'), testId('org-1')),
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        conversationId: 'bot-1',
        turnId: 'turn-1',
        homeHostId: null,
        timeZone: 'Europe/Madrid',
        permission: 'auto',
        budget: new BotTurnBudget(),
        clock: CALL_CLOCK,
        credentialScopes: ['automations:write'],
        approvalId: 'approval-1',
        ...watch(approvedWriteFake()),
      },
      new AbortController().signal,
    );
    expect(execute.mock.calls[0][0]).toMatchObject({
      routineId: null,
      credentialScopes: ['automations:write'],
      changes: {
        name: 'Morning PR digest',
        triggers: [{ source: 'schedule', frequency: 'weekdays', timezone: 'Europe/Madrid' }],
      },
    });
  });

  it("refuses a routine that is not this bot's, in words, and touches nothing", async () => {
    const { call, execute } = setup();
    const result = await call({
      action: 'pause',
      routine_id: '0d9f6a4e-0000-4000-8000-000000000009',
    });
    expect(result).toMatchObject({ isError: true });
    expect(result.content).toContain('No routine of yours');
    expect(execute).not.toHaveBeenCalled();
  });

  it('asks before saving a cron routine with the schedule in words, storing the expression', async () => {
    const { call, approvals } = setup();
    await call({
      ...create,
      triggers: [{ source: 'schedule', frequency: 'cron', cron: '*/15 9-17 * * 1-5' }],
    });
    const [request] = approvals.request.mock.calls[0];
    expect(request.summary).toContain('Every 15 minutes from 09:00 to 17:45, Monday to Friday');
    expect(request.summary).not.toContain('*/15');
    expect(request.input).toMatchObject({
      triggers: [{ frequency: 'cron', cron: '*/15 9-17 * * 1-5' }],
    });
  });

  it('refuses a cron that does not parse or fires too often, before any card', async () => {
    const { call, approvals } = setup();
    for (const cron of ['every monday', '* * * * *', undefined]) {
      const result = await call({
        ...create,
        triggers: [{ source: 'schedule', frequency: 'cron', cron }],
      });
      expect(result.content).toContain('Trigger 1 is not valid');
    }
    expect(approvals.request).not.toHaveBeenCalled();
  });

  it('refuses a weekly schedule with no days before any card is raised', async () => {
    const { call, approvals } = setup();
    const result = await call({
      ...create,
      triggers: [{ source: 'schedule', frequency: 'weekly', hour: 9, minute: 0 }],
    });
    expect(result.content).toContain('Trigger 1 is not valid');
    expect(approvals.request).not.toHaveBeenCalled();
  });
});

describe('routineTriggers', () => {
  const at = { source: 'schedule', hour: 9, minute: 5 } as const;
  const everyField = { days: [1, 3], day_of_month: 15, date: '2027-02-03', cron: '0 9 * * 1' };

  // What breaks this: a schedule saved without the one field its frequency reads, or with another's.
  it.each([
    ['daily', {}],
    ['weekly', { days: [1, 3] }],
    ['monthly', { dayOfMonth: 15 }],
    ['once', { date: '2027-02-03' }],
    ['cron', { expression: '0 9 * * 1' }],
  ] as const)('gives a %s schedule the field it reads and no other', (frequency, own) => {
    const read = vi.spyOn(triggerInputSchema, 'safeParse');
    routineTriggers([{ ...at, frequency, ...everyField }], 'Europe/Madrid');
    expect(read).toHaveBeenCalledExactlyOnceWith({
      ...at,
      frequency,
      ...own,
      timezone: 'Europe/Madrid',
    });
    read.mockRestore();
  });

  it('keeps the zone a schedule names', () => {
    expect(
      routineTriggers([{ ...at, frequency: 'daily', timezone: 'Asia/Tokyo' }], 'Europe/Madrid'),
    ).toMatchObject({ triggers: [{ timezone: 'Asia/Tokyo' }] });
  });

  it('follows a tracked mail for the default days when none are given, and searches nothing for a blank query', () => {
    const connectionId = '0d9f6a4e-0000-4000-8000-000000000002';
    const track = { key_after: 'Order', states: ['sent'] };
    expect(
      routineTriggers([{ source: 'gmail', account: connectionId, query: '', track }], 'UTC'),
    ).toMatchObject({
      triggers: [{ connectionId, query: null, track: { reconcileDays: 3 } }],
    });
  });

  // What breaks these: a routine that answers everyone when it was to answer
  // one person, or that wakes on replies nobody asked for.
  it('watches every Slack channel named, for one author, replies included when asked', () => {
    expect(
      routineTriggers(
        [
          {
            source: 'slack',
            channels: ['C0123ABCD', 'C0456EFGH'],
            author: 'U0123ABCD',
            thread_replies: true,
          },
        ],
        'UTC',
      ),
    ).toEqual({
      triggers: [
        {
          source: 'slack',
          event: 'channel_message',
          channels: ['C0123ABCD', 'C0456EFGH'],
          author: 'U0123ABCD',
          threadReplies: true,
        },
      ],
    });
  });

  it('takes a Slack message from anyone for a blank author, and no replies unless asked', () => {
    expect(
      routineTriggers([{ source: 'slack', channels: ['C0123ABCD'], author: '' }], 'UTC'),
    ).toMatchObject({ triggers: [{ author: null, threadReplies: false }] });
  });

  // What breaks this: a routine for one branch that runs on every branch.
  it.each([
    ['the branch it names', { branch: 'main' }, { op: 'equals', value: 'main' }],
    ['any branch when it names none', {}, { op: 'any' }],
  ])('filters a GitHub event by %s', (_which, branch, filter) => {
    const github = { source: 'github' as const, event: 'push' as const, repositories: [7, 8] };
    expect(routineTriggers([{ ...github, ...branch }], 'UTC')).toEqual({
      triggers: [{ ...github, filter }],
    });
  });
});

describe('describeTrigger', () => {
  const schedule = (config: Partial<ScheduleTriggerConfig>) =>
    describeTrigger(
      {
        id: 'trigger-1',
        position: 0,
        source: 'schedule',
        eventType: 'schedule',
        timezone: 'UTC',
        nextFireAt: null,
        config: { frequency: 'daily', hour: 9, minute: 5, ...config },
      },
      { timeZone: 'UTC' },
    );

  it.each<[Partial<ScheduleTriggerConfig>, string]>([
    [{ frequency: 'hourly' }, 'hourly at minute 5'],
    [{ frequency: 'weekly', days: [1, 3] }, 'weekly on days 1,3 (0 = Sunday) at 09:05'],
    [{ frequency: 'weekly' }, 'weekly on days  (0 = Sunday) at 09:05'],
    [{ frequency: 'monthly', dayOfMonth: 15 }, 'monthly on day 15 at 09:05'],
    [{ frequency: 'monthly' }, 'monthly on day 1 at 09:05'],
    [{ frequency: 'once', date: '2027-02-03' }, 'once on 2027-02-03 at 09:05'],
    [{ frequency: 'once' }, 'once on ? at 09:05'],
    [{ frequency: 'daily' }, 'daily at 09:05'],
  ])('says when %j fires', (config, words) => {
    expect(schedule(config)).toBe(`schedule ${words} UTC, next none`);
  });
});
