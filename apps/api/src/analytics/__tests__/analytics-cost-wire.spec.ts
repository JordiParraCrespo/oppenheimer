import type {
  AnalyticsBreakdownGroup,
  BotId,
  HostId,
  ProjectId,
  SessionId,
  TaskId,
} from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { wireLines } from '../../__tests__/wire-lines.spec-support';
import type { SessionActivityRow } from '../../sessions/domain/activity/session-activity.policy';
import { breakdownPage, breakdownRows } from '../domain/analytics-breakdown.policy';
import {
  type AnalyticsSources,
  type AttentionDay,
  analyticsPeriod,
  type BotSpendHour,
  type TokenHour,
} from '../domain/analytics-report.policy';
import { type BotTabUsage, botTab } from '../domain/bot-tab.policy';
import { sessionTabBreakdown, sessionTabRows } from '../domain/session-tab.policy';
import { AnalyticsResponseMapper } from '../dtos/analytics-response.mapper';

/**
 * Whole Analytics responses, from token counts to the JSON sent. The snapshots
 * were taken while every cost was a JavaScript number from `CostTally` on, so
 * they are what a reader of `v1` gets, and a cost that is a decimal string
 * inside the API still answers these bytes. What breaks them: a string on the
 * wire, a cost rounded before it is summed, a missing price read as 0, or rows
 * in another order.
 */

const DAYS = ['2026-12-04', '2026-12-05'];
const RANGE = { from: '2026-12-04', to: '2026-12-05', timeZone: 'UTC', projectId: null };
const NO_TOKENS = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

const inProject = (sessionId: SessionId, projectId: ProjectId) => ({
  sessionId,
  projectId,
  hostId: testId<HostId>('host-a'),
  agent: 'claude-code',
});
const HALF = inProject(testId('half-cent'), testId('web'));
const TINY = inProject(testId('tiny'), testId('web'));
const TINIER = inProject(testId('tinier'), testId('web'));
const MIXED = inProject(testId('mixed'), testId('mobile'));
const UNPRICED = inProject(testId('unpriced'), testId('docs'));
const IDLE = inProject(testId('idle'), testId('docs'));
const LARGE = inProject(testId('large'), testId('big'));
const LARGER = inProject(testId('large-too'), testId('big'));
const TIED_A = inProject(testId('tied-a'), testId('tied'));
const TIED_B = inProject(testId('tied-b'), testId('tied'));

const spent = (
  session: typeof HALF,
  model: string,
  tokens: Partial<typeof NO_TOKENS>,
  day = '2026-12-04',
): TokenHour => ({
  ...session,
  hourStart: Date.parse(`${day}T10:00:00Z`),
  day,
  hourOfDay: 10,
  model,
  messages: 1,
  ...NO_TOKENS,
  ...tokens,
});

const botSpent = (
  model: string,
  tokens: Partial<typeof NO_TOKENS>,
  day = '2026-12-04',
): BotSpendHour => ({ botId: testId('bot-1'), day, model, messages: 1, ...NO_TOKENS, ...tokens });

const opened = (session: typeof HALF, seconds: number): AttentionDay => ({
  ...session,
  day: '2026-12-04',
  openSeconds: seconds,
  attendedSeconds: seconds,
});

const sources = (over: Partial<AnalyticsSources>): AnalyticsSources => ({
  attention: [],
  tokens: [],
  tools: [],
  readings: [],
  bots: null,
  start: Date.parse('2026-12-04T00:00:00Z'),
  end: Date.parse('2026-12-06T00:00:00Z'),
  ...over,
});

