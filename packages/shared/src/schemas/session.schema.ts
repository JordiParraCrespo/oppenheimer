import { z } from 'zod';
import {
  CODING_AGENT_IDS,
  canTeleport,
  isHostCloudAgent,
  SESSION_EFFORTS,
  SESSION_PERMISSIONS,
} from '../agents/catalog.js';
import { PAGINATION } from '../constants/index.js';
import {
  attachedFilesAreValid,
  SESSION_CREATE_MAX_FILES,
  SESSION_FILE_MAX_BYTES,
  SESSION_FILE_MEDIA_TYPES,
  type SessionFileMediaType,
} from '../protocol/session-file.js';
import { CLOUD_AGENT_IDS, cloudAgentProviderSchema } from './cloud-agent.schema.js';
import { paginationSchema } from './pagination.schema.js';
import {
  CLOUD_SESSION_ID_PATTERN,
  codexEnvironmentSchema,
  codingAgentSchema,
  displayNameSchema,
  githubRepoIdSchema,
  gitRefSchema,
  hostPathSchema,
  installationIdSchema,
  promptSchema,
} from './primitives.js';

/**
 * A session is one piece of work inside a project: a terminal, an agent, and a
 * set of checkouts. A **checkout** is one repository checked out for one session
 * on its own branch; the MVP takes exactly one (`checkouts` below).
 */

export { codingAgentSchema, SESSION_EFFORTS, SESSION_PERMISSIONS };

export const sessionPermissionSchema = z.enum(SESSION_PERMISSIONS);

export type SessionPermissionDto = z.infer<typeof sessionPermissionSchema>;

export const sessionEffortSchema = z.enum(SESSION_EFFORTS);

export type SessionEffortDto = z.infer<typeof sessionEffortSchema>;

/**
 * How the agent is started: the composer's foot row, as one object.
 *
 * The route body, the log payload, `session.create` and the response all carry
 * this same shape, so it is named once.
 *
 * `agent` is deliberately **not** in here. The agent is what the session is;
 * the launch is how it was started, and only the second is something a later
 * slice changes without making a different session.
 *
 * `permission` absent means `ask` for every agent that has approvals: a default
 * that escalates is the one mistake this field must not make, which is also why
 * the console never seeds `full` from a remembered choice. The default is
 * applied where the agent is known (the API's launch mapping), not here, because
 * an agent with no approvals — the blank terminal — records no level at all.
 *
 * What each value means to a given CLI is catalog data (`../agents/catalog`).
 */
export const sessionLaunchSchema = z.object({
  /** An id or alias the agent's own CLI takes; absent runs that agent's default. */
  model: z.string().min(1).max(128).optional(),
  /** Absent is `ask` for an agent with approvals, and nothing for one without. */
  permission: sessionPermissionSchema.optional(),
  /**
   * A level the session's model offers (`effortLevelFor`); any other name in
   * the union is recorded as none and never sent. Absent is the CLI's own default.
   */
  effort: sessionEffortSchema.optional(),
});

export type SessionLaunchDto = z.infer<typeof sessionLaunchSchema>;

/**
 * One repository, checked out for one session.
 *
 * `installationId` is **our row's UUID**, not GitHub's numeric installation id
 * (that one is `githubInstallationId`, on `connectInstallationSchema`).
 *
 * `baseBranch` is what the session's branch is created *from*, defaulting to the
 * repository's default branch when absent. There is no branch field: the working
 * branch is always `oppenheimer/<work_session.slug>`, never the
 * base itself — git refuses a worktree on a branch another worktree already
 * holds, so two sessions "on main" would fail at the second.
 *
 * The repository is named by an installation id plus GitHub's repository id
 * rather than `owner/repo`, which is ambiguous across two installations.
 */
export const sessionCheckoutInputSchema = z.object({
  installationId: installationIdSchema,
  githubRepoId: githubRepoIdSchema,
  baseBranch: gitRefSchema.optional(),
});

