import { Module, type Provider, type Type } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { createBotEngine, type HostTurnTransport } from '@oppenheimer/backend-agents';
import { createMetricsProvider } from '@oppenheimer/backend-core';
import { AutomationsModule } from '../automations/automations.module';
import { BotsModule } from '../bots/bots.module';
import { LinksModule } from '../links/links.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { ProfileModule } from '../profile/profile.module';
import { QueueModule } from '../queue/queue.module';
import { BotApprovalRequestFactory } from './application/approvals/bot-approval-request.factory';
import { BotApprovalStartedPolicy } from './application/approvals/bot-approval-started.policy';
import { BotApprovedCallResolver } from './application/approvals/bot-approved-call.resolver';
import { BotAutoReviewerFactory } from './application/approvals/bot-auto-reviewer.factory';
import { BotOwnerPermissionsResolver } from './application/approvals/bot-owner-permissions.resolver';
import { BotPermissionsResolver } from './application/approvals/bot-permissions.resolver';
import { BotRuleReviewerFactory } from './application/approvals/bot-rule-reviewer.factory';
import { BotWaitingCardResolver } from './application/approvals/bot-waiting-card.resolver';
import { BotChannelAsItGoesFactory } from './application/channels/bot-channel-as-it-goes.factory';
import { BotChannelReplyResolver } from './application/channels/bot-channel-reply.resolver';
import { BotChannelWakeResolver } from './application/channels/bot-channel-wake.resolver';
import { BotHeldReplyResolver } from './application/channels/bot-held-reply.resolver';
import { BotSlackImagesResolver } from './application/channels/bot-slack-images.resolver';
import { BotTelegramToolsFactory } from './application/channels/bot-telegram-tools.factory';
import { BotVoiceReplyResolver } from './application/channels/bot-voice-reply.resolver';
import { BotWhatsappAccountsResolver } from './application/channels/bot-whatsapp-accounts.resolver';
import { BotWhatsappGrantToolsFactory } from './application/channels/bot-whatsapp-grant-tools.factory';
import { BotWhatsappImageResolver } from './application/channels/bot-whatsapp-image.resolver';
import { BotWhatsappToolsFactory } from './application/channels/bot-whatsapp-tools.factory';
import { BotWhatsappVoiceNoteResolver } from './application/channels/bot-whatsapp-voice-note.resolver';
import { BotRoutineActivityDomainEventHandler } from './application/event-handlers/bot-routine-activity.domain-event-handler';
import { BotSlackWakeDomainEventHandler } from './application/event-handlers/bot-slack-wake.domain-event-handler';
import { BotTelegramWakeDomainEventHandler } from './application/event-handlers/bot-telegram-wake.domain-event-handler';
import { BotWhatsappContactWakeDomainEventHandler } from './application/event-handlers/bot-whatsapp-contact-wake.domain-event-handler';
import { BotWhatsappWakeDomainEventHandler } from './application/event-handlers/bot-whatsapp-wake.domain-event-handler';
import { BotAutomationToolsFactory } from './application/follow-ups/bot-automation-tools.factory';
import { BotAutomationWriteToolsFactory } from './application/follow-ups/bot-automation-write-tools.factory';
import { BotCheckBackToolsFactory } from './application/follow-ups/bot-check-back-tools.factory';
import { BotFollowUpResolver } from './application/follow-ups/bot-follow-up.resolver';
import { BotGoalResolver } from './application/follow-ups/bot-goal.resolver';
import { BotGoalReviewResolver } from './application/follow-ups/bot-goal-review.resolver';
import { BotGoalToolsFactory } from './application/follow-ups/bot-goal-tools.factory';
import { BotLoopResolver } from './application/follow-ups/bot-loop.resolver';
import { BotLoopToolsFactory } from './application/follow-ups/bot-loop-tools.factory';
import { BotRoutineToolsFactory } from './application/follow-ups/bot-routine-tools.factory';
import { BotDreamResolver } from './application/memory/bot-dream.resolver';
import { BotDreamTriggerPolicy } from './application/memory/bot-dream-trigger.policy';
import { BotSummaryTriggerPolicy } from './application/memory/bot-summary-trigger.policy';
import { BotArtifactToolsFactory } from './application/messages/bot-artifact-tools.factory';
import { BotAttachmentStorePolicy } from './application/messages/bot-attachment-store.policy';
import { BotChatImageResolver } from './application/messages/bot-chat-image.resolver';
import { BotEffectToolsFactory } from './application/messages/bot-effect-tools.factory';
import { BotImageToolsFactory } from './application/messages/bot-image-tools.factory';
import { BotMessageAttachmentsResolver } from './application/messages/bot-message-attachments.resolver';
import { BotOpeningMediaResolver } from './application/messages/bot-opening-media.resolver';
import { BotOwnImagesResolver } from './application/messages/bot-own-images.resolver';
import { BotShownImagesResolver } from './application/messages/bot-shown-images.resolver';
import { BotSuggestionResolver } from './application/messages/bot-suggestion.resolver';
import { BotVisualToolsFactory } from './application/messages/bot-visual-tools.factory';
import { BotPeerToolsFactory } from './application/peers/bot-bots-tools.factory';
import { BotPeerImagesResolver } from './application/peers/bot-peer-images.resolver';
import { BotFormDecisionResolver } from './application/questions/bot-form-decision.resolver';
import { BotFormToolsFactory } from './application/questions/bot-form-tools.factory';
import { BotQuestionDecisionResolver } from './application/questions/bot-question-decision.resolver';
import { BotQuestionToolsFactory } from './application/questions/bot-question-tools.factory';
import { BotSkillCurationResolver } from './application/skills/bot-skill-curation.resolver';
import { BotSkillReviewResolver } from './application/skills/bot-skill-review.resolver';
import { BotSkillReviewTriggerPolicy } from './application/skills/bot-skill-review-trigger.policy';
import { BotSkillToolsFactory } from './application/skills/bot-skill-tools.factory';
import { BotGuideToolsFactory } from './application/tools/bot-guide-tools.factory';
import { BotMailAccountsResolver } from './application/tools/bot-mail-accounts.resolver';
import { BotSelfToolsFactory } from './application/tools/bot-self-tools.factory';
import type { BotToolArea } from './application/tools/bot-tool.factory';
import {
  type BotContributedArea,
  BotToolAreaRegistry,
} from './application/tools/bot-tool-area.registry';
import { BotToolboxFactory } from './application/tools/bot-toolbox.factory';
import { BotCompletionResolver } from './application/turns/bot-completion.resolver';
import { BotModelAccessResolver } from './application/turns/bot-model-access.resolver';
import { BotOwnerScopeResolver } from './application/turns/bot-owner-scope.resolver';
import { BotSentTurnResolver } from './application/turns/bot-sent-turn.resolver';
import { BotSteeringFactory } from './application/turns/bot-steering.factory';
import { BotSubagentRunnerFactory } from './application/turns/bot-subagent-runner.factory';
import { BotSubagentToolsFactory } from './application/turns/bot-subagent-tools.factory';
import { BotTurnAftermathPolicy } from './application/turns/bot-turn-aftermath.policy';
import { BotTurnChannelPolicy } from './application/turns/bot-turn-channel.policy';
import { BotTurnClosePolicy } from './application/turns/bot-turn-close.policy';
import { BotTurnContextResolver } from './application/turns/bot-turn-context.resolver';
import { BotTurnFailureReportPolicy } from './application/turns/bot-turn-failure-report.policy';
import { BotTurnHoldPolicy } from './application/turns/bot-turn-hold.policy';
import { BotTurnKeyFailoverResolver } from './application/turns/bot-turn-key-failover.resolver';
import { BotTurnOpeningResolver } from './application/turns/bot-turn-opening.resolver';
import { BotTurnStoreResolver } from './application/turns/bot-turn-store.resolver';
import { BotWakeTurnsResolver } from './application/turns/bot-wake-turns.resolver';
import { TurnCancelWatchFactory } from './application/turns/turn-cancel-watch.factory';
import { TurnWriteFactory } from './application/turns/turn-write.factory';
import {
  BOT_APPROVAL_REPOSITORY,
  BOT_ATTACHMENT_FILES,
  BOT_ATTACHMENT_REPOSITORY,
  BOT_CONVERSATION_REPOSITORY,
  BOT_CONVERSATION_SUMMARY_REPOSITORY,
  BOT_ENGINE,
  BOT_FINDER,
  BOT_FOLLOW_UP_REPOSITORY,
  BOT_FORM_REPOSITORY,
  BOT_GOAL_REPOSITORY,
  BOT_HOST_CONVERSATION_REPOSITORY,
  BOT_HOST_TURNS,
  BOT_LEDGER_READER,
  BOT_LOOP_REPOSITORY,
  BOT_MAIL_ACCOUNTS,
  BOT_MEMORY_DREAM_REPOSITORY,
  BOT_MESSAGE_REPOSITORY,
  BOT_OPENING_MEDIA_READERS,
  BOT_OWN_IMAGES,
  BOT_OWNER_SCOPE,
  BOT_PERMISSION_RULE_REPOSITORY,
  BOT_QUESTION_REPOSITORY,
  BOT_SHOWN_IMAGES,
  BOT_SKILL_REVIEWS,
  BOT_STREAM,
  BOT_TOOL_CATALOG,
  BOT_TOOL_PERMISSION_REPOSITORY,
  BOT_TURN_REPOSITORY,
  BOT_USAGE_REPOSITORY,
  BOT_WAKE_TURNS,
  OWNER_HOSTS,
} from './bots-chat.di-tokens';
import { AnswerBotQuestionCommandHandler } from './commands/answer-bot-question/answer-bot-question.command-handler';
import { AnswerBotQuestionHttpController } from './commands/answer-bot-question/answer-bot-question.http.controller';
import { CancelBotFollowUpCommandHandler } from './commands/cancel-bot-follow-up/cancel-bot-follow-up.command-handler';
import { CancelBotFollowUpHttpController } from './commands/cancel-bot-follow-up/cancel-bot-follow-up.http.controller';
import { CancelBotTurnCommandHandler } from './commands/cancel-bot-turn/cancel-bot-turn.command-handler';
import { CancelBotTurnHttpController } from './commands/cancel-bot-turn/cancel-bot-turn.http.controller';
import { ClearBotConversationCommandHandler } from './commands/clear-bot-conversation/clear-bot-conversation.command-handler';
import { ClearBotConversationHttpController } from './commands/clear-bot-conversation/clear-bot-conversation.http.controller';
import { ClearBotGoalCommandHandler } from './commands/clear-bot-goal/clear-bot-goal.command-handler';
import { ClearBotGoalHttpController } from './commands/clear-bot-goal/clear-bot-goal.http.controller';
import { ClearBotLoopCommandHandler } from './commands/clear-bot-loop/clear-bot-loop.command-handler';
import { ClearBotLoopHttpController } from './commands/clear-bot-loop/clear-bot-loop.http.controller';
import { ContinueBotGoalCommandHandler } from './commands/continue-bot-goal/continue-bot-goal.command-handler';
import { CreateBotPermissionRuleCommandHandler } from './commands/create-bot-permission-rule/create-bot-permission-rule.command-handler';
import { CreateBotPermissionRuleHttpController } from './commands/create-bot-permission-rule/create-bot-permission-rule.http.controller';
import { CurateBotSkillsCommandHandler } from './commands/curate-bot-skills/curate-bot-skills.command-handler';
import { DecideBotApprovalCommandHandler } from './commands/decide-bot-approval/decide-bot-approval.command-handler';
import { DecideBotApprovalHttpController } from './commands/decide-bot-approval/decide-bot-approval.http.controller';
import { DeleteBotPermissionRuleCommandHandler } from './commands/delete-bot-permission-rule/delete-bot-permission-rule.command-handler';
import { DeleteBotPermissionRuleHttpController } from './commands/delete-bot-permission-rule/delete-bot-permission-rule.http.controller';
import { DeleteBotToolGrantCommandHandler } from './commands/delete-bot-tool-grant/delete-bot-tool-grant.command-handler';
import { DeleteBotToolGrantHttpController } from './commands/delete-bot-tool-grant/delete-bot-tool-grant.http.controller';
import { DeliverBotAnswerCommandHandler } from './commands/deliver-bot-answer/deliver-bot-answer.command-handler';
import { DeliverChannelReplyCommandHandler } from './commands/deliver-channel-reply/deliver-channel-reply.command-handler';
import { DeliverGithubAnswerCommandHandler } from './commands/deliver-github-answer/deliver-github-answer.command-handler';
import { DismissBotFormCommandHandler } from './commands/dismiss-bot-form/dismiss-bot-form.command-handler';
import { DismissBotFormHttpController } from './commands/dismiss-bot-form/dismiss-bot-form.http.controller';
import { DismissBotQuestionCommandHandler } from './commands/dismiss-bot-question/dismiss-bot-question.command-handler';
import { DismissBotQuestionHttpController } from './commands/dismiss-bot-question/dismiss-bot-question.http.controller';
import { DreamBotMemoryCommandHandler } from './commands/dream-bot-memory/dream-bot-memory.command-handler';
import { FinishBotLoopRunCommandHandler } from './commands/finish-bot-loop-run/finish-bot-loop-run.command-handler';
import { PurgeBotAttachmentsCommandHandler } from './commands/purge-bot-attachments/purge-bot-attachments.command-handler';
import { ReactAsBotCommandHandler } from './commands/react-as-bot/react-as-bot.command-handler';
import { ReactToBotMessageCommandHandler } from './commands/react-to-bot-message/react-to-bot-message.command-handler';
import { ReactToBotMessageHttpController } from './commands/react-to-bot-message/react-to-bot-message.http.controller';
import { RequestBotMemoryDreamCommandHandler } from './commands/request-bot-memory-dream/request-bot-memory-dream.command-handler';
import { RequestBotMemoryDreamHttpController } from './commands/request-bot-memory-dream/request-bot-memory-dream.http.controller';
import { ResumeBotGoalCommandHandler } from './commands/resume-bot-goal/resume-bot-goal.command-handler';
import { ResumeBotGoalHttpController } from './commands/resume-bot-goal/resume-bot-goal.http.controller';
import { ReviewBotSkillsCommandHandler } from './commands/review-bot-skills/review-bot-skills.command-handler';
import { RunApprovedCallCommandHandler } from './commands/run-approved-call/run-approved-call.command-handler';
import { RunBotLoopCommandHandler } from './commands/run-bot-loop/run-bot-loop.command-handler';
import { RunBotTurnCommandHandler } from './commands/run-bot-turn/run-bot-turn.command-handler';
import { SendBotMessageCommandHandler } from './commands/send-bot-message/send-bot-message.command-handler';
import { SendBotMessageHttpController } from './commands/send-bot-message/send-bot-message.http.controller';
import { SendBotPeerMessageCommandHandler } from './commands/send-bot-peer-message/send-bot-peer-message.command-handler';
import { SetBotToolDecisionCommandHandler } from './commands/set-bot-tool-decision/set-bot-tool-decision.command-handler';
import { SetBotToolDecisionHttpController } from './commands/set-bot-tool-decision/set-bot-tool-decision.http.controller';
import { SetBotToolGroupDecisionCommandHandler } from './commands/set-bot-tool-group-decision/set-bot-tool-group-decision.command-handler';
import { SetBotToolGroupDecisionHttpController } from './commands/set-bot-tool-group-decision/set-bot-tool-group-decision.http.controller';
import { SubmitBotFormCommandHandler } from './commands/submit-bot-form/submit-bot-form.command-handler';
import { SubmitBotFormHttpController } from './commands/submit-bot-form/submit-bot-form.http.controller';
import { SummarizeBotConversationCommandHandler } from './commands/summarize-bot-conversation/summarize-bot-conversation.command-handler';
import { UndoBotMemoryDreamCommandHandler } from './commands/undo-bot-memory-dream/undo-bot-memory-dream.command-handler';
import { UndoBotMemoryDreamHttpController } from './commands/undo-bot-memory-dream/undo-bot-memory-dream.http.controller';
import { UploadBotAttachmentCommandHandler } from './commands/upload-bot-attachment/upload-bot-attachment.command-handler';
import { UploadBotAttachmentHttpController } from './commands/upload-bot-attachment/upload-bot-attachment.http.controller';
import { WakeOnCheckBackCommandHandler } from './commands/wake-on-check-back/wake-on-check-back.command-handler';
import { WakeOnFollowUpCommandHandler } from './commands/wake-on-follow-up/wake-on-follow-up.command-handler';
import { WakeOnJobEndCommandHandler } from './commands/wake-on-job-end/wake-on-job-end.command-handler';
import { WakeOnSlackCommandHandler } from './commands/wake-on-slack/wake-on-slack.command-handler';
import { WakeOnTelegramCommandHandler } from './commands/wake-on-telegram/wake-on-telegram.command-handler';
import { WakeOnWhatsappCommandHandler } from './commands/wake-on-whatsapp/wake-on-whatsapp.command-handler';
import { WakeOnWhatsappContactCommandHandler } from './commands/wake-on-whatsapp-contact/wake-on-whatsapp-contact.command-handler';
import { BotApprovalMapper } from './database/bot-approval.mapper';
import { BotApprovalOrmEntity } from './database/bot-approval.orm-entity';
import { BotApprovalRepository } from './database/bot-approval.repository';
import { BotAttachmentMapper } from './database/bot-attachment.mapper';
import { BotAttachmentOrmEntity } from './database/bot-attachment.orm-entity';
import { BotAttachmentRepository } from './database/bot-attachment.repository';
import { BotConversationMapper } from './database/bot-conversation.mapper';
import { BotConversationOrmEntity } from './database/bot-conversation.orm-entity';
import { BotConversationRepository } from './database/bot-conversation.repository';
import { BotConversationSummaryMapper } from './database/bot-conversation-summary.mapper';
import { BotConversationSummaryOrmEntity } from './database/bot-conversation-summary.orm-entity';
import { BotConversationSummaryRepository } from './database/bot-conversation-summary.repository';
import { BotDecisionOrmEntity } from './database/bot-decision.orm-entity';
import { BotFollowUpMapper } from './database/bot-follow-up.mapper';
import { BotFollowUpOrmEntity } from './database/bot-follow-up.orm-entity';
import { BotFollowUpRepository } from './database/bot-follow-up.repository';
import { BotFormMapper } from './database/bot-form.mapper';
import { BotFormOrmEntity } from './database/bot-form.orm-entity';
import { BotFormRepository } from './database/bot-form.repository';
import { BotGoalMapper } from './database/bot-goal.mapper';
import { BotGoalOrmEntity } from './database/bot-goal.orm-entity';
import { BotGoalRepository } from './database/bot-goal.repository';
import { BotGoalEndOrmEntity } from './database/bot-goal-end.orm-entity';
import { BotHostConversationOrmEntity } from './database/bot-host-conversation.orm-entity';
import { BotHostConversationRepository } from './database/bot-host-conversation.repository';
import { BotLedgerRepository } from './database/bot-ledger.repository';
import { BotLoopMapper } from './database/bot-loop.mapper';
import { BotLoopOrmEntity } from './database/bot-loop.orm-entity';
import { BotLoopRepository } from './database/bot-loop.repository';
import { BotMemoryDreamMapper } from './database/bot-memory-dream.mapper';
import { BotMemoryDreamOrmEntity } from './database/bot-memory-dream.orm-entity';
import { BotMemoryDreamRepository } from './database/bot-memory-dream.repository';
import { BotMemoryDreamClearRepository } from './database/bot-memory-dream-clear.repository';
import { BotMessageMapper } from './database/bot-message.mapper';
import { BotMessageOrmEntity } from './database/bot-message.orm-entity';
import { BotMessageRepository } from './database/bot-message.repository';
import { BotMessageWriteRepository } from './database/bot-message-write.repository';
import { BotModelCallOrmEntity } from './database/bot-model-call.orm-entity';
import { BotPermissionCopyRepository } from './database/bot-permission-copy.repository';
import { BotPermissionRuleMapper } from './database/bot-permission-rule.mapper';
import { BotPermissionRuleOrmEntity } from './database/bot-permission-rule.orm-entity';
import { BotPermissionRuleRepository } from './database/bot-permission-rule.repository';
import { BotQuestionMapper } from './database/bot-question.mapper';
import { BotQuestionOrmEntity } from './database/bot-question.orm-entity';
import { BotQuestionRepository } from './database/bot-question.repository';
import { BotToolPermissionMapper } from './database/bot-tool-permission.mapper';
import { BotToolPermissionOrmEntity } from './database/bot-tool-permission.orm-entity';
import { BotToolPermissionRepository } from './database/bot-tool-permission.repository';
import { BotToolUsageOrmEntity } from './database/bot-tool-usage.orm-entity';
import { BotTurnMapper } from './database/bot-turn.mapper';
import { BotTurnOrmEntity } from './database/bot-turn.orm-entity';
import { BotTurnRepository } from './database/bot-turn.repository';
import { BotTurnTimeOrmEntity } from './database/bot-turn-time.orm-entity';
import { BotUsageOrmEntity } from './database/bot-usage.orm-entity';
import { BotUsageRepository } from './database/bot-usage.repository';
import { BotApprovalResponseMapper } from './dtos/bot-approval-response.mapper';
import { BotAttachmentResponseMapper } from './dtos/bot-attachment-response.mapper';
import { BotConversationResponseMapper } from './dtos/bot-conversation-response.mapper';
import { BotFollowUpResponseMapper } from './dtos/bot-follow-up-response.mapper';
import { BotFormResponseMapper } from './dtos/bot-form-response.mapper';
import { BotGoalResponseMapper } from './dtos/bot-goal-response.mapper';
import { BotLoopResponseMapper } from './dtos/bot-loop-response.mapper';
import { BotMemoryDreamResponseMapper } from './dtos/bot-memory-dream-response.mapper';
import { BotMessageResponseMapper } from './dtos/bot-message-response.mapper';
import { BotPermissionRuleResponseMapper } from './dtos/bot-permission-rule-response.mapper';
import { BotQuestionResponseMapper } from './dtos/bot-question-response.mapper';
import { BotSuggestionResponseMapper } from './dtos/bot-suggestion-response.mapper';
import { BotToolPermissionResponseMapper } from './dtos/bot-tool-permission-response.mapper';
import { BotTurnResponseMapper } from './dtos/bot-turn-response.mapper';
import { BotUsageResponseMapper } from './dtos/bot-usage-response.mapper';
import { BotApprovalsProcessor } from './infrastructure/bot-approvals.processor';
import { BotAttachmentRetentionProcessor } from './infrastructure/bot-attachment-retention.processor';
import { BotBackgroundTurnsProcessor } from './infrastructure/bot-background-turns.processor';
import { BotCheckBacksProcessor } from './infrastructure/bot-check-backs.processor';
import { BotDreamsProcessor } from './infrastructure/bot-dreams.processor';
import { BotRoutineTarget } from './infrastructure/bot-routine-target.adapter';
import { BotSummariesProcessor } from './infrastructure/bot-summaries.processor';
import { BotTurnsProcessor } from './infrastructure/bot-turns.processor';
import {
  BotEngineMetrics,
  INNER_BOT_ENGINE,
  MeteredBotEngine,
} from './infrastructure/metered-bot-engine.adapter';
import { OutboxBotSkillReviewsAdapter } from './infrastructure/outbox-bot-skill-reviews.adapter';
import { OwnLoopBotEngine } from './infrastructure/own-loop-bot-engine.adapter';
import { QueryBusOwnerHostsAdapter } from './infrastructure/query-bus-owner-hosts.adapter';
import { RedisBotStreamAdapter } from './infrastructure/redis-bot-stream.adapter';
import { RelayBotTurnAdapter } from './infrastructure/relay-bot-turn.adapter';
import { StorageBotAttachmentFilesAdapter } from './infrastructure/storage-bot-attachment-files.adapter';
import { ExportBotConversationHttpController } from './queries/export-bot-conversation/export-bot-conversation.http.controller';
import { ExportBotConversationQueryHandler } from './queries/export-bot-conversation/export-bot-conversation.query-handler';
import { FindBotActivityHttpController } from './queries/find-bot-activity/find-bot-activity.http.controller';
import { FindBotActivityQueryHandler } from './queries/find-bot-activity/find-bot-activity.query-handler';
import { FindBotApprovalQueryHandler } from './queries/find-bot-approval/find-bot-approval.query-handler';
import { FindBotApprovalsHttpController } from './queries/find-bot-approvals/find-bot-approvals.http.controller';
import { FindBotApprovalsQueryHandler } from './queries/find-bot-approvals/find-bot-approvals.query-handler';
import { FindBotAttachmentQueryHandler } from './queries/find-bot-attachment/find-bot-attachment.query-handler';
import { FindBotConversationHttpController } from './queries/find-bot-conversation/find-bot-conversation.http.controller';
import { FindBotConversationQueryHandler } from './queries/find-bot-conversation/find-bot-conversation.query-handler';
import { FindBotFollowUpsHttpController } from './queries/find-bot-follow-ups/find-bot-follow-ups.http.controller';
import { FindBotFollowUpsQueryHandler } from './queries/find-bot-follow-ups/find-bot-follow-ups.query-handler';
import { FindBotFormQueryHandler } from './queries/find-bot-form/find-bot-form.query-handler';
import { FindBotGoalHttpController } from './queries/find-bot-goal/find-bot-goal.http.controller';
import { FindBotGoalQueryHandler } from './queries/find-bot-goal/find-bot-goal.query-handler';
import { FindBotLoopHttpController } from './queries/find-bot-loop/find-bot-loop.http.controller';
import { FindBotLoopQueryHandler } from './queries/find-bot-loop/find-bot-loop.query-handler';
import { FindBotMemoryDreamHttpController } from './queries/find-bot-memory-dream/find-bot-memory-dream.http.controller';
import { FindBotMemoryDreamQueryHandler } from './queries/find-bot-memory-dream/find-bot-memory-dream.query-handler';
import { FindBotMessageQueryHandler } from './queries/find-bot-message/find-bot-message.query-handler';
import { FindBotPermissionsHttpController } from './queries/find-bot-permissions/find-bot-permissions.http.controller';
import { FindBotPermissionsQueryHandler } from './queries/find-bot-permissions/find-bot-permissions.query-handler';
import { FindBotQuestionQueryHandler } from './queries/find-bot-question/find-bot-question.query-handler';
import { FindBotSuggestionHttpController } from './queries/find-bot-suggestion/find-bot-suggestion.http.controller';
import { FindBotSuggestionQueryHandler } from './queries/find-bot-suggestion/find-bot-suggestion.query-handler';
import { FindBotTurnQueryHandler } from './queries/find-bot-turn/find-bot-turn.query-handler';
import { FindBotUsageHttpController } from './queries/find-bot-usage/find-bot-usage.http.controller';
import { FindBotUsageQueryHandler } from './queries/find-bot-usage/find-bot-usage.query-handler';
import { FindPendingBotFormHttpController } from './queries/find-pending-bot-form/find-pending-bot-form.http.controller';
import { FindPendingBotFormQueryHandler } from './queries/find-pending-bot-form/find-pending-bot-form.query-handler';
import { FindPendingBotQuestionHttpController } from './queries/find-pending-bot-question/find-pending-bot-question.http.controller';
import { FindPendingBotQuestionQueryHandler } from './queries/find-pending-bot-question/find-pending-bot-question.query-handler';
import { FindWorkspaceBotApprovalsHttpController } from './queries/find-workspace-bot-approvals/find-workspace-bot-approvals.http.controller';
import { FindWorkspaceBotApprovalsQueryHandler } from './queries/find-workspace-bot-approvals/find-workspace-bot-approvals.query-handler';
import { FindWorkspaceBotApprovalsPageHttpController } from './queries/find-workspace-bot-approvals-page/find-workspace-bot-approvals-page.http.controller';
import { FindWorkspaceBotApprovalsPageQueryHandler } from './queries/find-workspace-bot-approvals-page/find-workspace-bot-approvals-page.query-handler';
import { ReadBotAttachmentHttpController } from './queries/read-bot-attachment/read-bot-attachment.http.controller';
import { ReadBotAttachmentQueryHandler } from './queries/read-bot-attachment/read-bot-attachment.query-handler';
import { SearchBotConversationQueryHandler } from './queries/search-bot-conversation/search-bot-conversation.query-handler';
import { StreamBotHttpController } from './queries/stream-bot/stream-bot.http.controller';
import { StreamBotQueryHandler } from './queries/stream-bot/stream-bot.query-handler';

