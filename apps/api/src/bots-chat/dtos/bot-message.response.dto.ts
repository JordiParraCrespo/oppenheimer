import { ApiExtraModels, ApiProperty, getSchemaPath } from '@nestjs/swagger';
import {
  BOT_APPROVAL_EVENT_STAGES,
  BOT_CHECK_BACK_ABOUT_MAX,
  BOT_DREAM_ACTIVITIES,
  BOT_EVENT_OUTCOMES,
  BOT_FORM_OUTCOMES,
  BOT_GITHUB_ASK_VIAS,
  BOT_GOAL_ACTIVITIES,
  BOT_JOB_EVENT_STATES,
  BOT_LOOP_ACTIVITIES,
  BOT_MESSAGE_ROLES,
  BOT_PLAN_WATCH_SCOPES,
  BOT_QUESTION_OUTCOMES,
  BOT_REPLY_OUTCOMES,
  BOT_ROUTINE_ACTIVITIES,
  BOT_SESSION_EVENT_STATES,
  BOT_SUBAGENT_STATUSES,
  BOT_TASK_WAKE_EVENTS,
  type BotApprovalEventStage,
  type BotDreamActivity,
  type BotEventOutcome,
  type BotFormOutcome,
  type BotGithubAskVia,
  type BotGoalActivity,
  type BotJobState,
  type BotLoopActivity,
  type BotMessageRole,
  type BotPlanWatchScope,
  type BotQuestionOutcome,
  type BotReplyOutcome,
  type BotRoutineActivity,
  type BotSessionEventState,
  type BotSubagentStatus,
  type PlanTaskEventKind,
  PULL_REQUEST_WAKE_EVENTS,
  type PullRequestWakeEvent,
  TASK_STATUSES,
  type TaskStatus,
} from '@oppenheimer/shared';
import { BotAttachmentResponseDto } from './bot-attachment.response.dto';
import { BotTurnResponseDto } from './bot-turn.response.dto';

/** One subagent a `delegate` call ran. */
export class BotSubagentRunResponseDto {
  @ApiProperty({ description: 'The task the bot gave it.' })
  task!: string;

  @ApiProperty({ enum: BOT_SUBAGENT_STATUSES })
  status!: BotSubagentStatus;

  @ApiProperty({
    description: 'Its answer, cut short; on a failure, why. Empty when it said nothing.',
  })
  result!: string;

  @ApiProperty({ type: [String], description: 'The tools it called, in order.' })
  toolCalls!: string[];

  @ApiProperty()
  inputTokens!: number;

  @ApiProperty()
  outputTokens!: number;

  @ApiProperty({
    required: false,
    description: 'How much of its input it read from the prompt cache.',
  })
  cacheReadTokens?: number;

  @ApiProperty({
    required: false,
    description: 'How much of its input it wrote to the prompt cache.',
  })
  cacheWriteTokens?: number;

  @ApiProperty({ description: 'How long it ran, in milliseconds.' })
  durationMs!: number;
}

/** The system that was limiting a call's requests when it ended, and until when. */
export class BotToolStepRateLimitResponseDto {
  @ApiProperty({ description: 'The system limiting our requests ("Gmail", "GitHub").' })
  system!: string;

  @ApiProperty({ format: 'date-time', description: 'When it may be called again.' })
  resetAt!: string;
}

/** One tool call in an activity line. */
export class BotToolStepResponseDto {
  @ApiProperty()
  callId!: string;

  @ApiProperty({ description: 'The tool, as the bot knows it.' })
  name!: string;