/** Half cents, costs far under one, a model with no price, a session with no tokens, and bots. */
const EVERYDAY = sources({
  attention: [opened(IDLE, 30), opened(UNPRICED, 60)],
  tokens: [
    // $0.075 each: three of them are $0.225, a half cent.
    spent(HALF, 'claude-opus-4-5', { inputTokens: 15_000 }),
    spent(HALF, 'claude-opus-4-5', { inputTokens: 15_000 }, '2026-12-05'),
    // $0.00000001 and $0.00000033: apart in the order, both 0 in cents.
    spent(TINIER, 'claude-haiku-5-5', { cacheReadTokens: 1 }),
    spent(TINY, 'claude-haiku-5-5', { inputTokens: 3, cacheReadTokens: 3 }),
    spent(MIXED, 'claude-sonnet-4-5', { outputTokens: 67_000, cacheWriteTokens: 1 }),
    spent(MIXED, 'gpt-5.3-codex-spark', { inputTokens: 10, outputTokens: 5 }),
    spent(UNPRICED, 'gpt-5.3-codex-spark', { inputTokens: 100, outputTokens: 50 }),
  ],
  bots: {
    usage: [
      botSpent('claude-opus-4-5', { inputTokens: 15_000 }),
      botSpent('some-new-model', { outputTokens: 7 }, '2026-12-05'),
    ],
    tools: [{ tool: 'remember', calls: 2, errors: 1 }],
  },
});

/** A range where nothing that spent tokens has a price. */
const NO_PRICE = sources({
  attention: [opened(IDLE, 30)],
  tokens: [spent(UNPRICED, 'gpt-5.3-codex-spark', { inputTokens: 100 })],
  bots: { usage: [], tools: [] },
});

/**
 * A session of exactly $134,217,728.00499999: past the 15 digits a double is
 * sure to keep, and the double nearest it prints as 134217728.005.
 */
const PAST_DOUBLE = sources({
  tokens: [
    spent(LARGE, 'claude-opus-4-5', { outputTokens: 5_368_709_120_199 }),
    spent(LARGE, 'claude-haiku-5-5', { cacheReadTokens: 2_499 }),
    spent(HALF, 'claude-haiku-5-5', { cacheReadTokens: 2 ** 53 }, '2026-12-05'),
  ],
});

/**
 * $19,900,129.306541355 and $6,405,831.458458645: exactly $26,305,960.765, a
 * half cent, but the first is a digit longer than a double keeps. Beside them,
 * two sessions a hundred-millionth of a dollar apart that are one double.
 */
const SUMS_PAST_DOUBLE = sources({
  tokens: [
    spent(LARGE, 'claude-haiku-5-5', {
      outputTokens: 39_800_258_613_082,
      cacheReadTokens: 23,
      cacheWriteTokens: 1,
    }),
    spent(LARGER, 'claude-haiku-5-5', {
      outputTokens: 12_811_662_916_917,
      cacheReadTokens: 2,
      cacheWriteTokens: 1,
    }),
    spent(TIED_A, 'claude-haiku-5-5', { cacheReadTokens: 9_007_199_254_740_984 }),
    spent(TIED_B, 'claude-haiku-5-5', { cacheReadTokens: 9_007_199_254_740_985 }),
  ],
});

const overview = (current: AnalyticsSources, previous: AnalyticsSources | null) =>
  wireLines(
    new AnalyticsResponseMapper().toResponse({
      range: RANGE,
      botsLeftOut: false,
      days: DAYS,
      period: analyticsPeriod(current, DAYS, null),
      previous: previous
        ? {
            from: '2026-12-02',
            to: '2026-12-03',
            period: analyticsPeriod(previous, ['2026-12-02', '2026-12-03'], null),
          }
        : null,
    }),
  );

const TASKS_OF = new Map<SessionId, TaskId[]>([
  [testId('half-cent'), [testId('task-1'), testId('task-2')]],
  [testId('mixed'), [testId('task-2')]],
  [testId('unpriced'), [testId('task-3')]],
]);
const named = {
  labels: [],
  taskTitles: new Map([
    ['task-1', 'One'],
    ['task-2', 'Two'],
    ['task-3', 'Three'],
  ]),
};

const breakdown = (group: AnalyticsBreakdownGroup, read: AnalyticsSources) => {
  const { sessions } = analyticsPeriod(read, DAYS, null);
  return wireLines(
    new AnalyticsResponseMapper().toBreakdownResponse({
      ...named,
      group,
      page: breakdownPage(breakdownRows(group, sessions, TASKS_OF), 1, 25),
    }),
  );
};

const active = (sessionId: SessionId, projectId: ProjectId): SessionActivityRow => ({
  sessionId,
  projectId,
  hostId: testId('host-a'),
  agent: 'claude-code',
  place: 'worktree',
  origin: 'person',
  started: true,
  failedStarts: 0,
  restarts: 0,
  pulls: [],
  durationSeconds: 60,
  workingSeconds: 10,
  blockedSeconds: 5,
  idleSeconds: 0,
});

