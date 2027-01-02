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
  BOT_STEP_OUTCOMES,
  BOT_SUBAGENT_STATUSES,
  BOT_TASK_WAKE_EVENTS,
  PULL_REQUEST_WAKE_EVENTS,
  TASK_STATUSES,
} from '@oppenheimer/shared';
import { BOT_STEP_CAUSES } from '@oppenheimer/shared/schemas/bot-step-cause';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { botAttachmentResponseSchema } from './bot-attachment.response.schema.js';
import { botTurnResponseSchema } from './bot-turn.response.schema.js';

const causeCodeSchema = z.object({
  code: z.enum(BOT_STEP_CAUSES).meta({ description: 'Which cause.' }),
  values: z.record(z.string(), z.string()).meta({
    description:
      'What its words name: a host, an exit code, when a limit lifts (`until` and `day`, ISO instants; the reader writes the first as a time and the second as a date).',
  }),
});

/** Why a call did not do its work, or waits for its owner, as a code a client says in its own language. */
export const botStepCauseResponseSchema = causeCodeSchema
  .extend({
    because: causeCodeSchema.optional().meta({
      description: 'The cause behind it, when it has one: what a host refused with.',
    }),
  })
  .meta({ id: 'BotStepCauseResponseDto' });

/** One subagent a `delegate` call ran. */
export const botSubagentRunResponseSchema = z
  .object({
    task: z.string().meta({ description: 'The task the bot gave it.' }),
    status: z.enum(BOT_SUBAGENT_STATUSES),
    result: z.string().meta({
      description:
        'Its answer, cut short; on a failure, why in English, then what it had written. Empty when it said nothing.',
    }),
    cause: botStepCauseResponseSchema.optional().meta({
      description:
        'Why it did not finish, as a code; absent when it did, when only `result` says it, and on older runs.',
    }),
    written: z.string().optional().meta({
      description: 'With `cause`: what it had written, without why. Empty when it wrote nothing.',
    }),
    toolCalls: z.array(z.string()).meta({ description: 'The tools it called, in order.' }),
    inputTokens: z.number(),
    outputTokens: z.number(),
    cacheReadTokens: z
      .number()
      .optional()
      .meta({ description: 'How much of its input it read from the prompt cache.' }),
    cacheWriteTokens: z
      .number()
      .optional()
      .meta({ description: 'How much of its input it wrote to the prompt cache.' }),
    durationMs: z.number().meta({ description: 'How long it ran, in milliseconds.' }),
  })
  .meta({ id: 'BotSubagentRunResponseDto' });

/** The system that was limiting a call's requests when it ended, and until when. */
export const botToolStepRateLimitResponseSchema = z
  .object({
    system: z
      .string()
      .meta({ description: 'The system limiting our requests ("Gmail", "GitHub").' }),
    resetAt: instantSchema.meta({ description: 'When it may be called again.' }),
  })
  .meta({ id: 'BotToolStepRateLimitResponseDto' });

/** What became of a call that did not do its work, or may not have. */
export const botToolStepOutcomeResponseSchema = z
  .object({
    kind: z.enum(BOT_STEP_OUTCOMES).meta({
      description:
        '`asked`: the call is on a card and has not run. `failed`: it was refused, never reached its host, ran and failed, ended with an error we have a code for, came back without what it went for (a page, a forecast), or nothing said whether it went through (a silent host, a page that did not confirm).',
    }),
    reason: z.string().nullable().meta({
      description: 'Why it failed, on one line ("Exit code 1"); null when it was asked for.',
    }),
    cause: botStepCauseResponseSchema.optional().meta({
      description:
        'The same as a code; absent when only the words say it (a system’s own), and on older steps.',
    }),
  })
  .meta({ id: 'BotToolStepOutcomeResponseDto' });

