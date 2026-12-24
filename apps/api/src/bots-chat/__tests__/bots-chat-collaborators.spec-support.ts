import { ConfigService } from '@nestjs/config';
import { vi } from 'vitest';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { commandBusFake, queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { botEngineFake, scopeResolverFake } from '../../__tests__/platform-fakes.spec-support';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import {
  botRepositoryFake,
  botSkillRepositoryFake,
  turnCredentialsFake,
} from '../../bots/__tests__/bots-ports.spec-support';
import { repositoryAccessFake } from '../../github/__tests__/github-ports.spec-support';
import { workspaceLookupFake } from '../../organizations/__tests__/organizations-ports.spec-support';
import { abilityFactoryFake } from '../../roles/__tests__/roles-collaborators.spec-support';
import { BotApprovalRequestFactory } from '../application/approvals/bot-approval-request.factory';
import { BotAutoReviewerFactory } from '../application/approvals/bot-auto-reviewer.factory';
import { BotOwnerPermissionsResolver } from '../application/approvals/bot-owner-permissions.resolver';
import { BotPermissionsResolver } from '../application/approvals/bot-permissions.resolver';
import { BotRuleReviewerFactory } from '../application/approvals/bot-rule-reviewer.factory';
import { BotChannelReplyResolver } from '../application/channels/bot-channel-reply.resolver';
import { BotHeldReplyResolver } from '../application/channels/bot-held-reply.resolver';
import { BotVoiceReplyResolver } from '../application/channels/bot-voice-reply.resolver';
import { BotGoalResolver } from '../application/follow-ups/bot-goal.resolver';
import { BotGoalReviewResolver } from '../application/follow-ups/bot-goal-review.resolver';
import { BotLoopResolver } from '../application/follow-ups/bot-loop.resolver';
import { BotGithubAskResolver } from '../application/github/bot-github-ask.resolver';
import { BotRepositoryLookupResolver } from '../application/github/bot-repository-lookup.resolver';
import { BotMailAccountsResolver } from '../application/mail/bot-mail-accounts.resolver';
import { BotDreamTriggerPolicy } from '../application/memory/bot-dream-trigger.policy';
import { BotSummaryTriggerPolicy } from '../application/memory/bot-summary-trigger.policy';
import { BotChatImageResolver } from '../application/messages/bot-chat-image.resolver';
import { BotOpeningMediaResolver } from '../application/messages/bot-opening-media.resolver';
import { BotSuggestionResolver } from '../application/messages/bot-suggestion.resolver';
import { BotUrgentNoticeResolver } from '../application/notices/bot-urgent-notice.resolver';
import { BotPeerImagesResolver } from '../application/peers/bot-peer-images.resolver';
import { BotPlanWatchResolver } from '../application/projects/bot-plan-watch.resolver';
import { BotSessionWatchResolver } from '../application/sessions/bot-session-watch.resolver';
import { BotSkillCurationResolver } from '../application/skills/bot-skill-curation.resolver';
import { BotSkillReviewResolver } from '../application/skills/bot-skill-review.resolver';
import { BotSkillReviewTriggerPolicy } from '../application/skills/bot-skill-review-trigger.policy';
import { BotCompletionResolver } from '../application/turns/bot-completion.resolver';
import { BotModelAccessResolver } from '../application/turns/bot-model-access.resolver';
import { BotOwnerScopeResolver } from '../application/turns/bot-owner-scope.resolver';
import { BotSubagentRunnerFactory } from '../application/turns/bot-subagent-runner.factory';
import { BotTurnAftermathPolicy } from '../application/turns/bot-turn-aftermath.policy';
import { BotTurnOpeningResolver } from '../application/turns/bot-turn-opening.resolver';
import { BotAttachmentMapper } from '../bot-attachment.mapper';
import { BotSubscriptionMapper } from '../bot-subscription.mapper';
import {
  botApprovalRepositoryFake,
  botAttachmentFilesFake,
  botAttachmentRepositoryFake,
  botConversationRepositoryFake,
  botConversationSummaryRepositoryFake,
  botFormRepositoryFake,
  botGoalRepositoryFake,
  botLoopRepositoryFake,
  botMemoryDreamRepositoryFake,
  botMessageRepositoryFake,
  botPermissionRuleRepositoryFake,
  botQuestionRepositoryFake,
  botSkillReviewsFake,
  botStallChecksFake,
  botStreamFake,
  botSubscriptionRepositoryFake,
  botToolPermissionRepositoryFake,
  botTurnRepositoryFake,
  botUsageRepositoryFake,
} from './bot-chat-ports.spec-support';

/**
 * The bots-chat module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function botCompletionResolverFake(answers: Partial<BotCompletionResolver> = {}) {
  const fake = fakeOf<BotCompletionResolver>('BotCompletionResolver');
  return fake.track(
    Object.assign(new BotCompletionResolver(botEngineFake(), botUsageRepositoryFake()), {
      complete: vi.fn(answers.complete ?? fake.unexpected('complete')),
    }),
  );
}

export function botModelAccessResolverFake(answers: Partial<BotModelAccessResolver> = {}) {
  const fake = fakeOf<BotModelAccessResolver>('BotModelAccessResolver');
  return fake.track(
    Object.assign(new BotModelAccessResolver(botRepositoryFake(), turnCredentialsFake()), {
      bot: vi.fn(answers.bot ?? fake.unexpected('bot')),
      findBot: vi.fn(answers.findBot ?? fake.unexpected('findBot')),
      credential: vi.fn(answers.credential ?? fake.unexpected('credential')),
      ownModel: vi.fn(answers.ownModel ?? fake.unexpected('ownModel')),
    }),
  );
}

export function botOwnerScopeResolverFake(answers: Partial<BotOwnerScopeResolver> = {}) {
  const fake = fakeOf<BotOwnerScopeResolver>('BotOwnerScopeResolver');
  return fake.track(
    Object.assign(new BotOwnerScopeResolver(scopeResolverFake(), workspaceLookupFake()), {
      resolve: vi.fn(answers.resolve ?? fake.unexpected('resolve')),
    }),
  );
}

export function botSessionWatchResolverFake(answers: Partial<BotSessionWatchResolver> = {}) {
  const fake = fakeOf<BotSessionWatchResolver>('BotSessionWatchResolver');
  return fake.track(
    Object.assign(
      new BotSessionWatchResolver(
        botSubscriptionRepositoryFake(),
        botStallChecksFake(),
        queryBusFake(),
        commandBusFake(),
        new BotSubscriptionMapper(),
      ),
      {
        follow: vi.fn(answers.follow ?? fake.unexpected('follow')),
        stageLooks: vi.fn(answers.stageLooks ?? fake.unexpected('stageLooks')),
        watch: vi.fn(answers.watch ?? fake.unexpected('watch')),
        watchTerminal: vi.fn(answers.watchTerminal ?? fake.unexpected('watchTerminal')),
        release: vi.fn(answers.release ?? fake.unexpected('release')),
      },
    ),
  );
}

export function botGoalResolverFake(answers: Partial<BotGoalResolver> = {}) {
  const fake = fakeOf<BotGoalResolver>('BotGoalResolver');
  return fake.track(
    Object.assign(
      new BotGoalResolver(
        botGoalRepositoryFake(),
        botTurnRepositoryFake(),
        botStreamFake(),
        botModelAccessResolverFake(),
        botOwnerScopeResolverFake(),
      ),
      {
        set: vi.fn(answers.set ?? fake.unexpected('set')),
        end: vi.fn(answers.end ?? fake.unexpected('end')),
        pause: vi.fn(answers.pause ?? fake.unexpected('pause')),
        queueContinuation: vi.fn(answers.queueContinuation ?? fake.unexpected('queueContinuation')),
        cancelWaiting: vi.fn(answers.cancelWaiting ?? fake.unexpected('cancelWaiting')),
        continuationProps: vi.fn(answers.continuationProps ?? fake.unexpected('continuationProps')),
      },
    ),
  );
}

export function botLoopResolverFake(answers: Partial<BotLoopResolver> = {}) {
  const fake = fakeOf<BotLoopResolver>('BotLoopResolver');
  return fake.track(
    Object.assign(
      new BotLoopResolver(
        botLoopRepositoryFake(),
        botTurnRepositoryFake(),
        botStreamFake(),
        botModelAccessResolverFake(),
        botOwnerScopeResolverFake(),
      ),
      {
        end: vi.fn(answers.end ?? fake.unexpected('end')),
        cancelWaiting: vi.fn(answers.cancelWaiting ?? fake.unexpected('cancelWaiting')),
        runProps: vi.fn(answers.runProps ?? fake.unexpected('runProps')),
      },
    ),
  );
}

export function botUrgentNoticeResolverFake(answers: Partial<BotUrgentNoticeResolver> = {}) {
  const fake = fakeOf<BotUrgentNoticeResolver>('BotUrgentNoticeResolver');
  return fake.track(
    Object.assign(new BotUrgentNoticeResolver(queryBusFake(), commandBusFake()), {
      send: vi.fn(answers.send ?? fake.unexpected('send')),
    }),
  );
}

export function botPlanWatchResolverFake(answers: Partial<BotPlanWatchResolver> = {}) {
  const fake = fakeOf<BotPlanWatchResolver>('BotPlanWatchResolver');
  return fake.track(
    Object.assign(new BotPlanWatchResolver(botSubscriptionRepositoryFake(), queryBusFake()), {
      watch: vi.fn(answers.watch ?? fake.unexpected('watch')),
      unwatch: vi.fn(answers.unwatch ?? fake.unexpected('unwatch')),
      nameOf: vi.fn(answers.nameOf ?? fake.unexpected('nameOf')),
    }),
  );
}

export function botOwnerPermissionsResolverFake(
  answers: Partial<BotOwnerPermissionsResolver> = {},
) {
  const fake = fakeOf<BotOwnerPermissionsResolver>('BotOwnerPermissionsResolver');
  return fake.track(
    Object.assign(new BotOwnerPermissionsResolver(abilityFactoryFake()), {
      heldScopes: vi.fn(answers.heldScopes ?? fake.unexpected('heldScopes')),
    }),
  );
}

export function botSubagentRunnerFactoryFake(answers: Partial<BotSubagentRunnerFactory> = {}) {
  const fake = fakeOf<BotSubagentRunnerFactory>('BotSubagentRunnerFactory');
  return fake.track(
    Object.assign(new BotSubagentRunnerFactory(botEngineFake(), botStreamFake()), {
      create: vi.fn(answers.create ?? fake.unexpected('create')),
    }),
  );
}

export function botPermissionsResolverFake(answers: Partial<BotPermissionsResolver> = {}) {
  const fake = fakeOf<BotPermissionsResolver>('BotPermissionsResolver');
  return fake.track(
    Object.assign(
      new BotPermissionsResolver(
        botToolPermissionRepositoryFake(),
        botPermissionRuleRepositoryFake(),
      ),
      {
        forBot: vi.fn(answers.forBot ?? fake.unexpected('forBot')),
      },
    ),
  );
}

export function botRuleReviewerFactoryFake(answers: Partial<BotRuleReviewerFactory> = {}) {
  const fake = fakeOf<BotRuleReviewerFactory>('BotRuleReviewerFactory');
  return fake.track(
    Object.assign(new BotRuleReviewerFactory(botCompletionResolverFake()), {
      create: vi.fn(answers.create ?? fake.unexpected('create')),
    }),
  );
}

export function botAutoReviewerFactoryFake(answers: Partial<BotAutoReviewerFactory> = {}) {
  const fake = fakeOf<BotAutoReviewerFactory>('BotAutoReviewerFactory');
  return fake.track(
    Object.assign(new BotAutoReviewerFactory(botCompletionResolverFake()), {
      create: vi.fn(answers.create ?? fake.unexpected('create')),
    }),
  );
}

export function botVoiceReplyResolverFake(answers: Partial<BotVoiceReplyResolver> = {}) {
  const fake = fakeOf<BotVoiceReplyResolver>('BotVoiceReplyResolver');
  return fake.track(
    Object.assign(
      new BotVoiceReplyResolver(
        botConversationRepositoryFake(),
        botPermissionsResolverFake(),
        botModelAccessResolverFake(),
        queryBusFake(),
        commandBusFake(),
      ),
      {
        maxChars: vi.fn(answers.maxChars ?? fake.unexpected('maxChars')),
        prepare: vi.fn(answers.prepare ?? fake.unexpected('prepare')),
      },
    ),
  );
}

export function botHeldReplyResolverFake(answers: Partial<BotHeldReplyResolver> = {}) {
  const fake = fakeOf<BotHeldReplyResolver>('BotHeldReplyResolver');
  return fake.track(
    Object.assign(
      new BotHeldReplyResolver(
        botTurnRepositoryFake(),
        botMessageRepositoryFake(),
        botApprovalRepositoryFake(),
        botFormRepositoryFake(),
        botQuestionRepositoryFake(),
        new ConfigService({}),
      ),
      {
        held: vi.fn(answers.held ?? fake.unexpected('held')),
        before: vi.fn(answers.before ?? fake.unexpected('before')),
        released: vi.fn(answers.released ?? fake.unexpected('released')),
        replyOf: vi.fn(answers.replyOf ?? fake.unexpected('replyOf')),
      },
    ),
  );
}

export function botChannelReplyResolverFake(answers: Partial<BotChannelReplyResolver> = {}) {
  const fake = fakeOf<BotChannelReplyResolver>('BotChannelReplyResolver');
  return fake.track(
    Object.assign(new BotChannelReplyResolver(botConversationRepositoryFake(), commandBusFake()), {
      send: vi.fn(answers.send ?? fake.unexpected('send')),
      sendVoice: vi.fn(answers.sendVoice ?? fake.unexpected('sendVoice')),
      react: vi.fn(answers.react ?? fake.unexpected('react')),
      started: vi.fn(answers.started ?? fake.unexpected('started')),
      ended: vi.fn(answers.ended ?? fake.unexpected('ended')),
    }),
  );
}

export function botOpeningMediaResolverFake(answers: Partial<BotOpeningMediaResolver> = {}) {
  const fake = fakeOf<BotOpeningMediaResolver>('BotOpeningMediaResolver');
  return fake.track(
    Object.assign(
      new BotOpeningMediaResolver(
        botMessageRepositoryFake(),
        botAttachmentRepositoryFake(),
        botAttachmentFilesFake(),
        [],
      ),
      {
        read: vi.fn(answers.read ?? fake.unexpected('read')),
      },
    ),
  );
}

export function botTurnOpeningResolverFake(answers: Partial<BotTurnOpeningResolver> = {}) {
  const fake = fakeOf<BotTurnOpeningResolver>('BotTurnOpeningResolver');
  return fake.track(
    Object.assign(
      new BotTurnOpeningResolver(
        botMessageRepositoryFake(),
        botAttachmentRepositoryFake(),
        botAttachmentFilesFake(),
        new BotAttachmentMapper(),
        botOpeningMediaResolverFake(),
      ),
      {
        resolve: vi.fn(answers.resolve ?? fake.unexpected('resolve')),
      },
    ),
  );
}

export function botGoalReviewResolverFake(answers: Partial<BotGoalReviewResolver> = {}) {
  const fake = fakeOf<BotGoalReviewResolver>('BotGoalReviewResolver');
  return fake.track(
    Object.assign(
      new BotGoalReviewResolver(
        botCompletionResolverFake(),
        botMessageRepositoryFake(),
        botModelAccessResolverFake(),
      ),
      {
        review: vi.fn(answers.review ?? fake.unexpected('review')),
      },
    ),
  );
}

export function botSkillCurationResolverFake(answers: Partial<BotSkillCurationResolver> = {}) {
  const fake = fakeOf<BotSkillCurationResolver>('BotSkillCurationResolver');
  return fake.track(
    Object.assign(
      new BotSkillCurationResolver(
        botModelAccessResolverFake(),
        botCompletionResolverFake(),
        botOwnerScopeResolverFake(),
        botPermissionsResolverFake(),
        queryBusFake(),
      ),
      {
        curate: vi.fn(answers.curate ?? fake.unexpected('curate')),
        skills: vi.fn(answers.skills ?? fake.unexpected('skills')),
      },
    ),
  );
}

export function botSkillReviewResolverFake(answers: Partial<BotSkillReviewResolver> = {}) {
  const fake = fakeOf<BotSkillReviewResolver>('BotSkillReviewResolver');
  return fake.track(
    Object.assign(
      new BotSkillReviewResolver(
        botModelAccessResolverFake(),
        botCompletionResolverFake(),
        botOwnerScopeResolverFake(),
        botPermissionsResolverFake(),
        queryBusFake(),
        botTurnRepositoryFake(),
        botMessageRepositoryFake(),
        botUsageRepositoryFake(),
      ),
      {
        review: vi.fn(answers.review ?? fake.unexpected('review')),
        skills: vi.fn(answers.skills ?? fake.unexpected('skills')),
      },
    ),
  );
}

export function botChatImageResolverFake(answers: Partial<BotChatImageResolver> = {}) {
  const fake = fakeOf<BotChatImageResolver>('BotChatImageResolver');
  return fake.track(
    Object.assign(
      new BotChatImageResolver(botAttachmentRepositoryFake(), botAttachmentFilesFake()),
      {
        find: vi.fn(answers.find ?? fake.unexpected('find')),
        read: vi.fn(answers.read ?? fake.unexpected('read')),
      },
    ),
  );
}

export function botPeerImagesResolverFake(answers: Partial<BotPeerImagesResolver> = {}) {
  const fake = fakeOf<BotPeerImagesResolver>('BotPeerImagesResolver');
  return fake.track(
    Object.assign(
      new BotPeerImagesResolver(
        botAttachmentRepositoryFake(),
        botAttachmentFilesFake(),
        botChatImageResolverFake(),
      ),
      {
        copy: vi.fn(answers.copy ?? fake.unexpected('copy')),
      },
    ),
  );
}

export function botRepositoryLookupResolverFake(
  answers: Partial<BotRepositoryLookupResolver> = {},
) {
  const fake = fakeOf<BotRepositoryLookupResolver>('BotRepositoryLookupResolver');
  return fake.track(
    Object.assign(new BotRepositoryLookupResolver(queryBusFake(), repositoryAccessFake()), {
      find: vi.fn(answers.find ?? fake.unexpected('find')),
    }),
  );
}

export function botGithubAskResolverFake(answers: Partial<BotGithubAskResolver> = {}) {
  const fake = fakeOf<BotGithubAskResolver>('BotGithubAskResolver');
  return fake.track(
    Object.assign(
      new BotGithubAskResolver(
        workspaceLookupFake(),
        botOwnerScopeResolverFake(),
        queryBusFake(),
        botRepositoryLookupResolverFake(),
      ),
      {
        owner: vi.fn(answers.owner ?? fake.unexpected('owner')),
        botsAsked: vi.fn(answers.botsAsked ?? fake.unexpected('botsAsked')),
        installationCovering: vi.fn(
          answers.installationCovering ?? fake.unexpected('installationCovering'),
        ),
      },
    ),
  );
}

export function botSuggestionResolverFake(answers: Partial<BotSuggestionResolver> = {}) {
  const fake = fakeOf<BotSuggestionResolver>('BotSuggestionResolver');
  return fake.track(
    Object.assign(
      new BotSuggestionResolver(
        botModelAccessResolverFake(),
        botCompletionResolverFake(),
        memoryCacheFake(),
      ),
      {
        suggest: vi.fn(answers.suggest ?? fake.unexpected('suggest')),
      },
    ),
  );
}

export function botApprovalRequestFactoryFake(answers: Partial<BotApprovalRequestFactory> = {}) {
  const fake = fakeOf<BotApprovalRequestFactory>('BotApprovalRequestFactory');
  return fake.track(
    Object.assign(new BotApprovalRequestFactory(botApprovalRepositoryFake(), botStreamFake()), {
      request: vi.fn(answers.request ?? fake.unexpected('request')),
    }),
  );
}

export function botMailAccountsResolverFake(answers: Partial<BotMailAccountsResolver> = {}) {
  const fake = fakeOf<BotMailAccountsResolver>('BotMailAccountsResolver');
  return fake.track(
    Object.assign(new BotMailAccountsResolver(queryBusFake()), {
      all: vi.fn(answers.all ?? fake.unexpected('all')),
      choose: vi.fn(answers.choose ?? fake.unexpected('choose')),
      one: vi.fn(answers.one ?? fake.unexpected('one')),
    }),
  );
}

export function botTurnAftermathPolicyFake(answers: Partial<BotTurnAftermathPolicy> = {}) {
  const fake = fakeOf<BotTurnAftermathPolicy>('BotTurnAftermathPolicy');
  return fake.track(
    Object.assign(
      new BotTurnAftermathPolicy(
        new BotSummaryTriggerPolicy(
          botMessageRepositoryFake(),
          botConversationSummaryRepositoryFake(),
        ),
        new BotDreamTriggerPolicy(
          botRepositoryFake(),
          botMemoryDreamRepositoryFake(),
          botSkillRepositoryFake(),
        ),
        new BotSkillReviewTriggerPolicy(botRepositoryFake(), botSkillReviewsFake()),
      ),
      { afterTurn: vi.fn(answers.afterTurn ?? fake.unexpected('afterTurn')) },
    ),
  );
}

/** What an approved call claims its one outside write with, spread into its context. */
interface ApprovedWrite {
  startWrite(): Promise<void>;
}

export function approvedWriteFake(answers: Partial<ApprovedWrite> = {}): PortFake<ApprovedWrite> {
  const fake = fakeOf<ApprovedWrite>('ApprovedWrite');
  return fake.track({
    startWrite: vi.fn(answers.startWrite ?? fake.unexpected('startWrite')),
  });
}