const sessionsTable = (group: AnalyticsBreakdownGroup, read: AnalyticsSources) => {
  const { sessions } = analyticsPeriod(read, DAYS, null);
  const rows = sessionTabRows(
    [
      ...sessions.map((row) => active(row.sessionId, row.projectId)),
      active(testId('not-metered'), testId('cloud')),
    ],
    sessions,
    TASKS_OF,
  );
  return wireLines(
    new AnalyticsResponseMapper().toSessionBreakdownResponse({
      ...named,
      group,
      page: breakdownPage(sessionTabBreakdown(group, rows), 1, 25),
    }),
  );
};

describe('GET /analytics, its costs on the wire', () => {
  it('answers half cents, tiny costs, no price and no tokens as it always has', () => {
    expect(overview(EVERYDAY, NO_PRICE)).toMatchInlineSnapshot(`
      "from: "2026-12-04"
      to: "2026-12-05"
      timeZone: "UTC"
      projectId: null
      days: ["2026-12-04","2026-12-05"]
      totals: {"attendedSeconds":90,"openSeconds":90,"tokens":112175,"costUsd":1.23,"unpricedTokens":172,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":2}
      botsLeftOut: false
      bySource: {"sessions":{"tokens":97168,"inputTokens":30113,"outputTokens":67055,"cacheReadTokens":4,"cacheWriteTokens":1,"unpricedTokens":165,"messages":7,"toolCalls":0,"tokensByDay":[82168,15000],"costUsd":1.16,"costByDay":[1.08,0.08]},"bots":{"tokens":15007,"inputTokens":15000,"outputTokens":7,"cacheReadTokens":0,"cacheWriteTokens":0,"unpricedTokens":7,"messages":2,"toolCalls":2,"tokensByDay":[15000,7],"costUsd":0.08,"costByDay":[0.08,0]}}
      openByDay: [90,0]
      attendedByDay: [90,0]
      tokensByDay: [97168,15007]
      costByDay: [1.16,0.08]
      messagesByHour: [0,0,0,0,0,0,0,0,0,0,7,0,0,0,0,0,0,0,0,0,0,0,0,0]
      unpricedModels: ["gpt-5.3-codex-spark","some-new-model"]
      models:
        {"model":"claude-sonnet-4-5","inputTokens":0,"outputTokens":67000,"cacheReadTokens":0,"cacheWriteTokens":1,"tokens":67000,"tokensByDay":[67000,0],"messages":1,"costUsd":1.01,"costByDay":[1.01,0],"sources":{"sessions":{"tokens":67000,"messages":1,"costUsd":1.01},"bots":{"tokens":0,"messages":0,"costUsd":null}},"cacheHitByDay":[0,null],"sessions":1,"agents":["claude-code"],"bots":0}
        {"model":"claude-opus-4-5","inputTokens":45000,"outputTokens":0,"cacheReadTokens":0,"cacheWriteTokens":0,"tokens":45000,"tokensByDay":[30000,15000],"messages":2,"costUsd":0.23,"costByDay":[0.15,0.08],"sources":{"sessions":{"tokens":30000,"messages":2,"costUsd":0.15},"bots":{"tokens":15000,"messages":1,"costUsd":0.08}},"cacheHitByDay":[0,0],"sessions":1,"agents":["claude-code"],"bots":1}
        {"model":"gpt-5.3-codex-spark","inputTokens":110,"outputTokens":55,"cacheReadTokens":0,"cacheWriteTokens":0,"tokens":165,"tokensByDay":[165,0],"messages":2,"costUsd":null,"costByDay":[0,0],"sources":{"sessions":{"tokens":165,"messages":2,"costUsd":null},"bots":{"tokens":0,"messages":0,"costUsd":null}},"cacheHitByDay":[0,null],"sessions":2,"agents":["claude-code"],"bots":0}
        {"model":"some-new-model","inputTokens":0,"outputTokens":7,"cacheReadTokens":0,"cacheWriteTokens":0,"tokens":7,"tokensByDay":[0,7],"messages":0,"costUsd":null,"costByDay":[0,0],"sources":{"sessions":{"tokens":0,"messages":0,"costUsd":null},"bots":{"tokens":7,"messages":1,"costUsd":null}},"cacheHitByDay":[null,null],"sessions":0,"agents":[],"bots":1}
        {"model":"claude-haiku-5-5","inputTokens":3,"outputTokens":0,"cacheReadTokens":4,"cacheWriteTokens":0,"tokens":3,"tokensByDay":[3,0],"messages":2,"costUsd":0,"costByDay":[0,0],"sources":{"sessions":{"tokens":3,"messages":2,"costUsd":0},"bots":{"tokens":0,"messages":0,"costUsd":null}},"cacheHitByDay":[0.5714,null],"sessions":2,"agents":["claude-code"],"bots":0}
      tools:
        {"source":"bots","tool":"remember","server":null,"calls":2,"errors":1,"previousCalls":0}
      previous: {"attendedSeconds":30,"openSeconds":30,"tokens":100,"costUsd":null,"unpricedTokens":100,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0}
      previousFrom: "2026-12-02"
      previousTo: "2026-12-03""
    `);
  });

  it('answers a range that spent nothing as 0, not null', () => {
    expect(overview(sources({}), null)).toMatchInlineSnapshot(`
      "from: "2026-12-04"
      to: "2026-12-05"
      timeZone: "UTC"
      projectId: null
      days: ["2026-12-04","2026-12-05"]
      totals: {"attendedSeconds":0,"openSeconds":0,"tokens":0,"costUsd":0,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0}
      botsLeftOut: false
      bySource: {"sessions":{"tokens":0,"inputTokens":0,"outputTokens":0,"cacheReadTokens":0,"cacheWriteTokens":0,"unpricedTokens":0,"messages":0,"toolCalls":0,"tokensByDay":[0,0],"costUsd":0,"costByDay":[0,0]},"bots":null}
      openByDay: [0,0]
      attendedByDay: [0,0]
      tokensByDay: [0,0]
      costByDay: [0,0]
      messagesByHour: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]
      unpricedModels: []
      models: []
      tools: []
      previous: null
      previousFrom: null
      previousTo: null"
    `);
  });

  // Rounded on the exact decimal, the first day would be 134217728. The answer
  // has always been the cents of the number, 134217728.01, so it stays.
  it('answers a cost past what a double holds with the cents of the double', () => {
    expect(overview(PAST_DOUBLE, null)).toMatchInlineSnapshot(`
      "from: "2026-12-04"
      to: "2026-12-05"
      timeZone: "UTC"
      projectId: null
      days: ["2026-12-04","2026-12-05"]
      totals: {"attendedSeconds":0,"openSeconds":0,"tokens":5368709120199,"costUsd":224289720.55,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0}
      botsLeftOut: false
      bySource: {"sessions":{"tokens":5368709120199,"inputTokens":0,"outputTokens":5368709120199,"cacheReadTokens":9007199254743492,"cacheWriteTokens":0,"unpricedTokens":0,"messages":3,"toolCalls":0,"tokensByDay":[5368709120199,0],"costUsd":224289720.55,"costByDay":[134217728.01,90071992.55]},"bots":null}
      openByDay: [0,0]
      attendedByDay: [0,0]
      tokensByDay: [5368709120199,0]
      costByDay: [134217728.01,90071992.55]
      messagesByHour: [0,0,0,0,0,0,0,0,0,0,3,0,0,0,0,0,0,0,0,0,0,0,0,0]
      unpricedModels: []
      models:
        {"model":"claude-opus-4-5","inputTokens":0,"outputTokens":5368709120199,"cacheReadTokens":0,"cacheWriteTokens":0,"tokens":5368709120199,"tokensByDay":[5368709120199,0],"messages":1,"costUsd":134217728,"costByDay":[134217728,0],"sources":{"sessions":{"tokens":5368709120199,"messages":1,"costUsd":134217728},"bots":{"tokens":0,"messages":0,"costUsd":null}},"cacheHitByDay":[null,null],"sessions":1,"agents":["claude-code"],"bots":0}
        {"model":"claude-haiku-5-5","inputTokens":0,"outputTokens":0,"cacheReadTokens":9007199254743492,"cacheWriteTokens":0,"tokens":0,"tokensByDay":[0,0],"messages":2,"costUsd":90071992.55,"costByDay":[0,90071992.55],"sources":{"sessions":{"tokens":0,"messages":2,"costUsd":90071992.55},"bots":{"tokens":0,"messages":0,"costUsd":null}},"cacheHitByDay":[1,1],"sessions":2,"agents":["claude-code"],"bots":0}
      tools: []
      previous: null
      previousFrom: null
      previousTo: null"
    `);
  });
});