/** One tool call in an activity line. */
export const botToolStepResponseSchema = z
  .object({
    callId: z.string(),
    name: z.string().meta({ description: 'The tool, as the bot knows it.' }),
    input: z
      .unknown()
      .meta({ type: 'object' })
      .meta({ description: 'The input the bot called it with.' }),
    output: z
      .string()
      .nullable()
      .meta({ description: 'What it answered, cut short; null while it runs.' }),
    isError: z.boolean(),
    sessionId: uuidSchema.nullable().meta({
      description:
        'The session the call started, showed, wrote to, answered or waited on; null for any other call, one still running and one that failed.',
    }),
    subagents: z.array(botSubagentRunResponseSchema).nullable().meta({
      description:
        'The subagents a `delegate` call ran; null for any other call, and while it runs.',
    }),
    allowedBy: z.string().nullable().meta({
      description:
        'Why an asking call ran without a card: a standing grant ("Always allowed for acme/docs") or the owner’s rule that let it; null otherwise.',
    }),
    mailDraft: z.record(z.string(), z.unknown()).nullable().meta({
      description:
        'The draft a mail call saved in Gmail (`saved`, `draftId`, `link`, `mail`: the message as planned); null for any other call.',
    }),
    visual: z.record(z.string(), z.unknown()).nullable().meta({
      description:
        'The visual a `show_visual` call drew (`title`, `subtitle`, `blocks`: the typed blocks of `@oppenheimer/shared/schemas/visual`), checked; null for any other call.',
    }),
    rateLimit: botToolStepRateLimitResponseSchema.nullable().meta({
      description:
        'The system that was limiting our requests when the call ended, and until when: the chat draws the step as a wait, not a failure. Null when no limit stopped it.',
    }),
    outcome: botToolStepOutcomeResponseSchema.nullable().meta({
      description:
        'What became of a call that did not do its work, or may not have; null when it did, while it runs, when only the output says why (`isError` with no code), and when `rateLimit` says what stopped it.',
    }),
  })
  .meta({ id: 'BotToolStepResponseDto' });

/** One answered question, as the chat shows it. */
export const botAnsweredQuestionResponseSchema = z
  .object({
    question: z.string(),
    answer: z
      .string()
      .meta({ description: 'The picked options and the person’s own words, joined.' }),
  })
  .meta({ id: 'BotAnsweredQuestionResponseDto' });

/** An approval decided: how, for which tool, and the card's line. */
export const botApprovalEventResponseSchema = z
  .object({
    kind: z.literal('approval'),
    outcome: z.enum(BOT_EVENT_OUTCOMES),
    tool: z.string().meta({ description: 'The tool the decided call was for.' }),
    summary: z.string().meta({ description: "The card's line: what the call does, in words." }),
    sessionId: uuidSchema.nullable().meta({
      description:
        'The session the approved call started, wrote to or answered, or may have when it `failed` unconfirmed; null for any other call, and until it has run.',
    }),
    approvalId: uuidSchema.optional().meta({
      description:
        'The card it decided, as the stream’s `approval_resolved` named it; absent on older lines.',
    }),
    reason: z.string().optional().meta({
      description:
        'Why an approved call did not do its work, on one line; absent when it did, and on older lines.',
    }),
    cause: botStepCauseResponseSchema.optional().meta({
      description:
        'The same as a code; absent when only the words say it (a system’s own, a tool’s refusal), and on older lines.',
    }),
    stage: z.enum(BOT_APPROVAL_EVENT_STAGES).optional().meta({
      description:
        'Which of an approved call’s two lines this is: `started` is the yes, written while the call runs, and opens the turn where the bot says it is on it; `finished` opens the turn that reports how it went. Absent on a no and on older lines.',
    }),
  })
  .meta({ id: 'BotApprovalEventResponseDto' });

