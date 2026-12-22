import { describe, expect, it } from 'vitest';
import { AutomationMapper, storedTrack, workspaceLimitsOf } from '../automation.mapper';
import { AutomationRunMapper } from '../automation-run.mapper';
import type { AutomationOrmEntity } from '../database/automation.orm-entity';
import type { AutomationRevisionOrmEntity } from '../database/automation-revision.orm-entity';
import type { AutomationSettingsOrmEntity } from '../database/automation-settings.orm-entity';
import type { AutomationTriggerOrmEntity } from '../database/automation-trigger.orm-entity';
import { AutomationEntity } from '../domain/automation.entity';
import type { AutomationTriggerProps, SessionRevisionProps } from '../domain/automation.types';
import type { RunReadModel } from '../domain/automation-read.types';
import type { RoutineWebhookView } from '../domain/routine-webhook.types';

/**
 * An automation between its rows, its aggregate and what the console reads.
 * What breaks it: a stored value this build does not know failing somebody's
 * list or widening what a run may do, a trigger stored under a subject its
 * events never name, or a field of an answer lost, renamed or reordered. The
 * SQL that writes and reads the rows is the integration suite's.
 */

const CREATED = new Date('2026-12-01T08:00:00.000Z');
const UPDATED = new Date('2026-12-02T09:30:00.000Z');
const NEXT = new Date('2026-12-03T08:00:00.000Z');

const mapper = () => new AutomationMapper(new AutomationRunMapper());

/** The answer as it goes over the wire: its keys, their order and their values. */
const wire = (value: unknown) => JSON.stringify(value, null, 2);

function triggers(): Record<AutomationTriggerProps['source'], AutomationTriggerProps> {
  return {
    schedule: {
      id: 't-schedule',
      position: 0,
      source: 'schedule',
      eventType: 'schedule',
      config: { frequency: 'weekly', hour: 9, minute: 30, days: [1, 5] },
      timezone: 'Europe/Madrid',
      nextFireAt: NEXT,
    },
    github: {
      id: 't-github',
      position: 1,
      source: 'github',
      eventType: 'pr_opened',
      config: { repositories: ['101', '102'], filter: { op: 'equals', value: 'main' } },
      timezone: null,
      nextFireAt: null,
    },
    gmail: {
      id: 't-gmail',
      position: 2,
      source: 'gmail',
      eventType: 'mail_received',
      config: {
        connectionId: 'connection-1',
        filter: { op: 'equals', value: 'from:bank' },
        track: { keyAfter: 'Parcel', states: ['shipped', 'delivered'], reconcileDays: 5 },
      },
      timezone: null,
      nextFireAt: null,
    },
    slack: {
      id: 't-slack',
      position: 3,
      source: 'slack',
      eventType: 'channel_message',
      config: {
        accountId: 'account-1',
        channels: ['C1', 'C2'],
        filter: { op: 'equals', value: 'U1' },
        threadReplies: true,
      },
      timezone: null,
      nextFireAt: null,
    },
    webhook: {
      id: 't-webhook',
      position: 4,
      source: 'webhook',
      eventType: 'webhook_received',
      config: {},
      timezone: null,
      nextFireAt: null,
    },
  };
}

type AutomationProps = Parameters<typeof AutomationEntity.create>[0]['props'];

/** The two the GitHub trigger listens on: an automation works in every one of them. */
function repositories(): SessionRevisionProps['repositories'] {
  return [
    { installationId: 'inst-1', githubRepoId: '101', fullName: 'acme/atlas' },
    { installationId: 'inst-2', githubRepoId: '102', fullName: 'acme/relay' },
  ];
}

function sessionRevision(): SessionRevisionProps {
  return {
    kind: 'session',
    id: 'revision-3',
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
  };
}