describe('GET /analytics/breakdown, its costs on the wire', () => {
  it('answers sessions, most expensive first where attention ties', () => {
    expect(breakdown('sessions', EVERYDAY)).toMatchInlineSnapshot(`
      "data:
        {"attendedSeconds":60,"openSeconds":60,"tokens":150,"costUsd":null,"unpricedTokens":150,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"unpriced","name":"","projectId":"docs","sessions":1}
        {"attendedSeconds":30,"openSeconds":30,"tokens":0,"costUsd":0,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"idle","name":"","projectId":"docs","sessions":1}
        {"attendedSeconds":0,"openSeconds":0,"tokens":67015,"costUsd":1.01,"unpricedTokens":15,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"mixed","name":"","projectId":"mobile","sessions":1}
        {"attendedSeconds":0,"openSeconds":0,"tokens":30000,"costUsd":0.15,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"half-cent","name":"","projectId":"web","sessions":1}
        {"attendedSeconds":0,"openSeconds":0,"tokens":3,"costUsd":0,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"tiny","name":"","projectId":"web","sessions":1}
        {"attendedSeconds":0,"openSeconds":0,"tokens":0,"costUsd":0,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"tinier","name":"","projectId":"web","sessions":1}
      meta: {"total":6,"page":1,"limit":25,"totalPages":1}"
    `);
  });

  it('answers projects and tasks as the sum of their sessions', () => {
    expect(breakdown('projects', EVERYDAY)).toMatchInlineSnapshot(`
      "data:
        {"attendedSeconds":90,"openSeconds":90,"tokens":150,"costUsd":null,"unpricedTokens":150,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"docs","name":null,"projectId":"docs","sessions":2}
        {"attendedSeconds":0,"openSeconds":0,"tokens":67015,"costUsd":1.01,"unpricedTokens":15,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"mobile","name":null,"projectId":"mobile","sessions":1}
        {"attendedSeconds":0,"openSeconds":0,"tokens":30003,"costUsd":0.15,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"web","name":null,"projectId":"web","sessions":3}
      meta: {"total":3,"page":1,"limit":25,"totalPages":1}"
    `);
    expect(breakdown('tasks', EVERYDAY)).toMatchInlineSnapshot(`
      "data:
        {"attendedSeconds":60,"openSeconds":60,"tokens":150,"costUsd":null,"unpricedTokens":150,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"task-3","name":"Three","projectId":null,"sessions":1}
        {"attendedSeconds":0,"openSeconds":0,"tokens":97015,"costUsd":1.16,"unpricedTokens":15,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"task-2","name":"Two","projectId":null,"sessions":2}
        {"attendedSeconds":0,"openSeconds":0,"tokens":30000,"costUsd":0.15,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"task-1","name":"One","projectId":null,"sessions":1}
      meta: {"total":3,"page":1,"limit":25,"totalPages":1}"
    `);
  });

  // Summed and ordered as decimals, the project would be a cent more and
  // tied-b would come before tied-a. A v1 figure does not move.
  it('answers sums and an order past what a double holds as it always has', () => {
    expect(breakdown('projects', SUMS_PAST_DOUBLE)).toMatchInlineSnapshot(`
      "data:
        {"attendedSeconds":0,"openSeconds":0,"tokens":0,"costUsd":180143985.09,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"tied","name":null,"projectId":"tied","sessions":2}
        {"attendedSeconds":0,"openSeconds":0,"tokens":52611921529999,"costUsd":26305960.76,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"big","name":null,"projectId":"big","sessions":2}
      meta: {"total":2,"page":1,"limit":25,"totalPages":1}"
    `);
    expect(breakdown('sessions', SUMS_PAST_DOUBLE)).toMatchInlineSnapshot(`
      "data:
        {"attendedSeconds":0,"openSeconds":0,"tokens":0,"costUsd":90071992.55,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"tied-a","name":"","projectId":"tied","sessions":1}
        {"attendedSeconds":0,"openSeconds":0,"tokens":0,"costUsd":90071992.55,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"tied-b","name":"","projectId":"tied","sessions":1}
        {"attendedSeconds":0,"openSeconds":0,"tokens":39800258613082,"costUsd":19900129.31,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"large","name":"","projectId":"big","sessions":1}
        {"attendedSeconds":0,"openSeconds":0,"tokens":12811662916917,"costUsd":6405831.46,"unpricedTokens":0,"fiveHourPercent":null,"sevenDayPercent":null,"toolCalls":0,"id":"large-too","name":"","projectId":"big","sessions":1}
      meta: {"total":4,"page":1,"limit":25,"totalPages":1}"
    `);
    expect(sessionsTable('projects', SUMS_PAST_DOUBLE)).toMatchInlineSnapshot(`
      "data:
        {"durationSeconds":120,"workingSeconds":20,"blockedSeconds":10,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":26305960.76,"id":"big","name":null,"projectId":"big","sessions":2}
        {"durationSeconds":120,"workingSeconds":20,"blockedSeconds":10,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":null,"id":"tied","name":null,"projectId":"tied","sessions":2}
        {"durationSeconds":60,"workingSeconds":10,"blockedSeconds":5,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":null,"id":"cloud","name":null,"projectId":"cloud","sessions":1}
      meta: {"total":3,"page":1,"limit":25,"totalPages":1}"
    `);
  });
});