/** A card of questions decided (`ask_user`): how, its line, and each answer. */
export const botQuestionEventResponseSchema = z
  .object({
    kind: z.literal('question'),
    outcome: z.enum(BOT_QUESTION_OUTCOMES),
    summary: z
      .string()
      .meta({ description: "The card's line: its first question, and how many follow." }),
    answers: z
      .array(botAnsweredQuestionResponseSchema)
      .meta({ description: 'Each question and its answer, in words; empty when dismissed.' }),
  })
  .meta({ id: 'BotQuestionEventResponseDto' });

/** One field of a submitted form, as the chat shows it. */
export const botSubmittedFormValueResponseSchema = z
  .object({
    label: z.string(),
    value: z
      .string()
      .meta({ description: 'What was sent, in words; empty for a field left blank.' }),
  })
  .meta({ id: 'BotSubmittedFormValueResponseDto' });

/** A form decided (`ask_form`): how, its title, and what was sent. */
export const botFormEventResponseSchema = z
  .object({
    kind: z.literal('form'),
    outcome: z.enum(BOT_FORM_OUTCOMES),
    title: z.string().meta({ description: "The form's title." }),
    values: z
      .array(botSubmittedFormValueResponseSchema)
      .meta({ description: 'Each field and the value sent, in words; empty when dismissed.' }),
  })
  .meta({ id: 'BotFormEventResponseDto' });

/** What happened to one of the bot's routines. */
export const botRoutineEventResponseSchema = z
  .object({
    kind: z.literal('routine'),
    activity: z.enum(BOT_ROUTINE_ACTIVITIES),
    automationId: uuidSchema.meta({ description: 'The routine.' }),
    runId: uuidSchema
      .nullable()
      .meta({ description: 'The run, for an activity that has one (`ran`, `failed`).' }),
    name: z.string().meta({ description: 'Its name at the time.' }),
    reason: z.string().nullable().meta({
      description:
        'Why, as a code, for a pause or a failure: the pause reason for `paused`, the skip reason or `expired` for `failed`.',
    }),
  })
  .meta({ id: 'BotRoutineEventResponseDto' });

/** A message another bot sent this one through `message_bot` or `ask_bot`. */
export const botPeerMessageEventResponseSchema = z
  .object({
    kind: z.literal('bot_message'),
    fromBotId: uuidSchema.nullable().meta({
      description:
        'The bot that sent it, as Oppenheimer recorded it; null once that bot is deleted.',
    }),
    fromBotName: z.string().meta({ description: "The sending bot's name when it sent it." }),
    expectsReply: z.boolean().meta({ description: 'Sent with ask_bot, so this bot answers it.' }),
  })
  .meta({ id: 'BotPeerMessageEventResponseDto' });

/** The answer to an `ask_bot` call, delivered to the bot that asked. */
export const botPeerReplyEventResponseSchema = z
  .object({
    kind: z.literal('bot_reply'),
    fromBotId: uuidSchema
      .nullable()
      .meta({ description: 'The bot that answered; null once that bot is deleted.' }),
    fromBotName: z.string().meta({ description: "The answering bot's name when it answered." }),
    outcome: z.enum(BOT_REPLY_OUTCOMES),
  })
  .meta({ id: 'BotPeerReplyEventResponseDto' });

/** A terminal watch's match, as a session event names it. */
export const botSessionMatchResponseSchema = z
  .object({
    pattern: z.string().meta({ description: 'The pattern the bot watches the terminal for.' }),
    count: z.number().meta({ description: 'New matching lines counted so far.' }),
  })
  .meta({ id: 'BotSessionMatchResponseDto' });