  @ApiProperty({ description: 'The input the bot called it with.' })
  input!: unknown;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'What it answered, cut short; null while it runs.',
  })
  output!: string | null;

  @ApiProperty()
  isError!: boolean;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'The session the call started (`sessions_start`); null for any other call.',
  })
  sessionId!: string | null;

  @ApiProperty({
    type: [BotSubagentRunResponseDto],
    nullable: true,
    description: 'The subagents a `delegate` call ran; null for any other call, and while it runs.',
  })
  subagents!: BotSubagentRunResponseDto[] | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Why an asking call ran without a card: a standing grant ("Always allowed for acme/docs") or the owner’s rule that let it; null otherwise.',
  })
  allowedBy!: string | null;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    description:
      'The draft a mail call saved in Gmail (`saved`, `draftId`, `link`, `mail`: the message as planned); null for any other call.',
  })
  mailDraft!: Record<string, unknown> | null;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    description:
      'The visual a `show_visual` call drew (`title`, `subtitle`, `blocks`: the typed blocks of `@oppenheimer/shared/schemas/visual`), checked; null for any other call.',
  })
  visual!: Record<string, unknown> | null;

  @ApiProperty({
    type: BotToolStepRateLimitResponseDto,
    nullable: true,
    description:
      'The system that was limiting our requests when the call ended, and until when: the chat draws the step as a wait, not a failure. Null when no limit stopped it.',
  })
  rateLimit!: BotToolStepRateLimitResponseDto | null;
}

/** One answered question, as the chat shows it. */
export class BotAnsweredQuestionResponseDto {
  @ApiProperty()
  question!: string;

  @ApiProperty({ description: 'The picked options and the person’s own words, joined.' })
  answer!: string;
}

/** An approval decided: how, for which tool, and the card's line. */
export class BotApprovalEventResponseDto {
  @ApiProperty({ enum: ['approval'] })
  kind!: 'approval';

  @ApiProperty({ enum: BOT_EVENT_OUTCOMES })
  outcome!: BotEventOutcome;

  @ApiProperty({ description: 'The tool the decided call was for.' })
  tool!: string;

  @ApiProperty({ description: "The card's line: what the call does, in words." })
  summary!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'The session the approved call started; null when it started none.',
  })
  sessionId!: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description:
      'The card it decided, as the stream’s `approval_resolved` named it; absent on older lines.',
  })
  approvalId?: string;

  @ApiProperty({
    enum: BOT_APPROVAL_EVENT_STAGES,
    required: false,
    description:
      'Which of an approved call’s two lines this is: `started` is the yes, written while the call runs, and opens the turn where the bot says it is on it; `finished` opens the turn that reports how it went. Absent on a no and on older lines.',
  })
  stage?: BotApprovalEventStage;
}

/** A card of questions decided (`ask_user`): how, its line, and each answer. */
export class BotQuestionEventResponseDto {
  @ApiProperty({ enum: ['question'] })
  kind!: 'question';

  @ApiProperty({ enum: BOT_QUESTION_OUTCOMES })
  outcome!: BotQuestionOutcome;

  @ApiProperty({ description: "The card's line: its first question, and how many follow." })
  summary!: string;

  @ApiProperty({
    type: [BotAnsweredQuestionResponseDto],
    description: 'Each question and its answer, in words; empty when dismissed.',
  })
  answers!: BotAnsweredQuestionResponseDto[];
}

/** One field of a submitted form, as the chat shows it. */
export class BotSubmittedFormValueResponseDto {
  @ApiProperty()
  label!: string;

  @ApiProperty({ description: 'What was sent, in words; empty for a field left blank.' })
  value!: string;
}

/** A form decided (`ask_form`): how, its title, and what was sent. */
export class BotFormEventResponseDto {
  @ApiProperty({ enum: ['form'] })
  kind!: 'form';

  @ApiProperty({ enum: BOT_FORM_OUTCOMES })
  outcome!: BotFormOutcome;

  @ApiProperty({ description: "The form's title." })
  title!: string;

  @ApiProperty({
    type: [BotSubmittedFormValueResponseDto],
    description: 'Each field and the value sent, in words; empty when dismissed.',
  })
  values!: BotSubmittedFormValueResponseDto[];
}

/** What happened to one of the bot's routines. */
export class BotRoutineEventResponseDto {
  @ApiProperty({ enum: ['routine'] })
  kind!: 'routine';

  @ApiProperty({ enum: BOT_ROUTINE_ACTIVITIES })
  activity!: BotRoutineActivity;