describe('GET /analytics/sessions/breakdown, its costs on the wire', () => {
  it('answers sessions, and null for one the meter never saw', () => {
    expect(sessionsTable('sessions', EVERYDAY)).toMatchInlineSnapshot(`
      "data:
        {"durationSeconds":60,"workingSeconds":10,"blockedSeconds":5,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":0.15,"id":"half-cent","name":"","projectId":"web","sessions":1}
        {"durationSeconds":60,"workingSeconds":10,"blockedSeconds":5,"restarts":0,"pullsFollowed":0,"attendedSeconds":30,"costUsd":null,"id":"idle","name":"","projectId":"docs","sessions":1}
        {"durationSeconds":60,"workingSeconds":10,"blockedSeconds":5,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":1.01,"id":"mixed","name":"","projectId":"mobile","sessions":1}
        {"durationSeconds":60,"workingSeconds":10,"blockedSeconds":5,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":null,"id":"not-metered","name":"","projectId":"cloud","sessions":1}
        {"durationSeconds":60,"workingSeconds":10,"blockedSeconds":5,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":null,"id":"tinier","name":"","projectId":"web","sessions":1}
        {"durationSeconds":60,"workingSeconds":10,"blockedSeconds":5,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":0,"id":"tiny","name":"","projectId":"web","sessions":1}
        {"durationSeconds":60,"workingSeconds":10,"blockedSeconds":5,"restarts":0,"pullsFollowed":0,"attendedSeconds":60,"costUsd":null,"id":"unpriced","name":"","projectId":"docs","sessions":1}
      meta: {"total":7,"page":1,"limit":25,"totalPages":1}"
    `);
  });

  it('answers projects and tasks as the sum of their sessions', () => {
    expect(sessionsTable('projects', EVERYDAY)).toMatchInlineSnapshot(`
      "data:
        {"durationSeconds":180,"workingSeconds":30,"blockedSeconds":15,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":0.15,"id":"web","name":null,"projectId":"web","sessions":3}
        {"durationSeconds":120,"workingSeconds":20,"blockedSeconds":10,"restarts":0,"pullsFollowed":0,"attendedSeconds":90,"costUsd":null,"id":"docs","name":null,"projectId":"docs","sessions":2}
        {"durationSeconds":60,"workingSeconds":10,"blockedSeconds":5,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":null,"id":"cloud","name":null,"projectId":"cloud","sessions":1}
        {"durationSeconds":60,"workingSeconds":10,"blockedSeconds":5,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":1.01,"id":"mobile","name":null,"projectId":"mobile","sessions":1}
      meta: {"total":4,"page":1,"limit":25,"totalPages":1}"
    `);
    expect(sessionsTable('tasks', EVERYDAY)).toMatchInlineSnapshot(`
      "data:
        {"durationSeconds":120,"workingSeconds":20,"blockedSeconds":10,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":1.16,"id":"task-2","name":"Two","projectId":null,"sessions":2}
        {"durationSeconds":60,"workingSeconds":10,"blockedSeconds":5,"restarts":0,"pullsFollowed":0,"attendedSeconds":0,"costUsd":0.15,"id":"task-1","name":"One","projectId":null,"sessions":1}
        {"durationSeconds":60,"workingSeconds":10,"blockedSeconds":5,"restarts":0,"pullsFollowed":0,"attendedSeconds":60,"costUsd":null,"id":"task-3","name":"Three","projectId":null,"sessions":1}
      meta: {"total":3,"page":1,"limit":25,"totalPages":1}"
    `);
  });
});