/** A session the bot follows woke it. */
export const botSessionEventResponseSchema = z
  .object({
    kind: z.literal('session'),
    subscriptionId: uuidSchema.meta({ description: 'The subscription that woke the bot.' }),
    sessionId: uuidSchema,
    sessionName: z.string().meta({ description: "The session's name at the wake." }),
    turn: z
      .number()
      .meta({ description: "Which of the session's tasks: its turn's number, from 1." }),
    state: z.enum(BOT_SESSION_EVENT_STATES).meta({
      description:
        'What became of the task, `matched` when its terminal printed a line matching the pattern the bot watches for, `stalled` when its stall check found it stuck, or `progress` for the regular look at a task still running.',
    }),
    match: botSessionMatchResponseSchema.nullable().optional().meta({
      description: 'For `matched`: the pattern and how many lines matched so far; never the text.',
    }),
  })
  .meta({ id: 'BotSessionEventResponseDto' });

/** A pull request the bot follows woke it. */
export const botPullRequestEventResponseSchema = z
  .object({
    kind: z.literal('pull_request'),
    subscriptionId: uuidSchema.meta({ description: 'The subscription that woke the bot.' }),
    githubRepoId: z
      .string()
      .meta({ description: "GitHub's repository id, as a string: it is a bigint." }),
    repository: z
      .string()
      .meta({ description: '`owner/name`, as it was when the bot watched it.' }),
    number: z.number().meta({ description: 'The pull request number.' }),
    event: z
      .enum(PULL_REQUEST_WAKE_EVENTS)
      .meta({ description: "What happened on it, from GitHub's metadata; never anyone's words." }),
  })
  .meta({ id: 'BotPullRequestEventResponseDto' });

/** The owner asked the bot on GitHub: a mention, or a `bot:` label. */
export const botGithubAskEventResponseSchema = z
  .object({
    kind: z.literal('github_ask'),
    via: z.enum(BOT_GITHUB_ASK_VIAS).meta({
      description:
        '`mention` for `@oppenheimer <bot>` in a comment or a review, `label` for `bot:<bot>`.',
    }),
    installationId: uuidSchema.meta({
      description: 'The installation the answer is posted through.',
    }),
    githubRepoId: z
      .string()
      .meta({ description: "GitHub's repository id, as a string: it is a bigint." }),
    repository: z.string().meta({ description: '`owner/name`.' }),
    number: z.number().meta({ description: 'The issue or pull request number.' }),
    isPullRequest: z
      .boolean()
      .nullable()
      .meta({ description: 'Whether `number` is a pull request; null when GitHub did not say.' }),
    url: z.string().nullable().meta({
      description:
        'The comment, review or issue the ask was made on; null when GitHub gave no address.',
    }),
    actorLogin: z.string().meta({ description: 'The GitHub login that asked: the owner.' }),
  })
  .meta({ id: 'BotGithubAskEventResponseDto' });

/** A task on a project or milestone the bot follows changed. */
export const botTaskEventResponseSchema = z
  .object({
    kind: z.literal('task'),
    subscriptionId: uuidSchema.meta({ description: 'The subscription that woke the bot.' }),
    scope: z
      .enum(BOT_PLAN_WATCH_SCOPES)
      .meta({ description: 'What the bot follows: the whole project, or one milestone of it.' }),
    projectId: uuidSchema.meta({ description: 'The project the task is filed under.' }),
    milestoneId: uuidSchema
      .nullable()
      .meta({ description: 'The milestone the task is in; null for a task in none.' }),
    taskId: uuidSchema,
    title: z
      .string()
      .meta({ description: "The task's title at the change, cut to 200 characters." }),
    event: z.enum(BOT_TASK_WAKE_EVENTS).meta({ description: 'What Plan logged.' }),
    from: z
      .enum(TASK_STATUSES)
      .nullable()
      .meta({ description: 'The column it left, for a move, a completion or a reopening.' }),
    to: z
      .enum(TASK_STATUSES)
      .nullable()
      .meta({ description: 'The column it is in after the change; null once deleted.' }),
  })
  .meta({ id: 'BotTaskEventResponseDto' });

