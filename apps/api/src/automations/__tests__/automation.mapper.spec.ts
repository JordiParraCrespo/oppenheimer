import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { AutomationMapper } from '../database/automation.mapper';
import type { AutomationOrmEntity } from '../database/automation.orm-entity';
import type { AutomationRevisionOrmEntity } from '../database/automation-revision.orm-entity';
import { AutomationResponseMapper } from '../dtos/automation-response.mapper';
import { AutomationRunResponseMapper } from '../dtos/automation-run-response.mapper';
import {
  CREATED,
  repositories,
  routine,
  run,
  sessionAutomation,
  sessionRevision,
  triggerRow,
  triggers,
  UPDATED,
  webhookView,
} from './automation-rows.spec-support';

/**
 * An automation between its rows, its aggregate and what the console reads.
 * What breaks it: a stored value this build does not know failing somebody's
 * list or widening what a run may do, or a field of an answer lost, renamed or
 * reordered. A trigger's own row is `automation-trigger.mapper.spec.ts`'s, and
 * the SQL that writes and reads the rows is the integration suite's.
 */

const mapper = () => new AutomationMapper();
const responses = () => new AutomationResponseMapper(new AutomationRunResponseMapper());

/** The answer as it goes over the wire: its keys, their order and their values. */
const wire = (value: unknown) => JSON.stringify(value, null, 2);

function automationRow(overrides: Partial<AutomationOrmEntity> = {}): AutomationOrmEntity {
  return {
    id: testId('automation-1'),
    organizationId: testId('org-1'),
    projectId: testId('project-1'),
    runTarget: 'session',
    botId: null,
    credentialScopes: null,
    ownerUserId: testId('user-1'),
    name: 'Nightly audit',
    currentRevisionId: 'revision-3',
    pausedAt: null,
    pausedReason: null,
    deletedAt: null,
    overlap: 'queue',
    maxRunsPerHour: 4,
    version: 7,
    createdAt: CREATED,
    updatedAt: UPDATED,
    ...overrides,
  };
}

function revisionRow(
  overrides: Partial<AutomationRevisionOrmEntity> = {},
): AutomationRevisionOrmEntity {
  return {
    id: 'revision-3',
    organizationId: testId('org-1'),
    automationId: testId('automation-1'),
    number: 3,
    place: 'host',
    hostId: testId('host-1'),
    agent: 'claude-code',
    model: 'claude-opus-5-5',
    permission: 'full',
    effort: 'high',
    prompt: 'Audit the manifests.',
    repositories: repositories(),
    createdByUserId: testId('user-1'),
    createdAt: CREATED,
    ...overrides,
  };
}

describe('an automation read from its rows', () => {
  it('has its triggers in the editor’s order, whatever order the rows came in', () => {
    const entity = mapper().toDomain(automationRow(), revisionRow(), [
      triggerRow('schedule', {}, { id: 'second', position: 1 }),
      triggerRow('schedule', {}, { id: 'first', position: 0 }),
    ]);
    expect(entity.triggers.map((trigger) => trigger.id)).toEqual(['first', 'second']);
    expect(entity.target).toStrictEqual({
      kind: 'session',
      projectId: 'project-1',
      revision: sessionRevision(),
    });
  });

  it('stays paused without a reason, and takes no override, when it knows neither word', () => {
    const entity = mapper().toDomain(
      automationRow({ pausedAt: UPDATED, pausedReason: 'eclipse', overlap: 'parallel' }),
      revisionRow(),
      [triggerRow('schedule', {})],
    );
    expect(entity.pausedAt).toEqual(UPDATED);
    expect(entity.pausedReason).toBeNull();
    expect(entity.overlap).toBeNull();
  });

  it('runs on the host at auto, on no repository, when the revision’s words are unknown', () => {
    const target = mapper().targetToDomain(
      automationRow(),
      revisionRow({ place: 'moon', permission: 'root', repositories: 'acme/atlas' }),
    );
    expect(target.revision).toMatchObject({ place: 'host', permission: 'auto', repositories: [] });
  });

  it('keeps a repository it can only half read, with the rest empty', () => {
    const target = mapper().targetToDomain(
      automationRow(),
      revisionRow({ repositories: [{ githubRepoId: 101 }, null] }),
    );
    expect(target.revision).toMatchObject({
      repositories: [
        { installationId: '', githubRepoId: '101', fullName: '' },
        { installationId: '', githubRepoId: '', fullName: '' },
      ],
    });
  });

  it('gives a routine only the scopes this build knows, and null for a browser session', () => {
    const revision = revisionRow({ hostId: null, agent: null });
    const row = automationRow({ runTarget: 'bot', botId: testId('bot-1'), projectId: null });
    const scoped = { ...row, credentialScopes: ['bots:read', 'moon:write'] };
    expect(mapper().targetToDomain(scoped, revision)).toStrictEqual({
      kind: 'bot',
      botId: 'bot-1',
      credentialScopes: ['bots:read'],
      revision: {
        kind: 'bot',
        id: 'revision-3',
        number: 3,
        prompt: 'Audit the manifests.',
        createdByUserId: 'user-1',
        createdAt: CREATED,
      },
    });
    expect(mapper().targetToDomain(row, revision)).toMatchObject({ credentialScopes: null });
  });
});