export type SessionCheckoutInputDto = z.infer<typeof sessionCheckoutInputSchema>;

/**
 * Where a session runs: a new `worktree` the runner makes for each checkout, a
 * `folder` already on the host, where nothing is cloned or written and closing
 * only ends the terminal, or the `cloud`: a vendor's agent on a task of one
 * repository, followed at the vendor. Claude Code's cloud is started by a
 * host's runner (`claude --cloud`); Cursor's by the control plane through its
 * API, with no host at all.
 */
export const SESSION_PLACES = ['worktree', 'folder', 'cloud'] as const;
export type SessionPlace = (typeof SESSION_PLACES)[number];
export const sessionPlaceSchema = z.enum(SESSION_PLACES);

/**
 * What a session runs: a coding agent a host launches (the runner's catalog,
 * `../agents/catalog`) or one that runs only in a vendor's cloud.
 */
export const SESSION_AGENT_IDS = [...CODING_AGENT_IDS, ...CLOUD_AGENT_IDS] as const;
export type SessionAgentId = (typeof SESSION_AGENT_IDS)[number];

export { hostPathSchema };

/**
 * How many repositories a session may check out. The runner makes one worktree per
 * checkout, each beside a clone of its repository on the host, so every one costs
 * disk and a fetch before the agent starts; and the composer's repository picker
 * has to stay readable. Five covers a service and its neighbours without either.
 */
export const MAX_SESSION_CHECKOUTS = 5;

/**
 * How deep a tree of sessions may go: a session a person started is level 1,
 * its child 2, a grandchild 3, and a session at this level starts no children.
 */
export const SESSION_CHILD_MAX_DEPTH = 3;

/** How many children one session may have running at once. */
export const SESSION_CHILD_MAX_RUNNING = 8;

/** A Claude Code cloud session's id, as claude.ai/code and `claude --teleport` name it. */
export const cloudSessionIdSchema = z.string().regex(CLOUD_SESSION_ID_PATTERN);

const createSessionFields = z.object({
  hostId: z.string().uuid(),
  agent: codingAgentSchema,
  /**
   * The project the session is listed under. Absent lists it in the workspace's
   * Unassigned project; a project is never derived from a repository.
   */
  projectId: z.string().uuid().optional(),
  name: displayNameSchema.optional(),
  /**
   * A worktree session's repositories, each a worktree of its own in the session's
   * folder, at most {@link MAX_SESSION_CHECKOUTS}; more is refused here before a
   * row is written. The first is where the agent starts unless
   * `cwdGithubRepoId` names another. None with `folder`.
   */
  checkouts: z.array(sessionCheckoutInputSchema).max(MAX_SESSION_CHECKOUTS).default([]),
  /**
   * A folder session: an absolute path to a folder already on the host. The
   * agent starts there; nothing is cloned or written. Exactly one of
   * `folder` and `checkouts` is given.
   */
  folder: hostPathSchema.optional(),
  /**
   * A cloud session: the host starts the task in its agent's cloud from the
   * one checkout's repository and keeps nothing running — Claude Code's
   * (`claude --cloud`; the session lives on claude.ai/code) or Codex's
   * (a thread in Codex cloud, started with the host's ChatGPT sign-in, and the
   * host reports where it stands). An agent of `HOST_CLOUD_AGENT_IDS` only, with a
   * `prompt`.
   */
  cloud: z.boolean().optional(),
  /**
   * A Codex cloud session's environment: an environment id from ChatGPT's
   * Codex Cloud settings. Absent, the host starts the task in Codex's default
   * environment with the repository. Only with `cloud` and the agent `codex`.
   */
  codexEnvironment: codexEnvironmentSchema
    .optional()
    .describe(
      "Codex cloud only: an environment id from ChatGPT Settings → Codex Cloud. Omitted, the task starts in Codex's default environment with the repository.",
    ),
  /**
   * Continue a cloud session on the host instead of starting a conversation:
   * the worktree session's agent is started with the cloud session's branch
   * and history (`claude --teleport <id>`). An agent with a teleport in the
   * catalog only (`canTeleport`), in a worktree of the one repository the
   * cloud session worked on, and with no first task: the conversation holds
   * it.
   */
  teleport: cloudSessionIdSchema.optional(),
  /** Which checkout the agent is launched inside. Must be one of `checkouts`. */
  cwdGithubRepoId: githubRepoIdSchema.optional(),
  /** The composer's foot row. Absent is `ask` with each agent's own defaults. */
  launch: sessionLaunchSchema.optional(),
  /**
   * The first task, as typed into the composer.
   *
   * It is recorded as the log's `prompt.first` and carried to the host on the
   * launch, so the agent starts with it — never a second message racing the
   * first. It also names the session where a namer is configured.
   */
  prompt: promptSchema.optional(),
  /**
   * Files attached to the first task (images, PDF, text), each uploaded
   * beforehand with `POST /sessions/attachments` and named here by the id that
   * returned. What becomes of them on the wire is `session.create`'s `images`;
   * a cloud session's become a download link each in its task instead, since
   * the host only starts it.
   */
  attachmentIds: z.array(z.string().uuid()).max(SESSION_CREATE_MAX_FILES).optional(),
  /**
   * Start it hidden: the console's sidebar leaves it out until the person shows
   * hidden sessions, and it runs like any other. For a bot, a script or an
   * agent that starts work the person need not watch.
   */
  hidden: z.boolean().optional(),
});