export const botGoalEventResponseSchema = z
  .object({
    kind: z.literal('goal'),
    activity: z.enum(BOT_GOAL_ACTIVITIES).meta({
      description:
        '`continued` opens a continuation turn; the others say how the goal ended outside any turn: the reviewer found it met (`met`) or out of reach without the person (`impossible`), stopped by its owner (`cleared`), out of continuations (`exhausted`), or a turn of it failed or was stopped (`stopped`).',
    }),
    goalId: uuidSchema,
    objective: z.string().meta({ description: "The goal's objective at the time." }),
    step: z.number().meta({
      description: 'For `continued`, which continuation this is; otherwise how many ran.',
    }),
    limit: z.number().nullable().meta({
      description:
        'The continuations the goal may take; null for a goal with no limit (every goal since 2026-11-09).',
    }),
    reason: z.string().nullable().meta({
      description:
        "For `continued`, `met`, `impossible` and `exhausted`: the reviewer's reason in its words, null when it gave none. For `stopped`: the status of the turn that ended it, or `access_lost`.",
    }),
  })
  .meta({ id: 'BotGoalEventResponseDto' });

export const botLoopEventResponseSchema = z
  .object({
    kind: z.literal('loop'),
    activity: z.enum(BOT_LOOP_ACTIVITIES).meta({
      description:
        '`ran` opens a run of the loop; the others say how it ended outside any turn: stopped by its owner (`cleared`), out of its 3 days (`expired`), a run of it failed or was stopped (`stopped`), or a self-paced run did not say when to run next (`ended`).',
    }),
    loopId: uuidSchema,
    prompt: z.string().meta({ description: "The loop's prompt at the time." }),
    intervalMinutes: z
      .number()
      .nullable()
      .meta({ description: 'Minutes between runs; null when the bot says when it runs next.' }),
    run: z.number().meta({
      description:
        'For `ran`, which run this is, the message that set it being the first; otherwise how many ran.',
    }),
    reason: z.string().nullable().meta({
      description:
        'For `stopped`: the status of the run that ended it, or `access_lost`; otherwise null.',
    }),
  })
  .meta({ id: 'BotLoopEventResponseDto' });

/** A look the bot asked for with `check_back`, at something it delegated or waits on. */
export const botCheckBackEventResponseSchema = z
  .object({
    kind: z.literal('check_back'),
    chainId: uuidSchema.meta({
      description:
        "The looks at one thing: the follow-up's id, or for a look set before follow-ups were kept, the id of the turn that set the chain's first look.",
    }),
    step: z.number().meta({ description: 'Which look of the chain this is, from 0.' }),
    chainStartedAt: instantSchema.meta({
      description: "When the chain's first look was set; a chain stops 24 hours later.",
    }),
    about: z
      .string()
      .max(BOT_CHECK_BACK_ABOUT_MAX)
      .meta({ description: 'What the bot is waiting on and what to look at, in its own words.' }),
    ended: z.literal('expired').optional().meta({
      description: 'Set on the turn that tells the person a follow-up expired; absent on a look.',
    }),
  })
  .meta({ id: 'BotCheckBackEventResponseDto' });

/** A job the bot started on its host ended, opening the turn it wakes the bot with. */
export const botJobEventResponseSchema = z
  .object({
    kind: z.literal('job'),
    jobId: z.string().meta({ description: "The job's id on its host." }),
    name: z.string().meta({ description: "The job's name, as the bot gave it." }),
    command: z.string().meta({ description: 'Its command as one line.' }),
    state: z.enum(BOT_JOB_EVENT_STATES),
    exitCode: z.number().nullable().meta({
      description: 'Null when it never exited on its own (lost, ended for its time, cancelled).',
    }),
    durationMs: z.number().meta({ description: 'How long it ran, in milliseconds.' }),
    published: z
      .array(z.string())
      .meta({ description: "The paths it moved into place in the bot's home." }),
  })
  .meta({ id: 'BotJobEventResponseDto' });