describe('an automation written to its rows', () => {
  it('stores a session automation in its project, with its revision’s launch', () => {
    const entity = sessionAutomation();
    expect(mapper().toRecord(entity)).toStrictEqual({
      id: 'automation-1',
      organizationId: 'org-1',
      projectId: 'project-1',
      runTarget: 'session',
      botId: null,
      credentialScopes: null,
      ownerUserId: 'user-1',
      name: 'Nightly audit',
      currentRevisionId: 'revision-3',
      pausedAt: null,
      pausedReason: null,
      deletedAt: null,
      overlap: 'queue',
      maxRunsPerHour: 4,
      version: 7,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    });
    expect(mapper().revisionToRecord(entity)).toStrictEqual({
      id: 'revision-3',
      organizationId: 'org-1',
      automationId: 'automation-1',
      number: 3,
      prompt: 'Audit the manifests.',
      createdByUserId: 'user-1',
      createdAt: CREATED,
      place: 'host',
      hostId: 'host-1',
      agent: 'claude-code',
      model: 'claude-opus-5-5',
      permission: 'full',
      effort: 'high',
      repositories: repositories(),
    });
  });

  it('stores a routine under its bot, with the columns a session needs left empty', () => {
    const entity = routine();
    expect(mapper().toRecord(entity)).toMatchObject({
      projectId: null,
      runTarget: 'bot',
      botId: 'bot-1',
      credentialScopes: ['bots:read'],
    });
    expect(mapper().revisionToRecord(entity)).toStrictEqual({
      id: 'revision-1',
      organizationId: 'org-1',
      automationId: 'routine-1',
      number: 1,
      prompt: 'Say whether the deploy went out.',
      createdByUserId: 'user-1',
      createdAt: CREATED,
      place: 'host',
      hostId: null,
      agent: null,
      model: null,
      permission: 'auto',
      effort: null,
      repositories: [],
    });
  });
});

