import { afterEach, expect, type Mock, vi } from 'vitest';
import type { BotApprovalRepositoryPort } from '../database/bot-approval.repository.port';
import type { BotConversationRepositoryPort } from '../database/bot-conversation.repository.port';
import type { BotFormRepositoryPort } from '../database/bot-form.repository.port';
import type { BotMessageRepositoryPort } from '../database/bot-message.repository.port';
import type { BotQuestionRepositoryPort } from '../database/bot-question.repository.port';
import type { BotSubscriptionRepositoryPort } from '../database/bot-subscription.repository.port';
import type { BotTurnRepositoryPort } from '../database/bot-turn.repository.port';
import type { BotStreamPort } from '../infrastructure/bot-stream.port';

/**
 * The bots-chat ports a turn, its delivery, a wake and an approval read and
 * write, each as a fake whose every method is a `vi.fn` of that method's own
 * signature, so a spec reads its calls and steers its answers without a cast.
 *
 * A fake is fresh per call: make one in each test's setup. Only the methods a
 * spec answers do anything; any other throws, naming the port and the method,
 * so a handler that starts reaching somewhere new fails its spec instead of
 * reading `undefined`. Each return type names every method of its port, so a
 * method added there does not compile here until it is listed.
 */

const unanswered = new WeakMap<object, string[]>();

/**
 * The methods no answer was given for that were called on `fakes` anyway, as
 * `Port.method`: a call the code under test swallowed (a `finally`, a
 * best-effort catch) still shows here.
 */
function unexpectedCallsTo(...fakes: object[]): string[] {
  return fakes.flatMap((fake) => unanswered.get(fake) ?? []);
}

/**
 * Fails each test of the calling file that called a method no answer was
 * given for, even one the code under test swallowed. Call it once at the top
 * of the file; pass each fake through what it returns as the setup makes it.
 */
export function watchUnexpectedCalls(): <T extends object>(fake: T) => T {
  const watched: object[] = [];
  afterEach(() => {
    const calls = unexpectedCallsTo(...watched.splice(0));
    expect(calls, 'calls no test expected').toEqual([]);
  });
  return (fake) => {
    watched.push(fake);
    return fake;
  };
}

function tracker(port: string): { calls: string[]; unexpected: (method: string) => () => never } {
  const calls: string[] = [];
  return {
    calls,
    unexpected: (method) => (): never => {
      calls.push(`${port}.${method}`);
      throw new Error(`${port}.${method} was called, and this test did not expect it`);
    },
  };
}

export type BotTurnRepositoryFake = {
  [K in keyof BotTurnRepositoryPort]: Mock<BotTurnRepositoryPort[K]>;
};

export function botTurnRepositoryFake(
  answers: Partial<BotTurnRepositoryPort> = {},
): BotTurnRepositoryFake {
  const { calls, unexpected } = tracker('BotTurnRepositoryPort');
  const fake: BotTurnRepositoryFake = {
    enqueue: vi.fn(answers.enqueue ?? unexpected('enqueue')),
    enqueueWithGoal: vi.fn(answers.enqueueWithGoal ?? unexpected('enqueueWithGoal')),
    enqueueWithLoop: vi.fn(answers.enqueueWithLoop ?? unexpected('enqueueWithLoop')),
    enqueueOnce: vi.fn(answers.enqueueOnce ?? unexpected('enqueueOnce')),
    enqueueContinuation: vi.fn(answers.enqueueContinuation ?? unexpected('enqueueContinuation')),
    enqueueLoopRun: vi.fn(answers.enqueueLoopRun ?? unexpected('enqueueLoopRun')),
    enqueueFromBot: vi.fn(answers.enqueueFromBot ?? unexpected('enqueueFromBot')),
    enqueueAnswer: vi.fn(answers.enqueueAnswer ?? unexpected('enqueueAnswer')),
    findOne: vi.fn(answers.findOne ?? unexpected('findOne')),
    findHolding: vi.fn(answers.findHolding ?? unexpected('findHolding')),
    findForRun: vi.fn(answers.findForRun ?? unexpected('findForRun')),
    findQueuedBySourcePrefix: vi.fn(
      answers.findQueuedBySourcePrefix ?? unexpected('findQueuedBySourcePrefix'),
    ),
    findLastContext: vi.fn(answers.findLastContext ?? unexpected('findLastContext')),
    findHeartbeatView: vi.fn(answers.findHeartbeatView ?? unexpected('findHeartbeatView')),
    findLastOnProvider: vi.fn(answers.findLastOnProvider ?? unexpected('findLastOnProvider')),
    findForConversation: vi.fn(answers.findForConversation ?? unexpected('findForConversation')),
    claim: vi.fn(answers.claim ?? unexpected('claim')),
    finish: vi.fn(answers.finish ?? unexpected('finish')),
    takeSteers: vi.fn(answers.takeSteers ?? unexpected('takeSteers')),
    findHeldFor: vi.fn(answers.findHeldFor ?? unexpected('findHeldFor')),
    requestCancel: vi.fn(answers.requestCancel ?? unexpected('requestCancel')),
    findRunningIn: vi.fn(answers.findRunningIn ?? unexpected('findRunningIn')),
    findWorkingBotIds: vi.fn(answers.findWorkingBotIds ?? unexpected('findWorkingBotIds')),
    findBotIdsWithUnreadFailure: vi.fn(
      answers.findBotIdsWithUnreadFailure ?? unexpected('findBotIdsWithUnreadFailure'),
    ),
    isCancelRequested: vi.fn(answers.isCancelRequested ?? unexpected('isCancelRequested')),
    clearConversation: vi.fn(answers.clearConversation ?? unexpected('clearConversation')),
  };
  unanswered.set(fake, calls);
  return fake;
}

