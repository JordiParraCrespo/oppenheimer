import type { HostId, ProjectId, SessionId } from '@oppenheimer/shared';
import { costOf } from '@oppenheimer/shared/pricing';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import {
  type AnalyticsSessionRow,
  type AnalyticsSources,
  type AttentionDay,
  analyticsPeriod,
  type BotSpendHour,
  type PlanReading,
  rollUp,
  sumTotals,
  type TokenHour,
  type ToolTotal,
} from '../domain/analytics-report.policy';

const at = (iso: string) => Date.parse(iso);
const DAYS = ['2026-12-04'];

// s1 and s2 share one account (a host's Claude Code) in different projects;
// s3 is a cloud session in s1's project, on no host and no plan reading.
const S1 = {
  sessionId: testId<SessionId>('s1'),
  projectId: testId<ProjectId>('web'),
  hostId: testId<HostId>('host-a'),
  agent: 'claude-code',
};
const S2 = {
  sessionId: testId<SessionId>('s2'),
  projectId: testId<ProjectId>('mobile'),
  hostId: testId<HostId>('host-a'),
  agent: 'claude-code',
};
const S3 = {
  sessionId: testId<SessionId>('s3'),
  projectId: testId<ProjectId>('web'),
  hostId: null,
  agent: 'claude-code',
};

const tokens = (
  session: typeof S1 | typeof S3,
  model: string,
  inputTokens: number,
  over: Partial<TokenHour> = {},
): TokenHour => ({
  ...session,
  hourStart: at('2026-12-04T10:00:00Z'),
  day: '2026-12-04',
  hourOfDay: 10,
  model,
  messages: 1,
  inputTokens,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...over,
});

const attention = (
  session: typeof S1 | typeof S3,
  day: string,
  openSeconds: number,
  attendedSeconds: number,
): AttentionDay => ({ ...session, day, openSeconds, attendedSeconds });

const tool = (
  session: typeof S1 | typeof S3,
  name: string,
  calls: number,
  errors: number | null,
): ToolTotal => ({ ...session, tool: name, calls, errors });

const reading = (iso: string, usedPercent: number): PlanReading => ({
  hostId: testId('host-a'),
  agent: 'claude-code',
  window: 'seven_day',
  observedAt: at(iso),
  usedPercent,
  resetsAt: null,
});

function sources(over: Partial<AnalyticsSources> = {}): AnalyticsSources {
  return {
    attention: [],
    tokens: [],
    tools: [],
    readings: [],
    bots: null,
    start: at('2026-12-04T00:00:00Z'),
    end: at('2026-12-05T00:00:00Z'),
    ...over,
  };
}

