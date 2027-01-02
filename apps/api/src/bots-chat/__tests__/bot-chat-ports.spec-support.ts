import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { BotApprovalRequesterPort } from '../application/approvals/bot-approval-requester.port';
import type { BotOpeningMediaReaderPort } from '../application/messages/bot-opening-media-reader.port';
import type { BotOwnImagesPort } from '../application/messages/bot-own-images.port';
import type { BotShownImagesPort } from '../application/messages/bot-shown-images.port';
import type { BotMailAccountsPort } from '../application/tools/bot-mail-accounts.port';
import type { BotFinderPort } from '../application/turns/bot-finder.port';
import type { BotOwnerScopePort } from '../application/turns/bot-owner-scope.port';
import type { BotWakeTurnsPort } from '../application/turns/bot-wake-turns.port';
import type { BotApprovalRepositoryPort } from '../database/bot-approval.repository.port';
import type { BotAttachmentRepositoryPort } from '../database/bot-attachment.repository.port';
import type { BotConversationRepositoryPort } from '../database/bot-conversation.repository.port';
import type { BotConversationSummaryRepositoryPort } from '../database/bot-conversation-summary.repository.port';
import type { BotFollowUpRepositoryPort } from '../database/bot-follow-up.repository.port';
import type { BotFormRepositoryPort } from '../database/bot-form.repository.port';
import type { BotGoalRepositoryPort } from '../database/bot-goal.repository.port';
import type { BotHostConversationRepositoryPort } from '../database/bot-host-conversation.repository.port';
import type { BotLoopRepositoryPort } from '../database/bot-loop.repository.port';
import type { BotMemoryDreamRepositoryPort } from '../database/bot-memory-dream.repository.port';
import type { BotMessageRepositoryPort } from '../database/bot-message.repository.port';
import type { BotPermissionRuleRepositoryPort } from '../database/bot-permission-rule.repository.port';
import type { BotQuestionRepositoryPort } from '../database/bot-question.repository.port';
import type { BotToolPermissionRepositoryPort } from '../database/bot-tool-permission.repository.port';
import type { BotTurnRepositoryPort } from '../database/bot-turn.repository.port';
import type { BotUsageRepositoryPort } from '../database/bot-usage.repository.port';
import type { BotAttachmentFilesPort } from '../infrastructure/bot-attachment-files.port';
import type { BotSkillReviewsPort } from '../infrastructure/bot-skill-reviews.port';
import type { BotStreamPort } from '../infrastructure/bot-stream.port';
import type { OwnerHostsPort } from '../infrastructure/owner-hosts.port';

