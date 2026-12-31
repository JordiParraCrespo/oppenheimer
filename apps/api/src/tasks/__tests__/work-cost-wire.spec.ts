import type { ProjectId, SessionId, TaskId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { wireLines } from '../../__tests__/wire-lines.spec-support';
import { sessionMeasures, type WorkEvent, workReport } from '../domain/work-analytics.policy';
import { WorkAnalyticsResponseMapper } from '../dtos/work-analytics-response.mapper';

/**
 * The Work tab's whole response, from its sessions' token counts to the JSON
 * sent. The snapshots were taken while a session's cost was a JavaScript
 * number, so they are what a reader of `v1` gets, and a cost that is a decimal
 * string inside the API still answers these bytes. What breaks them: a string
 * on the wire, a cost rounded before it is shared between tasks, or a missing
 * price read as 0.
 */

const DAYS = ['2026-12-04', '2026-12-05'];
const NO_TOKENS = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

type Spent = Parameters<typeof sessionMeasures>[1][number];
const spent = (
  sessionId: SessionId,
  projectId: ProjectId,
  model: string,
  tokens: Partial<typeof NO_TOKENS>,
): Spent => ({ sessionId, projectId, model, ...NO_TOKENS, ...tokens });

const completed = (taskId: TaskId, projectId: ProjectId, milestoneId: string | null = null) => {
  const event = (kind: string, hour: string, payload: Record<string, unknown>): WorkEvent => ({
    taskId,
    kind,
    projectId,
    milestoneId,
    actorType: 'user',
    payload,
    at: Date.parse(`2026-12-04T${hour}:00:00Z`),
    day: '2026-12-04',
  });
  return [
    taskId,
    [event('created', '09', {}), event('completed', '11', { from: 'todo', to: 'done' })],
  ] as const;
};

const respond = (input: {
  events: readonly (readonly [string, readonly WorkEvent[]])[];
  attention?: Parameters<typeof sessionMeasures>[0];
  tokens: readonly Spent[];
  links: readonly { taskId: TaskId; sessionId: SessionId; milestoneId: string | null }[];
}) => {
  const milestones = [{ id: 'milestone-1', name: 'Launch', projectId: testId<ProjectId>('web') }];
  return wireLines(
    new WorkAnalyticsResponseMapper().toResponse({
      from: '2026-12-04',
      to: '2026-12-05',
      timeZone: 'UTC',
      projectId: null,
      days: DAYS,
      weeks: ['2026-11-30'],
      openMilestones: 1,
      measuredFrom: null,
      milestones,
      report: workReport({
        from: '2026-12-04',
        to: '2026-12-05',
        days: DAYS,
        weeks: ['2026-11-30'],
        projectId: null,
        events: new Map(input.events),
        tasks: new Map(),
        retargets: [],
        milestones,
        sessions: sessionMeasures(input.attention ?? [], input.tokens),
        sessionLinks: input.links,
        measuredFrom: null,
        blockedNow: 0,
      }),
    }),
  );
};

describe('GET /plan/analytics/work, its costs on the wire', () => {
  it('answers a shared half cent, a tiny cost, no price and nothing measured as it always has', () => {
    expect(
      respond({
        events: [
          completed(testId('task-1'), testId('web'), 'milestone-1'),
          completed(testId('task-2'), testId('web')),
          completed(testId('task-3'), testId('web')),
          completed(testId('task-4'), testId('docs')),
          completed(testId('task-5'), testId('empty')),
        ],
        attention: [{ sessionId: testId('idle'), projectId: testId('idle'), attendedSeconds: 30 }],
        tokens: [
          // $0.05, $0.05 and $0.005 over the project's three tasks: $0.035 each, a half cent.
          spent(testId('s1'), testId('web'), 'claude-opus-4-5', { inputTokens: 10_000 }),
          spent(testId('s2'), testId('web'), 'claude-opus-4-5', { inputTokens: 10_000 }),
          spent(testId('s3'), testId('web'), 'claude-opus-4-5', { inputTokens: 1_000 }),
          spent(testId('s3'), testId('web'), 'gpt-5.3-codex-spark', { outputTokens: 5 }),
          spent(testId('s4'), testId('docs'), 'gpt-5.3-codex-spark', { inputTokens: 100 }),
          // $0.00000001.
          spent(testId('s5'), testId('tiny'), 'claude-haiku-5-5', { cacheReadTokens: 1 }),
        ],
        links: [
          { taskId: testId('task-1'), sessionId: testId('s1'), milestoneId: 'milestone-1' },
          { taskId: testId('task-2'), sessionId: testId('s2'), milestoneId: null },
          { taskId: testId('task-3'), sessionId: testId('s3'), milestoneId: null },
          { taskId: testId('task-4'), sessionId: testId('s4'), milestoneId: null },
        ],
      }),
    ).toMatchInlineSnapshot(`
      "from: "2026-12-04"
      to: "2026-12-05"
      timeZone: "UTC"
      projectId: null
      days: ["2026-12-04","2026-12-05"]
      weeks: ["2026-11-30"]
      openMilestones: 1
      tiles: {"completed":5,"created":5,"cycleTime":{"medianHours":2,"p75Hours":2,"count":5},"reopened":0,"blockedNow":0,"onTime":{"onTime":0,"withDueDate":0},"doneByAgents":0,"costPerCompleted":{"costUsd":0.02,"reason":null}}
      createdByDay: [5,0]
      completedByPersonByDay: [5,0]
      completedByAgentByDay: [0,0]
      stages:
        {"weekStart":"2026-11-30","todo":2,"doing":null,"review":null,"moves":5}
      todoMeasuredFrom: null
      todo:
        {"day":"2026-12-04","planned":null,"done":null}
        {"day":"2026-12-05","planned":null,"done":null}
      projects:
        {"id":"web","name":null,"projectId":null,"completed":3,"cycleTime":{"medianHours":2,"p75Hours":2,"count":3},"reopened":0,"slipped":0,"attendedSeconds":0,"tokens":21005,"costUsd":0.11,"costPerCompletedUsd":0.04}
        {"id":"docs","name":null,"projectId":null,"completed":1,"cycleTime":{"medianHours":2,"p75Hours":2,"count":1},"reopened":0,"slipped":0,"attendedSeconds":0,"tokens":100,"costUsd":null,"costPerCompletedUsd":null}
        {"id":"empty","name":null,"projectId":null,"completed":1,"cycleTime":{"medianHours":2,"p75Hours":2,"count":1},"reopened":0,"slipped":0,"attendedSeconds":0,"tokens":0,"costUsd":null,"costPerCompletedUsd":null}
        {"id":"idle","name":null,"projectId":null,"completed":0,"cycleTime":{"medianHours":null,"p75Hours":null,"count":0},"reopened":0,"slipped":0,"attendedSeconds":30,"tokens":0,"costUsd":null,"costPerCompletedUsd":null}
        {"id":"tiny","name":null,"projectId":null,"completed":0,"cycleTime":{"medianHours":null,"p75Hours":null,"count":0},"reopened":0,"slipped":0,"attendedSeconds":0,"tokens":1,"costUsd":0,"costPerCompletedUsd":null}
      milestoneRows:
        {"id":"milestone-1","name":"Launch","projectId":"web","completed":1,"cycleTime":{"medianHours":2,"p75Hours":2,"count":1},"reopened":0,"slipped":0,"attendedSeconds":0,"tokens":10000,"costUsd":0.05,"costPerCompletedUsd":0.05}"
    `);
  });

  it('answers a task whose sessions had no price with null and why', () => {
    expect(
      respond({
        events: [completed(testId('task-1'), testId('docs'))],
        tokens: [spent(testId('s1'), testId('docs'), 'gpt-5.3-codex-spark', { inputTokens: 100 })],
        links: [{ taskId: testId('task-1'), sessionId: testId('s1'), milestoneId: null }],
      }),
    ).toMatchInlineSnapshot(`
      "from: "2026-12-04"
      to: "2026-12-05"
      timeZone: "UTC"
      projectId: null
      days: ["2026-12-04","2026-12-05"]
      weeks: ["2026-11-30"]
      openMilestones: 1
      tiles: {"completed":1,"created":1,"cycleTime":{"medianHours":2,"p75Hours":2,"count":1},"reopened":0,"blockedNow":0,"onTime":{"onTime":0,"withDueDate":0},"doneByAgents":0,"costPerCompleted":{"costUsd":null,"reason":"no_price"}}
      createdByDay: [1,0]
      completedByPersonByDay: [1,0]
      completedByAgentByDay: [0,0]
      stages:
        {"weekStart":"2026-11-30","todo":2,"doing":null,"review":null,"moves":1}
      todoMeasuredFrom: null
      todo:
        {"day":"2026-12-04","planned":null,"done":null}
        {"day":"2026-12-05","planned":null,"done":null}
      projects:
        {"id":"docs","name":null,"projectId":null,"completed":1,"cycleTime":{"medianHours":2,"p75Hours":2,"count":1},"reopened":0,"slipped":0,"attendedSeconds":0,"tokens":100,"costUsd":null,"costPerCompletedUsd":null}
      milestoneRows: []"
    `);
  });

  // $134,217,728.00499999 rounds down as a decimal and up as the number the
  // API has always read it as, 134217728.005; the answer stays the number's.
  it('answers a cost past what a double holds with the cents of the double', () => {
    expect(
      respond({
        events: [completed(testId('task-1'), testId('web'))],
        tokens: [
          spent(testId('s1'), testId('web'), 'claude-opus-4-5', {
            outputTokens: 5_368_709_120_199,
          }),
          spent(testId('s1'), testId('web'), 'claude-haiku-5-5', { cacheReadTokens: 2_499 }),
        ],
        links: [{ taskId: testId('task-1'), sessionId: testId('s1'), milestoneId: null }],
      }),
    ).toMatchInlineSnapshot(`
      "from: "2026-12-04"
      to: "2026-12-05"
      timeZone: "UTC"
      projectId: null
      days: ["2026-12-04","2026-12-05"]
      weeks: ["2026-11-30"]
      openMilestones: 1
      tiles: {"completed":1,"created":1,"cycleTime":{"medianHours":2,"p75Hours":2,"count":1},"reopened":0,"blockedNow":0,"onTime":{"onTime":0,"withDueDate":0},"doneByAgents":0,"costPerCompleted":{"costUsd":134217728.01,"reason":null}}
      createdByDay: [1,0]
      completedByPersonByDay: [1,0]
      completedByAgentByDay: [0,0]
      stages:
        {"weekStart":"2026-11-30","todo":2,"doing":null,"review":null,"moves":1}
      todoMeasuredFrom: null
      todo:
        {"day":"2026-12-04","planned":null,"done":null}
        {"day":"2026-12-05","planned":null,"done":null}
      projects:
        {"id":"web","name":null,"projectId":null,"completed":1,"cycleTime":{"medianHours":2,"p75Hours":2,"count":1},"reopened":0,"slipped":0,"attendedSeconds":0,"tokens":5368709122698,"costUsd":134217728.01,"costPerCompletedUsd":134217728.01}
      milestoneRows: []"
    `);
  });

  // Two sessions of exactly $26,305,960.765 together, a half cent the numbers
  // they are read as miss: the answer stays the cents of those numbers.
  it('answers a sum past what a double holds with the cents of the doubles', () => {
    const haiku = (sessionId: SessionId, outputTokens: number, cacheReadTokens: number) =>
      spent(sessionId, testId('web'), 'claude-haiku-5-5', {
        outputTokens,
        cacheReadTokens,
        cacheWriteTokens: 1,
      });
    expect(
      respond({
        events: [completed(testId('task-1'), testId('web'))],
        tokens: [
          haiku(testId('s1'), 39_800_258_613_082, 23),
          haiku(testId('s2'), 12_811_662_916_917, 2),
        ],
        links: [
          { taskId: testId('task-1'), sessionId: testId('s1'), milestoneId: null },
          { taskId: testId('task-1'), sessionId: testId('s2'), milestoneId: null },
        ],
      }),
    ).toMatchInlineSnapshot(`
      "from: "2026-12-04"
      to: "2026-12-05"
      timeZone: "UTC"
      projectId: null
      days: ["2026-12-04","2026-12-05"]
      weeks: ["2026-11-30"]
      openMilestones: 1
      tiles: {"completed":1,"created":1,"cycleTime":{"medianHours":2,"p75Hours":2,"count":1},"reopened":0,"blockedNow":0,"onTime":{"onTime":0,"withDueDate":0},"doneByAgents":0,"costPerCompleted":{"costUsd":26305960.76,"reason":null}}
      createdByDay: [1,0]
      completedByPersonByDay: [1,0]
      completedByAgentByDay: [0,0]
      stages:
        {"weekStart":"2026-11-30","todo":2,"doing":null,"review":null,"moves":1}
      todoMeasuredFrom: null
      todo:
        {"day":"2026-12-04","planned":null,"done":null}
        {"day":"2026-12-05","planned":null,"done":null}
      projects:
        {"id":"web","name":null,"projectId":null,"completed":1,"cycleTime":{"medianHours":2,"p75Hours":2,"count":1},"reopened":0,"slipped":0,"attendedSeconds":0,"tokens":52611921530026,"costUsd":26305960.76,"costPerCompletedUsd":26305960.76}
      milestoneRows: []"
    `);
  });
});