/**
 * `POST /sessions`, with an `Idempotency-Key` header so a retry after a lost
 * response returns the session already created instead of minting a second
 * directory and a second branch.
 *
 * The one cross-field rule that is decidable here is enforced here:
 * `cwdGithubRepoId`, when present, must name one of the posted checkouts. A cwd
 * pointing at a repository this session is not checking out is not a policy
 * question, it is an unsatisfiable body.
 */
export const createSessionSchema = createSessionFields
  /** A session runs in its checkouts or in a folder: exactly one of the two. */
  .refine((value) => (value.folder === undefined) === value.checkouts.length > 0, {
    path: ['folder'],
  })
  .refine(
    (value) =>
      value.cwdGithubRepoId === undefined ||
      value.checkouts.some((checkout) => checkout.githubRepoId === value.cwdGithubRepoId),
    { path: ['cwdGithubRepoId'] },
  )
  /**
   * One checkout per repository. A directory name is never reused inside a session,
   * so the same repository twice is a body that cannot be satisfied — and refusing
   * it here is what keeps it a validation error rather than a unique violation
   * surfacing from the insert.
   */
  .refine(
    (value) =>
      new Set(value.checkouts.map((checkout) => checkout.githubRepoId)).size ===
      value.checkouts.length,
    { path: ['checkouts'] },
  )
  /** The wire's own rule for `session.create`'s images: they ride a task, each once. */
  .refine((value) => attachedFilesAreValid(value.prompt, value.attachmentIds), {
    path: ['attachmentIds'],
  })
  /**
   * A cloud session is Claude Code, Codex or Antigravity, started from one
   * repository with a task. Its files never reach the host: the API keeps them and the task
   * carries a link to each, which the cloud's agent downloads.
   */
  .refine(
    (value) =>
      !value.cloud ||
      (isHostCloudAgent(value.agent) && value.checkouts.length === 1 && value.prompt !== undefined),
    { path: ['cloud'] },
  )
  .refine(
    (value) =>
      value.codexEnvironment === undefined || (value.cloud === true && value.agent === 'codex'),
    { path: ['codexEnvironment'] },
  )
  .refine(
    (value) =>
      value.teleport === undefined ||
      (canTeleport(value.agent) &&
        !value.cloud &&
        value.checkouts.length === 1 &&
        value.prompt === undefined &&
        !value.attachmentIds?.length),
    { path: ['teleport'] },
  );