const httpControllers = [
  ExportBotConversationHttpController,
  FindBotConversationHttpController,
  ClearBotConversationHttpController,
  SendBotMessageHttpController,
  UploadBotAttachmentHttpController,
  ReadBotAttachmentHttpController,
  CancelBotTurnHttpController,
  CancelBotFollowUpHttpController,
  ClearBotGoalHttpController,
  ResumeBotGoalHttpController,
  FindBotFollowUpsHttpController,
  FindBotGoalHttpController,
  ClearBotLoopHttpController,
  FindBotLoopHttpController,
  FindBotSuggestionHttpController,
  FindBotUsageHttpController,
  FindBotMemoryDreamHttpController,
  RequestBotMemoryDreamHttpController,
  UndoBotMemoryDreamHttpController,
  StreamBotHttpController,
  FindBotApprovalsHttpController,
  FindWorkspaceBotApprovalsHttpController,
  FindWorkspaceBotApprovalsPageHttpController,
  FindBotActivityHttpController,
  DecideBotApprovalHttpController,
  FindPendingBotQuestionHttpController,
  AnswerBotQuestionHttpController,
  DismissBotQuestionHttpController,
  FindPendingBotFormHttpController,
  SubmitBotFormHttpController,
  DismissBotFormHttpController,
  ReactToBotMessageHttpController,
  FindBotPermissionsHttpController,
  SetBotToolDecisionHttpController,
  SetBotToolGroupDecisionHttpController,
  CreateBotPermissionRuleHttpController,
  DeleteBotPermissionRuleHttpController,
  DeleteBotToolGrantHttpController,
];