/** A turn folded what it had read into a summary. */
export const botCompactionEventResponseSchema = z
  .object({
    kind: z.literal('compaction'),
    tokensBefore: z.number().meta({
      description: 'The tokens the next call would have been sent before the fold, estimated.',
    }),
    tokensAfter: z.number().meta({ description: 'The tokens it is sent after it, estimated.' }),
  })
  .meta({ id: 'BotCompactionEventResponseDto' });

export const botDreamEventResponseSchema = z
  .object({
    kind: z.literal('dream'),
    activity: z.enum(BOT_DREAM_ACTIVITIES).meta({
      description:
        "`dreamed`: the bot's memory was rewritten by a dream; `undone`: its owner put the facts back.",
    }),
    dreamId: uuidSchema,
    factsBefore: z.number().meta({ description: 'The facts the dream rewrote.' }),
    factsAfter: z.number().meta({ description: 'The facts it wrote in their place.' }),
  })
  .meta({ id: 'BotDreamEventResponseDto' });

/** One thing the chat draws: your message, the bot's text, an activity line or an event. */
export const botMessageResponseSchema = z
  .object({
    id: uuidSchema,
    turnId: uuidSchema.nullable().meta({
      description:
        'The turn it belongs to; null for an event outside any turn (a routine changed on its tab, paused or failed).',
    }),
    role: z.enum(BOT_MESSAGE_ROLES),
    content: z.string().meta({ description: 'The text; empty for an activity line.' }),
    steps: z.array(botToolStepResponseSchema),
    event: z
      .union([
        botApprovalEventResponseSchema,
        botQuestionEventResponseSchema,
        botFormEventResponseSchema,
        botRoutineEventResponseSchema,
        botPeerMessageEventResponseSchema,
        botPeerReplyEventResponseSchema,
        botSessionEventResponseSchema,
        botPullRequestEventResponseSchema,
        botGithubAskEventResponseSchema,
        botTaskEventResponseSchema,
        botGoalEventResponseSchema,
        botLoopEventResponseSchema,
        botCheckBackEventResponseSchema,
        botJobEventResponseSchema,
        botDreamEventResponseSchema,
        botCompactionEventResponseSchema,
      ])
      .nullable()
      .meta({ description: 'What an event says happened, by `kind`; null on every other role.' }),
    attachments: z.array(botAttachmentResponseSchema).meta({
      description:
        'The images a message of yours carries, in the order attached; read each from `GET /bots/:id/attachments/:attachmentId/content`. Empty on every other role.',
    }),
    reaction: z.string().nullable().meta({
      description:
        'Your reaction to it, one emoji (`PUT /bots/:id/messages/:messageId/reaction`); null for none. Only a message of yours or the bot’s has one.',
      example: '👍',
    }),
    botReaction: z.string().nullable().meta({
      description:
        'The bot’s reaction to a message of yours, one emoji its `react` tool set; null for none. Only a message of yours has one.',
      example: '👍',
    }),
    createdAt: instantSchema,
  })
  .meta({ id: 'BotMessageResponseDto' });

/** A bot's chat as the console draws it: the latest messages (or a page older), and the turns still working. */
export const botConversationResponseSchema = z
  .object({
    messages: z.array(botMessageResponseSchema).meta({ description: 'Oldest first.' }),
    hasOlder: z.boolean().meta({
      description:
        'Whether the chat holds messages older than these: the next page is `before` the first.',
    }),
    turns: z.array(botTurnResponseSchema).meta({
      description:
        'The turns those messages belong to, and any still queued or running; oldest first.',
    }),
    messageCount: z.number().meta({
      description:
        'How many messages the chat holds in all, past this window: yours, the bot’s and events, not activity lines.',
    }),
    storedTextBlocks: z.record(z.string(), z.number()).meta({
      description:
        'For each turn still queued or running, by its id, how many blocks of text it has stored in all, past this window: the `block` its streamed text is numbered from (`GET /bots/:id/stream`).',
    }),
  })
  .meta({ id: 'BotConversationResponseDto' });