export type BotMessageRepositoryFake = {
  [K in keyof BotMessageRepositoryPort]: Mock<BotMessageRepositoryPort[K]>;
};

export function botMessageRepositoryFake(
  answers: Partial<BotMessageRepositoryPort> = {},
): BotMessageRepositoryFake {
  const { calls, unexpected } = tracker('BotMessageRepositoryPort');
  const fake: BotMessageRepositoryFake = {
    insert: vi.fn(answers.insert ?? unexpected('insert')),
    insertOnce: vi.fn(answers.insertOnce ?? unexpected('insertOnce')),
    saveSteps: vi.fn(answers.saveSteps ?? unexpected('saveSteps')),
    findOne: vi.fn(answers.findOne ?? unexpected('findOne')),
    saveReaction: vi.fn(answers.saveReaction ?? unexpected('saveReaction')),
    saveReading: vi.fn(answers.saveReading ?? unexpected('saveReading')),
    placeSteer: vi.fn(answers.placeSteer ?? unexpected('placeSteer')),
    removeTurnWords: vi.fn(answers.removeTurnWords ?? unexpected('removeTurnWords')),
    findConversation: vi.fn(answers.findConversation ?? unexpected('findConversation')),
    search: vi.fn(answers.search ?? unexpected('search')),
    countConversation: vi.fn(answers.countConversation ?? unexpected('countConversation')),
    countTextBlocks: vi.fn(answers.countTextBlocks ?? unexpected('countTextBlocks')),
    findExportPage: vi.fn(answers.findExportPage ?? unexpected('findExportPage')),
    findOpening: vi.fn(answers.findOpening ?? unexpected('findOpening')),
    findTurnTexts: vi.fn(answers.findTurnTexts ?? unexpected('findTurnTexts')),
    findTurnLines: vi.fn(answers.findTurnLines ?? unexpected('findTurnLines')),
    turnCalledTools: vi.fn(answers.turnCalledTools ?? unexpected('turnCalledTools')),
    findHistory: vi.fn(answers.findHistory ?? unexpected('findHistory')),
    findRecent: vi.fn(answers.findRecent ?? unexpected('findRecent')),
    findUncovered: vi.fn(answers.findUncovered ?? unexpected('findUncovered')),
  };
  unanswered.set(fake, calls);
  return fake;
}

export type BotConversationRepositoryFake = {
  [K in keyof BotConversationRepositoryPort]: Mock<BotConversationRepositoryPort[K]>;
};

export function botConversationRepositoryFake(
  answers: Partial<BotConversationRepositoryPort> = {},
): BotConversationRepositoryFake {
  const { calls, unexpected } = tracker('BotConversationRepositoryPort');
  const fake: BotConversationRepositoryFake = {
    deleteWithin: vi.fn(answers.deleteWithin ?? unexpected('deleteWithin')),
    conversationAt: vi.fn(answers.conversationAt ?? unexpected('conversationAt')),
    findChannelChat: vi.fn(answers.findChannelChat ?? unexpected('findChannelChat')),
  };
  unanswered.set(fake, calls);
  return fake;
}

export type BotSubscriptionRepositoryFake = {
  [K in keyof BotSubscriptionRepositoryPort]: Mock<BotSubscriptionRepositoryPort[K]>;
};

