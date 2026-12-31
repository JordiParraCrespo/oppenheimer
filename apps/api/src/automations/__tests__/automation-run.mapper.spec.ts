import type { AutomationId, ProjectId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { runFiltersOf } from '../application/run-filters.factory';
import { AutomationRunMapper, type RunReadRow } from '../database/automation-run.mapper';
import type { AutomationRunOrmEntity } from '../database/automation-run.orm-entity';
import type { RunReadModel } from '../domain/automation-read.types';
import { AutomationRunResponseMapper } from '../dtos/automation-run-response.mapper';
import { storedEvent } from './automation-rows.spec-support';

/**
 * A run between its row, the runs read model and what the console reads, and
 * the event it was fired by as the trigger preview lists it. What
 * breaks it: an unknown status drawn as a live one, a column read from the
 * wrong name, a named session losing its name, or a field of an answer lost
 * or reordered. A stored cause's words are `run-cause.policy.spec.ts`'s, the
 * picked days `run-filters.factory.spec.ts`'s, and the session a run starts
 * `run-session-launch.spec.ts`'s.
 */

const mapper = () => new AutomationRunMapper();
const responses = () => new AutomationRunResponseMapper();

/** The answer as it goes over the wire: its keys, their order and their values. */
const wire = (value: unknown) => JSON.stringify(value, null, 2);

/** A row of the runs read model with every column a select can fill. */
function fullRow(): RunReadRow {
  return {
    id: 'run-1',
    automationId: testId('automation-1'),
    automationName: 'Nightly audit',
    automationDeletedAt: '2026-12-05T00:00:00.000Z',
    projectId: testId('project-1'),
    status: 'failed',
    outcome: 'dispatched',
    skipReason: null,
    cause: 'event',
    causeSummary: { label: 'Push', text: 'Fix it', ref: 'acme/atlas main', eventType: 'push' },
    sessionId: testId('session-1'),
    sessionName: 'Fix flaky test',
    sessionNameSource: 'agent',
    branch: 'opp/fix-flaky-test',
    revisionNumber: '3',
    agent: 'claude-code',
    model: 'claude-opus-5-5',
    hostId: testId('host-1'),
    createdAt: new Date('2026-12-01T08:00:00.000Z'),
    scheduledFor: '2026-12-01T07:59:00.000Z',
    dispatchedAt: '2026-12-01T08:00:01.000Z',
    turnState: 'failed',
    turnStartedAt: '2026-12-01T08:00:10.000Z',
    turnEndedAt: '2026-12-01T08:02:10.500Z',
    turnExitCode: 1,
    turnResult: 'Tests fail',
    turnFailureDetail: 'exit 1',
    turnCostUsd: '0.42',
    turnPermissionDenials: '2',
    turnPrompt: 'Audit the manifests.',
    turnSaid: true,
    turnNoticeSent: true,
    turnNoticeFailed: false,
  };
}

/** A row of a firing that never became a session, with what it needs and no more. */
function bareRow(): RunReadRow {
  return {
    id: 'run-2',
    automationId: testId('automation-1'),
    projectId: null,
    sessionId: null,
    hostId: null,
    status: 'skipped',
    outcome: 'skipped',
    skipReason: 'paused',
    cause: 'manual',
    revisionNumber: '1',
    createdAt: '2026-12-01T09:00:00.000Z',
  };
}

function fullRun(overrides: Partial<RunReadModel> = {}): RunReadModel {
  return { ...mapper().readModelOf(fullRow()), ...overrides };
}

describe('a row of the runs read model', () => {
  it('reads every column into its type', () => {
    expect(mapper().readModelOf(fullRow())).toEqual({
      id: 'run-1',
      automationId: 'automation-1',
      automationName: 'Nightly audit',
      automationDeleted: true,
      projectId: 'project-1',
      status: 'failed',
      outcome: 'dispatched',
      skipReason: null,
      cause: 'event',
      causeSummary: { label: 'Push', text: 'Fix it', ref: 'acme/atlas main', eventType: 'push' },
      sessionId: 'session-1',
      sessionName: 'Fix flaky test',
      sessionNamed: true,
      branch: 'opp/fix-flaky-test',
      revisionNumber: 3,
      agent: 'claude-code',
      model: 'claude-opus-5-5',
      hostId: 'host-1',
      createdAt: new Date('2026-12-01T08:00:00.000Z'),
      scheduledFor: new Date('2026-12-01T07:59:00.000Z'),
      dispatchedAt: new Date('2026-12-01T08:00:01.000Z'),
      turn: {
        state: 'failed',
        startedAt: new Date('2026-12-01T08:00:10.000Z'),
        endedAt: new Date('2026-12-01T08:02:10.500Z'),
        exitCode: 1,
        result: 'Tests fail',
        failureDetail: 'exit 1',
        costUsd: '0.42',
        permissionDenials: 2,
        prompt: 'Audit the manifests.',
      },
      routineTrace: { said: true, noticeSent: true, noticeFailed: false },
    });
  });

  it('reads a firing with no session as one, with no turn and no trace', () => {
    expect(mapper().readModelOf(bareRow())).toEqual({
      id: 'run-2',
      automationId: 'automation-1',
      automationName: '',
      automationDeleted: false,
      projectId: null,
      status: 'skipped',
      outcome: 'skipped',
      skipReason: 'paused',
      cause: 'manual',
      causeSummary: { label: 'Run', text: '', eventType: 'manual' },
      sessionId: null,
      sessionName: null,
      sessionNamed: false,
      branch: null,
      revisionNumber: 1,
      agent: null,
      model: null,
      hostId: null,
      createdAt: new Date('2026-12-01T09:00:00.000Z'),
      scheduledFor: null,
      dispatchedAt: null,
      turn: null,
      routineTrace: null,
    });
  });

  it('reads a turn that has not ended with nulls, and a bad exit code as none', () => {
    const row = { ...bareRow(), turnState: 'in_progress', turnExitCode: '1', turnSaid: 'yes' };
    expect(mapper().readModelOf(row)).toMatchObject({
      turn: {
        state: 'in_progress',
        startedAt: null,
        endedAt: null,
        exitCode: null,
        result: null,
        failureDetail: null,
        costUsd: null,
        permissionDenials: 0,
        prompt: null,
      },
      routineTrace: null,
    });
  });

  it.each([null, 'not a date'])(
    'fails on a creation time of %s rather than answering 1970',
    (at) => {
      expect(() => mapper().readModelOf({ ...bareRow(), createdAt: at })).toThrow(
        new Error('An automation run has no creation time'),
      );
    },
  );

  it.each([
    ['status', 'exploded', 'An automation run has an unknown status: exploded'],
    ['outcome', null, 'An automation run has an unknown outcome: null'],
    ['cause', 'omen', 'An automation run has an unknown cause: omen'],
    ['skipReason', 'bored', 'An automation run has an unknown skip reason: bored'],
  ])('fails on a %s it does not know rather than inventing one', (column, value, message) => {
    expect(() => mapper().readModelOf({ ...bareRow(), [column]: value })).toThrow(
      new Error(message),
    );
  });
});

describe('a run’s own row', () => {
  function record(overrides: Partial<AutomationRunOrmEntity> = {}): AutomationRunOrmEntity {
    return {
      id: 'run-1',
      organizationId: testId('org-1'),
      automationId: testId('automation-1'),
      revisionId: 'revision-3',
      triggerId: 'trigger-1',
      cause: 'event',
      causeKey: 'webhook:1',
      causeSummary: { label: 'Webhook', text: 'A POST', eventType: 'webhook_received' },
      inboundEventId: null,
      webhookPayload: { contentType: 'text/plain', body: 'ok', bodyTruncated: true },
      scheduledFor: null,
      outcome: 'pending',
      skipReason: null,
      availableAt: new Date('2026-12-01T08:00:00.000Z'),
      attempts: 2,
      sessionId: null,
      botTurnId: 'turn-1',
      requestedByUserId: testId('user-1'),
      dispatchedAt: null,
      claimedAt: new Date('2026-12-01T08:00:02.000Z'),
      createdAt: new Date('2026-12-01T08:00:00.000Z'),
      updatedAt: new Date('2026-12-01T08:00:00.000Z'),
      ...overrides,
    };
  }

  it('comes back as it was read, without the slot a dispatch is holding', () => {
    expect(mapper().toRecord(mapper().toDomain(record()))).toEqual({
      id: 'run-1',
      organizationId: 'org-1',
      automationId: 'automation-1',
      revisionId: 'revision-3',
      triggerId: 'trigger-1',
      cause: 'event',
      causeKey: 'webhook:1',
      causeSummary: { label: 'Webhook', text: 'A POST', eventType: 'webhook_received' },
      inboundEventId: null,
      webhookPayload: { contentType: 'text/plain', body: 'ok', bodyTruncated: true },
      scheduledFor: null,
      outcome: 'pending',
      skipReason: null,
      availableAt: new Date('2026-12-01T08:00:00.000Z'),
      attempts: 2,
      sessionId: null,
      botTurnId: 'turn-1',
      requestedByUserId: 'user-1',
      dispatchedAt: null,
      createdAt: new Date('2026-12-01T08:00:00.000Z'),
      updatedAt: new Date('2026-12-01T08:00:00.000Z'),
    });
  });

  it('reads a payload it cannot as an empty one, and none as none', () => {
    const payloadOf = (webhookPayload: AutomationRunOrmEntity['webhookPayload']) =>
      mapper().toDomain(record({ webhookPayload })).webhookPayload;
    expect(payloadOf({ contentType: 7, body: null, bodyTruncated: 'yes' })).toStrictEqual({
      contentType: null,
      body: '',
      bodyTruncated: false,
    });
    expect(payloadOf(null)).toBeNull();
  });
});

describe('a stored event', () => {
  it('is listed by the trigger preview without its body', () => {
    expect(JSON.stringify(responses().toPreviewMatch(storedEvent()))).toBe(
      '{"repository":"acme/atlas","ref":"#124","title":"Harden API config loading","actor":"jordiparra","url":"https://github.com/acme/atlas/pull/124","occurredAt":"2026-12-01T08:00:00.000Z"}',
    );
  });

  it('leaves out of the preview what it does not say', () => {
    const silent = storedEvent({
      actor: { login: null, isOwnApp: false },
      context: { ref: '', title: undefined },
    });
    expect(JSON.stringify(responses().toPreviewMatch(silent))).toBe(
      '{"repository":"acme/atlas","occurredAt":"2026-12-01T08:00:00.000Z"}',
    );
  });
});

describe('the runs list’s filters', () => {
  const now = new Date('2026-12-17T10:00:00.000Z');
  const base = {
    automationId: testId<AutomationId>('automation-1'),
    projectId: testId<ProjectId>('project-1'),
    status: ['failed' as const],
    page: 1,
    limit: 10,
  };

  it('carry the facets beside the window or the picked days', () => {
    expect(runFiltersOf({ ...base, window: '24h' }, now)).toStrictEqual({
      automationId: 'automation-1',
      projectId: 'project-1',
      statuses: ['failed'],
      since: new Date('2026-12-16T10:00:00.000Z'),
    });
    expect(
      runFiltersOf({ ...base, window: '24h', from: '2026-12-01', to: '2026-12-02' }, now),
    ).toStrictEqual({
      automationId: 'automation-1',
      projectId: 'project-1',
      statuses: ['failed'],
      since: new Date('2026-12-01T00:00:00.000Z'),
      until: new Date('2026-12-03T00:00:00.000Z'),
    });
  });

  it('read the window when only one day was picked', () => {
    expect(runFiltersOf({ ...base, window: '30d', from: '2026-12-01' }, now).since).toEqual(
      new Date('2026-11-17T10:00:00.000Z'),
    );
  });
});

describe('what the console reads of a run', () => {
  it('answers one that ran whole, with how long it took and its turn', () => {
    expect(wire(responses().toResponse(fullRun()))).toMatchInlineSnapshot(`
      "{
        "id": "run-1",
        "automationId": "automation-1",
        "automationName": "Nightly audit",
        "automationDeleted": true,
        "projectId": "project-1",
        "status": "failed",
        "outcome": "dispatched",
        "skipReason": null,
        "cause": "event",
        "causeSummary": {
          "label": "Push",
          "text": "Fix it",
          "ref": "acme/atlas main",
          "eventType": "push"
        },
        "title": "Fix flaky test",
        "sessionId": "session-1",
        "branch": "opp/fix-flaky-test",
        "revisionNumber": 3,
        "agent": "claude-code",
        "model": "claude-opus-5-5",
        "hostId": "host-1",
        "createdAt": "2026-12-01T08:00:00.000Z",
        "scheduledFor": "2026-12-01T07:59:00.000Z",
        "dispatchedAt": "2026-12-01T08:00:01.000Z",
        "startedAt": "2026-12-01T08:00:10.000Z",
        "endedAt": "2026-12-01T08:02:10.500Z",
        "durationMs": 120500,
        "turn": {
          "state": "failed",
          "exitCode": 1,
          "result": "Tests fail",
          "failureDetail": "exit 1",
          "costUsd": 0.42,
          "permissionDenials": 2,
          "prompt": "Audit the manifests."
        }
      }"
    `);
  });

  it('answers one that never started with nulls, not gaps', () => {
    expect(wire(responses().toResponse(mapper().readModelOf(bareRow())))).toMatchInlineSnapshot(`
      "{
        "id": "run-2",
        "automationId": "automation-1",
        "automationName": "",
        "automationDeleted": false,
        "projectId": null,
        "status": "skipped",
        "outcome": "skipped",
        "skipReason": "paused",
        "cause": "manual",
        "causeSummary": {
          "label": "Run",
          "text": "",
          "eventType": "manual"
        },
        "title": " · manual run",
        "sessionId": null,
        "branch": null,
        "revisionNumber": 1,
        "agent": null,
        "model": null,
        "hostId": null,
        "createdAt": "2026-12-01T09:00:00.000Z",
        "scheduledFor": null,
        "dispatchedAt": null,
        "startedAt": null,
        "endedAt": null,
        "durationMs": null,
        "turn": null
      }"
    `);
  });

  // The column's own text, to the number `v1` has always sent: six decimals,
  // rounded no further. Regression: the text itself sent, or none sent as 0.
  it.each([
    ['0.420000', '0.42'],
    ['0.000001', '0.000001'],
    ['999999.999999', '999999.999999'],
    ['0.000000', '0'],
    [null, 'null'],
    [undefined, 'null'],
  ])('sends a stored cost of %s as the number %s, the rest of the run unmoved', (stored, sent) => {
    const response = wire(
      responses().toResponse(mapper().readModelOf({ ...fullRow(), turnCostUsd: stored })),
    );
    const usual = wire(responses().toResponse(mapper().readModelOf(fullRow())));
    expect(response).toBe(usual.replace('"costUsd": 0.42,', `"costUsd": ${sent},`));
  });

  it('answers no duration while its turn runs', () => {
    const { turn } = fullRun();
    if (!turn) throw new Error('the fixture has a turn');
    const live = responses().toResponse(fullRun({ turn: { ...turn, endedAt: null } }));
    expect(live).toMatchObject({ endedAt: null, durationMs: null });
  });

  it('answers a last run and a routine’s run as their lists show them', () => {
    expect(JSON.stringify(responses().toSummary(fullRun()))).toBe(
      '{"id":"run-1","title":"Fix flaky test","status":"failed","sessionId":"session-1","createdAt":"2026-12-01T08:00:00.000Z"}',
    );
    expect(JSON.stringify(responses().toRoutineRun(fullRun({ status: 'completed' })))).toBe(
      '{"id":"run-1","status":"completed","skipReason":null,"cause":"event","report":"replied","notice":"sent","createdAt":"2026-12-01T08:00:00.000Z"}',
    );
  });
});

describe('the answers runs are listed in', () => {
  it('pages the runs with each tab’s count', () => {
    const counts = { all: 41, completed: 30, failed: 10, running: 1 };
    const row = mapper().readModelOf(fullRow());
    expect(
      wire(responses().toPageResponse({ items: [row], total: 41, counts }, { page: 2, limit: 20 })),
    ).toBe(
      wire({
        data: [responses().toResponse(row)],
        meta: { total: 41, page: 2, limit: 20, totalPages: 3 },
        counts,
      }),
    );
  });

  it('adds the history’s days up', () => {
    const days = [
      { date: '2026-12-01', succeeded: 2, failed: 1 },
      { date: '2026-12-02', succeeded: 3, failed: 0 },
    ];
    expect(responses().toHistoryResponse({ days, timezone: 'UTC' })).toStrictEqual({
      days,
      timezone: 'UTC',
      succeeded: 5,
      failed: 1,
      total: 6,
    });
    expect(responses().toHistoryResponse({ days: [], timezone: 'UTC' })).toMatchObject({
      total: 0,
    });
  });

  it('lists what a trigger would have fired on, without the bodies', () => {
    const event = storedEvent();
    expect(responses().toPreviewResponse({ count: 9, days: 7, matches: [event] })).toStrictEqual({
      count: 9,
      days: 7,
      matches: [responses().toPreviewMatch(event)],
    });
  });
});
