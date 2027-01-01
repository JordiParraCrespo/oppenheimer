import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { AutomationRunTargetPort } from '../application/runs/automation-run-target.port';
import type { AutomationRepositoryPort } from '../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../database/automation-run.repository.port';
import type { AutomationSettingsRepositoryPort } from '../database/automation-settings.repository.port';
import { type AutomationWebhookRepositoryPort } from '../database/automation-webhook.repository.port';

/**
 * The automations module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type AutomationRunRepositoryFake = PortFake<AutomationRunRepositoryPort>;

export function automationRunRepositoryFake(
  answers: Partial<AutomationRunRepositoryPort> = {},
): AutomationRunRepositoryFake {
  const fake = fakeOf<AutomationRunRepositoryPort>('AutomationRunRepositoryPort');
  return fake.track({
    insertFiring: vi.fn(answers.insertFiring ?? fake.unexpected('insertFiring')),
    findOneForSystem: vi.fn(answers.findOneForSystem ?? fake.unexpected('findOneForSystem')),
    findOneBySessionForSystem: vi.fn(
      answers.findOneBySessionForSystem ?? fake.unexpected('findOneBySessionForSystem'),
    ),
    findClaimedAtForSystem: vi.fn(
      answers.findClaimedAtForSystem ?? fake.unexpected('findClaimedAtForSystem'),
    ),
    findStartedSessionForSystem: vi.fn(
      answers.findStartedSessionForSystem ?? fake.unexpected('findStartedSessionForSystem'),
    ),
    restageStalled: vi.fn(answers.restageStalled ?? fake.unexpected('restageStalled')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    fireUnderCaps: vi.fn(answers.fireUnderCaps ?? fake.unexpected('fireUnderCaps')),
    countLiveForAutomation: vi.fn(
      answers.countLiveForAutomation ?? fake.unexpected('countLiveForAutomation'),
    ),
    countLiveOnHost: vi.fn(answers.countLiveOnHost ?? fake.unexpected('countLiveOnHost')),
    claimSlot: vi.fn(answers.claimSlot ?? fake.unexpected('claimSlot')),
    findLiveDispatchedBefore: vi.fn(
      answers.findLiveDispatchedBefore ?? fake.unexpected('findLiveDispatchedBefore'),
    ),
    page: vi.fn(answers.page ?? fake.unexpected('page')),
    history: vi.fn(answers.history ?? fake.unexpected('history')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    countsByDay: vi.fn(answers.countsByDay ?? fake.unexpected('countsByDay')),
    digests: vi.fn(answers.digests ?? fake.unexpected('digests')),
    deleteBefore: vi.fn(answers.deleteBefore ?? fake.unexpected('deleteBefore')),
  });
}

export type AutomationRepositoryFake = PortFake<AutomationRepositoryPort>;

export function automationRepositoryFake(
  answers: Partial<AutomationRepositoryPort> = {},
): AutomationRepositoryFake {
  const fake = fakeOf<AutomationRepositoryPort>('AutomationRepositoryPort');
  return fake.track({
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    findRoutinesOfBot: vi.fn(answers.findRoutinesOfBot ?? fake.unexpected('findRoutinesOfBot')),
    page: vi.fn(answers.page ?? fake.unexpected('page')),
    facets: vi.fn(answers.facets ?? fake.unexpected('facets')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    findManyByIdForSystem: vi.fn(
      answers.findManyByIdForSystem ?? fake.unexpected('findManyByIdForSystem'),
    ),
    findOneByIdForSystem: vi.fn(
      answers.findOneByIdForSystem ?? fake.unexpected('findOneByIdForSystem'),
    ),
    findOneClaimedByRunForSystem: vi.fn(
      answers.findOneClaimedByRunForSystem ?? fake.unexpected('findOneClaimedByRunForSystem'),
    ),
    findWatchedSubjects: vi.fn(
      answers.findWatchedSubjects ?? fake.unexpected('findWatchedSubjects'),
    ),
    findEventCandidates: vi.fn(
      answers.findEventCandidates ?? fake.unexpected('findEventCandidates'),
    ),
    fireDueSchedules: vi.fn(answers.fireDueSchedules ?? fake.unexpected('fireDueSchedules')),
    findLiveOnHostForSystem: vi.fn(
      answers.findLiveOnHostForSystem ?? fake.unexpected('findLiveOnHostForSystem'),
    ),
    findLiveInProjectForSystem: vi.fn(
      answers.findLiveInProjectForSystem ?? fake.unexpected('findLiveInProjectForSystem'),
    ),
    findRoutinesOfBotForSystem: vi.fn(
      answers.findRoutinesOfBotForSystem ?? fake.unexpected('findRoutinesOfBotForSystem'),
    ),
    saveForSystem: vi.fn(answers.saveForSystem ?? fake.unexpected('saveForSystem')),
    eraseWorkspace: vi.fn(answers.eraseWorkspace ?? fake.unexpected('eraseWorkspace')),
  });
}

export type AutomationWebhookRepositoryFake = PortFake<AutomationWebhookRepositoryPort>;

export function automationWebhookRepositoryFake(
  answers: Partial<AutomationWebhookRepositoryPort> = {},
): AutomationWebhookRepositoryFake {
  const fake = fakeOf<AutomationWebhookRepositoryPort>('AutomationWebhookRepositoryPort');
  return fake.track({
    issue: vi.fn(answers.issue ?? fake.unexpected('issue')),
    revoke: vi.fn(answers.revoke ?? fake.unexpected('revoke')),
    revokeIssuedUnverified: vi.fn(
      answers.revokeIssuedUnverified ?? fake.unexpected('revokeIssuedUnverified'),
    ),
    findByTokenHash: vi.fn(answers.findByTokenHash ?? fake.unexpected('findByTokenHash')),
    findViews: vi.fn(answers.findViews ?? fake.unexpected('findViews')),
    markReceived: vi.fn(answers.markReceived ?? fake.unexpected('markReceived')),
  });
}

export type AutomationSettingsRepositoryFake = PortFake<AutomationSettingsRepositoryPort>;

export function automationSettingsRepositoryFake(
  answers: Partial<AutomationSettingsRepositoryPort> = {},
): AutomationSettingsRepositoryFake {
  const fake = fakeOf<AutomationSettingsRepositoryPort>('AutomationSettingsRepositoryPort');
  return fake.track({
    find: vi.fn(answers.find ?? fake.unexpected('find')),
    findMany: vi.fn(answers.findMany ?? fake.unexpected('findMany')),
    upsert: vi.fn(answers.upsert ?? fake.unexpected('upsert')),
  });
}

export type AutomationRunTargetFake = PortFake<Required<AutomationRunTargetPort>, 'kind'>;

export function automationRunTargetFake(
  answers: Partial<AutomationRunTargetPort> = {},
): AutomationRunTargetFake {
  const fake = fakeOf<AutomationRunTargetPort>('AutomationRunTargetPort');
  return fake.track({
    kind: answers.kind ?? 'session',
    findLaunched: vi.fn(answers.findLaunched ?? fake.unexpected('findLaunched')),
    recover: vi.fn(answers.recover ?? fake.unexpected('recover')),
    decide: vi.fn(answers.decide ?? fake.unexpected('decide')),
    launch: vi.fn(answers.launch ?? fake.unexpected('launch')),
    refusalOf: vi.fn(answers.refusalOf ?? fake.unexpected('refusalOf')),
  });
}