describe('analyticsPeriod', () => {
  // The week is the account's, so one project's share is its part of the
  // rise, split with sessions of other projects on the same account.
  // Regression: filtering by project before the split handed the project the
  // whole 4 points.
  it("gives a project its sessions' part of the account's plan, not the whole rise", () => {
    const period = analyticsPeriod(
      sources({
        // claude-opus-4-5 input is $5 per million: s1 spends $3, s2 $1.
        tokens: [tokens(S1, 'claude-opus-4-5', 600_000), tokens(S2, 'claude-opus-4-5', 200_000)],
        readings: [reading('2026-12-04T09:50:00Z', 10), reading('2026-12-04T10:20:00Z', 14)],
      }),
      DAYS,
      testId('web'),
    );
    expect(period.sessions.map((row) => row.sessionId)).toEqual(['s1']);
    expect(period.totals.sevenDayPercent).toBeCloseTo(3);
    expect(period.totals.costUsd).toBe('3');
  });

  // A cloud session runs on no account whose limits we read: its share is
  // unknown, never 0%, while a session on a reporting account that spent
  // nothing of the plan reads 0.
  it('leaves the plan share unknown for a session on an account that reports no limits', () => {
    const period = analyticsPeriod(
      sources({
        attention: [attention(S1, '2026-12-04', 10, 10), attention(S3, '2026-12-04', 5, 5)],
        readings: [reading('2026-12-04T09:50:00Z', 10)],
      }),
      DAYS,
      null,
    );
    const byId = new Map(period.sessions.map((row) => [row.sessionId, row]));
    expect(byId.get(testId('s1'))?.sevenDayPercent).toBe(0);
    expect(byId.get(testId('s3'))?.sevenDayPercent).toBeNull();
    // Only the weekly window was read: the 5-hour one is unknown, not 0.
    expect(byId.get(testId('s1'))?.fiveHourPercent).toBeNull();
  });

  // A model the price table lacks is "no price", never $0: its tokens count,
  // its session's cost is null, and the model is named for the table to learn.
  it('counts unpriced tokens apart and keeps a priced total beside them', () => {
    const period = analyticsPeriod(
      sources({
        tokens: [tokens(S1, 'claude-opus-4-5', 600_000), tokens(S3, 'some-new-model', 500)],
      }),
      DAYS,
      null,
    );
    const byId = new Map(period.sessions.map((row) => [row.sessionId, row]));
    expect(byId.get(testId('s3'))).toMatchObject({
      costUsd: null,
      unpricedTokens: 500,
      tokens: 500,
    });
    expect(period.unpricedModels).toEqual(['some-new-model']);
    expect(period.totals).toMatchObject({ tokens: 600_500, unpricedTokens: 500 });
    expect(period.totals.costUsd).toBe('3');
    expect(period.models.find((m) => m.model === 'some-new-model')?.costUsd).toBeNull();
  });

  // In a zone off the hour, the first or last hour of the range starts on a
  // day outside it: its figures are real and count in the totals, but no day
  // column holds them.
  it('counts a row on a day outside the range in the totals and in no day', () => {
    const period = analyticsPeriod(
      sources({
        attention: [attention(S1, '2026-12-04', 100, 60), attention(S1, '2026-12-03', 50, 20)],
        tokens: [tokens(S1, 'claude-opus-4-5', 1000, { day: '2026-12-03' })],
      }),
      DAYS,
      null,
    );
    expect(period.totals).toMatchObject({ openSeconds: 150, attendedSeconds: 80, tokens: 1000 });
    expect(period.openByDay).toEqual([100]);
    expect(period.attendedByDay).toEqual([60]);
    expect(period.tokensByDay).toEqual([0]);
    expect(period.messagesByHour.every((messages) => messages === 0)).toBe(true);
  });

  // The busiest hour is read off this: messages of every day in the range
  // land in their clock hour, summed across sessions and models.
  it('sums the messages of the range by the clock hour they were written in', () => {
    const period = analyticsPeriod(
      sources({
        tokens: [
          tokens(S1, 'claude-opus-4-5', 10, { hourOfDay: 13, messages: 4 }),
          tokens(S3, 'claude-sonnet-4-5', 10, { hourOfDay: 13, messages: 2 }),
          tokens(S1, 'claude-opus-4-5', 10, { hourOfDay: 0, messages: 1 }),
        ],
      }),
      DAYS,
      null,
    );
    expect(period.messagesByHour).toHaveLength(24);
    expect(period.messagesByHour[13]).toBe(6);
    expect(period.messagesByHour[0]).toBe(1);
  });

  // An agent that does not say which calls failed leaves errors unknown; one
  // that does is summed, and an MCP tool names its server.
  it('sums tool calls and the errors that were reported, naming an MCP tool’s server', () => {
    const period = analyticsPeriod(
      sources({
        tools: [
          tool(S1, 'Bash', 5, 2),
          tool(S3, 'Bash', 3, null),
          tool(S1, 'mcp__github__create_issue', 1, null),
        ],
      }),
      DAYS,
      null,
    );
    expect(period.tools).toEqual([
      { source: 'sessions', tool: 'Bash', server: null, calls: 8, errors: 2 },
      {
        source: 'sessions',
        tool: 'mcp__github__create_issue',
        server: 'github',
        calls: 1,
        errors: null,
      },
    ]);
    expect(period.totals.toolCalls).toBe(9);
  });
});

const botSpend = (model: string, over: Partial<BotSpendHour> = {}): BotSpendHour => ({
  botId: testId('bot-1'),
  day: '2026-12-04',
  model,
  messages: 1,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...over,
});

describe('analyticsPeriod, exact costs', () => {
  // Three rows of $0.075 are $0.225, a half cent. Regression: summed as floats
  // they are 0.22499999999999998, and the total lost a cent when rounded.
  it('adds sessions, bots, days and models to the last digit', () => {
    // claude-opus-4-5 input is $5 per million: 15,000 tokens are $0.075.
    const period = analyticsPeriod(
      sources({
        tokens: [tokens(S1, 'claude-opus-4-5', 15_000), tokens(S2, 'claude-opus-4-5', 15_000)],
        bots: { usage: [botSpend('claude-opus-4-5', { inputTokens: 15_000 })], tools: [] },
      }),
      DAYS,
      null,
    );
    expect(period.totals.costUsd).toBe('0.225');
    expect(period.costByDay).toEqual(['0.225']);
    expect(period.bySource.sessions.costUsd).toBe('0.15');
    expect(period.models[0]).toMatchObject({ costUsd: '0.225', costByDay: ['0.225'] });
    expect(period.models[0]?.sources.bots).toEqual({
      tokens: 15_000,
      messages: 1,
      costUsd: '0.075',
    });
  });
});