export type CreateSessionDto = z.infer<typeof createSessionSchema>;

/**
 * `POST /sessions/cloud`: a session in a vendor's cloud. The vendor runs its
 * own agent (`CLOUD_PROVIDER_AGENT`) on one repository, from its base branch,
 * so the body is the place, the project, that repository, the first task and
 * a model; there is no host, folder or permission level to name. No model is
 * the vendor's own default. Sent with an `Idempotency-Key`, as a host session is.
 */
export const startCloudSessionSchema = z.object({
  provider: cloudAgentProviderSchema,
  /** Absent lists it in the workspace's Unassigned project, as a host session. */
  projectId: z.string().uuid().optional(),
  name: displayNameSchema.optional(),
  checkout: sessionCheckoutInputSchema,
  /** A vendor's agent runs on a task, so it is required, unlike a host session's. */
  prompt: promptSchema,
  model: z.string().trim().min(1).max(128).optional(),
  /** Start it hidden from the console's sidebar, as `POST /sessions`'s `hidden`. */
  hidden: z.boolean().optional(),
});

export type StartCloudSessionDto = z.infer<typeof startCloudSessionSchema>;

/**
 * Where a create asks the session to run: a `folder` names a folder session,
 * `cloud` a cloud session, and anything else is a worktree per checkout. The
 * one reading of a create's place; everything after it holds the place itself.
 */
export function placeOfCreate(input: Pick<CreateSessionDto, 'folder' | 'cloud'>): SessionPlace {
  if (input.folder !== undefined) return 'folder';
  return input.cloud ? 'cloud' : 'worktree';
}

/**
 * What the browser extension saw a cloud session doing on claude.ai, in its own
 * words: `needs-input` waits on a permission or an answer, `failed` is a failed
 * turn or environment, `done` and `stopped` wait for a prompt.
 */
export const CLOUD_SESSION_STATES = [
  'running',
  'needs-input',
  'failed',
  'done',
  'stopped',
] as const;
export type CloudSessionState = (typeof CLOUD_SESSION_STATES)[number];

/**
 * `POST /sessions/cloud-status`: the extension's view of the person's cloud
 * sessions. It sends every one it tracks; the ones this workspace launched are
 * recorded and the rest are ignored, so the API never learns of a cloud session
 * it did not start.
 */
export const reportCloudStatusSchema = z.object({
  sessions: z
    .array(
      z.object({
        cloudSessionId: cloudSessionIdSchema,
        state: z.enum(CLOUD_SESSION_STATES),
      }),
    )
    .max(200),
});

export type ReportCloudStatusDto = z.infer<typeof reportCloudStatusSchema>;

/**
 * `POST /sessions/{id}/checkouts`. Adding a repository to a *running* session is
 * the shape Claude Code on the web already has; confining it to the create
 * screen would be a needless limit.
 */
export const addCheckoutSchema = sessionCheckoutInputSchema;

/**
 * Get a host ready for a session not yet asked for: the repositories it will
 * check out, cloned or fetched and a spare worktree made, so the create that
 * follows waits on neither. New session sends it as soon as a host and a
 * repository are picked. Nothing is recorded.
 */
export const prepareSessionSchema = z.object({
  hostId: z.string().uuid(),
  checkouts: z.array(sessionCheckoutInputSchema).min(1).max(MAX_SESSION_CHECKOUTS),
});

export type PrepareSessionInput = z.infer<typeof prepareSessionSchema>;

export type AddCheckoutDto = z.infer<typeof addCheckoutSchema>;

/** `PATCH /sessions/{id}`. */
export const renameSessionSchema = z.object({
  name: displayNameSchema,
});

export type RenameSessionDto = z.infer<typeof renameSessionSchema>;