describe('what the console reads of an automation', () => {
  it('answers a running one whole, with its revision, triggers and last runs', () => {
    const answer = responses().toResponse(sessionAutomation(), 'user-1', {
      running: true,
      runCount: 12,
      lastRuns: [run()],
    });
    expect(wire(answer)).toMatchInlineSnapshot(`
      "{
        "id": "automation-1",
        "organizationId": "org-1",
        "projectId": "project-1",
        "ownerUserId": "user-1",
        "ownedByMe": true,
        "name": "Nightly audit",
        "status": "running",
        "pausedAt": null,
        "pausedReason": null,
        "nextRunAt": "2026-12-03T08:00:00.000Z",
        "revision": {
          "id": "revision-3",
          "number": 3,
          "place": "host",
          "hostId": "host-1",
          "agent": "claude-code",
          "model": "claude-opus-5-5",
          "permission": "full",
          "effort": "high",
          "prompt": "Audit the manifests.",
          "repositories": [
            {
              "installationId": "inst-1",
              "githubRepoId": "101",
              "fullName": "acme/atlas"
            },
            {
              "installationId": "inst-2",
              "githubRepoId": "102",
              "fullName": "acme/relay"
            }
          ],
          "createdAt": "2026-12-01T08:00:00.000Z"
        },
        "triggers": [
          {
            "id": "t-schedule",
            "position": 0,
            "source": "schedule",
            "event": "schedule",
            "nextFireAt": "2026-12-03T08:00:00.000Z",
            "schedule": {
              "frequency": "weekly",
              "hour": 9,
              "minute": 30,
              "days": [
                1,
                5
              ],
              "timezone": "Europe/Madrid"
            }
          },
          {
            "id": "t-github",
            "position": 1,
            "source": "github",
            "event": "pr_opened",
            "nextFireAt": null,
            "repositories": [
              "101",
              "102"
            ],
            "filter": {
              "op": "equals",
              "value": "main"
            }
          }
        ],
        "overlap": "queue",
        "maxRunsPerHour": 4,
        "version": 7,
        "runCount": 12,
        "lastRuns": [
          {
            "id": "run-1",
            "title": "Nightly audit · manual run",
            "status": "completed",
            "sessionId": "session-1",
            "createdAt": "2026-12-02T09:30:00.000Z"
          }
        ],
        "createdAt": "2026-12-01T08:00:00.000Z",
        "updatedAt": "2026-12-02T09:30:00.000Z"
      }"
    `);
  });

  it('answers a paused one with no next run, and one somebody else owns as theirs', () => {
    const paused = sessionAutomation({ pausedAt: UPDATED, pausedReason: 'host_unpaired' });
    const answer = responses().toResponse(paused, 'user-2', undefined);
    expect(answer).toMatchObject({
      ownedByMe: false,
      status: 'paused',
      pausedAt: UPDATED.toISOString(),
      pausedReason: 'host_unpaired',
      nextRunAt: null,
      runCount: 0,
      lastRuns: [],
    });
    expect(responses().toResponse(sessionAutomation(), 'user-1', undefined).status).toBe('active');
  });

  it('reads as running while a run of a paused one is still live', () => {
    const paused = sessionAutomation({ pausedAt: UPDATED, pausedReason: 'user' });
    const digest = { running: true, runCount: 1, lastRuns: [] };
    expect(responses().toResponse(paused, 'user-1', digest)).toMatchObject({
      status: 'running',
      nextRunAt: null,
    });
  });

  it('answers a routine whole, with every source of trigger, its runs and its webhook', () => {
    const last = run({
      automationId: testId('routine-1'),
      automationName: 'Deploy watch',
      sessionId: null,
      routineTrace: { said: true, noticeSent: false, noticeFailed: true },
    });
    const earlier = run({ id: 'run-0', status: 'skipped', skipReason: 'paused' });
    const answer = responses().toRoutineResponse(
      routine(),
      { running: false, runCount: 2, lastRuns: [last, earlier] },
      webhookView({ lastReceivedAt: UPDATED }),
    );
    expect(wire(answer)).toMatchInlineSnapshot(`
      "{
        "id": "routine-1",
        "botId": "bot-1",
        "name": "Deploy watch",
        "prompt": "Say whether the deploy went out.",
        "status": "active",
        "pausedReason": null,
        "nextRunAt": "2026-12-03T08:00:00.000Z",
        "triggers": [
          {
            "id": "t-schedule",
            "position": 0,
            "source": "schedule",
            "event": "schedule",
            "nextFireAt": "2026-12-03T08:00:00.000Z",
            "schedule": {
              "frequency": "weekly",
              "hour": 9,
              "minute": 30,
              "days": [
                1,
                5
              ],
              "timezone": "Europe/Madrid"
            }
          },
          {
            "id": "t-github",
            "position": 1,
            "source": "github",
            "event": "pr_opened",
            "nextFireAt": null,
            "repositories": [
              "101",
              "102"
            ],
            "filter": {
              "op": "equals",
              "value": "main"
            }
          },
          {
            "id": "t-gmail",
            "position": 2,
            "source": "gmail",
            "event": "mail_received",
            "nextFireAt": null,
            "connectionId": "connection-1",
            "query": "from:bank",
            "track": {
              "keyAfter": "Parcel",
              "states": [
                "shipped",
                "delivered"
              ],
              "reconcileDays": 5
            }
          },
          {
            "id": "t-slack",
            "position": 3,
            "source": "slack",
            "event": "channel_message",
            "nextFireAt": null,
            "channels": [
              "C1",
              "C2"
            ],
            "author": "U1",
            "threadReplies": true
          },
          {
            "id": "t-webhook",
            "position": 4,
            "source": "webhook",
            "event": "webhook_received",
            "nextFireAt": null
          }
        ],
        "lastRun": {
          "id": "run-1",
          "title": "Deploy watch · manual run",
          "status": "completed",
          "sessionId": null,
          "createdAt": "2026-12-02T09:30:00.000Z"
        },
        "recentRuns": [
          {
            "id": "run-1",
            "status": "completed",
            "skipReason": null,
            "cause": "manual",
            "report": "replied",
            "notice": "failed",
            "createdAt": "2026-12-02T09:30:00.000Z"
          },
          {
            "id": "run-0",
            "status": "skipped",
            "skipReason": "paused",
            "cause": "manual",
            "report": null,
            "notice": null,
            "createdAt": "2026-12-02T09:30:00.000Z"
          }
        ],
        "webhook": {
          "tokenPrefix": "owh_ab12cd",
          "signed": true,
          "issuedAt": "2026-12-01T08:00:00.000Z",
          "lastReceivedAt": "2026-12-02T09:30:00.000Z"
        },
        "createdAt": "2026-12-01T08:00:00.000Z",
        "updatedAt": "2026-12-02T09:30:00.000Z"
      }"
    `);
  });

  it('answers a routine that never ran and has no URL with nulls, not gaps', () => {
    const { gmail, slack } = triggers();
    if (gmail.source !== 'gmail' || slack.source !== 'slack') throw new Error('wrong fixtures');
    const open = routine({
      pausedAt: UPDATED,
      pausedReason: 'slack_access_lost',
      triggers: [
        { ...gmail, config: { ...gmail.config, filter: { op: 'any' }, track: null } },
        { ...slack, config: { ...slack.config, filter: { op: 'any' }, threadReplies: false } },
      ],
    });
    expect(wire(responses().toRoutineResponse(open, undefined, null))).toMatchInlineSnapshot(`
      "{
        "id": "routine-1",
        "botId": "bot-1",
        "name": "Deploy watch",
        "prompt": "Say whether the deploy went out.",
        "status": "paused",
        "pausedReason": "slack_access_lost",
        "nextRunAt": null,
        "triggers": [
          {
            "id": "t-gmail",
            "position": 2,
            "source": "gmail",
            "event": "mail_received",
            "nextFireAt": null,
            "connectionId": "connection-1",
            "query": null,
            "track": null
          },
          {
            "id": "t-slack",
            "position": 3,
            "source": "slack",
            "event": "channel_message",
            "nextFireAt": null,
            "channels": [
              "C1",
              "C2"
            ],
            "author": null,
            "threadReplies": false
          }
        ],
        "lastRun": null,
        "recentRuns": [],
        "webhook": null,
        "createdAt": "2026-12-01T08:00:00.000Z",
        "updatedAt": "2026-12-02T09:30:00.000Z"
      }"
    `);
  });

  it('answers a routine asked for as a session automation as not found, and the reverse', () => {
    expect(() => responses().toResponse(routine(), 'user-1', undefined)).toThrow(
      expect.objectContaining({ code: 'AUTOMATIONS_001' }),
    );
    expect(() => responses().toRoutineResponse(sessionAutomation(), undefined, null)).toThrow(
      expect.objectContaining({ code: 'AUTOMATIONS_001' }),
    );
  });
});