function sessionAutomation(overrides: Partial<AutomationProps> = {}) {
  return AutomationEntity.create({
    id: 'automation-1',
    createdAt: CREATED,
    updatedAt: UPDATED,
    props: {
      organizationId: 'org-1',
      target: { kind: 'session', projectId: 'project-1', revision: sessionRevision() },
      ownerUserId: 'user-1',
      name: 'Nightly audit',
      triggers: [triggers().schedule, triggers().github],
      pausedAt: null,
      pausedReason: null,
      deletedAt: null,
      overlap: 'queue',
      maxRunsPerHour: 4,
      version: 7,
      ...overrides,
    },
  });
}

function routine(overrides: Partial<AutomationProps> = {}) {
  return AutomationEntity.create({
    id: 'routine-1',
    createdAt: CREATED,
    updatedAt: UPDATED,
    props: {
      organizationId: 'org-1',
      target: {
        kind: 'bot',
        botId: 'bot-1',
        credentialScopes: ['bots:read'],
        revision: {
          kind: 'bot',
          id: 'revision-1',
          number: 1,
          prompt: 'Say whether the deploy went out.',
          createdByUserId: 'user-1',
          createdAt: CREATED,
        },
      },
      ownerUserId: 'user-1',
      name: 'Deploy watch',
      triggers: Object.values(triggers()),
      pausedAt: null,
      pausedReason: null,
      deletedAt: null,
      overlap: null,
      maxRunsPerHour: null,
      version: 1,
      ...overrides,
    },
  });
}

function run(overrides: Partial<RunReadModel> = {}): RunReadModel {
  return {
    id: 'run-1',
    automationId: 'automation-1',
    automationName: 'Nightly audit',
    automationDeleted: false,
    projectId: 'project-1',
    status: 'completed',
    outcome: 'dispatched',
    skipReason: null,
    cause: 'manual',
    causeSummary: { label: 'Manual run', text: 'Started by hand', eventType: 'manual' },
    sessionId: 'session-1',
    sessionName: null,
    sessionNamed: false,
    branch: null,
    revisionNumber: 3,
    agent: 'claude-code',
    model: null,
    hostId: 'host-1',
    createdAt: UPDATED,
    scheduledFor: null,
    dispatchedAt: null,
    turn: null,
    routineTrace: null,
    ...overrides,
  };
}

function webhookView(overrides: Partial<RoutineWebhookView> = {}): RoutineWebhookView {
  return {
    automationId: 'routine-1',
    tokenPrefix: 'owh_ab12cd',
    signed: true,
    issuedAt: CREATED,
    lastReceivedAt: null,
    ...overrides,
  };
}

describe('the subjects a trigger is found by', () => {
  it('names each repository, the mail connection, and each channel of the Slack app', () => {
    const { github, gmail, slack } = triggers();
    expect(mapper().subjectsOf(github)).toEqual([
      { subjectKind: 'repository', subjectRef: '101' },
      { subjectKind: 'repository', subjectRef: '102' },
    ]);
    expect(mapper().subjectsOf(gmail)).toEqual([
      { subjectKind: 'gmail_connection', subjectRef: 'connection-1' },
    ]);
    expect(mapper().subjectsOf(slack)).toEqual([
      { subjectKind: 'slack_channel', subjectRef: 'account-1:C1' },
      { subjectKind: 'slack_channel', subjectRef: 'account-1:C2' },
    ]);
  });

  it('names none for a schedule or a webhook, which no event fires', () => {
    expect(mapper().subjectsOf(triggers().schedule)).toEqual([]);
    expect(mapper().subjectsOf(triggers().webhook)).toEqual([]);
  });
});