/**
 * `PUT /sessions/{id}/visibility`: hide a session from the console's sidebar,
 * or show it again. Display only; the session runs the same either way.
 */
export const setSessionVisibilitySchema = z.object({
  hidden: z.boolean(),
});

export type SetSessionVisibilityDto = z.infer<typeof setSessionVisibilitySchema>;

/**
 * `PUT /sessions/{id}/mute`: the caller mutes a session, or unmutes it. A
 * muted session is never unattended for them and raises none of their
 * notifications; it is kept per person, on the server, so every client agrees.
 */
export const setSessionMuteSchema = z.object({
  muted: z.boolean(),
});

export type SetSessionMuteDto = z.infer<typeof setSessionMuteSchema>;

/** The seconds in an hour: no bucket of time on a session holds more. */
export const SECONDS_PER_HOUR = 3600;
/** The most hours one drawing of a pane reports at once: two days of an open tab. */
export const ATTENTION_SPAN_MAX_HOURS = 48;

/**
 * One hour of a pane's time: seconds the tab was visible (`openSeconds`) and,
 * of those, seconds the person was at it (`attendedSeconds`).
 */
export const attentionBucketSchema = z
  .object({
    hourStart: z.string().datetime(),
    openSeconds: z.number().int().min(0).max(SECONDS_PER_HOUR),
    attendedSeconds: z.number().int().min(0).max(SECONDS_PER_HOUR),
  })
  .refine((bucket) => bucket.attendedSeconds <= bucket.openSeconds, {
    message: 'attendedSeconds cannot exceed openSeconds',
    path: ['attendedSeconds'],
  });

/**
 * `PUT /sessions/{id}/attention/{spanId}`: one drawing of a session's pane,
 * its totals per hour so far. Sent again as they grow; each total is kept at
 * the greatest value sent, so a retry never counts twice.
 */
export const recordSessionAttentionSchema = z.object({
  buckets: z.array(attentionBucketSchema).min(1).max(ATTENTION_SPAN_MAX_HOURS),
});

export type AttentionBucketDto = z.infer<typeof attentionBucketSchema>;
export type RecordSessionAttentionDto = z.infer<typeof recordSessionAttentionSchema>;

/**
 * `POST /sessions/{id}/prompt`: a follow-up typed into a running session's
 * agent by a person who is not at its terminal: a script, the `opp` CLI or an
 * agent over MCP, acting on their credential. Held to the first prompt's bound.
 */
export const sendSessionPromptSchema = z.object({
  text: promptSchema,
});

export type SendSessionPromptDto = z.infer<typeof sendSessionPromptSchema>;

/**
 * The **stored lifecycle**, `work_session.state` — the fold of the append-only
 * event log, never a second truth.
 *
 * It is one of three vocabularies and the narrowest of them. The agent's own
 * observations (`OBSERVED_AGENT_STATES` in `../protocol/primitives`) are inputs
 * reported as events, never a session state.
 */
export const SESSION_STATES = ['starting', 'open', 'failed', 'resolved'] as const;

export const sessionStateSchema = z.enum(SESSION_STATES);

export type SessionState = z.infer<typeof sessionStateSchema>;

/**
 * The **derived group**, computed on read and never stored: what the sidebar dot
 * shows, organised by what needs you.
 *
 * `waiting-on-you` has four sources — the session failed, the agent has been
 * blocked and a second report confirmed it, a launch has sat in a non-ready state for ≥ 60 s, or the
 * pane is gone with no report. `landing` is the phase after the agent stops:
 * branch pushed, pull request open and approved, not yet merged. The pane-gone
 * source and `landing` have no writer yet (the API's `session-group.policy.ts`).
 * `ready-for-review` versus `idle` is not a state at all but a hash comparison.
 */
export const SESSION_GROUPS = [
  'working',
  'waiting-on-you',
  'ready-for-review',
  'landing',
  'idle',
  'resolved',
] as const;