describe('analyticsPeriod, by source', () => {
  const spent = {
    inputTokens: 1_000,
    outputTokens: 200,
    cacheReadTokens: 9_000,
    cacheWriteTokens: 0,
  };

  // The ledger stores a bot's fresh input, as a session counts it, so the same
  // tokens cost the same from either source. Regression: pricing a bot's input
  // with its cache reads still in it billed 9,000 cached tokens at the input rate.
  it("prices a bot's fresh input as a session's and totals both sources", () => {
    const period = analyticsPeriod(
      sources({
        tokens: [tokens(S1, 'claude-opus-4-5', 1_000, { ...spent, messages: 3 })],
        bots: { usage: [botSpend('claude-opus-4-5', { ...spent, messages: 7 })], tools: [] },
      }),
      DAYS,
      null,
    );
    const price = costOf({ model: 'claude-opus-4-5', tokens: spent });
    expect(price).not.toBeNull();
    expect(period.bySource.sessions.costUsd).toBe(String(price));
    expect(period.bySource.bots?.costUsd).toBe(String(price));
    expect(period.bySource.bots).toMatchObject({ tokens: 1_200, cacheReadTokens: 9_000 });
    expect(period.totals.tokens).toBe(2_400);
    expect(period.totals.costUsd).toBe(String(2 * (price ?? 0)));
    expect(period.tokensByDay).toEqual([2_400]);
    // Time is the sessions' alone: a bot adds spend, not attention.
    expect(period.totals.attendedSeconds).toBe(0);
  });

  // A bot's chat message and a session's model response are different units.
  // Regression: summing them made "tokens per message" a figure of neither.
  it("keeps the bots' messages beside the sessions', never in a model's message count", () => {
    const period = analyticsPeriod(
      sources({
        tokens: [tokens(S1, 'claude-opus-4-5', 100, { messages: 3 })],
        bots: {
          usage: [botSpend('claude-opus-4-5', { inputTokens: 100, messages: 7 })],
          tools: [],
        },
      }),
      DAYS,
      null,
    );
    const [model] = period.models;
    expect(model).toMatchObject({ messages: 3, sessions: 1, bots: 1, agents: ['claude-code'] });
    expect(model?.sources.bots.messages).toBe(7);
    expect(period.bySource.sessions.messages).toBe(3);
    expect(period.bySource.bots?.messages).toBe(7);
    expect(period.messagesByHour[10]).toBe(3);
  });

  // Bots have no project: a project's read is handed no bot rows, and says so
  // with a null source rather than a zero one.
  it('reads the bots as left out, not as zero, when they were not read', () => {
    const period = analyticsPeriod(
      sources({ tokens: [tokens(S1, 'claude-opus-4-5', 100)] }),
      DAYS,
      testId('web'),
    );
    expect(period.bySource.bots).toBeNull();
    expect(period.totals.tokens).toBe(100);
  });

  // A bot's tools are its own, recorded bare. Regression: merging by name put
  // a bot's `remember` and a session's tool of the same name in one row.
  it("keeps a bot's tool in its own row, under no MCP server, and counts its calls in the total", () => {
    const period = analyticsPeriod(
      sources({
        tools: [tool(S1, 'remember', 2, 0)],
        bots: { usage: [], tools: [{ tool: 'remember', calls: 5, errors: 1 }] },
      }),
      DAYS,
      null,
    );
    expect(period.tools).toEqual([
      { source: 'bots', tool: 'remember', server: null, calls: 5, errors: 1 },
      { source: 'sessions', tool: 'remember', server: null, calls: 2, errors: 0 },
    ]);
    expect(period.totals.toolCalls).toBe(7);
    expect(period.bySource.bots?.toolCalls).toBe(5);
  });

  // The cache hit rate is cache reads over all input, fresh and cached; a day
  // with no input has no rate, which is not a rate of 0.
  it('reads a model’s cache hit rate per day, and none on a day with no input', () => {
    const period = analyticsPeriod(
      sources({
        tokens: [tokens(S1, 'claude-opus-4-5', 250, { cacheReadTokens: 750 })],
      }),
      ['2026-12-04', '2026-12-05'],
      null,
    );
    expect(period.models[0]?.cacheHitByDay).toEqual([0.75, null]);
  });
});

describe('sumTotals', () => {
  // A session that only had its tab open spent no tokens and costs 0; beside
  // one whose tokens have no price, the total is unknown, not $0.
  it('reads a total as unpriced when no row with tokens had a price', () => {
    const totals = sumTotals([
      { ...row(testId('a')), tokens: 500, unpricedTokens: 500, costUsd: null },
      { ...row(testId('b')), attendedSeconds: 30 },
    ]);
    expect(totals.costUsd).toBeNull();
    expect(sumTotals([]).costUsd).toBe('0');
  });
});

describe('rollUp', () => {
  // A session can sit in two tasks: each task counts it, so tasks are never
  // summed into a total.
  it('counts a session in every group that holds it', () => {
    const groups = rollUp(
      [
        { ...row(testId('s1')), attendedSeconds: 60 },
        { ...row(testId('s2')), attendedSeconds: 30 },
      ],
      (session) => (session.sessionId === 's1' ? ['t1', 't2', 't1'] : ['t1']),
    );
    expect(groups.get('t1')).toMatchObject({ sessions: 2, attendedSeconds: 90 });
    expect(groups.get('t2')).toMatchObject({ sessions: 1, attendedSeconds: 60 });
  });
});

function row(sessionId: SessionId): AnalyticsSessionRow {
  return {
    sessionId,
    projectId: testId('web'),
    attendedSeconds: 0,
    openSeconds: 0,
    tokens: 0,
    costUsd: '0',
    unpricedTokens: 0,
    fiveHourPercent: null,
    sevenDayPercent: null,
    toolCalls: 0,
  };
}
