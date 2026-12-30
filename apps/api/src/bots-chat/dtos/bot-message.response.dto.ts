import {
  botAnsweredQuestionResponseSchema,
  botApprovalEventResponseSchema,
  botCheckBackEventResponseSchema,
  botCompactionEventResponseSchema,
  botConversationResponseSchema,
  botDreamEventResponseSchema,
  botFormEventResponseSchema,
  botGithubAskEventResponseSchema,
  botGoalEventResponseSchema,
  botJobEventResponseSchema,
  botLoopEventResponseSchema,
  botMessageResponseSchema,
  botPeerMessageEventResponseSchema,
  botPeerReplyEventResponseSchema,
  botPullRequestEventResponseSchema,
  botQuestionEventResponseSchema,
  botRoutineEventResponseSchema,
  botSessionEventResponseSchema,
  botSessionMatchResponseSchema,
  botSubagentRunResponseSchema,
  botSubmittedFormValueResponseSchema,
  botTaskEventResponseSchema,
  botToolStepRateLimitResponseSchema,
  botToolStepResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** One subagent a `delegate` call ran. */
export class BotSubagentRunResponseDto extends createZodDto(botSubagentRunResponseSchema) {}

/** The system that was limiting a call's requests when it ended, and until when. */
export class BotToolStepRateLimitResponseDto extends createZodDto(
  botToolStepRateLimitResponseSchema,
) {}

/** One tool call in an activity line. */
export class BotToolStepResponseDto extends createZodDto(botToolStepResponseSchema) {}

/** One answered question, as the chat shows it. */
export class BotAnsweredQuestionResponseDto extends createZodDto(
  botAnsweredQuestionResponseSchema,
) {}

/** An approval decided: how, for which tool, and the card's line. */
export class BotApprovalEventResponseDto extends createZodDto(botApprovalEventResponseSchema) {}

/** A card of questions decided (`ask_user`): how, its line, and each answer. */
export class BotQuestionEventResponseDto extends createZodDto(botQuestionEventResponseSchema) {}

/** One field of a submitted form, as the chat shows it. */
export class BotSubmittedFormValueResponseDto extends createZodDto(
  botSubmittedFormValueResponseSchema,
) {}

/** A form decided (`ask_form`): how, its title, and what was sent. */
export class BotFormEventResponseDto extends createZodDto(botFormEventResponseSchema) {}

/** What happened to one of the bot's routines. */
export class BotRoutineEventResponseDto extends createZodDto(botRoutineEventResponseSchema) {}

/** A message another bot sent this one through `message_bot` or `ask_bot`. */
export class BotPeerMessageEventResponseDto extends createZodDto(
  botPeerMessageEventResponseSchema,
) {}

/** The answer to an `ask_bot` call, delivered to the bot that asked. */
export class BotPeerReplyEventResponseDto extends createZodDto(botPeerReplyEventResponseSchema) {}

/** A terminal watch's match, as a session event names it. */
export class BotSessionMatchResponseDto extends createZodDto(botSessionMatchResponseSchema) {}

/** A session the bot follows woke it. */
export class BotSessionEventResponseDto extends createZodDto(botSessionEventResponseSchema) {}

/** A pull request the bot follows woke it. */
export class BotPullRequestEventResponseDto extends createZodDto(
  botPullRequestEventResponseSchema,
) {}

/** The owner asked the bot on GitHub: a mention, or a `bot:` label. */
export class BotGithubAskEventResponseDto extends createZodDto(botGithubAskEventResponseSchema) {}

/** A task on a project or milestone the bot follows changed. */
export class BotTaskEventResponseDto extends createZodDto(botTaskEventResponseSchema) {}

export class BotGoalEventResponseDto extends createZodDto(botGoalEventResponseSchema) {}

export class BotLoopEventResponseDto extends createZodDto(botLoopEventResponseSchema) {}

/** A look the bot asked for with `check_back`, at something it delegated or waits on. */
export class BotCheckBackEventResponseDto extends createZodDto(botCheckBackEventResponseSchema) {}

/** A job the bot started on its host ended, opening the turn it wakes the bot with. */
export class BotJobEventResponseDto extends createZodDto(botJobEventResponseSchema) {}

/** A turn folded what it had read into a summary. */
export class BotCompactionEventResponseDto extends createZodDto(botCompactionEventResponseSchema) {}

export class BotDreamEventResponseDto extends createZodDto(botDreamEventResponseSchema) {}

/** One thing the chat draws: your message, the bot's text, an activity line or an event. */
export class BotMessageResponseDto extends createZodDto(botMessageResponseSchema) {}

/** A bot's chat as the console draws it: the latest messages (or a page older), and the turns still working. */
export class BotConversationResponseDto extends createZodDto(botConversationResponseSchema) {}

export type BotMessageEventResponseDto =
  | BotApprovalEventResponseDto
  | BotQuestionEventResponseDto
  | BotFormEventResponseDto
  | BotRoutineEventResponseDto
  | BotPeerMessageEventResponseDto
  | BotPeerReplyEventResponseDto
  | BotSessionEventResponseDto
  | BotPullRequestEventResponseDto
  | BotGithubAskEventResponseDto
  | BotTaskEventResponseDto
  | BotGoalEventResponseDto
  | BotLoopEventResponseDto
  | BotCheckBackEventResponseDto
  | BotJobEventResponseDto
  | BotDreamEventResponseDto
  | BotCompactionEventResponseDto;