export const sessionGroupSchema = z.enum(SESSION_GROUPS);

export type SessionGroup = z.infer<typeof sessionGroupSchema>;

/**
 * A tmux window index — tabs are tmux windows, so an attach ticket authorises
 * one window.
 *
 * Written out rather than imported from `../protocol/primitives`, whose schema
 * objects are `zod/v4` and cannot be used from a classic `zod` schema (see
 * `./primitives`), and whose load registers JSON-Schema ids, a side effect no
 * browser bundle should carry. Keep the two in step; there is one number to keep.
 */
const sessionWindowSchema = z.number().int().min(0);

/**
 * `POST /sessions/{id}/attach-ticket`.
 *
 * A ticket authorises one window, so the window is what the body names; absent,
 * it is the first one, which is the only window a session has until somebody
 * opens a tab.
 */
export const issueAttachTicketSchema = z.object({
  window: sessionWindowSchema.optional(),
  /**
   * What the socket opens: the window's terminal (absent), or the session's
   * device, a simulator or emulator its host gives it, whose screen streams
   * as JPEG frames and which takes taps and keys.
   */
  target: z.enum(['terminal', 'device']).optional(),
});

export type IssueAttachTicketDto = z.infer<typeof issueAttachTicketSchema>;

/**
 * `POST /sessions/{id}/previews` — open one of the session's ports in the
 * console's Browser tab.
 */
export const issueSessionPreviewSchema = z.object({
  /** A port the session's own processes listen on; never a system one. */
  port: z.number().int().min(1024).max(65535),
  /** The path in the app to open on; the app's root when absent. */
  path: z.string().max(2048).optional(),
  /** Whether the console frames the preview (the Browser tab) or opens it in a tab of its own. */
  embed: z.boolean().optional(),
});

export type IssueSessionPreviewDto = z.infer<typeof issueSessionPreviewSchema>;

/**
 * `POST /sessions/{id}/images` — a file for a running session's prompt (the
 * route keeps its first name); these are the form fields beside it. A multipart
 * field arrives as text, so the window is coerced; absent, it is the agent's.
 */
export const pasteSessionImageSchema = z.object({
  window: z.coerce.number().int().min(0).optional(),
});

export type PasteSessionImageDto = z.infer<typeof pasteSessionImageSchema>;

/**
 * `POST /sessions/attachments` — a file for a session that does not exist
 * yet. The console uploads each file the composer holds when the task is sent,
 * then names them in `attachmentIds` on `POST /sessions`; an upload nobody
 * names expires on its own.
 */
export const sessionAttachmentSchema = z.object({
  id: z.string().uuid(),
  mediaType: z.enum(SESSION_FILE_MEDIA_TYPES as [SessionFileMediaType, ...SessionFileMediaType[]]),
  size: z.number().int().min(1).max(SESSION_FILE_MAX_BYTES),
});

export type SessionAttachmentDto = z.infer<typeof sessionAttachmentSchema>;

/**
 * `DELETE /sessions/{id}` — the close.
 *
 * Closing pushes each checkout's branch and then removes the worktrees, and it
 * **refuses when a checkout has unpushed work** unless the caller says the loss
 * is accepted. The flag is on the route rather than implied by a second endpoint
 * because the refusal is the default and accepting the loss has to be a
 * deliberate sentence somebody typed.
 *
 * Its reader is the **runner**: the request is recorded as
 * `session.close_requested` carrying this flag, and the host is what decides
 * whether a dirty worktree may go.
 */
