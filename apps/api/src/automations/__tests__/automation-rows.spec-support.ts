import type { AutomationId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import type { StoredExternalEvent } from '../../inbound-events/domain/external-event.types';
import type { AutomationTriggerOrmEntity } from '../database/automation-trigger.orm-entity';
import { AutomationEntity } from '../domain/automation.entity';
import type { AutomationTriggerProps, SessionRevisionProps } from '../domain/automation.types';
import type { RunReadModel } from '../domain/automation-read.types';
import type { RoutineWebhookView } from '../domain/routines/routine-webhook.types';

/**
 * One automation, one routine, a trigger of every source, a run and a stored
 * event, as the mapper and policy specs share them.
 */

export const CREATED = new Date('2026-12-01T08:00:00.000Z');
export const UPDATED = new Date('2026-12-02T09:30:00.000Z');
export const NEXT = new Date('2026-12-03T08:00:00.000Z');

export function triggers(): Record<AutomationTriggerProps['source'], AutomationTriggerProps> {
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

export type AutomationProps = Parameters<typeof AutomationEntity.create>[0]['props'];

/** The two the GitHub trigger listens on: an automation works in every one of them. */
export function repositories(): SessionRevisionProps['repositories'] {
  return [
    { installationId: 'inst-1', githubRepoId: '101', fullName: 'acme/atlas' },
    { installationId: 'inst-2', githubRepoId: '102', fullName: 'acme/relay' },
  ];
}

export function sessionRevision(): SessionRevisionProps {
  return {
    kind: 'session',
    id: 'revision-3',
    number: 3,
    prompt: 'Audit the manifests.',
    createdByUserId: testId('user-1'),
    createdAt: CREATED,
    place: 'host',
    hostId: testId('host-1'),
    agent: 'claude-code',
    model: 'claude-opus-5-5',
    permission: 'full',
    effort: 'high',
    repositories: repositories(),
  };
}

export function sessionAutomation(
  overrides: Partial<AutomationProps> = {},
  id = testId<AutomationId>('automation-1'),
) {
  return AutomationEntity.create({
    id,
    createdAt: CREATED,
    updatedAt: UPDATED,
    props: {
      organizationId: testId('org-1'),
      target: { kind: 'session', projectId: testId('project-1'), revision: sessionRevision() },
      ownerUserId: testId('user-1'),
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

export function routine(overrides: Partial<AutomationProps> = {}) {
  return AutomationEntity.create({
    id: testId('routine-1'),
    createdAt: CREATED,
    updatedAt: UPDATED,
    props: {
      organizationId: testId('org-1'),
      target: {
        kind: 'bot',
        botId: testId('bot-1'),
        credentialScopes: ['bots:read'],
        revision: {
          kind: 'bot',
          id: 'revision-1',
          number: 1,
          prompt: 'Say whether the deploy went out.',
          createdByUserId: testId('user-1'),
          createdAt: CREATED,
        },
      },
      ownerUserId: testId('user-1'),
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

export function run(overrides: Partial<RunReadModel> = {}): RunReadModel {
  return {
    id: 'run-1',
    automationId: testId('automation-1'),
    automationName: 'Nightly audit',
    automationDeleted: false,
    projectId: testId('project-1'),
    status: 'completed',
    outcome: 'dispatched',
    skipReason: null,
    cause: 'manual',
    causeSummary: { label: 'Manual run', text: 'Started by hand', eventType: 'manual' },
    sessionId: testId('session-1'),
    sessionName: null,
    sessionNamed: false,
    branch: null,
    revisionNumber: 3,
    agent: 'claude-code',
    model: null,
    hostId: testId('host-1'),
    createdAt: UPDATED,
    scheduledFor: null,
    dispatchedAt: null,
    turn: null,
    routineTrace: null,
    ...overrides,
  };
}

export function webhookView(overrides: Partial<RoutineWebhookView> = {}): RoutineWebhookView {
  return {
    automationId: testId('routine-1'),
    tokenPrefix: 'owh_ab12cd',
    signed: true,
    issuedAt: CREATED,
    lastReceivedAt: null,
    ...overrides,
  };
}

export function storedEvent(overrides: Partial<StoredExternalEvent> = {}): StoredExternalEvent {
  return {
    id: 'event-1',
    organizationId: testId('org-1'),
    source: 'github',
    type: 'pr_opened',
    externalId: 'delivery-1:pr_opened',
    subject: { kind: 'repository', ref: '101', name: 'acme/atlas' },
    actor: { login: 'jordiparra', isOwnApp: false, id: '7' },
    attributes: { baseBranch: 'main', number: 124 },
    context: {
      ref: '#124',
      title: 'Harden API config loading',
      body: 'Not shown in a preview.',
      url: 'https://github.com/acme/atlas/pull/124',
    },
    occurredAt: new Date('2026-12-01T08:00:00.000Z'),
    receivedAt: new Date('2026-12-01T08:00:01.000Z'),
    schemaVersion: 1,
    ...overrides,
  };
}

export function triggerRow(
  source: string,
  config: Record<string, unknown>,
  overrides: Partial<AutomationTriggerOrmEntity> = {},
): AutomationTriggerOrmEntity {
  return {
    id: 'trigger-1',
    organizationId: testId('org-1'),
    automationId: testId('automation-1'),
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
