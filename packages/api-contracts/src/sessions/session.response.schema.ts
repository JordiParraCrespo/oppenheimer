import {
  CLOUD_AGENT_PROVIDERS,
  CLOUD_AGENT_STATUSES,
  SESSION_AGENT_IDS,
  SESSION_EFFORTS,
  SESSION_GROUPS,
  SESSION_HOST_READ_STATES,
  SESSION_PERMISSIONS,
  SESSION_PLACES,
  SESSION_STATES,
} from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';
import { sessionAgentReportResponseSchema } from './session-agent-report.response.schema.js';
import {
  sessionPermissionDecisionResponseSchema,
  sessionQuestionDecisionResponseSchema,
} from './session-decision.response.schema.js';
import { sessionNoticeResponseSchema } from './session-notice.response.schema.js';

/**
 * One repository checked out for this session.
 *
 * `repositoryFullName`, `baseBranch` and `branch` are here rather than on the session
 * because with several checkouts they are per-checkout facts. The status line above
 * a terminal shows the cwd checkout's `repo · branch` plus a count.
 */
export const sessionCheckoutResponseSchema = z
  .object({
    id: uuidSchema,
    installationId: uuidSchema.meta({
      description: 'The GitHub installation this repository’s tokens are minted through.',
    }),
    githubRepoId: z.string().meta({
      description: 'GitHub’s repository id, as a string because the column is a bigint.',
      example: '821374923',
    }),
    repositoryFullName: z.string().meta({
      description: 'A display snapshot of `owner/repo`, refreshed whenever a checkout is created.',
      example: 'acme/xrp-mobile',
    }),
    directoryName: z.string().meta({
      description: 'The directory inside the session. Never reused, even after removal.',
      example: 'xrp-mobile',
    }),
    storeDirectoryName: z.string().nullable().optional().meta({
      description: 'What the runner named the bare store under `repos/`. Null until it reports.',
    }),
    mode: z
      .enum(['worktree', 'clone'])
      .meta({ description: 'Recorded rather than guessed: cleanup differs between the two.' }),
    baseBranch: z
      .string()
      .meta({ description: 'What the session’s branch was created from.', example: 'main' }),
    branch: z.string().meta({
      description: 'Always the session’s own branch, never the base.',
      example: 'oppenheimer/bold-otter-3f9a7k',
    }),
  })
  .meta({ id: 'SessionCheckoutResponseDto' });

/**
 * How the agent was started.
 *
 * It is on the read as well as the write because the console shows the engine
 * button on a session that already exists, and because a restart has to
 * reproduce the launch. What each
 * value means to a given CLI is catalog data in `@oppenheimer/shared`, not
 * something this API translates.
 */
export const sessionLaunchResponseSchema = z
  .object({
    model: z.string().nullable().optional().meta({
      description: 'The model the agent was launched with; null runs that agent’s own default.',
      example: 'opus',
    }),
    permission: z.enum(SESSION_PERMISSIONS).nullable().meta({
      description:
        'What the agent may do on the host without asking. `full` is the one level that changes a machine unattended, and is never a remembered default. Null for an agent with no approvals (the blank terminal).',
    }),
    effort: z.enum(SESSION_EFFORTS).nullable().optional().meta({
      description: 'How hard the agent may think. Null leaves the agent its own default.',
    }),
    remoteProject: z.string().nullable().meta({
      description:
        "The Remote Agents project an Antigravity cloud session opened its conversation in (`agy --remote-agent --project`): the session's project's name when it was created. Null for every other session.",
      example: 'Payments',
    }),
  })
  .meta({ id: 'SessionLaunchResponseDto' });

/**
 * A close the host has not answered yet. A close is a request the host carries out,
 * so a deleted session stays unresolved until it does; while this is set the console
 * draws the row as deleting, and the host's next hello is sent the close again.
 */
export const sessionCloseRequestResponseSchema = z
  .object({
    requestedAt: instantSchema.meta({ description: 'When the close was asked for.' }),
    acceptUnpushedWork: z
      .boolean()
      .meta({ description: 'Whether the close may remove a worktree with unpushed work.' }),
  })
  .meta({ id: 'SessionCloseRequestResponseDto' });

/** The last turn's end, read or not. */
export const sessionLastReportResponseSchema = z
  .object({
    hash: z
      .string()
      .meta({ description: 'The turn, named as `unreadReport` names it.', example: 'turn:42' }),
    at: instantSchema.meta({
      description: 'When the turn ended: the agent came back to its prompt.',
    }),
  })
  .meta({ id: 'SessionLastReportResponseDto' });