const commandHandlers: Provider[] = [
  PurgeBotAttachmentsCommandHandler,
  SendBotMessageCommandHandler,
  UploadBotAttachmentCommandHandler,
  SendBotPeerMessageCommandHandler,
  DeliverBotAnswerCommandHandler,
  DeliverChannelReplyCommandHandler,
  DeliverGithubAnswerCommandHandler,
  CancelBotTurnCommandHandler,
  ClearBotConversationCommandHandler,
  RunBotTurnCommandHandler,
  DecideBotApprovalCommandHandler,
  AnswerBotQuestionCommandHandler,
  DismissBotQuestionCommandHandler,
  SubmitBotFormCommandHandler,
  DismissBotFormCommandHandler,
  ReactToBotMessageCommandHandler,
  ReactAsBotCommandHandler,
  RunApprovedCallCommandHandler,
  SummarizeBotConversationCommandHandler,
  DreamBotMemoryCommandHandler,
  ReviewBotSkillsCommandHandler,
  CurateBotSkillsCommandHandler,
  RequestBotMemoryDreamCommandHandler,
  UndoBotMemoryDreamCommandHandler,
  WakeOnCheckBackCommandHandler,
  WakeOnJobEndCommandHandler,
  WakeOnFollowUpCommandHandler,
  WakeOnTelegramCommandHandler,
  WakeOnSlackCommandHandler,
  WakeOnWhatsappCommandHandler,
  WakeOnWhatsappContactCommandHandler,
  ContinueBotGoalCommandHandler,
  CancelBotFollowUpCommandHandler,
  ClearBotGoalCommandHandler,
  ResumeBotGoalCommandHandler,
  FindBotFollowUpsQueryHandler,
  FindBotGoalQueryHandler,
  RunBotLoopCommandHandler,
  FinishBotLoopRunCommandHandler,
  ClearBotLoopCommandHandler,
  FindBotLoopQueryHandler,
  FindBotSuggestionQueryHandler,
  FindBotUsageQueryHandler,
  SetBotToolDecisionCommandHandler,
  SetBotToolGroupDecisionCommandHandler,
  CreateBotPermissionRuleCommandHandler,
  DeleteBotPermissionRuleCommandHandler,
  DeleteBotToolGrantCommandHandler,
];

