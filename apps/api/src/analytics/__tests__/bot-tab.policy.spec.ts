import { testId } from '../../__tests__/ids.spec-support';
import {
  type BotTabDecisionFigures,
  type BotTabRuns,
  type BotTabSources,
  type BotTabToolDecisions,
  type BotTabUsage,
  botTab,
  endedWellShare,
  isAlwaysApproved,
} from '../domain/bot-tab.policy';

const DAYS = ['2026-12-05', '2026-12-06', '2026-12-07'];

const usage = (over: Partial<BotTabUsage> = {}): BotTabUsage => ({
  botId: testId('b1'),
  day: '2026-12-06',
  origin: 'message',
  status: 'completed',
  failure: null,
  model: 'claude-sonnet-4',
  turns: 1,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...over,
});

const card = (over: Partial<BotTabToolDecisions> = {}): BotTabToolDecisions => ({
  botId: testId('b1'),
  kind: 'approval',
  tool: 'run_command',
  asked: 3,
  approved: 3,
  decided: 3,
  medianDecideMs: 20_000,
  p75DecideMs: 40_000,
  ...over,
});

const range = (over: Partial<BotTabDecisionFigures> = {}): BotTabDecisionFigures => ({
  asked: 3,
  approved: 3,
  decided: 3,
  medianDecideMs: 20_000,
  p75DecideMs: 40_000,
  ...over,
});

const run = (over: Partial<BotTabRuns> = {}): BotTabRuns => ({
  day: '2026-12-06',
  automationId: testId('a1'),
  automationName: 'Morning brief',
  runTarget: 'bot',
  botId: testId('b1'),
  deleted: false,
  status: 'completed',
  skipReason: null,
  runs: 1,
  ...over,
});

const tab = (over: Partial<BotTabSources> = {}) =>
  botTab({
    days: DAYS,
    bots: new Map([['b1', 'Feynman']]),
    usage: [],
    tools: [],
    turnTimes: [],
    decisions: { range: range({ asked: 0, approved: 0, decided: 0 }), byTool: [] },
    goals: [],
    runs: [],
    artifacts: 0,
    allowable: new Set(['run_command']),
    ...over,
  });

describe('ended well', () => {
  it('is the completed turns over every turn that ended, cancelled ones counting against it', () => {
    expect(endedWellShare({ completed: 3, cancelled: 1, failed: 0 })).toBe(0.75);
  });

  it('is not measured, rather than 0% or 100%, when no turn ended', () => {
    expect(endedWellShare({ completed: 0, cancelled: 0, failed: 0 })).toBeNull();
  });

  it("does not count a bot's model calls outside its turns as turns that ended well", () => {
    const { totals } = tab({
      usage: [usage({ origin: 'background', turns: 0, inputTokens: 500 })],
    });
    expect(totals.turns).toBe(0);
    expect(totals.endedWell).toBeNull();
    expect(totals.tokens).toBe(500);
  });
});

describe('a tool approved every time', () => {
  // `merge_pull_request` is decided call by call: Permissions offers no Allow for it.
  const allowable = new Set(['run_command']);
  const approval = (over: { tool?: string; asked: number; approved: number }) => ({
    kind: 'approval' as const,
    tool: 'run_command',
    ...over,
  });

  it('is a candidate for auto once approved every time it was asked, often enough', () => {
    expect(isAlwaysApproved(approval({ asked: 3, approved: 3 }), allowable)).toBe(true);
  });

  it('is not one after a single yes, which is no habit yet', () => {
    expect(isAlwaysApproved(approval({ asked: 1, approved: 1 }), allowable)).toBe(false);
  });

  it('is not one once it was refused, or expired unanswered, even once', () => {
    expect(isAlwaysApproved(approval({ asked: 5, approved: 4 }), allowable)).toBe(false);
  });

  it('is never a card of questions or a form, which ask for an answer, not a yes', () => {
    expect(
      isAlwaysApproved({ kind: 'question', tool: 'run_command', asked: 5, approved: 5 }, allowable),
    ).toBe(false);
  });

  it('is not one when the tool can never be allowed for good, however often it was approved', () => {
    const merge = approval({ tool: 'merge_pull_request', asked: 9, approved: 9 });
    expect(isAlwaysApproved(merge, allowable)).toBe(false);
  });
});