  @ApiProperty({ format: 'uuid', description: 'The routine.' })
  automationId!: string;

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'uuid',
    description: 'The run, for an activity that has one (`ran`, `failed`).',
  })
  runId!: string | null;

  @ApiProperty({ description: 'Its name at the time.' })
  name!: string;

  @ApiProperty({
    nullable: true,
    type: String,
    description:
      'Why, as a code, for a pause or a failure: the pause reason for `paused`, the skip reason or `expired` for `failed`.',
  })
  reason!: string | null;
}

/** A message another bot sent this one through `message_bot` or `ask_bot`. */
export class BotPeerMessageEventResponseDto {
  @ApiProperty({ enum: ['bot_message'] })
  kind!: 'bot_message';

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'uuid',
    description: 'The bot that sent it, as Oppenheimer recorded it; null once that bot is deleted.',
  })
  fromBotId!: string | null;

  @ApiProperty({ description: "The sending bot's name when it sent it." })
  fromBotName!: string;

  @ApiProperty({ description: 'Sent with ask_bot, so this bot answers it.' })
  expectsReply!: boolean;
}

/** The answer to an `ask_bot` call, delivered to the bot that asked. */
export class BotPeerReplyEventResponseDto {
  @ApiProperty({ enum: ['bot_reply'] })
  kind!: 'bot_reply';

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'uuid',
    description: 'The bot that answered; null once that bot is deleted.',
  })
  fromBotId!: string | null;

  @ApiProperty({ description: "The answering bot's name when it answered." })
  fromBotName!: string;

  @ApiProperty({ enum: BOT_REPLY_OUTCOMES })
  outcome!: BotReplyOutcome;
}

/** A terminal watch's match, as a session event names it. */
export class BotSessionMatchResponseDto {
  @ApiProperty({ description: 'The pattern the bot watches the terminal for.' })
  pattern!: string;

  @ApiProperty({ description: 'New matching lines counted so far.' })
  count!: number;
}

/** A session the bot follows woke it. */
export class BotSessionEventResponseDto {
  @ApiProperty({ enum: ['session'] })
  kind!: 'session';

  @ApiProperty({ format: 'uuid', description: 'The subscription that woke the bot.' })
  subscriptionId!: string;

  @ApiProperty({ format: 'uuid' })
  sessionId!: string;

  @ApiProperty({ description: "The session's name at the wake." })
  sessionName!: string;

  @ApiProperty({ description: "Which of the session's tasks: its turn's number, from 1." })
  turn!: number;

  @ApiProperty({
    enum: BOT_SESSION_EVENT_STATES,
    description:
      'What became of the task, `matched` when its terminal printed a line matching the pattern the bot watches for, `stalled` when its stall check found it stuck, or `progress` for the regular look at a task still running.',
  })
  state!: BotSessionEventState;

  @ApiProperty({
    type: BotSessionMatchResponseDto,
    nullable: true,
    required: false,
    description: 'For `matched`: the pattern and how many lines matched so far; never the text.',
  })
  match?: BotSessionMatchResponseDto | null;
}

/** A pull request the bot follows woke it. */
export class BotPullRequestEventResponseDto {
  @ApiProperty({ enum: ['pull_request'] })
  kind!: 'pull_request';

  @ApiProperty({ format: 'uuid', description: 'The subscription that woke the bot.' })
  subscriptionId!: string;

  @ApiProperty({ description: "GitHub's repository id, as a string: it is a bigint." })
  githubRepoId!: string;

  @ApiProperty({ description: '`owner/name`, as it was when the bot watched it.' })
  repository!: string;

  @ApiProperty({ description: 'The pull request number.' })
  number!: number;

  @ApiProperty({
    enum: PULL_REQUEST_WAKE_EVENTS,
    description: "What happened on it, from GitHub's metadata; never anyone's words.",
  })
  event!: PullRequestWakeEvent;
}