const queryHandlers: Provider[] = [
  FindBotMemoryDreamQueryHandler,
  FindBotTurnQueryHandler,
  SearchBotConversationQueryHandler,
  FindBotConversationQueryHandler,
  ExportBotConversationQueryHandler,
  StreamBotQueryHandler,
  FindBotApprovalQueryHandler,
  FindBotQuestionQueryHandler,
  FindPendingBotQuestionQueryHandler,
  FindBotFormQueryHandler,
  FindBotMessageQueryHandler,
  FindPendingBotFormQueryHandler,
  FindBotApprovalsQueryHandler,
  FindWorkspaceBotApprovalsQueryHandler,
  FindWorkspaceBotApprovalsPageQueryHandler,
  FindBotActivityQueryHandler,
  FindBotAttachmentQueryHandler,
  ReadBotAttachmentQueryHandler,
  FindBotPermissionsQueryHandler,
];

/**
 * A bot's chat: your messages queued
 * as turns, one running per bot, the `bot-turns` worker that runs each on
 * `@oppenheimer/backend-agents`, the conversation they leave, the live
 * stream a chat follows, the Needs input cards an asking tool raises and the
 * owner answers, and the summary that stands in for a long conversation's
 * oldest messages, written by the `bot-summaries` worker; and the
 * `bot-check-backs` worker that wakes a bot for a look it asked for with
 * `check_back`. What a bot does with sessions, GitHub, projects and hosts, its
 * mail, the web and places are the modules in `modules/`. It reads the bot,
 * its documents, its memory and the workspace's provider key through the
 * ports `BotsModule` exports, and serves routes under `/bots/:id` whose last
 * segment no route of that module has.
 */
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([
      BotTurnOrmEntity,
      BotMessageOrmEntity,
      BotConversationOrmEntity,
      BotHostConversationOrmEntity,
      BotApprovalOrmEntity,
      BotQuestionOrmEntity,
      BotFormOrmEntity,
      BotConversationSummaryOrmEntity,
      BotMemoryDreamOrmEntity,
      BotAttachmentOrmEntity,
      BotGoalOrmEntity,
      BotFollowUpOrmEntity,
      BotLoopOrmEntity,
      BotModelCallOrmEntity,
      BotUsageOrmEntity,
      BotToolUsageOrmEntity,
      BotTurnTimeOrmEntity,
      BotDecisionOrmEntity,
      BotGoalEndOrmEntity,
      BotToolPermissionOrmEntity,
      BotPermissionRuleOrmEntity,
    ]),
    // The `bot-turns` and `bot-background-turns` queues the outbox stages each due turn on.
    QueueModule,
    BotsModule,
    // A routine is an automation whose run is a turn of its bot: this module
    // contributes that run target (`BotRoutineTarget`).
    AutomationsModule,
    // `LOCALE_RESOLVER`: what the bot says on its owner's behalf is in their language.
    ProfileModule,
    // A turn acts as the bot's owner, who must still be a member.
    OrganizationsModule,
    // The runner link a host bot's turn runs over (`RelayBotTurnAdapter`).
    LinksModule,
  ],
  controllers: [...httpControllers],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    // The duplicate of a bot asks where its source asks.
    ...BotsModule.contributeCopy([BotPermissionCopyRepository]),
    // A cleared memory takes its last dream with it.
    ...BotsModule.contributeMemoryClear([BotMemoryDreamClearRepository]),
    BotTurnMapper,
    BotTurnResponseMapper,
    BotMessageMapper,
    BotMessageWriteRepository,
    BotConversationResponseMapper,
    BotMessageResponseMapper,
    BotApprovalMapper,
    BotApprovalResponseMapper,
    BotQuestionMapper,
    BotQuestionResponseMapper,
    BotFormMapper,
    BotFormResponseMapper,
    BotToolPermissionMapper,
    BotToolPermissionResponseMapper,
    BotPermissionRuleMapper,
    BotPermissionRuleResponseMapper,
    BotConversationMapper,
    BotConversationSummaryMapper,
    BotMemoryDreamMapper,
    BotMemoryDreamResponseMapper,
    BotAttachmentMapper,
    BotAttachmentResponseMapper,
    BotGoalMapper,
    BotGoalResponseMapper,
    BotFollowUpMapper,
    BotFollowUpResponseMapper,
    BotLoopMapper,
    BotLoopResponseMapper,
    BotSuggestionResponseMapper,
    BotUsageResponseMapper,
    BotTurnContextResolver,
    BotTurnKeyFailoverResolver,
    BotVoiceReplyResolver,
    BotTurnOpeningResolver,
    BotAttachmentStorePolicy,
    BotOpeningMediaResolver,
    BotSlackImagesResolver,
    BotWhatsappVoiceNoteResolver,
    BotWhatsappImageResolver,
    // The readers of what a turn's opening still has to read, one per kind of
    // `BOT_PENDING_MEDIA_KINDS`. A new kind is a reader and a place here.
    {
      provide: BOT_OPENING_MEDIA_READERS,
      inject: [BotWhatsappVoiceNoteResolver, BotWhatsappImageResolver],
      useFactory: (
        whatsappVoiceNotes: BotWhatsappVoiceNoteResolver,
        whatsappImages: BotWhatsappImageResolver,
      ) => [whatsappVoiceNotes, whatsappImages],
    },
    BotApprovalStartedPolicy,
    BotMessageAttachmentsResolver,
    { provide: BOT_OWN_IMAGES, useClass: BotOwnImagesResolver },
    { provide: BOT_SHOWN_IMAGES, useClass: BotShownImagesResolver },
    BotSteeringFactory,
    TurnWriteFactory,
    BotTurnFailureReportPolicy,
    BotSummaryTriggerPolicy,
    BotDreamTriggerPolicy,
    BotDreamResolver,
    BotSkillReviewTriggerPolicy,
    BotSkillReviewResolver,
    BotSkillCurationResolver,
    BotTurnStoreResolver,
    BotTurnClosePolicy,
    BotTurnAftermathPolicy,
    BotModelAccessResolver,
    BotTurnChannelPolicy,
    BotChannelReplyResolver,
    BotChannelAsItGoesFactory,
    BotHeldReplyResolver,
    BotTurnHoldPolicy,
    BotChannelWakeResolver,
    BotApprovalRequestFactory,
    BotQuestionDecisionResolver,
    BotFormDecisionResolver,
    BotWaitingCardResolver,
    BotApprovedCallResolver,
    BotOwnerScopeResolver,
    { provide: BOT_FINDER, useExisting: BotModelAccessResolver },
    { provide: BOT_OWNER_SCOPE, useExisting: BotOwnerScopeResolver },
    { provide: BOT_WAKE_TURNS, useClass: BotWakeTurnsResolver },
    BotPermissionsResolver,
    BotRuleReviewerFactory,
    BotAutoReviewerFactory,
    BotOwnerPermissionsResolver,
    BotToolboxFactory,
    BotToolAreaRegistry,
    BotGoalToolsFactory,
    BotLoopToolsFactory,
    BotCheckBackToolsFactory,
    BotQuestionToolsFactory,
    BotFormToolsFactory,
    BotFollowUpResolver,
    BotGoalResolver,
    BotLoopResolver,
    BotSentTurnResolver,
    BotGoalReviewResolver,
    BotCompletionResolver,
    BotSuggestionResolver,
    BotSelfToolsFactory,
    BotSkillToolsFactory,
    BotGuideToolsFactory,
    BotAutomationToolsFactory,
    BotAutomationWriteToolsFactory,
    BotRoutineToolsFactory,
    BotPeerToolsFactory,
    BotVisualToolsFactory,
    BotEffectToolsFactory,
    BotArtifactToolsFactory,
    BotImageToolsFactory,
    BotWhatsappToolsFactory,
    BotWhatsappGrantToolsFactory,
    BotWhatsappAccountsResolver,
    BotTelegramToolsFactory,
    BotMailAccountsResolver,
    { provide: BOT_MAIL_ACCOUNTS, useExisting: BotMailAccountsResolver },
    BotPeerImagesResolver,
    BotChatImageResolver,
    BotSubagentToolsFactory,
    BotSubagentRunnerFactory,
    ...AutomationsModule.contributeRunTargets([BotRoutineTarget]),
    BotRoutineActivityDomainEventHandler,
    BotTelegramWakeDomainEventHandler,
    BotSlackWakeDomainEventHandler,
    BotWhatsappWakeDomainEventHandler,
    BotWhatsappContactWakeDomainEventHandler,
    TurnCancelWatchFactory,
    BotBackgroundTurnsProcessor,
    BotTurnsProcessor,
    BotApprovalsProcessor,
    BotSummariesProcessor,
    BotDreamsProcessor,
    BotCheckBacksProcessor,
    BotAttachmentRetentionProcessor,
    { provide: BOT_TURN_REPOSITORY, useClass: BotTurnRepository },
    { provide: BOT_MESSAGE_REPOSITORY, useClass: BotMessageRepository },
    { provide: BOT_APPROVAL_REPOSITORY, useClass: BotApprovalRepository },
    { provide: BOT_QUESTION_REPOSITORY, useClass: BotQuestionRepository },
    { provide: BOT_FORM_REPOSITORY, useClass: BotFormRepository },
    { provide: BOT_CONVERSATION_REPOSITORY, useClass: BotConversationRepository },
    { provide: BOT_HOST_CONVERSATION_REPOSITORY, useClass: BotHostConversationRepository },
    { provide: BOT_CONVERSATION_SUMMARY_REPOSITORY, useClass: BotConversationSummaryRepository },
    { provide: BOT_MEMORY_DREAM_REPOSITORY, useClass: BotMemoryDreamRepository },
    { provide: BOT_STREAM, useClass: RedisBotStreamAdapter },
    { provide: BOT_ATTACHMENT_REPOSITORY, useClass: BotAttachmentRepository },
    { provide: BOT_SKILL_REVIEWS, useClass: OutboxBotSkillReviewsAdapter },
    { provide: BOT_FOLLOW_UP_REPOSITORY, useClass: BotFollowUpRepository },
    { provide: BOT_GOAL_REPOSITORY, useClass: BotGoalRepository },
    { provide: BOT_LOOP_REPOSITORY, useClass: BotLoopRepository },
    { provide: BOT_USAGE_REPOSITORY, useClass: BotUsageRepository },
    { provide: BOT_LEDGER_READER, useClass: BotLedgerRepository },
    { provide: BOT_TOOL_CATALOG, useExisting: BotToolboxFactory },
    { provide: BOT_TOOL_PERMISSION_REPOSITORY, useClass: BotToolPermissionRepository },
    { provide: BOT_PERMISSION_RULE_REPOSITORY, useClass: BotPermissionRuleRepository },
    { provide: BOT_ATTACHMENT_FILES, useClass: StorageBotAttachmentFilesAdapter },
    { provide: OWNER_HOSTS, useClass: QueryBusOwnerHostsAdapter },
    // The engines load their SDKs on a turn's first use, so binding them starts nothing.
    // Every run goes through the meter (`bot_engine_*` metrics), the inner
    // engine being the one the deployment's providers build.
    // A turn that names its home host runs there, over the runner link.
    { provide: BOT_HOST_TURNS, useClass: RelayBotTurnAdapter },
    {
      provide: INNER_BOT_ENGINE,
      useFactory: (hosts: HostTurnTransport, own: OwnLoopBotEngine) => createBotEngine(hosts, own),
      inject: [BOT_HOST_TURNS, OwnLoopBotEngine],
    },
    OwnLoopBotEngine,
    ...createMetricsProvider(BotEngineMetrics),
    { provide: BOT_ENGINE, useClass: MeteredBotEngine },
  ],
  // For Analytics: the bots' ledger, read over a range, and which tools a person can allow.
  // The rest is for the modules in `modules/`: where they contribute their tools, the Gmail
  // account a call names, the chat's images, the scope a bot acts in and the turns it is woken by.
  exports: [
    BOT_LEDGER_READER,
    BOT_MAIL_ACCOUNTS,
    BOT_OWN_IMAGES,
    BOT_FINDER,
    BOT_OWNER_SCOPE,
    BOT_SHOWN_IMAGES,
    BOT_TOOL_CATALOG,
    BOT_WAKE_TURNS,
    BotToolAreaRegistry,
  ],
})
export class BotsChatModule {
  /**
   * The providers a submodule adds to offer bots its tools:
   * `providers: [...BotsChatModule.contributeTools({ weather: BotWeatherToolsFactory })]`.
   * Same shape and reason as `ProjectsModule.contributeUsage`: each area is built in the
   * injector that owns its adapters, and only the registry is reached across.
   */
  static contributeTools(
    areas: Partial<Record<BotContributedArea, Type<BotToolArea>>>,
  ): Provider[] {
    const names = Object.keys(areas) as BotContributedArea[];
    const factories = Object.values(areas);
    return [
      ...factories,
      {
        provide: Symbol('BOT_TOOLS_CONTRIBUTION'),
        inject: [BotToolAreaRegistry, ...factories],
        useFactory: (registry: BotToolAreaRegistry, ...built: BotToolArea[]) => {
          built.forEach((area, index) => {
            const name = names[index];
            if (name) registry.register(name, area);
          });
          return built;
        },
      },
    ];
  }
}