describe('a workspace’s stored limits', () => {
  const row = (overrides: Partial<AutomationSettingsOrmEntity> = {}) => ({
    organizationId: 'org-1',
    maxRunsPerAutomationHour: 4,
    maxRunsPerWorkspaceHour: 30,
    liveRunsPerHost: 2,
    overlap: 'queue',
    staleTtlSeconds: 600,
    missedGraceSeconds: 60,
    maxRunSeconds: 1800,
    createdAt: CREATED,
    updatedAt: UPDATED,
    ...overrides,
  });

  it('are no override when the workspace has no row', () => {
    expect(workspaceLimitsOf(null)).toStrictEqual({});
  });

  it('are the row’s limits and nothing else of the row', () => {
    expect(workspaceLimitsOf(row())).toStrictEqual({
      maxRunsPerAutomationHour: 4,
      maxRunsPerWorkspaceHour: 30,
      liveRunsPerHost: 2,
      overlap: 'queue',
      staleTtlSeconds: 600,
      missedGraceSeconds: 60,
      maxRunSeconds: 1800,
    });
  });

  it('read an overlap this build does not know as no override, and keep the rest', () => {
    expect(workspaceLimitsOf(row({ overlap: 'parallel', maxRunSeconds: null }))).toStrictEqual({
      maxRunsPerAutomationHour: 4,
      maxRunsPerWorkspaceHour: 30,
      liveRunsPerHost: 2,
      overlap: null,
      staleTtlSeconds: 600,
      missedGraceSeconds: 60,
      maxRunSeconds: null,
    });
  });
});

describe('a stored mail track', () => {
  it('is read trimmed, without what the schema does not know, three days back by default', () => {
    expect(
      storedTrack({ keyAfter: ' Parcel ', states: ['shipped', ' delivered '], legacy: true }),
    ).toStrictEqual({ keyAfter: 'Parcel', states: ['shipped', 'delivered'], reconcileDays: 3 });
  });

  it.each([
    ['absent', undefined],
    ['null', null],
    ['a string', 'Parcel'],
    ['without its key', { states: ['shipped'] }],
    ['without a state', { keyAfter: 'Parcel', states: [] }],
    ['with a window of no days', { keyAfter: 'Parcel', states: ['shipped'], reconcileDays: 0 }],
  ])('is none when it is %s', (_what, stored) => {
    expect(storedTrack(stored)).toBeNull();
  });
});

function automationRow(overrides: Partial<AutomationOrmEntity> = {}): AutomationOrmEntity {
  return {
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
    organizationId: 'org-1',
    automationId: 'automation-1',
    number: 3,
    place: 'host',
    hostId: 'host-1',
    agent: 'claude-code',
    model: 'claude-opus-5-5',
    permission: 'full',
    effort: 'high',
    prompt: 'Audit the manifests.',
    repositories: repositories(),
    createdByUserId: 'user-1',
    createdAt: CREATED,
    ...overrides,
  };
}