describe('GET /analytics/bots, its costs on the wire', () => {
  const hour = (botId: BotId, model: string, tokens: Partial<typeof NO_TOKENS>): BotTabUsage => ({
    botId,
    day: '2026-12-04',
    origin: 'message',
    status: 'completed',
    failure: null,
    model,
    turns: 1,
    ...NO_TOKENS,
    ...tokens,
  });

  // The one Analytics cost that is sent unrounded.
  it('answers exact sums, unrounded, and null where nothing had a price', () => {
    const { totals, rows } = botTab({
      days: DAYS,
      bots: new Map([['tiny', 'Feynman']]),
      usage: [
        hour(testId('tiny'), 'claude-haiku-5-5', { inputTokens: 3, cacheReadTokens: 3 }),
        hour(testId('large'), 'claude-haiku-5-5', { cacheReadTokens: 2 ** 53 }),
        hour(testId('unpriced'), 'some-new-model', { outputTokens: 5 }),
        hour(testId('free'), 'claude-haiku-5-5', {}),
      ],
      tools: [],
      turnTimes: [],
      decisions: {
        range: { asked: 0, approved: 0, decided: 0, medianDecideMs: null, p75DecideMs: null },
        byTool: [],
      },
      goals: [],
      runs: [],
      artifacts: 0,
      allowable: new Set(),
    });
    expect(wireLines({ totals, rows })).toMatchInlineSnapshot(`
      "totals: {"turns":4,"completed":4,"cancelled":0,"failed":0,"endedWell":1,"tokens":9007199254741004,"costUsd":90071992.54741026,"unpricedTokens":5,"unpricedModels":["some-new-model"],"toolCalls":0,"toolErrors":0,"approvalsAsked":0,"approvalsApproved":0,"questionsAsked":0,"decided":0,"decideMedianMs":null,"decideP75Ms":null,"goalsEnded":0,"goalsMet":0,"automationRuns":0,"automationRunsSkipped":0,"automationRunsFailed":0,"artifactsKept":0}
      rows:
        {"botId":"large","name":null,"turns":1,"completed":1,"endedWell":1,"tokens":9007199254740992,"costUsd":90071992.54740992,"unpricedTokens":0,"toolCalls":0,"asked":0,"turnMedianMs":null,"turnP75Ms":null}
        {"botId":"tiny","name":"Feynman","turns":1,"completed":1,"endedWell":1,"tokens":6,"costUsd":3.3e-7,"unpricedTokens":0,"toolCalls":0,"asked":0,"turnMedianMs":null,"turnP75Ms":null}
        {"botId":"unpriced","name":null,"turns":1,"completed":1,"endedWell":1,"tokens":5,"costUsd":null,"unpricedTokens":5,"toolCalls":0,"asked":0,"turnMedianMs":null,"turnP75Ms":null}
        {"botId":"free","name":null,"turns":1,"completed":1,"endedWell":1,"tokens":0,"costUsd":0,"unpricedTokens":0,"toolCalls":0,"asked":0,"turnMedianMs":null,"turnP75Ms":null}"
    `);
  });
});