describe('the pages automations are listed in', () => {
  const digest = { running: true, runCount: 4, lastRuns: [run()] };
  const listed = {
    total: 21,
    counts: { all: 21, active: 20, paused: 1 },
    facets: { owners: ['o-1'], sources: ['schedule' as const] },
  };
  const meta = { total: 21, page: 2, limit: 20, totalPages: 2 };
  const asked = { page: 2, limit: 20 };

  it('list each automation as its viewer reads it, with its own digest', () => {
    const [one, other] = [
      sessionAutomation({}, testId('a-1')),
      sessionAutomation({}, testId('a-2')),
    ];
    const listing = { ...listed, automations: [one, other], digests: new Map([['a-2', digest]]) };
    expect(wire(responses().toPageResponse(listing, 'user-1', asked))).toBe(
      wire({
        data: [
          responses().toResponse(one, 'user-1', undefined),
          responses().toResponse(other, 'user-1', digest),
        ],
        meta,
        counts: listed.counts,
        facets: listed.facets,
      }),
    );
  });

  it('list each routine with its webhook, null when it has none', () => {
    const one = routine();
    const digests = new Map([[one.id, digest]]);
    const page = (webhooks?: Map<string, ReturnType<typeof webhookView>>) => ({
      ...listed,
      automations: [one],
      digests,
      ...(webhooks ? { webhooks } : {}),
    });
    const view = webhookView();
    const withUrl = [responses().toRoutineResponse(one, digest, view)];

    expect(wire(responses().toRoutinePageResponse(page(new Map([[one.id, view]])), asked))).toBe(
      wire({ data: withUrl, meta, counts: listed.counts, facets: listed.facets }),
    );
    // One bot's own page has no pills and no facets.
    expect(wire(responses().toBotRoutinePageResponse(page(new Map([[one.id, view]])), asked))).toBe(
      wire({ data: withUrl, meta }),
    );
    expect(responses().toBotRoutinePageResponse(page(), asked).data).toStrictEqual([
      responses().toRoutineResponse(one, digest, null),
    ]);
  });
});