/** The owner asked the bot on GitHub: a mention, or a `bot:` label. */
export class BotGithubAskEventResponseDto {
  @ApiProperty({ enum: ['github_ask'] })
  kind!: 'github_ask';

  @ApiProperty({
    enum: BOT_GITHUB_ASK_VIAS,
    description:
      '`mention` for `@oppenheimer <bot>` in a comment or a review, `label` for `bot:<bot>`.',
  })
  via!: BotGithubAskVia;

  @ApiProperty({ format: 'uuid', description: 'The installation the answer is posted through.' })
  installationId!: string;

  @ApiProperty({ description: "GitHub's repository id, as a string: it is a bigint." })
  githubRepoId!: string;

  @ApiProperty({ description: '`owner/name`.' })
  repository!: string;

  @ApiProperty({ description: 'The issue or pull request number.' })
  number!: number;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description: 'Whether `number` is a pull request; null when GitHub did not say.',
  })
  isPullRequest!: boolean | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The comment, review or issue the ask was made on.',
  })
  url!: string | null;

  @ApiProperty({ description: 'The GitHub login that asked: the owner.' })
  actorLogin!: string;
}

/** A task on a project or milestone the bot follows changed. */
export class BotTaskEventResponseDto {
  @ApiProperty({ enum: ['task'] })
  kind!: 'task';

  @ApiProperty({ format: 'uuid', description: 'The subscription that woke the bot.' })
  subscriptionId!: string;

  @ApiProperty({
    enum: BOT_PLAN_WATCH_SCOPES,
    description: 'What the bot follows: the whole project, or one milestone of it.',
  })
  scope!: BotPlanWatchScope;

  @ApiProperty({ format: 'uuid', description: 'The project the task is filed under.' })
  projectId!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  milestoneId!: string | null;

  @ApiProperty({ format: 'uuid' })
  taskId!: string;

  @ApiProperty({ description: "The task's title at the change, cut to 200 characters." })
  title!: string;

  @ApiProperty({ enum: BOT_TASK_WAKE_EVENTS, description: 'What Plan logged.' })
  event!: PlanTaskEventKind;

  @ApiProperty({
    enum: TASK_STATUSES,
    nullable: true,
    description: 'The column it left, for a move, a completion or a reopening.',
  })
  from!: TaskStatus | null;

  @ApiProperty({
    enum: TASK_STATUSES,
    nullable: true,
    description: 'The column it is in after the change; null once deleted.',
  })
  to!: TaskStatus | null;
}

export class BotGoalEventResponseDto {
  @ApiProperty({ enum: ['goal'] })
  kind!: 'goal';

  @ApiProperty({
    enum: BOT_GOAL_ACTIVITIES,
    description:
      '`continued` opens a continuation turn; the others say how the goal ended outside any turn: the reviewer found it met (`met`) or out of reach without the person (`impossible`), stopped by its owner (`cleared`), out of continuations (`exhausted`), or a turn of it failed or was stopped (`stopped`).',
  })
  activity!: BotGoalActivity;

  @ApiProperty({ format: 'uuid' })
  goalId!: string;

  @ApiProperty({ description: "The goal's objective at the time." })
  objective!: string;

  @ApiProperty({
    description: 'For `continued`, which continuation this is; otherwise how many ran.',
  })
  step!: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'The continuations the goal may take; null for a goal with no limit (every goal since 2026-11-09).',
  })
  limit!: number | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description:
      "For `continued`, `met`, `impossible` and `exhausted`: the reviewer's reason in its words, null when it gave none. For `stopped`: the status of the turn that ended it, or `access_lost`.",
  })
  reason!: string | null;
}

export class BotLoopEventResponseDto {
  @ApiProperty({ enum: ['loop'] })
  kind!: 'loop';

  @ApiProperty({
    enum: BOT_LOOP_ACTIVITIES,
    description:
      '`ran` opens a run of the loop; the others say how it ended outside any turn: stopped by its owner (`cleared`), out of its 3 days (`expired`), a run of it failed or was stopped (`stopped`), or a self-paced run did not say when to run next (`ended`).',
  })
  activity!: BotLoopActivity;