/** A live session that has sat quiet past the deployment's threshold and should appear in the Inbox. */
export const sessionUnattendedResponseSchema = z
  .object({
    key: z.string().meta({
      description:
        'Occurrence key for this quiet period (`unattended:<id>:turn:<seq>` or `unattended:<id>:act:<seq>`), so Inbox marks stay scoped to it.',
      example: 'unattended:00000000-0000-0000-0000-000000000000:act:4',
    }),
    since: instantSchema.meta({
      description: 'When this quiet period began (last conversation activity).',
    }),
    afterMinutes: z.number().meta({
      description:
        "The deployment's unattended threshold in minutes (`SESSION_UNATTENDED_AFTER_MINUTES`, 10 by default), which this session has crossed.",
      example: 10,
    }),
  })
  .meta({ id: 'SessionUnattendedResponseDto' });

/** The host's refusal of the last close, until it is asked again or the session restarts. */
export const sessionCloseRefusalResponseSchema = z
  .object({
    code: z.string().meta({
      description:
        'The runner’s catalog code, e.g. `GIT_003` for a branch that could not be pushed.',
      example: 'GIT_003',
    }),
    detail: z.string().nullable().optional().meta({
      description: 'Git’s or the runner’s own words, verbatim; null when they gave none.',
    }),
  })
  .meta({ id: 'SessionCloseRefusalResponseDto' });

/**
 * A cloud session's vendor half: whose agent it is, its page, and what the
 * vendor last said about its run. The session's `state` is the fold of what
 * that said; this is what a row shows beside it and opens.
 */
export const sessionCloudRunResponseSchema = z
  .object({
    provider: z.enum(CLOUD_AGENT_PROVIDERS).meta({ example: 'cursor' }),
    url: z.string().nullable().meta({
      description:
        'The agent’s own page at the vendor, where it is followed up, stopped or deleted; null when the vendor gave none.',
      example: 'https://cursor.com/agents?id=bc-6f1c…',
    }),
    repositoryUrl: z.string().meta({ example: 'https://github.com/acme/api' }),
    status: z.enum(CLOUD_AGENT_STATUSES).meta({
      description: 'Where the vendor said the latest run stands, when it was last asked.',
    }),
    branch: z
      .string()
      .nullable()
      .meta({ description: 'The branch the agent pushed; null until it pushes one.' }),
    pullRequestUrl: z
      .string()
      .nullable()
      .meta({ description: 'Null until the agent opens a pull request.' }),
    syncedAt: instantSchema.meta({ description: 'When the vendor was last asked.' }),
  })
  .meta({ id: 'SessionCloudRunResponseDto' });