export function botSubscriptionRepositoryFake(
  answers: Partial<BotSubscriptionRepositoryPort> = {},
): BotSubscriptionRepositoryFake {
  const { calls, unexpected } = tracker('BotSubscriptionRepositoryPort');
  const fake: BotSubscriptionRepositoryFake = {
    subscribe: vi.fn(answers.subscribe ?? unexpected('subscribe')),
    findForWake: vi.fn(answers.findForWake ?? unexpected('findForWake')),
    findIdsForSession: vi.fn(answers.findIdsForSession ?? unexpected('findIdsForSession')),
    findIdsForPullRequest: vi.fn(
      answers.findIdsForPullRequest ?? unexpected('findIdsForPullRequest'),
    ),
    findIdsForPlan: vi.fn(answers.findIdsForPlan ?? unexpected('findIdsForPlan')),
    findForBot: vi.fn(answers.findForBot ?? unexpected('findForBot')),
    countForBot: vi.fn(answers.countForBot ?? unexpected('countForBot')),
    recordWake: vi.fn(answers.recordWake ?? unexpected('recordWake')),
    claimWake: vi.fn(answers.claimWake ?? unexpected('claimWake')),
    countWake: vi.fn(answers.countWake ?? unexpected('countWake')),
    releaseWake: vi.fn(answers.releaseWake ?? unexpected('releaseWake')),
    end: vi.fn(answers.end ?? unexpected('end')),
    unsubscribe: vi.fn(answers.unsubscribe ?? unexpected('unsubscribe')),
    unsubscribePullRequest: vi.fn(
      answers.unsubscribePullRequest ?? unexpected('unsubscribePullRequest'),
    ),
    unsubscribePlan: vi.fn(answers.unsubscribePlan ?? unexpected('unsubscribePlan')),
    endForMilestone: vi.fn(answers.endForMilestone ?? unexpected('endForMilestone')),
    findForTerminalWatch: vi.fn(answers.findForTerminalWatch ?? unexpected('findForTerminalWatch')),
    attachTerminalWatch: vi.fn(answers.attachTerminalWatch ?? unexpected('attachTerminalWatch')),
  };
  unanswered.set(fake, calls);
  return fake;
}

export type BotApprovalRepositoryFake = {
  [K in keyof BotApprovalRepositoryPort]: Mock<BotApprovalRepositoryPort[K]>;
};

export function botApprovalRepositoryFake(
  answers: Partial<BotApprovalRepositoryPort> = {},
): BotApprovalRepositoryFake {
  const { calls, unexpected } = tracker('BotApprovalRepositoryPort');
  const fake: BotApprovalRepositoryFake = {
    insertPending: vi.fn(answers.insertPending ?? unexpected('insertPending')),
    findOne: vi.fn(answers.findOne ?? unexpected('findOne')),
    findForRun: vi.fn(answers.findForRun ?? unexpected('findForRun')),
    findPending: vi.fn(answers.findPending ?? unexpected('findPending')),
    findForBot: vi.fn(answers.findForBot ?? unexpected('findForBot')),
    findInWorkspace: vi.fn(answers.findInWorkspace ?? unexpected('findInWorkspace')),
    findPendingBotIds: vi.fn(answers.findPendingBotIds ?? unexpected('findPendingBotIds')),
    saveTransition: vi.fn(answers.saveTransition ?? unexpected('saveTransition')),
  };
  unanswered.set(fake, calls);
  return fake;
}

export type BotFormRepositoryFake = {
  [K in keyof BotFormRepositoryPort]: Mock<BotFormRepositoryPort[K]>;
};

export function botFormRepositoryFake(
  answers: Partial<BotFormRepositoryPort> = {},
): BotFormRepositoryFake {
  const { calls, unexpected } = tracker('BotFormRepositoryPort');
  const fake: BotFormRepositoryFake = {
    insertPending: vi.fn(answers.insertPending ?? unexpected('insertPending')),
    findOne: vi.fn(answers.findOne ?? unexpected('findOne')),
    findPending: vi.fn(answers.findPending ?? unexpected('findPending')),
    findPendingBotIds: vi.fn(answers.findPendingBotIds ?? unexpected('findPendingBotIds')),
    saveTransition: vi.fn(answers.saveTransition ?? unexpected('saveTransition')),
  };
  unanswered.set(fake, calls);
  return fake;
}

export type BotQuestionRepositoryFake = {
  [K in keyof BotQuestionRepositoryPort]: Mock<BotQuestionRepositoryPort[K]>;
};

export function botQuestionRepositoryFake(
  answers: Partial<BotQuestionRepositoryPort> = {},
): BotQuestionRepositoryFake {
  const { calls, unexpected } = tracker('BotQuestionRepositoryPort');
  const fake: BotQuestionRepositoryFake = {
    insertPending: vi.fn(answers.insertPending ?? unexpected('insertPending')),
    findOne: vi.fn(answers.findOne ?? unexpected('findOne')),
    findPending: vi.fn(answers.findPending ?? unexpected('findPending')),
    findPendingBotIds: vi.fn(answers.findPendingBotIds ?? unexpected('findPendingBotIds')),
    saveTransition: vi.fn(answers.saveTransition ?? unexpected('saveTransition')),
  };
  unanswered.set(fake, calls);
  return fake;
}

export type BotStreamFake = { [K in keyof BotStreamPort]: Mock<BotStreamPort[K]> };

export function botStreamFake(answers: Partial<BotStreamPort> = {}): BotStreamFake {
  const { calls, unexpected } = tracker('BotStreamPort');
  const fake: BotStreamFake = {
    publish: vi.fn(answers.publish ?? unexpected('publish')),
    write: vi.fn(answers.write ?? unexpected('write')),
    settle: vi.fn(answers.settle ?? unexpected('settle')),
    forget: vi.fn(answers.forget ?? unexpected('forget')),
    inFlight: vi.fn(answers.inFlight ?? unexpected('inFlight')),
    subscribe: vi.fn(answers.subscribe ?? unexpected('subscribe')),
  };
  unanswered.set(fake, calls);
  return fake;
}