/**
 * The bots-chat module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type BotUsageRepositoryFake = PortFake<BotUsageRepositoryPort>;

export function botUsageRepositoryFake(
  answers: Partial<BotUsageRepositoryPort> = {},
): BotUsageRepositoryFake {
  const fake = fakeOf<BotUsageRepositoryPort>('BotUsageRepositoryPort');
  return fake.track({
    recordCall: vi.fn(answers.recordCall ?? fake.unexpected('recordCall')),
    findForBot: vi.fn(answers.findForBot ?? fake.unexpected('findForBot')),
    lastCallAt: vi.fn(answers.lastCallAt ?? fake.unexpected('lastCallAt')),
  });
}

export type BotStreamFake = PortFake<BotStreamPort>;

export function botStreamFake(answers: Partial<BotStreamPort> = {}): BotStreamFake {
  const fake = fakeOf<BotStreamPort>('BotStreamPort');
  return fake.track({
    publish: vi.fn(answers.publish ?? fake.unexpected('publish')),
    write: vi.fn(answers.write ?? fake.unexpected('write')),
    settle: vi.fn(answers.settle ?? fake.unexpected('settle')),
    forget: vi.fn(answers.forget ?? fake.unexpected('forget')),
    inFlight: vi.fn(answers.inFlight ?? fake.unexpected('inFlight')),
    subscribe: vi.fn(answers.subscribe ?? fake.unexpected('subscribe')),
  });
}

export type BotAttachmentRepositoryFake = PortFake<BotAttachmentRepositoryPort>;

export function botAttachmentRepositoryFake(
  answers: Partial<BotAttachmentRepositoryPort> = {},
): BotAttachmentRepositoryFake {
  const fake = fakeOf<BotAttachmentRepositoryPort>('BotAttachmentRepositoryPort');
  return fake.track({
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    findForBot: vi.fn(answers.findForBot ?? fake.unexpected('findForBot')),
    findManyForBot: vi.fn(answers.findManyForBot ?? fake.unexpected('findManyForBot')),
    findInConversation: vi.fn(answers.findInConversation ?? fake.unexpected('findInConversation')),
    findForMessage: vi.fn(answers.findForMessage ?? fake.unexpected('findForMessage')),
    findUnclaimedBefore: vi.fn(
      answers.findUnclaimedBefore ?? fake.unexpected('findUnclaimedBefore'),
    ),
    deleteUnclaimed: vi.fn(answers.deleteUnclaimed ?? fake.unexpected('deleteUnclaimed')),
  });
}

export type BotAttachmentFilesFake = PortFake<BotAttachmentFilesPort>;

export function botAttachmentFilesFake(
  answers: Partial<BotAttachmentFilesPort> = {},
): BotAttachmentFilesFake {
  const fake = fakeOf<BotAttachmentFilesPort>('BotAttachmentFilesPort');
  return fake.track({
    store: vi.fn(answers.store ?? fake.unexpected('store')),
    read: vi.fn(answers.read ?? fake.unexpected('read')),
    remove: vi.fn(answers.remove ?? fake.unexpected('remove')),
  });
}

export type BotGoalRepositoryFake = PortFake<BotGoalRepositoryPort>;

export function botGoalRepositoryFake(
  answers: Partial<BotGoalRepositoryPort> = {},
): BotGoalRepositoryFake {
  const fake = fakeOf<BotGoalRepositoryPort>('BotGoalRepositoryPort');
  return fake.track({
    findForBot: vi.fn(answers.findForBot ?? fake.unexpected('findForBot')),
    findCaller: vi.fn(answers.findCaller ?? fake.unexpected('findCaller')),
    set: vi.fn(answers.set ?? fake.unexpected('set')),
    end: vi.fn(answers.end ?? fake.unexpected('end')),
    pause: vi.fn(answers.pause ?? fake.unexpected('pause')),
    countTurnSpend: vi.fn(answers.countTurnSpend ?? fake.unexpected('countTurnSpend')),
    claim: vi.fn(answers.claim ?? fake.unexpected('claim')),
  });
}

export type BotTurnRepositoryFake = PortFake<BotTurnRepositoryPort>;

export function botTurnRepositoryFake(
  answers: Partial<BotTurnRepositoryPort> = {},
): BotTurnRepositoryFake {
  const fake = fakeOf<BotTurnRepositoryPort>('BotTurnRepositoryPort');
  return fake.track({
    enqueue: vi.fn(answers.enqueue ?? fake.unexpected('enqueue')),
    enqueueWithGoal: vi.fn(answers.enqueueWithGoal ?? fake.unexpected('enqueueWithGoal')),
    enqueueWithLoop: vi.fn(answers.enqueueWithLoop ?? fake.unexpected('enqueueWithLoop')),
    enqueueOnce: vi.fn(answers.enqueueOnce ?? fake.unexpected('enqueueOnce')),
    enqueueContinuation: vi.fn(
      answers.enqueueContinuation ?? fake.unexpected('enqueueContinuation'),
    ),
    enqueueLoopRun: vi.fn(answers.enqueueLoopRun ?? fake.unexpected('enqueueLoopRun')),
    enqueueFromBot: vi.fn(answers.enqueueFromBot ?? fake.unexpected('enqueueFromBot')),
    enqueueAnswer: vi.fn(answers.enqueueAnswer ?? fake.unexpected('enqueueAnswer')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    findHolding: vi.fn(answers.findHolding ?? fake.unexpected('findHolding')),
    findForRun: vi.fn(answers.findForRun ?? fake.unexpected('findForRun')),
    findQueuedBySourcePrefix: vi.fn(
      answers.findQueuedBySourcePrefix ?? fake.unexpected('findQueuedBySourcePrefix'),
    ),
    findLastContext: vi.fn(answers.findLastContext ?? fake.unexpected('findLastContext')),
    findLastTimeZone: vi.fn(answers.findLastTimeZone ?? fake.unexpected('findLastTimeZone')),
    findHeartbeatView: vi.fn(answers.findHeartbeatView ?? fake.unexpected('findHeartbeatView')),
    findLastOnProvider: vi.fn(answers.findLastOnProvider ?? fake.unexpected('findLastOnProvider')),
    findForConversation: vi.fn(
      answers.findForConversation ?? fake.unexpected('findForConversation'),
    ),
    claim: vi.fn(answers.claim ?? fake.unexpected('claim')),
    finish: vi.fn(answers.finish ?? fake.unexpected('finish')),
    takeSteers: vi.fn(answers.takeSteers ?? fake.unexpected('takeSteers')),
    findHeldFor: vi.fn(answers.findHeldFor ?? fake.unexpected('findHeldFor')),
    requestCancel: vi.fn(answers.requestCancel ?? fake.unexpected('requestCancel')),
    findRunningIn: vi.fn(answers.findRunningIn ?? fake.unexpected('findRunningIn')),
    findWorkingBotIds: vi.fn(answers.findWorkingBotIds ?? fake.unexpected('findWorkingBotIds')),
    findBotIdsWithUnreadFailure: vi.fn(
      answers.findBotIdsWithUnreadFailure ?? fake.unexpected('findBotIdsWithUnreadFailure'),
    ),
    isCancelRequested: vi.fn(answers.isCancelRequested ?? fake.unexpected('isCancelRequested')),
    clearConversation: vi.fn(answers.clearConversation ?? fake.unexpected('clearConversation')),
  });
}

export type BotLoopRepositoryFake = PortFake<BotLoopRepositoryPort>;

export function botLoopRepositoryFake(
  answers: Partial<BotLoopRepositoryPort> = {},
): BotLoopRepositoryFake {
  const fake = fakeOf<BotLoopRepositoryPort>('BotLoopRepositoryPort');
  return fake.track({
    findForBot: vi.fn(answers.findForBot ?? fake.unexpected('findForBot')),
    findForRun: vi.fn(answers.findForRun ?? fake.unexpected('findForRun')),
    schedule: vi.fn(answers.schedule ?? fake.unexpected('schedule')),
    end: vi.fn(answers.end ?? fake.unexpected('end')),
  });
}

export type BotQuestionRepositoryFake = PortFake<BotQuestionRepositoryPort>;

export function botQuestionRepositoryFake(
  answers: Partial<BotQuestionRepositoryPort> = {},
): BotQuestionRepositoryFake {
  const fake = fakeOf<BotQuestionRepositoryPort>('BotQuestionRepositoryPort');
  return fake.track({
    insertPending: vi.fn(answers.insertPending ?? fake.unexpected('insertPending')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    findPending: vi.fn(answers.findPending ?? fake.unexpected('findPending')),
    findPendingBotIds: vi.fn(answers.findPendingBotIds ?? fake.unexpected('findPendingBotIds')),
    saveTransition: vi.fn(answers.saveTransition ?? fake.unexpected('saveTransition')),
  });
}

export type BotFormRepositoryFake = PortFake<BotFormRepositoryPort>;

export function botFormRepositoryFake(
  answers: Partial<BotFormRepositoryPort> = {},
): BotFormRepositoryFake {
  const fake = fakeOf<BotFormRepositoryPort>('BotFormRepositoryPort');
  return fake.track({
    insertPending: vi.fn(answers.insertPending ?? fake.unexpected('insertPending')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    findPending: vi.fn(answers.findPending ?? fake.unexpected('findPending')),
    findPendingBotIds: vi.fn(answers.findPendingBotIds ?? fake.unexpected('findPendingBotIds')),
    saveTransition: vi.fn(answers.saveTransition ?? fake.unexpected('saveTransition')),
  });
}

export type BotMessageRepositoryFake = PortFake<BotMessageRepositoryPort>;

export function botMessageRepositoryFake(
  answers: Partial<BotMessageRepositoryPort> = {},
): BotMessageRepositoryFake {
  const fake = fakeOf<BotMessageRepositoryPort>('BotMessageRepositoryPort');
  return fake.track({
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    insertOnce: vi.fn(answers.insertOnce ?? fake.unexpected('insertOnce')),
    saveSteps: vi.fn(answers.saveSteps ?? fake.unexpected('saveSteps')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    saveReaction: vi.fn(answers.saveReaction ?? fake.unexpected('saveReaction')),
    saveReading: vi.fn(answers.saveReading ?? fake.unexpected('saveReading')),
    placeSteer: vi.fn(answers.placeSteer ?? fake.unexpected('placeSteer')),
    removeTurnWords: vi.fn(answers.removeTurnWords ?? fake.unexpected('removeTurnWords')),
    findConversation: vi.fn(answers.findConversation ?? fake.unexpected('findConversation')),
    search: vi.fn(answers.search ?? fake.unexpected('search')),
    countConversation: vi.fn(answers.countConversation ?? fake.unexpected('countConversation')),
    countTextBlocks: vi.fn(answers.countTextBlocks ?? fake.unexpected('countTextBlocks')),
    findExportPage: vi.fn(answers.findExportPage ?? fake.unexpected('findExportPage')),
    findOpening: vi.fn(answers.findOpening ?? fake.unexpected('findOpening')),
    findTurnTexts: vi.fn(answers.findTurnTexts ?? fake.unexpected('findTurnTexts')),
    findTurnLines: vi.fn(answers.findTurnLines ?? fake.unexpected('findTurnLines')),
    turnCalledTools: vi.fn(answers.turnCalledTools ?? fake.unexpected('turnCalledTools')),
    findHistory: vi.fn(answers.findHistory ?? fake.unexpected('findHistory')),
    findRecent: vi.fn(answers.findRecent ?? fake.unexpected('findRecent')),
    findUncovered: vi.fn(answers.findUncovered ?? fake.unexpected('findUncovered')),
  });
}

export type BotToolPermissionRepositoryFake = PortFake<BotToolPermissionRepositoryPort>;

export function botToolPermissionRepositoryFake(
  answers: Partial<BotToolPermissionRepositoryPort> = {},
): BotToolPermissionRepositoryFake {
  const fake = fakeOf<BotToolPermissionRepositoryPort>('BotToolPermissionRepositoryPort');
  return fake.track({
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    findAllForTurn: vi.fn(answers.findAllForTurn ?? fake.unexpected('findAllForTurn')),
    setDecision: vi.fn(answers.setDecision ?? fake.unexpected('setDecision')),
    clearDecision: vi.fn(answers.clearDecision ?? fake.unexpected('clearDecision')),
    replaceDecisions: vi.fn(answers.replaceDecisions ?? fake.unexpected('replaceDecisions')),
    deleteGrant: vi.fn(answers.deleteGrant ?? fake.unexpected('deleteGrant')),
  });
}

export type BotPermissionRuleRepositoryFake = PortFake<BotPermissionRuleRepositoryPort>;

export function botPermissionRuleRepositoryFake(
  answers: Partial<BotPermissionRuleRepositoryPort> = {},
): BotPermissionRuleRepositoryFake {
  const fake = fakeOf<BotPermissionRuleRepositoryPort>('BotPermissionRuleRepositoryPort');
  return fake.track({
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    findAllForTurn: vi.fn(answers.findAllForTurn ?? fake.unexpected('findAllForTurn')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}

export type BotConversationRepositoryFake = PortFake<BotConversationRepositoryPort>;

export function botConversationRepositoryFake(
  answers: Partial<BotConversationRepositoryPort> = {},
): BotConversationRepositoryFake {
  const fake = fakeOf<BotConversationRepositoryPort>('BotConversationRepositoryPort');
  return fake.track({
    deleteWithin: vi.fn(answers.deleteWithin ?? fake.unexpected('deleteWithin')),
    conversationAt: vi.fn(answers.conversationAt ?? fake.unexpected('conversationAt')),
    findChannelChat: vi.fn(answers.findChannelChat ?? fake.unexpected('findChannelChat')),
  });
}

export type BotApprovalRepositoryFake = PortFake<BotApprovalRepositoryPort>;

export function botApprovalRepositoryFake(
  answers: Partial<BotApprovalRepositoryPort> = {},
): BotApprovalRepositoryFake {
  const fake = fakeOf<BotApprovalRepositoryPort>('BotApprovalRepositoryPort');
  return fake.track({
    insertPending: vi.fn(answers.insertPending ?? fake.unexpected('insertPending')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    findForRun: vi.fn(answers.findForRun ?? fake.unexpected('findForRun')),
    findPending: vi.fn(answers.findPending ?? fake.unexpected('findPending')),
    findForBot: vi.fn(answers.findForBot ?? fake.unexpected('findForBot')),
    findInWorkspace: vi.fn(answers.findInWorkspace ?? fake.unexpected('findInWorkspace')),
    findPendingBotIds: vi.fn(answers.findPendingBotIds ?? fake.unexpected('findPendingBotIds')),
    startCall: vi.fn(answers.startCall ?? fake.unexpected('startCall')),
    saveTransition: vi.fn(answers.saveTransition ?? fake.unexpected('saveTransition')),
    findWorkspacePage: vi.fn(answers.findWorkspacePage ?? fake.unexpected('findWorkspacePage')),
  });
}

export type BotConversationSummaryRepositoryFake = PortFake<BotConversationSummaryRepositoryPort>;

export function botConversationSummaryRepositoryFake(
  answers: Partial<BotConversationSummaryRepositoryPort> = {},
): BotConversationSummaryRepositoryFake {
  const fake = fakeOf<BotConversationSummaryRepositoryPort>('BotConversationSummaryRepositoryPort');
  return fake.track({
    findForBot: vi.fn(answers.findForBot ?? fake.unexpected('findForBot')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    stageSummarize: vi.fn(answers.stageSummarize ?? fake.unexpected('stageSummarize')),
  });
}

export type BotMemoryDreamRepositoryFake = PortFake<BotMemoryDreamRepositoryPort>;

export function botMemoryDreamRepositoryFake(
  answers: Partial<BotMemoryDreamRepositoryPort> = {},
): BotMemoryDreamRepositoryFake {
  const fake = fakeOf<BotMemoryDreamRepositoryPort>('BotMemoryDreamRepositoryPort');
  return fake.track({
    findState: vi.fn(answers.findState ?? fake.unexpected('findState')),
    weigh: vi.fn(answers.weigh ?? fake.unexpected('weigh')),
    apply: vi.fn(answers.apply ?? fake.unexpected('apply')),
    undo: vi.fn(answers.undo ?? fake.unexpected('undo')),
    isCurationDue: vi.fn(answers.isCurationDue ?? fake.unexpected('isCurationDue')),
    stageCuration: vi.fn(answers.stageCuration ?? fake.unexpected('stageCuration')),
    stageDream: vi.fn(answers.stageDream ?? fake.unexpected('stageDream')),
    requestDream: vi.fn(answers.requestDream ?? fake.unexpected('requestDream')),
    settle: vi.fn(answers.settle ?? fake.unexpected('settle')),
  });
}

export type BotSkillReviewsFake = PortFake<BotSkillReviewsPort>;

export function botSkillReviewsFake(
  answers: Partial<BotSkillReviewsPort> = {},
): BotSkillReviewsFake {
  const fake = fakeOf<BotSkillReviewsPort>('BotSkillReviewsPort');
  return fake.track({ stage: vi.fn(answers.stage ?? fake.unexpected('stage')) });
}

export type BotShownImagesFake = PortFake<BotShownImagesPort>;

export function botShownImagesFake(answers: Partial<BotShownImagesPort> = {}): BotShownImagesFake {
  const fake = fakeOf<BotShownImagesPort>('BotShownImagesPort');
  return fake.track({
    store: vi.fn(answers.store ?? fake.unexpected('store')),
  });
}

export type BotOwnImagesFake = PortFake<BotOwnImagesPort>;

export function botOwnImagesFake(answers: Partial<BotOwnImagesPort> = {}): BotOwnImagesFake {
  const fake = fakeOf<BotOwnImagesPort>('BotOwnImagesPort');
  return fake.track({
    findMany: vi.fn(answers.findMany ?? fake.unexpected('findMany')),
    read: vi.fn(answers.read ?? fake.unexpected('read')),
  });
}

export type BotMailAccountsFake = PortFake<BotMailAccountsPort>;

export function botMailAccountsFake(
  answers: Partial<BotMailAccountsPort> = {},
): BotMailAccountsFake {
  const fake = fakeOf<BotMailAccountsPort>('BotMailAccountsPort');
  return fake.track({
    all: vi.fn(answers.all ?? fake.unexpected('all')),
    choose: vi.fn(answers.choose ?? fake.unexpected('choose')),
    one: vi.fn(answers.one ?? fake.unexpected('one')),
  });
}

export type BotFinderFake = PortFake<BotFinderPort>;

export function botFinderFake(answers: Partial<BotFinderPort> = {}): BotFinderFake {
  const fake = fakeOf<BotFinderPort>('BotFinderPort');
  return fake.track({
    findBot: vi.fn(answers.findBot ?? fake.unexpected('findBot')),
  });
}

export type BotOwnerScopeFake = PortFake<BotOwnerScopePort>;

export function botOwnerScopeFake(answers: Partial<BotOwnerScopePort> = {}): BotOwnerScopeFake {
  const fake = fakeOf<BotOwnerScopePort>('BotOwnerScopePort');
  return fake.track({
    resolve: vi.fn(answers.resolve ?? fake.unexpected('resolve')),
  });
}

export type BotWakeTurnsFake = PortFake<BotWakeTurnsPort>;

export function botWakeTurnsFake(answers: Partial<BotWakeTurnsPort> = {}): BotWakeTurnsFake {
  const fake = fakeOf<BotWakeTurnsPort>('BotWakeTurnsPort');
  return fake.track({
    queue: vi.fn(answers.queue ?? fake.unexpected('queue')),
  });
}

export type BotApprovalRequesterFake = PortFake<BotApprovalRequesterPort>;

export function botApprovalRequesterFake(
  answers: Partial<BotApprovalRequesterPort> = {},
): BotApprovalRequesterFake {
  const fake = fakeOf<BotApprovalRequesterPort>('BotApprovalRequesterPort');
  return fake.track({
    request: vi.fn(answers.request ?? fake.unexpected('request')),
  });
}

export type BotOpeningMediaReaderFake = PortFake<BotOpeningMediaReaderPort, 'kind'>;

export function botOpeningMediaReaderFake(
  answers: Partial<BotOpeningMediaReaderPort> = {},
): BotOpeningMediaReaderFake {
  const fake = fakeOf<BotOpeningMediaReaderPort>('BotOpeningMediaReaderPort');
  return fake.track({
    kind: answers.kind ?? 'whatsapp_voice_note',
    read: vi.fn(answers.read ?? fake.unexpected('read')),
  });
}

export type BotFollowUpRepositoryFake = PortFake<BotFollowUpRepositoryPort>;

export function botFollowUpRepositoryFake(
  answers: Partial<BotFollowUpRepositoryPort> = {},
): BotFollowUpRepositoryFake {
  const fake = fakeOf<BotFollowUpRepositoryPort>('BotFollowUpRepositoryPort');
  return fake.track({
    start: vi.fn(answers.start ?? fake.unexpected('start')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    findActive: vi.fn(answers.findActive ?? fake.unexpected('findActive')),
    findForBot: vi.fn(answers.findForBot ?? fake.unexpected('findForBot')),
    findPage: vi.fn(answers.findPage ?? fake.unexpected('findPage')),
    write: vi.fn(answers.write ?? fake.unexpected('write')),
  });
}

export type BotHostConversationRepositoryFake = PortFake<BotHostConversationRepositoryPort>;

export function botHostConversationRepositoryFake(
  answers: Partial<BotHostConversationRepositoryPort> = {},
): BotHostConversationRepositoryFake {
  const fake = fakeOf<BotHostConversationRepositoryPort>('BotHostConversationRepositoryPort');
  return fake.track({
    find: vi.fn(answers.find ?? fake.unexpected('find')),
    remember: vi.fn(answers.remember ?? fake.unexpected('remember')),
  });
}

export type OwnerHostsFake = PortFake<OwnerHostsPort>;

export function ownerHostsFake(answers: Partial<OwnerHostsPort> = {}): OwnerHostsFake {
  const fake = fakeOf<OwnerHostsPort>('OwnerHostsPort');
  return fake.track({
    hostsOf: vi.fn(answers.hostsOf ?? fake.unexpected('hostsOf')),
  });
}