  @ApiProperty({ format: 'uuid' })
  loopId!: string;

  @ApiProperty({ description: "The loop's prompt at the time." })
  prompt!: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Minutes between runs; null when the bot says when it runs next.',
  })
  intervalMinutes!: number | null;

  @ApiProperty({
    description:
      'For `ran`, which run this is, the message that set it being the first; otherwise how many ran.',
  })
  run!: number;

  @ApiProperty({
    nullable: true,
    type: String,
    description:
      'For `stopped`: the status of the run that ended it, or `access_lost`; otherwise null.',
  })
  reason!: string | null;
}

/** A look the bot asked for with `check_back`, at something it delegated or waits on. */
export class BotCheckBackEventResponseDto {
  @ApiProperty({ enum: ['check_back'] })
  kind!: 'check_back';

  @ApiProperty({
    format: 'uuid',
    description:
      "The looks at one thing: the follow-up's id, or for a look set before follow-ups were kept, the id of the turn that set the chain's first look.",
  })
  chainId!: string;

  @ApiProperty({ description: 'Which look of the chain this is, from 0.' })
  step!: number;

  @ApiProperty({
    format: 'date-time',
    description: "When the chain's first look was set; a chain stops 24 hours later.",
  })
  chainStartedAt!: string;

  @ApiProperty({
    description: 'What the bot is waiting on and what to look at, in its own words.',
    maxLength: BOT_CHECK_BACK_ABOUT_MAX,
  })
  about!: string;

  @ApiProperty({
    enum: ['expired'],
    required: false,
    description: 'Set on the turn that tells the person a follow-up expired; absent on a look.',
  })
  ended?: 'expired';
}

/** A job the bot started on its host ended, opening the turn it wakes the bot with. */
export class BotJobEventResponseDto {
  @ApiProperty({ enum: ['job'] })
  kind!: 'job';

  @ApiProperty({ description: "The job's id on its host." })
  jobId!: string;

  @ApiProperty({ description: "The job's name, as the bot gave it." })
  name!: string;

  @ApiProperty({ description: 'Its command as one line.' })
  command!: string;

  @ApiProperty({ enum: BOT_JOB_EVENT_STATES })
  state!: BotJobState;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Null when it never exited on its own (lost, ended for its time, cancelled).',
  })
  exitCode!: number | null;

  @ApiProperty({ description: 'How long it ran, in milliseconds.' })
  durationMs!: number;

  @ApiProperty({
    type: String,
    isArray: true,
    description: "The paths it moved into place in the bot's home.",
  })
  published!: string[];
}

/** A turn folded what it had read into a summary. */
export class BotCompactionEventResponseDto {
  @ApiProperty({ enum: ['compaction'] })
  kind!: 'compaction';

  @ApiProperty({
    description: 'The tokens the next call would have been sent before the fold, estimated.',
  })
  tokensBefore!: number;

  @ApiProperty({ description: 'The tokens it is sent after it, estimated.' })
  tokensAfter!: number;
}

export class BotDreamEventResponseDto {
  @ApiProperty({ enum: ['dream'] })
  kind!: 'dream';

  @ApiProperty({
    enum: BOT_DREAM_ACTIVITIES,
    description:
      "`dreamed`: the bot's memory was rewritten by a dream; `undone`: its owner put the facts back.",
  })
  activity!: BotDreamActivity;

  @ApiProperty({ format: 'uuid' })
  dreamId!: string;

  @ApiProperty({ description: 'The facts the dream rewrote.' })
  factsBefore!: number;

  @ApiProperty({ description: 'The facts it wrote in their place.' })
  factsAfter!: number;
}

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