function triggerRow(
  source: string,
  config: Record<string, unknown>,
  overrides: Partial<AutomationTriggerOrmEntity> = {},
): AutomationTriggerOrmEntity {
  return {
    id: 'trigger-1',
    organizationId: 'org-1',
    automationId: 'automation-1',
    position: 0,
    source,
    eventType: 'stored_event',
    config,
    timezone: null,
    nextFireAt: null,
    createdAt: CREATED,
    updatedAt: UPDATED,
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
    const row = automationRow({ runTarget: 'bot', botId: 'bot-1', projectId: null });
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

describe('a trigger read from its row', () => {
  it('reads back every source as it was stored', () => {
    for (const trigger of Object.values(triggers())) {
      const row = triggerRow(trigger.source, JSON.parse(JSON.stringify(trigger.config)), {
        id: trigger.id,
        position: trigger.position,
        eventType: trigger.eventType,
        timezone: trigger.timezone,
        nextFireAt: trigger.nextFireAt,
      });
      expect(mapper().triggerToDomain(row)).toStrictEqual(trigger);
    }
  });

  it('keeps a schedule’s day, date or expression only when it is one', () => {
    const configOf = (config: Record<string, unknown>) =>
      mapper().triggerToDomain(triggerRow('schedule', config)).config;
    expect(
      configOf({ frequency: 'monthly', hour: 7, minute: 5, dayOfMonth: 3, date: 4 }),
    ).toStrictEqual({ frequency: 'monthly', hour: 7, minute: 5, dayOfMonth: 3 });
    expect(configOf({ frequency: 'once', hour: 7, minute: 5, date: '2026-12-24' })).toStrictEqual({
      frequency: 'once',
      hour: 7,
      minute: 5,
      date: '2026-12-24',
    });
    expect(
      configOf({ frequency: 'cron', hour: 0, minute: 0, expression: '0 9 * * 1' }),
    ).toStrictEqual({ frequency: 'cron', hour: 0, minute: 0, expression: '0 9 * * 1' });
  });

  it.each([
    ['schedule', { frequency: 'daily', hour: 9, minute: 0 }],
    ['webhook', {}],
    ['gmail', { connectionId: '', filter: { op: 'any' }, track: null }],
    ['slack', { accountId: '', channels: [], filter: { op: 'any' }, threadReplies: false }],
    ['github', { repositories: [], filter: { op: 'any' } }],
  ])('reads a %s config it cannot read as one that names nothing', (source, config) => {
    const row = triggerRow(source, {
      frequency: 'fortnightly',
      repositories: 'acme/atlas',
      channels: 'C1',
      threadReplies: 'yes',
      track: 'Parcel',
      filter: { op: 'equals', value: 7 },
    });
    expect(mapper().triggerToDomain(row).config).toStrictEqual(config);
  });

  it('reads a schedule with no zone in UTC, and a source it does not know as GitHub’s', () => {
    expect(mapper().triggerToDomain(triggerRow('schedule', {}))).toMatchObject({ timezone: 'UTC' });
    expect(mapper().triggerToDomain(triggerRow('carrier-pigeon', {}))).toMatchObject({
      source: 'github',
      eventType: 'stored_event',
    });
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
    });
    expect(mapper().revisionToRecord(entity)).toStrictEqual({
      id: 'revision-3',
      organizationId: 'org-1',
      automationId: 'automation-1',
      number: 3,
      prompt: 'Audit the manifests.',
      createdByUserId: 'user-1',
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
      place: 'host',
      hostId: null,
      agent: null,
      model: null,
      permission: 'auto',
      effort: null,
      repositories: [],
    });
  });

  it('stores a trigger’s config whole, with its zone and next slot as columns', () => {
    expect(mapper().triggerToRecord(sessionAutomation(), triggers().schedule)).toStrictEqual({
      id: 't-schedule',
      organizationId: 'org-1',
      automationId: 'automation-1',
      position: 0,
      source: 'schedule',
      eventType: 'schedule',
      config: { frequency: 'weekly', hour: 9, minute: 30, days: [1, 5] },
      timezone: 'Europe/Madrid',
      nextFireAt: NEXT,
    });
  });
});

