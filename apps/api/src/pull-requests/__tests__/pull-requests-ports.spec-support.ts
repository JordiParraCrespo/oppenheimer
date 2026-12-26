import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { PullRequestSyncJobsPort } from '../application/pull-request-sync-jobs.port';
import type { CiFindingRepositoryPort } from '../database/ci-finding.repository.port';
import type { PullRequestRepositoryPort } from '../database/pull-request.repository.port';
import type { ReviewSessionRepositoryPort } from '../database/review-session.repository.port';
import type { WatchedRepositoryRepositoryPort } from '../database/watched-repository.repository.port';

/**
 * The pull-requests module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type WatchedRepositoryRepositoryFake = PortFake<WatchedRepositoryRepositoryPort>;

export function watchedRepositoryRepositoryFake(
  answers: Partial<WatchedRepositoryRepositoryPort> = {},
): WatchedRepositoryRepositoryFake {
  const fake = fakeOf<WatchedRepositoryRepositoryPort>('WatchedRepositoryRepositoryPort');
  return fake.track({
    findOwn: vi.fn(answers.findOwn ?? fake.unexpected('findOwn')),
    watch: vi.fn(answers.watch ?? fake.unexpected('watch')),
    unwatch: vi.fn(answers.unwatch ?? fake.unexpected('unwatch')),
    readerForSystem: vi.fn(answers.readerForSystem ?? fake.unexpected('readerForSystem')),
  });
}

export type PullRequestRepositoryFake = PortFake<PullRequestRepositoryPort>;

export function pullRequestRepositoryFake(
  answers: Partial<PullRequestRepositoryPort> = {},
): PullRequestRepositoryFake {
  const fake = fakeOf<PullRequestRepositoryPort>('PullRequestRepositoryPort');
  return fake.track({
    page: vi.fn(answers.page ?? fake.unexpected('page')),
    syncStates: vi.fn(answers.syncStates ?? fake.unexpected('syncStates')),
    upsert: vi.fn(answers.upsert ?? fake.unexpected('upsert')),
    reconcile: vi.fn(answers.reconcile ?? fake.unexpected('reconcile')),
    storedVersionsForSystem: vi.fn(
      answers.storedVersionsForSystem ?? fake.unexpected('storedVersionsForSystem'),
    ),
    walkForSystem: vi.fn(answers.walkForSystem ?? fake.unexpected('walkForSystem')),
    close: vi.fn(answers.close ?? fake.unexpected('close')),
    dropRepository: vi.fn(answers.dropRepository ?? fake.unexpected('dropRepository')),
    clearRepository: vi.fn(answers.clearRepository ?? fake.unexpected('clearRepository')),
    track: vi.fn(answers.track ?? fake.unexpected('track')),
    recordSync: vi.fn(answers.recordSync ?? fake.unexpected('recordSync')),
    claimDue: vi.fn(answers.claimDue ?? fake.unexpected('claimDue')),
    organizationsTrackingForSystem: vi.fn(
      answers.organizationsTrackingForSystem ?? fake.unexpected('organizationsTrackingForSystem'),
    ),
    numbersAtHeadForSystem: vi.fn(
      answers.numbersAtHeadForSystem ?? fake.unexpected('numbersAtHeadForSystem'),
    ),
  });
}

export type PullRequestSyncJobsFake = PortFake<PullRequestSyncJobsPort>;

export function pullRequestSyncJobsFake(
  answers: Partial<PullRequestSyncJobsPort> = {},
): PullRequestSyncJobsFake {
  const fake = fakeOf<PullRequestSyncJobsPort>('PullRequestSyncJobsPort');
  return fake.track({
    reconcile: vi.fn(answers.reconcile ?? fake.unexpected('reconcile')),
    refresh: vi.fn(answers.refresh ?? fake.unexpected('refresh')),
  });
}

export type CiFindingRepositoryFake = PortFake<CiFindingRepositoryPort>;

export function ciFindingRepositoryFake(
  answers: Partial<CiFindingRepositoryPort> = {},
): CiFindingRepositoryFake {
  const fake = fakeOf<CiFindingRepositoryPort>('CiFindingRepositoryPort');
  return fake.track({
    record: vi.fn(answers.record ?? fake.unexpected('record')),
    findForHead: vi.fn(answers.findForHead ?? fake.unexpected('findForHead')),
    tallyIn: vi.fn(answers.tallyIn ?? fake.unexpected('tallyIn')),
    latestIn: vi.fn(answers.latestIn ?? fake.unexpected('latestIn')),
  });
}

export type ReviewSessionRepositoryFake = PortFake<ReviewSessionRepositoryPort>;

export function reviewSessionRepositoryFake(
  answers: Partial<ReviewSessionRepositoryPort> = {},
): ReviewSessionRepositoryFake {
  const fake = fakeOf<ReviewSessionRepositoryPort>('ReviewSessionRepositoryPort');
  return fake.track({
    link: vi.fn(answers.link ?? fake.unexpected('link')),
    startedIn: vi.fn(answers.startedIn ?? fake.unexpected('startedIn')),
  });
}