export const sessionResponseSchema = z
  .object({
    id: uuidSchema,
    organizationId: uuidSchema,
    projectId: uuidSchema.meta({ description: 'The project the session is listed under.' }),
    hostId: uuidSchema.nullable().meta({
      description: 'The host it runs on; null for a cloud session, which runs at its vendor.',
    }),
    name: z.string().meta({
      description: 'Display name. It starts equal to the slug, then the first prompt names it.',
      example: 'Fix the wallet list empty state',
    }),
    slug: z.string().meta({
      description:
        'The session’s directory name and the last segment of its branch. Immutable, and never reissued.',
      example: 'bold-otter-3f9a7k',
    }),
    agent: z.enum(SESSION_AGENT_IDS).meta({
      description:
        'The coding agent this session runs: one a host launches, or a vendor’s own in the cloud (`cursor`).',
      example: 'claude-code',
    }),
    place: z.enum(SESSION_PLACES).meta({
      description:
        "Where the session runs: `worktree`, a checkout the runner made for each repository, `folder`, a folder already on the host, where nothing is cloned or written, or `cloud`, a vendor's cloud: Claude Code's, started from the host and living on claude.ai/code, or one the control plane launched with no host (Cursor's, with `cloud` set).",
      example: 'worktree',
    }),
    folderPath: z.string().nullable().optional().meta({
      description:
        'The absolute path on the host a folder session runs in. Null for a worktree session.',
      example: '/home/jordi/notes',
    }),
    cloudSessionId: z.string().nullable().optional().meta({
      description:
        "A cloud session's id at its vendor, once its host has started it. For Claude Code, a session id: claude.ai/code/<id> opens it and `claude --teleport <id>` brings it to a terminal. For Codex, a Codex cloud thread id, opened in Codex at codex://threads/<id> (an older session's task id, task_…, opens at chatgpt.com/codex/tasks/<id>). Null for every other place, and before the start.",
      example: 'session_014a8EH8DJs95X1iK8ZH9Y82',
    }),
    launch: sessionLaunchResponseSchema,
    state: z.enum(SESSION_GROUPS).meta({
      description:
        'The derived group the sidebar dot shows, computed from the row by `sessionGroup`.',
    }),
    lifecycle: z.enum(SESSION_STATES).meta({
      description:
        'The stored lifecycle: the fold of the session’s append-only log. It answers whether the work is finished, not whether a process is running — stopping a session does not move it.',
    }),
    cwdCheckoutId: uuidSchema.nullable().optional().meta({
      description:
        'Which checkout the agent was launched inside. Null starts it in the session directory with every checkout a peer.',
    }),
    agentSessionId: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'The agent’s own id for its conversation; null until it reports one.' }),
    lastEventAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'Null until the session’s first event.' }),
    observedSince: instantSchema.nullable().optional().meta({
      description:
        'When the agent entered the state it was last observed in (`blocked`, `working`…); null until a second report of that state is recorded. A blocked wait is named by it (the Inbox).',
    }),
    stateSeq: z.number().meta({
      description:
        'Bumped on every change of `lifecycle`, so one failure or one launch is told apart from the next (the Inbox keys a failed or stuck session by it).',
    }),
    stoppedAt: instantSchema.nullable().optional().meta({
      description:
        'When the agent and the tmux session last ended; null while they run. The checkouts stay on disk.',
    }),
    checkouts: z.array(sessionCheckoutResponseSchema),
    cloud: sessionCloudRunResponseSchema
      .nullable()
      .meta({ description: 'A cloud session’s vendor half; null for a session on a host.' }),
    hidden: z.boolean().meta({
      description:
        'Hidden from the console’s sidebar until the person shows hidden sessions (`PUT /sessions/{id}/visibility`, or `hidden` at create). Display only: a hidden session runs like any other.',
      example: false,
    }),
    botId: uuidSchema.nullable().meta({
      description:
        'The bot that started this session, so a task it is linked to can name who works it and open that bot’s chat. Null for a session a person, a script or an automation started, for a bot session from before this was kept, and once that bot is deleted.',
    }),
    parentSessionId: uuidSchema.nullable().meta({
      description:
        'The session whose agent started this one (`runner sessions run`), which the console lists it under. Null for a session a person, a bot, a script or an automation started, and once that session’s row is gone.',
    }),
    unreadReport: z.string().nullable().meta({
      description:
        'The finished turn nobody has read yet (`ready-for-review`, the console’s blue dot), named the same while it stays unread, whatever else the log records: what `POST /sessions/{id}/report/acknowledge` reads. Null when there is none or it was read.',
      example: 'turn:42',
    }),
    lastReport: sessionLastReportResponseSchema.nullable().meta({
      description:
        'The last finished turn, whether or not anybody read it. Null before any turn has ended.',
    }),
    lastActivityAt: instantSchema.nullable().meta({
      description:
        'When conversation activity last occurred on this session (start, restart, prompt, interaction, or turn end); null until the first. Metadata writes never move it.',
    }),
    muted: z.boolean().meta({
      description:
        'Whether the caller muted this session (`PUT /sessions/{id}/mute`). A muted session is never unattended for them and raises none of their notifications. Per person, kept on the server.',
    }),
    unattended: sessionUnattendedResponseSchema.nullable().meta({
      description:
        "Set once an open session has sat quiet past the deployment's unattended threshold (10 minutes by default), whatever its state (idle, blocked, stopped, failed, a launch never ready), unless its agent is working, it is being closed or the caller muted it. Computed by the backend so every client agrees.",
    }),
    hints: z.array(z.string()).meta({
      description:
        'What the control plane could not do for this request. Empty on a read; `host_offline` means the command was recorded but no link to the host exists, so the work is owed.',
      example: [],
    }),
    closeRequest: sessionCloseRequestResponseSchema
      .nullable()
      .optional()
      .meta({ description: 'A close owed to the host and not yet answered. Null when none is.' }),
    closeRefusal: sessionCloseRefusalResponseSchema.nullable().optional().meta({
      description:
        'Why the host refused the last close. Null when it did not, or it was asked again.',
    }),
    decision: z
      .union([sessionQuestionDecisionResponseSchema, sessionPermissionDecisionResponseSchema])
      .nullable()
      .meta({
        description:
          'What the agent waits on you for, by `kind`: a question it asked, or a permission dialog. Null when nothing is pending. Answer it with `POST /sessions/{id}/decision`.',
      }),
    agentReport: sessionAgentReportResponseSchema.nullable().meta({
      description:
        'What the agent itself last said it is doing (OSC 7501): why it is blocked, how far along it is, its message. Null when the state was read off its screen.',
    }),
    notice: sessionNoticeResponseSchema.nullable().meta({
      description:
        'The last line the agent sent you (`runner sessions notify`), kept until the session closes. The Inbox shows it until you mark it done. Null when it sent none.',
    }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'SessionResponseDto' });

/**
 * Where the caller is in the result set. Page mode answers the counts; cursor
 * mode answers only `limit` and `nextCursor`, because a cursor walk never counts.
 */
