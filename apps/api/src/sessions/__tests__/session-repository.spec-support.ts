import { type Mock, vi } from 'vitest';
import type { UserRepositoryPort } from '../../users/database/user.repository.port';
import type { SessionTerminalWatchRepositoryPort } from '../database/session-terminal-watch.repository.port';
import type { WorkSessionRepositoryPort } from '../database/work-session.repository.port';

/**
 * A port whose every method is a `vi.fn` of that method's own signature, so a
 * spec reads its calls and steers its answers without a cast.
 */
export type RepositoryFake<Port> = {
  [K in keyof Port]: Port[K] extends (...args: infer A) => infer R
    ? Mock<(...args: A) => R>
    : never;
};

export type WorkSessionRepositoryFake = RepositoryFake<WorkSessionRepositoryPort>;
export type SessionTerminalWatchRepositoryFake = RepositoryFake<SessionTerminalWatchRepositoryPort>;
export type UserRepositoryFake = RepositoryFake<UserRepositoryPort>;

/** Throws for a method the test gave no answer, naming the port and the method. */
function unexpected(port: string, method: string) {
  return (): never => {
    throw new Error(`${port}.${method} was called, and this test did not expect it`);
  };
}

/**
 * A fresh `WorkSessionRepositoryPort` fake for one test. Only the methods a spec
 * answers do anything; any other throws, naming itself, so a handler that starts
 * reading or writing the sessions somewhere new fails its spec instead of reading
 * `undefined`. The return type names every method of the port, and
 * `session-repository-fake.spec.ts` compares the keys with the port's source, so
 * a method added there fails until it is listed here.
 */
export function workSessionRepositoryFake(
  answers: Partial<WorkSessionRepositoryPort> = {},
): WorkSessionRepositoryFake {
  const none = (method: keyof WorkSessionRepositoryPort) =>
    unexpected('WorkSessionRepositoryPort', method);
  return {
    findUnresolvedForHostForMachine: vi.fn(
      answers.findUnresolvedForHostForMachine ?? none('findUnresolvedForHostForMachine'),
    ),
    findRunningOnHostForSystem: vi.fn(
      answers.findRunningOnHostForSystem ?? none('findRunningOnHostForSystem'),
    ),
    findUnresolvedOnHostForSystem: vi.fn(
      answers.findUnresolvedOnHostForSystem ?? none('findUnresolvedOnHostForSystem'),
    ),
    findWatchingPullForSystem: vi.fn(
      answers.findWatchingPullForSystem ?? none('findWatchingPullForSystem'),
    ),
    findBotsOnBranchForSystem: vi.fn(
      answers.findBotsOnBranchForSystem ?? none('findBotsOnBranchForSystem'),
    ),
    countRunningByHost: vi.fn(answers.countRunningByHost ?? none('countRunningByHost')),
    countRunningChildrenForMachine: vi.fn(
      answers.countRunningChildrenForMachine ?? none('countRunningChildrenForMachine'),
    ),
    eraseWorkspace: vi.fn(answers.eraseWorkspace ?? none('eraseWorkspace')),
    createIfUnclaimed: vi.fn(answers.createIfUnclaimed ?? none('createIfUnclaimed')),
    saveCloudRunIf: vi.fn(answers.saveCloudRunIf ?? none('saveCloudRunIf')),
    appendEvents: vi.fn(answers.appendEvents ?? none('appendEvents')),
    appendEventsIf: vi.fn(answers.appendEventsIf ?? none('appendEventsIf')),
    appendConversationName: vi.fn(answers.appendConversationName ?? none('appendConversationName')),
    appendEventsForHost: vi.fn(answers.appendEventsForHost ?? none('appendEventsForHost')),
    appendMove: vi.fn(answers.appendMove ?? none('appendMove')),
    insertCheckout: vi.fn(answers.insertCheckout ?? none('insertCheckout')),
    retireCheckout: vi.fn(answers.retireCheckout ?? none('retireCheckout')),
    findAllPaginated: vi.fn(answers.findAllPaginated ?? none('findAllPaginated')),
    search: vi.fn(answers.search ?? none('search')),
    findOneById: vi.fn(answers.findOneById ?? none('findOneById')),
    hasCloudSessionFor: vi.fn(answers.hasCloudSessionFor ?? none('hasCloudSessionFor')),
    findCloudByCloudIds: vi.fn(answers.findCloudByCloudIds ?? none('findCloudByCloudIds')),
    findOneByIdempotencyKey: vi.fn(
      answers.findOneByIdempotencyKey ?? none('findOneByIdempotencyKey'),
    ),
    findOneByIdForMachine: vi.fn(answers.findOneByIdForMachine ?? none('findOneByIdForMachine')),
    findAttachTargetForMachine: vi.fn(
      answers.findAttachTargetForMachine ?? none('findAttachTargetForMachine'),
    ),
    findFirstPrompt: vi.fn(answers.findFirstPrompt ?? none('findFirstPrompt')),
    findConversationNameMark: vi.fn(
      answers.findConversationNameMark ?? none('findConversationNameMark'),
    ),
    findEvents: vi.fn(answers.findEvents ?? none('findEvents')),
    findLatestEvents: vi.fn(answers.findLatestEvents ?? none('findLatestEvents')),
    countUnresolvedForProject: vi.fn(
      answers.countUnresolvedForProject ?? none('countUnresolvedForProject'),
    ),
    findRecentFolders: vi.fn(answers.findRecentFolders ?? none('findRecentFolders')),
  };
}

/** A fresh `SessionTerminalWatchRepositoryPort` fake; an unanswered method throws. */
export function sessionTerminalWatchRepositoryFake(
  answers: Partial<SessionTerminalWatchRepositoryPort> = {},
): SessionTerminalWatchRepositoryFake {
  const none = (method: keyof SessionTerminalWatchRepositoryPort) =>
    unexpected('SessionTerminalWatchRepositoryPort', method);
  return {
    insert: vi.fn(answers.insert ?? none('insert')),
    findForSessions: vi.fn(answers.findForSessions ?? none('findForSessions')),
    findOne: vi.fn(answers.findOne ?? none('findOne')),
    recordMatches: vi.fn(answers.recordMatches ?? none('recordMatches')),
    delete: vi.fn(answers.delete ?? none('delete')),
  };
}

/**
 * A fresh fake of the users module's `UserRepositoryPort`, which the session
 * launch reads the creator's git author through; an unanswered method throws.
 */
export function userRepositoryFake(answers: Partial<UserRepositoryPort> = {}): UserRepositoryFake {
  const none = (method: keyof UserRepositoryPort) => unexpected('UserRepositoryPort', method);
  return {
    insert: vi.fn(answers.insert ?? none('insert')),
    save: vi.fn(answers.save ?? none('save')),
    findOneById: vi.fn(answers.findOneById ?? none('findOneById')),
    delete: vi.fn(answers.delete ?? none('delete')),
    findOneByEmail: vi.fn(answers.findOneByEmail ?? none('findOneByEmail')),
    findUsers: vi.fn(answers.findUsers ?? none('findUsers')),
  };
}