export const closeSessionSchema = z.object({
  /**
   * The two literals, parsed as themselves. `z.coerce.boolean()` would apply
   * JavaScript truthiness to a query string, so `?acceptUnpushedWork=false` — a
   * caller saying no in the clearest way available — would arrive as `true` and
   * tell the runner it may throw away work.
   */
  acceptUnpushedWork: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

export type CloseSessionDto = z.infer<typeof closeSessionSchema>;

/**
 * `POST /sessions/{id}/move`. Lists the session under another project. Nothing
 * moves on disk: a project is metadata, and a session's directory and branch
 * never name it.
 */
export const moveSessionSchema = z.object({
  projectId: z.string().uuid(),
});

export type MoveSessionDto = z.infer<typeof moveSessionSchema>;

export const SESSION_SORTS = ['recent', 'oldest', 'name'] as const;

/** The longest search the sessions list takes. */
export const SESSIONS_QUERY_MAX = 200;

/**
 * What a session search matches, the one rule both searches keep: the
 * console's over the sessions it holds (`matchesQuery` in the consumer) and the
 * API's over the rest (`q` on `GET /sessions`). A session matches when the
 * term is in its name, its project's stored name or a checkout's `owner/repo`,
 * case-insensitive and literally. The Unassigned project matches by the label
 * the reader sees, which only the console knows: it resolves that label and
 * sends `unassigned`. Each reader keys its matchers by these fields, so a field
 * added here does not compile until both match it.
 */
export const SESSION_SEARCH_FIELDS = ['name', 'project', 'repository'] as const;
export type SessionSearchField = (typeof SESSION_SEARCH_FIELDS)[number];

export const sessionSortSchema = z.enum(SESSION_SORTS);

export type SessionSortDto = z.infer<typeof sessionSortSchema>;

/**
 * `GET /sessions`. `state` is the **stored lifecycle**, not the derived group,
 * because a group is computed on read and cannot be an index.
 *
 * `githubRepoId`, `agent` and `sort` are the frames' sidebar filters, and
 * provisional with the rest of how sessions are organized: `recent` is last
 * activity first and is the default, `oldest` is creation order, `name` is
 * alphabetical.
 *
 * `cursor` is the previous page's `meta.nextCursor`, opaque, for the same
 * `sort`. With it the list is walked by key instead of by page: no count, and a
 * session is never returned twice in one walk however the list moves under it.
 * Without it, the list pages by `page`.
 *
 * `q` is the session search ({@link SESSION_SEARCH_FIELDS}), and `unassigned`
 * says the term matched the console's label for the Unassigned project: the
 * sidebar's search, asked of the API for the closed sessions it does not hold.
 */
export const listSessionsQuerySchema = paginationSchema.extend({
  projectId: z.string().uuid().optional(),
  hostId: z.string().uuid().optional(),
  state: sessionStateSchema.optional(),
  githubRepoId: z.coerce.number().int().positive().optional(),
  agent: codingAgentSchema.optional(),
  sort: sessionSortSchema.optional(),
  cursor: z.string().min(1).max(512).optional(),
  /**
   * `false` leaves resolved sessions out, `true` keeps only them; absent, both.
   * The two literals, parsed as themselves: `z.coerce.boolean()` would read
   * `?resolved=false` as `true`.
   */
  resolved: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  // A NUL can come in a query string and Postgres refuses it in a text parameter.
  q: z
    .string()
    .transform((value) => value.replaceAll('\u0000', ''))
    .pipe(z.string().trim().max(SESSIONS_QUERY_MAX))
    .optional(),
  unassigned: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

export type ListSessionsQueryDto = z.infer<typeof listSessionsQuerySchema>;

/**
 * `GET /sessions/{id}/events`, paginated by `seq` rather than by page.
 *
 * The log is append-only and `seq` is dense, so a cursor is both cheaper and
 * stable: a page number over a growing log re-reads rows it has already shown
 * the moment anything is appended.
 */
export const listSessionEventsQuerySchema = z.object({
  afterSeq: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(PAGINATION.MAX_LIMIT).default(PAGINATION.DEFAULT_LIMIT),
});

export type ListSessionEventsQueryDto = z.infer<typeof listSessionEventsQuerySchema>;
