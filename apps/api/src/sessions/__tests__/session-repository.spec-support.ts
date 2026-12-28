import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { SessionTerminalWatchRepositoryPort } from '../database/session-terminal-watch.repository.port';
import type { WorkSessionRepositoryPort } from '../database/work-session.repository.port';
import type { WorkSessionEntity } from '../domain/work-session.entity';

export type WorkSessionRepositoryFake = PortFake<WorkSessionRepositoryPort>;
export type SessionTerminalWatchRepositoryFake = PortFake<SessionTerminalWatchRepositoryPort>;

/** The answer of a read that hands its sessions out in batches: these, in this order. */
export async function* sessionBatches(
  ...batches: WorkSessionEntity[][]
): AsyncGenerator<WorkSessionEntity[]> {
  yield* batches;
}

/**
 * A fresh `WorkSessionRepositoryPort` fake for one test. Only the methods a spec
 * answers do anything; any other throws, naming itself, so a handler that starts
 * reading or writing the sessions somewhere new fails its spec instead of reading
 * `undefined`. What every fake promises is `src/__tests__/port-fakes.spec.ts`.
 */
export function workSessionRepositoryFake(
  answers: Partial<WorkSessionRepositoryPort> = {},
): WorkSessionRepositoryFake {
  const fake = fakeOf<WorkSessionRepositoryPort>('WorkSessionRepositoryPort');
  return fake.track({
    findUnresolvedForHostForMachine: vi.fn(
      answers.findUnresolvedForHostForMachine ?? fake.unexpected('findUnresolvedForHostForMachine'),
    ),
    findStoppedToSettleForMachine: vi.fn(
      answers.findStoppedToSettleForMachine ?? fake.unexpected('findStoppedToSettleForMachine'),
    ),
    findRunningOnHostForSystem: vi.fn(
      answers.findRunningOnHostForSystem ?? fake.unexpected('findRunningOnHostForSystem'),
    ),
    findUnresolvedOnHostForSystem: vi.fn(
      answers.findUnresolvedOnHostForSystem ?? fake.unexpected('findUnresolvedOnHostForSystem'),
    ),
    findWatchingPullForSystem: vi.fn(
      answers.findWatchingPullForSystem ?? fake.unexpected('findWatchingPullForSystem'),
    ),
    findBotsOnBranchForSystem: vi.fn(
      answers.findBotsOnBranchForSystem ?? fake.unexpected('findBotsOnBranchForSystem'),
    ),
    countRunningByHost: vi.fn(answers.countRunningByHost ?? fake.unexpected('countRunningByHost')),
    countRunningChildrenForMachine: vi.fn(
      answers.countRunningChildrenForMachine ?? fake.unexpected('countRunningChildrenForMachine'),
    ),
    namesUserOutside: vi.fn(answers.namesUserOutside ?? fake.unexpected('namesUserOutside')),
    eraseWorkspace: vi.fn(answers.eraseWorkspace ?? fake.unexpected('eraseWorkspace')),
    createIfUnclaimed: vi.fn(answers.createIfUnclaimed ?? fake.unexpected('createIfUnclaimed')),
    saveCloudRunIf: vi.fn(answers.saveCloudRunIf ?? fake.unexpected('saveCloudRunIf')),
    appendEvents: vi.fn(answers.appendEvents ?? fake.unexpected('appendEvents')),
    appendEventsIf: vi.fn(answers.appendEventsIf ?? fake.unexpected('appendEventsIf')),
    whileStopOwed: vi.fn(answers.whileStopOwed ?? fake.unexpected('whileStopOwed')),
    appendConversationName: vi.fn(
      answers.appendConversationName ?? fake.unexpected('appendConversationName'),
    ),
    appendEventsForHost: vi.fn(
      answers.appendEventsForHost ?? fake.unexpected('appendEventsForHost'),
    ),
    appendMove: vi.fn(answers.appendMove ?? fake.unexpected('appendMove')),
    insertCheckout: vi.fn(answers.insertCheckout ?? fake.unexpected('insertCheckout')),
    retireCheckout: vi.fn(answers.retireCheckout ?? fake.unexpected('retireCheckout')),
    findAllPaginated: vi.fn(answers.findAllPaginated ?? fake.unexpected('findAllPaginated')),
    search: vi.fn(answers.search ?? fake.unexpected('search')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    hasCloudSessionFor: vi.fn(answers.hasCloudSessionFor ?? fake.unexpected('hasCloudSessionFor')),
    findCloudByCloudIds: vi.fn(
      answers.findCloudByCloudIds ?? fake.unexpected('findCloudByCloudIds'),
    ),
    findOneByIdempotencyKey: vi.fn(
      answers.findOneByIdempotencyKey ?? fake.unexpected('findOneByIdempotencyKey'),
    ),
    findOneByIdForMachine: vi.fn(
      answers.findOneByIdForMachine ?? fake.unexpected('findOneByIdForMachine'),
    ),
    findAttachTargetForMachine: vi.fn(
      answers.findAttachTargetForMachine ?? fake.unexpected('findAttachTargetForMachine'),
    ),
    findFirstPrompt: vi.fn(answers.findFirstPrompt ?? fake.unexpected('findFirstPrompt')),
    findConversationNameMark: vi.fn(
      answers.findConversationNameMark ?? fake.unexpected('findConversationNameMark'),
    ),
    findEvents: vi.fn(answers.findEvents ?? fake.unexpected('findEvents')),
    findLatestEvents: vi.fn(answers.findLatestEvents ?? fake.unexpected('findLatestEvents')),
    countUnresolvedForProject: vi.fn(
      answers.countUnresolvedForProject ?? fake.unexpected('countUnresolvedForProject'),
    ),
    findRecentFolders: vi.fn(answers.findRecentFolders ?? fake.unexpected('findRecentFolders')),
  });
}

/** A fresh `SessionTerminalWatchRepositoryPort` fake; an unanswered method throws. */
export function sessionTerminalWatchRepositoryFake(
  answers: Partial<SessionTerminalWatchRepositoryPort> = {},
): SessionTerminalWatchRepositoryFake {
  const fake = fakeOf<SessionTerminalWatchRepositoryPort>('SessionTerminalWatchRepositoryPort');
  return fake.track({
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    findForSessions: vi.fn(answers.findForSessions ?? fake.unexpected('findForSessions')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    recordMatches: vi.fn(answers.recordMatches ?? fake.unexpected('recordMatches')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}