export const sessionPageMetaSchema = z
  .object({
    total: z.number().optional().meta({
      description:
        'Total matching sessions, across all pages. Page mode only: absent when `cursor` was sent.',
      example: 42,
    }),
    page: z.number().optional().meta({
      description: '1-based page number. Page mode only: absent when `cursor` was sent.',
      example: 1,
    }),
    limit: z.number().meta({ description: 'Sessions per page.', example: 20 }),
    totalPages: z
      .number()
      .optional()
      .meta({ description: 'Page mode only: absent when `cursor` was sent.', example: 3 }),
    nextCursor: z.string().nullable().meta({
      description:
        'Send it back as `cursor`, with the same `sort`, for the page after this one. Null on the last page. Present in both modes.',
    }),
  })
  .meta({ id: 'SessionPageMetaDto' });

export const paginatedSessionsResponseSchema = pageSchema(
  sessionResponseSchema,
  sessionPageMetaSchema,
).meta({ id: 'PaginatedSessionsResponseDto' });

/**
 * What `POST /sessions/{id}/attach-ticket` answers.
 *
 * The client presents `ticket` as a **WebSocket subprotocol**, never as a query
 * parameter: reverse proxies, CDNs and load balancers log request lines by
 * default, and this ticket buys an interactive shell. One ticket, one attach; every
 * reconnect mints a fresh one.
 */
export const attachTicketResponseSchema = z
  .object({
    ticket: z.string().meta({
      description:
        'Single-use, 60 seconds. Present it in `Sec-WebSocket-Protocol` when opening the relay socket — never in the URL.',
    }),
    url: z.string().meta({
      description: 'The path to open the WebSocket on, on this API’s own origin.',
      example: '/api/v1/relay/attach',
    }),
    expiresAt: instantSchema,
    window: z.number().meta({
      description: 'The tmux window this ticket authorises. Tabs are tmux windows.',
      example: 0,
    }),
  })
  .meta({ id: 'AttachTicketResponseDto' });

/** `POST /sessions/{id}/prompt`: where the prompt landed in the log, and the session. */
export const sentSessionPromptResponseSchema = z
  .object({
    seq: z.number().meta({
      description:
        "The `seq` of the `prompt.sent` entry this request recorded. What follows it in the session's log (`GET /sessions/{id}/events?afterSeq=`) is the agent's answer: a caller waiting on the prompt reads from here, so the state the session was in before the prompt is never taken for its outcome.",
    }),
    session: sessionResponseSchema,
  })
  .meta({ id: 'SentSessionPromptResponseDto' });

export const sessionWindowAgentMissingSchema = z
  .object({
    install: z.string().optional().meta({
      description:
        'The command that installs the agent from a terminal on the host; absent when the runner installs none.',
      example: 'npm install -g some-agent-cli',
    }),
  })
  .meta({ id: 'SessionWindowAgentMissingDto' });

export const sessionTerminalWindowSchema = z
  .object({
    index: z.number().meta({
      description: "The tmux window index: what an attach ticket's `window` names.",
      example: 1,
    }),
    name: z.string().meta({
      description:
        'The window’s name on the host: a second agent’s window is named by its catalog id (`codex`).',
      example: 'zsh',
    }),
    agent: z.boolean().meta({
      description:
        'Window 0, the session’s agent, whose state the session shows; the rest are plain shells or a second agent.',
    }),
    agentMissing: sessionWindowAgentMissingSchema.optional().meta({
      description:
        'Present when the window’s agent is not installed on the host: the window starts it once it is, and takes no prompt meanwhile.',
    }),
  })
  .meta({ id: 'SessionTerminalWindowDto' });

export const sessionWindowsResponseSchema = z
  .object({
    state: z.enum(SESSION_HOST_READ_STATES).meta({
      description:
        '`listed`: `windows` is what the session holds now. `host_offline`: the host has no link. `not_supported`: its runner cannot list them.',
    }),
    windows: z
      .array(sessionTerminalWindowSchema)
      .meta({ description: 'The session’s tmux windows, in index order.' }),
  })
  .meta({ id: 'SessionWindowsResponseDto' });

export const openedSessionWindowResponseSchema = z
  .object({
    window: sessionTerminalWindowSchema.meta({ description: 'The window just opened.' }),
    windows: z
      .array(sessionTerminalWindowSchema)
      .meta({ description: 'The session’s tmux windows after it opened, in index order.' }),
  })
  .meta({ id: 'OpenedSessionWindowResponseDto' });

export const closedSessionWindowResponseSchema = z
  .object({
    windows: z
      .array(sessionTerminalWindowSchema)
      .meta({ description: 'The session’s tmux windows left, in index order.' }),
  })
  .meta({ id: 'ClosedSessionWindowResponseDto' });