describe('what the console reads of an automation', () => {
  it('answers a running one whole, with its revision, triggers and last runs', () => {
    const answer = mapper().toResponse(sessionAutomation(), 'user-1', {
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
            "schedule": {
              "frequency": "weekly",
              "hour": 9,
              "minute": 30,
              "days": [
                1,
                5
              ],
              "timezone": "Europe/Madrid"
            },
            "nextFireAt": "2026-12-03T08:00:00.000Z"
          },
          {
            "id": "t-github",
            "position": 1,
            "source": "github",
            "event": "pr_opened",
            "repositories": [
              "101",
              "102"
            ],
            "filter": {
              "op": "equals",
              "value": "main"
            },
            "nextFireAt": null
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
    const answer = mapper().toResponse(paused, 'user-2', undefined);
    expect(answer).toMatchObject({
      ownedByMe: false,
      status: 'paused',
      pausedAt: UPDATED,
      pausedReason: 'host_unpaired',
      nextRunAt: null,
      runCount: 0,
      lastRuns: [],
    });
    expect(mapper().toResponse(sessionAutomation(), 'user-1', undefined).status).toBe('active');
  });

  it('reads as running while a run of a paused one is still live', () => {
    const paused = sessionAutomation({ pausedAt: UPDATED, pausedReason: 'user' });
    const digest = { running: true, runCount: 1, lastRuns: [] };
    expect(mapper().toResponse(paused, 'user-1', digest)).toMatchObject({
      status: 'running',
      nextRunAt: null,
    });
  });

  it('answers a routine whole, with every source of trigger, its runs and its webhook', () => {
    const last = run({
      automationId: 'routine-1',
      automationName: 'Deploy watch',
      sessionId: null,
      routineTrace: { said: true, noticeSent: false, noticeFailed: true },
    });
    const earlier = run({ id: 'run-0', status: 'skipped', skipReason: 'paused' });
    const answer = mapper().toRoutineResponse(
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
            "schedule": {
              "frequency": "weekly",
              "hour": 9,
              "minute": 30,
              "days": [
                1,
                5
              ],
              "timezone": "Europe/Madrid"
            },
            "nextFireAt": "2026-12-03T08:00:00.000Z"
          },
          {
            "id": "t-github",
            "position": 1,
            "source": "github",
            "event": "pr_opened",
            "repositories": [
              "101",
              "102"
            ],
            "filter": {
              "op": "equals",
              "value": "main"
            },
            "nextFireAt": null
          },
          {
            "id": "t-gmail",
            "position": 2,
            "source": "gmail",
            "event": "mail_received",
            "connectionId": "connection-1",
            "query": "from:bank",
            "track": {
              "keyAfter": "Parcel",
              "states": [
                "shipped",
                "delivered"
              ],
              "reconcileDays": 5
            },
            "nextFireAt": null
          },
          {
            "id": "t-slack",
            "position": 3,
            "source": "slack",
            "event": "channel_message",
            "channels": [
              "C1",
              "C2"
            ],
            "author": "U1",
            "threadReplies": true,
            "nextFireAt": null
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
    expect(wire(mapper().toRoutineResponse(open, undefined, null))).toMatchInlineSnapshot(`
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
            "connectionId": "connection-1",
            "query": null,
            "track": null,
            "nextFireAt": null
          },
          {
            "id": "t-slack",
            "position": 3,
            "source": "slack",
            "event": "channel_message",
            "channels": [
              "C1",
              "C2"
            ],
            "author": null,
            "threadReplies": false,
            "nextFireAt": null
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
    expect(() => mapper().toResponse(routine(), 'user-1', undefined)).toThrow(
      expect.objectContaining({ code: 'AUTOMATIONS_001' }),
    );
    expect(() => mapper().toRoutineResponse(sessionAutomation(), undefined, null)).toThrow(
      expect.objectContaining({ code: 'AUTOMATIONS_001' }),
    );
  });
});

describe('what a routine’s webhook answers', () => {
  it('shows an issued URL and its secret once, whatever slashes the origin ends in', () => {
    const issued = mapper().issuedWebhookToResponse(
      webhookView(),
      'https://api.example.com//',
      'owh_token',
      'owhsec_secret',
    );
    expect(wire(issued)).toMatchInlineSnapshot(`
      "{
        "tokenPrefix": "owh_ab12cd",
        "signed": true,
        "issuedAt": "2026-12-01T08:00:00.000Z",
        "lastReceivedAt": null,
        "url": "https://api.example.com/api/v1/routine-webhooks/owh_token",
        "signingSecret": "owhsec_secret"
      }"
    `);
    expect(
      mapper().issuedWebhookToResponse(webhookView(), 'http://localhost:3001', 'owh_t', null),
    ).toMatchObject({
      url: 'http://localhost:3001/api/v1/routine-webhooks/owh_t',
      signingSecret: null,
    });
  });

  it('shows the URL later by its prefix only', () => {
    expect(wire(mapper().webhookToResponse(webhookView()))).toBe(
      '{\n  "tokenPrefix": "owh_ab12cd",\n  "signed": true,\n  "issuedAt": "2026-12-01T08:00:00.000Z",\n  "lastReceivedAt": null\n}',
    );
  });

  it('says what a POST made, and why it was skipped', () => {
    expect(
      JSON.stringify(
        mapper().receivedWebhookToResponse({
          runId: 'run-1',
          status: 'skipped',
          skipReason: 'automation_rate_limited',
        }),
      ),
    ).toBe('{"runId":"run-1","status":"skipped","skipReason":"automation_rate_limited"}');
  });
});