describe('the Bots tab', () => {
  it('puts each turn on the day its hour starts in the reader’s zone, by what woke the bot', () => {
    const { wokeByDay } = tab({
      usage: [
        usage({ day: '2026-12-05', origin: 'routine', turns: 2 }),
        usage({ day: '2026-12-07', origin: 'routine', turns: 1 }),
        usage({ day: '2026-12-07', origin: 'message', turns: 4 }),
      ],
    });
    expect(wokeByDay).toEqual([
      { origin: 'message', turns: [0, 0, 4] },
      { origin: 'routine', turns: [2, 0, 1] },
    ]);
  });

  it('splits failed turns by their reason, completed first, and names a failure with none `other`', () => {
    const { endings } = tab({
      usage: [
        usage({ status: 'failed', failure: 'credential', turns: 1 }),
        usage({ status: 'failed', failure: 'usage_limit', turns: 3 }),
        usage({ status: 'failed', failure: null, turns: 1 }),
        usage({ status: 'completed', turns: 5 }),
      ],
    });
    expect(endings).toEqual([
      { status: 'completed', failure: null, turns: 5 },
      { status: 'failed', failure: 'usage_limit', turns: 3 },
      { status: 'failed', failure: 'credential', turns: 1 },
      { status: 'failed', failure: 'other', turns: 1 },
    ]);
  });

  it('prices tokens at API prices and keeps a model with no price out of the cost, not as $0', () => {
    const { totals, rows } = tab({
      usage: [
        usage({ model: 'claude-sonnet-4', inputTokens: 1_000_000 }),
        usage({ model: 'grok-4', inputTokens: 2_000 }),
      ],
    });
    expect(totals.costUsd).toBeCloseTo(3);
    expect(totals.unpricedTokens).toBe(2_000);
    expect(totals.unpricedModels).toEqual(['grok-4']);
    expect(rows[0]?.costUsd).toBeCloseTo(3);
  });

  it('reads no cost, rather than $0, when none of the tokens has a price', () => {
    expect(tab({ usage: [usage({ model: 'grok-4', inputTokens: 10 })] }).totals.costUsd).toBeNull();
  });

  it('takes the time to decide from the range’s own median and p75, not a median of the tools’', () => {
    const { totals, waiting } = tab({
      decisions: {
        range: range({ asked: 7, decided: 6 }),
        byTool: [
          card({ medianDecideMs: 1_000, p75DecideMs: 2_000 }),
          card({ tool: 'ask_user', kind: 'question', asked: 4, approved: 0, decided: 3 }),
        ],
      },
    });
    expect(totals.decideMedianMs).toBe(20_000);
    expect(totals.decideP75Ms).toBe(40_000);
    expect(totals.approvalsAsked).toBe(3);
    expect(totals.questionsAsked).toBe(4);
    expect(waiting.map((row) => [row.tool, row.botName, row.alwaysApproved])).toEqual([
      ['ask_user', 'Feynman', false],
      ['run_command', 'Feynman', true],
    ]);
  });

  it('has no time to decide when every card expired or went with a cleared chat', () => {
    const { totals } = tab({
      decisions: { range: range({ asked: 2, decided: 0 }), byTool: [] },
    });
    expect(totals.decideMedianMs).toBeNull();
    expect(totals.decideP75Ms).toBeNull();
  });

  it('counts runs per day as dispatched, skipped with the reason, or failed, bots’ and sessions’ alike', () => {
    const { runsByDay, automations, totals } = tab({
      runs: [
        run({ status: 'running', runs: 2 }),
        run({ status: 'skipped', skipReason: 'overlapping', runs: 1 }),
        run({ status: 'expired', runs: 1 }),
        run({
          automationId: testId('a2'),
          automationName: 'Nightly tests',
          runTarget: 'session',
          botId: null,
          day: '2026-12-07',
          status: 'failed',
          runs: 1,
        }),
      ],
    });
    expect(runsByDay).toEqual({
      dispatched: [0, 2, 0],
      skipped: [0, 2, 0],
      failed: [0, 0, 1],
    });
    expect(automations[0]).toMatchObject({
      name: 'Morning brief',
      dispatched: 2,
      skipped: 2,
      skips: [
        { reason: 'expired', runs: 1 },
        { reason: 'overlapping', runs: 1 },
      ],
    });
    expect(totals).toMatchObject({
      automationRuns: 5,
      automationRunsSkipped: 2,
      automationRunsFailed: 1,
    });
  });

  it('keeps a row for a bot the workspace no longer has, with no name', () => {
    const { rows } = tab({ usage: [usage({ botId: testId('gone') })] });
    expect(rows).toMatchObject([{ botId: 'gone', name: null, turns: 1, endedWell: 1 }]);
  });
});