/** One thing the chat draws: your message, the bot's text, an activity line or an event. */
@ApiExtraModels(
  BotApprovalEventResponseDto,
  BotQuestionEventResponseDto,
  BotFormEventResponseDto,
  BotRoutineEventResponseDto,
  BotPeerMessageEventResponseDto,
  BotPeerReplyEventResponseDto,
  BotSessionEventResponseDto,
  BotPullRequestEventResponseDto,
  BotGithubAskEventResponseDto,
  BotTaskEventResponseDto,
  BotGoalEventResponseDto,
  BotLoopEventResponseDto,
  BotCheckBackEventResponseDto,
  BotJobEventResponseDto,
  BotDreamEventResponseDto,
  BotCompactionEventResponseDto,
)
export class BotMessageResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    type: String,
    description:
      'The turn it belongs to; null for an event outside any turn (a routine changed on its tab, paused or failed).',
  })
  turnId!: string | null;

  @ApiProperty({ enum: BOT_MESSAGE_ROLES })
  role!: BotMessageRole;

  @ApiProperty({ description: 'The text; empty for an activity line.' })
  content!: string;

  @ApiProperty({ type: BotToolStepResponseDto, isArray: true })
  steps!: BotToolStepResponseDto[];

  @ApiProperty({
    oneOf: [
      { $ref: getSchemaPath(BotApprovalEventResponseDto) },
      { $ref: getSchemaPath(BotQuestionEventResponseDto) },
      { $ref: getSchemaPath(BotFormEventResponseDto) },
      { $ref: getSchemaPath(BotRoutineEventResponseDto) },
      { $ref: getSchemaPath(BotPeerMessageEventResponseDto) },
      { $ref: getSchemaPath(BotPeerReplyEventResponseDto) },
      { $ref: getSchemaPath(BotSessionEventResponseDto) },
      { $ref: getSchemaPath(BotPullRequestEventResponseDto) },
      { $ref: getSchemaPath(BotGithubAskEventResponseDto) },
      { $ref: getSchemaPath(BotTaskEventResponseDto) },
      { $ref: getSchemaPath(BotGoalEventResponseDto) },
      { $ref: getSchemaPath(BotLoopEventResponseDto) },
      { $ref: getSchemaPath(BotCheckBackEventResponseDto) },
      { $ref: getSchemaPath(BotJobEventResponseDto) },
      { $ref: getSchemaPath(BotDreamEventResponseDto) },
      { $ref: getSchemaPath(BotCompactionEventResponseDto) },
    ],
    nullable: true,
    description: 'What an event says happened, by `kind`; null on every other role.',
  })
  event!: BotMessageEventResponseDto | null;

  @ApiProperty({
    type: BotAttachmentResponseDto,
    isArray: true,
    description:
      'The images a message of yours carries, in the order attached; read each from `GET /bots/:id/attachments/:attachmentId/content`. Empty on every other role.',
  })
  attachments!: BotAttachmentResponseDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    example: '👍',
    description:
      'Your reaction to it, one emoji (`PUT /bots/:id/messages/:messageId/reaction`); null for none. Only a message of yours or the bot’s has one.',
  })
  reaction!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '👍',
    description:
      'The bot’s reaction to a message of yours, one emoji its `react` tool set; null for none. Only a message of yours has one.',
  })
  botReaction!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

/** A bot's chat as the console draws it: the latest messages (or a page older), and the turns still working. */
export class BotConversationResponseDto {
  @ApiProperty({ type: BotMessageResponseDto, isArray: true, description: 'Oldest first.' })
  messages!: BotMessageResponseDto[];

  @ApiProperty({
    description:
      'Whether the chat holds messages older than these: the next page is `before` the first.',
  })
  hasOlder!: boolean;

  @ApiProperty({
    type: BotTurnResponseDto,
    isArray: true,
    description:
      'The turns those messages belong to, and any still queued or running; oldest first.',
  })
  turns!: BotTurnResponseDto[];

  @ApiProperty({
    description:
      'How many messages the chat holds in all, past this window: yours, the bot’s and events, not activity lines.',
  })
  messageCount!: number;

  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'number' },
    description:
      'For each turn still queued or running, by its id, how many blocks of text it has stored in all, past this window: the `block` its streamed text is numbered from (`GET /bots/:id/stream`).',
  })
  storedTextBlocks!: Record<string, number>;
}
