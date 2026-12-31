import type {
  ProjectId,
  SessionAgentId,
  SessionAgentReport,
  SessionDecision,
  SessionEffortDto,
  SessionNotice,
  SessionPermissionDto,
  SessionPlace,
  SessionSharedFile,
  SessionState,
  SessionWatchedPull,
} from '@oppenheimer/shared';
import {
  AGENT_DECISION_EVENT_KIND,
  AGENT_NOTIFIED_EVENT_KIND,
  agentDecisionPayloadSchema,
  agentNotifiedPayloadSchema,
  CLOUD_AGENT_IDS,
  DECISION_ANSWERED_EVENT_KIND,
  FILE_SHARED_EVENT_KIND,
  fileSharedPayloadSchema,
  PULL_WATCHED_EVENT_KIND,
  pullWatchedPayloadSchema,
  SESSION_PERMISSIONS,
  SESSION_SHARED_FILES_MAX,
  SESSION_WATCHED_PULLS_MAX,
  sessionAgentReportSchema,
  sessionDecisionSchema,
  sessionNoticeSchema,
  sessionSharedFileSchema,
  sessionWatchedPullSchema,
  WAKE_REQUESTED_EVENT_KIND,
} from '@oppenheimer/shared';
import { CODING_AGENTS, effortLevelFor, isCodingAgentId } from '@oppenheimer/shared/agents';
import { oneOf } from '@oppenheimer/shared/json';
import {
  OBSERVED_AGENT_STATES,
  type ObservedAgentState,
  SESSION_FIRST_PROMPT_EVENT_KIND,
} from '@oppenheimer/shared/protocol';

/**
 * The fold: `(fold, event) → fold`.
 *
 * `work_session_event` is append-only and the truth per session; the columns on
 * `work_session` are a **projection** of it, never a second truth. Everything
 * here is pure, so a replay
 * of any log rebuilds exactly the row the appends produced.
 *
 * Every input the console needs is folded here, lifecycle or not: the agent's last
 * observed activity and since when, the report hashes behind "finished and you have
 * not looked", the launch checkout. They are columns so a list never walks a log, and
 * folded because anything written outside `recordEvents` is a second truth a replay
 * disagrees with.
 */

/**
 * What a session runs: a coding agent a host launches, from the runner's closed
 * catalog, or a vendor's agent in the cloud (`SESSION_AGENT_IDS`).
 */
export type SessionAgent = SessionAgentId;

/** The states of a session whose agent is up, or coming up, unless somebody stopped it. */
export const RUNNING_SESSION_STATES = [
  'starting',
  'open',
] as const satisfies readonly SessionState[];

/** The state of a session that is closed: nothing of it is left on a host. */
export const CLOSED_SESSION_STATE = 'resolved' satisfies SessionState;

/** The states of a session its host still holds something of: every one but the closed. */
export const HELD_SESSION_STATES = [
  ...RUNNING_SESSION_STATES,
  'failed',
] as const satisfies readonly SessionState[];

/** The states in which a session runs no agent, whatever was last seen of it. */
export const ENDED_SESSION_STATES = [
  CLOSED_SESSION_STATE,
  'failed',
] as const satisfies readonly SessionState[];

/** What an agent whose screen the manifest could read was seen doing: every observation but `unknown`. */
export type ReadableAgentState = Exclude<ObservedAgentState, 'unknown'>;

export const READABLE_AGENT_STATES = OBSERVED_AGENT_STATES.filter(
  (state): state is ReadableAgentState => state !== 'unknown',
);

/**
 * The kinds this fold acts on. `kind` is a free-form string on purpose: a runner
 * newer than the control plane may log a kind this version has never heard of, and
 * the log must keep it; an unknown kind advances `lastEventAt` and nothing else.
 *
 * An entry with no writer is how the fold and the routes drift, so `attach.opened`
 * and `session.dispatch_pending` stay absent until the ticket's claimer and the
 * dispatcher append them. The two `report.*` kinds are folded ahead of their
 * writer: nothing appends them yet.
 */
export const SESSION_EVENT_KINDS = {
  /** The control plane accepted the request and the session row exists. */
  REQUESTED: 'session.requested',
  /** Where the agent is launched. Payload `{ checkoutId }`, null for the session root. */
  CWD_SET: 'session.cwd_set',
  /** The runner has the worktrees, the tmux session and window 0. */
  STARTED: 'session.started',
  /** The launch or the run failed; the person has to look. */
  FAILED: 'session.failed',
  /**
   * The agent and the tmux session ended; every checkout stays on disk. A stop
   * the API decided carries `{ owed: true }`: its host has yet to carry it out.
   */
  STOPPED: 'session.stopped',
  /**
   * The host listed what it runs and an owed stop's session was not in it: the
   * stop is no longer owed. Written by the API, since the runner reports no
   * stop it was ordered.
   */
  STOP_CONFIRMED: 'session.stop_confirmed',
  /**
   * Somebody asked for a restart. It moves no lifecycle: a request is not an outcome,
   * and claiming `open` before a host has built anything is the second truth the log
   * exists to prevent. Stop, by contrast, is a fact and close a request; their
   * handlers say why. It does end a close still owed: restarting is keeping it.
   */
  RESTART_REQUESTED: 'session.restart_requested',
  /**
   * Somebody asked a failed start to be tried again: the same create, sent to the
   * same host with the same first task. Unlike a restart it does move the
   * lifecycle, back to `starting`, as `session.requested` does: the host is asked
   * to start the session from nothing, and the log after it is the new attempt.
   */
  RETRY_REQUESTED: 'session.retry_requested',
  /** Window 0 was recreated in the same worktrees after a stop or a host reboot. */
  RESTARTED: 'session.restarted',
  /**
   * Somebody asked to close. Payload `{ acceptUnpushedWork }`, as the close sent the
   * runner. Owed until `session.closed`, a refused close or a restart request.
   */
  CLOSE_REQUESTED: 'session.close_requested',
  /** Branches pushed, worktrees removed. The row is kept for ever as a tombstone. */
  CLOSED: 'session.closed',
  /**
   * The display name changed: by a person, by the namer reading the first prompt,
   * or once more by the namer reading the conversation so far.
   */
  NAMED: 'session.named',
  /**
   * Hidden from the console's sidebar, or shown again. Payload `{ hidden }`.
   * Display only: nothing on the host hears of it.
   */
  VISIBILITY_SET: 'session.visibility_set',
  /**
   * The session is listed under another project. Payload `{ from, to }`. Nothing
   * moves on disk: a session's directory and branch never name a project.
   */
  MOVED: 'session.moved',
  CHECKOUT_ADDED: 'session.checkout_added',
  /** A checkout was retired. Payload `{ checkoutId }`. The row stays; `removedAt` retires it. */
  CHECKOUT_REMOVED: 'session.checkout_removed',
  /**
   * The first task: the composer's, written by the API at create, or one a runner
   * reads off the agent's transcript (Claude Code's, for now). Payload `{ text, images? }`.
   */
  PROMPT_FIRST: SESSION_FIRST_PROMPT_EVENT_KIND,
  /**
   * A follow-up prompt the API typed into window 0 for somebody other than a
   * person at the terminal: a bot, or a person over the API (`opp`, MCP).
   * Payload `{ text, sender }`, the
   * sender as the API read it (`SessionPromptSender`), never as the words
   * claim. It opens the next turn when none is live.
   */
  PROMPT_SENT: 'prompt.sent',
  /**
   * The keys of that prompt never reached the host (its link dropped between
   * the claim and the keys). Payload `{ id }`, the command that sent it; the
   * turn it opened is cancelled.
   */
  PROMPT_UNDELIVERED: 'prompt.undelivered',
  /** What the screen manifest last observed the agent doing. Payload `{ state }`. */
  AGENT_OBSERVED: 'agent.observed',
  /**
   * What a blocked agent waits on the person for: an `AskUserQuestion` call or a
   * permission dialog, read on the host. Payload `{ decision }`, null once it
   * cleared (`SessionDecision`).
   */
  AGENT_DECISION: AGENT_DECISION_EVENT_KIND,
  /**
   * Somebody answered the pending decision from the console. Payload `{ id }`,
   * written by the API beside the keys it sent; the runner's next report confirms.
   */
  DECISION_ANSWERED: DECISION_ANSWERED_EVENT_KIND,
  /**
   * The host refused a command no attachment was waiting on. Payload
   * `{ command, code, detail? }`, written by the relay. The fold reads only a
   * refused `session.close`, which ends the close the log was owed.
   */
  COMMAND_FAILED: 'command.failed',
  /**
   * A terminal watch's pattern matched lines the runner had not matched
   * before. Payload `{ watchId, count }`, the count cumulative; never the
   * text, which stays on the host (`session_terminal_watch`). It moves no
   * state: the entity raises `SessionTerminalMatchedDomainEvent` for it.
   */
  TERMINAL_MATCHED: 'terminal.matched',
  /**
   * The agent told the person something (`runner sessions notify`). Payload
   * `{ id, text }` (`SessionNotice`); the session keeps the latest for the Inbox.
   */
  AGENT_NOTIFIED: AGENT_NOTIFIED_EVENT_KIND,
  /**
   * The agent asked to be woken by a pull request's events, or to stop
   * (`runner sessions watch-pr`). Payload `{ githubRepoId, number, watch }`.
   */
  PULL_WATCHED: PULL_WATCHED_EVENT_KIND,
  /**
   * The agent asked to be woken at a time (`runner sessions wake-in`). Payload
   * `{ id, at, text }`. It moves no state: the entity raises
   * `SessionWakeRequestedDomainEvent` for it, and the wake is a queued job.
   */
  WAKE_REQUESTED: WAKE_REQUESTED_EVENT_KIND,
  /**
   * The agent shared a file (`runner sessions send-file`). Payload
   * `{ id, name, mediaType, size, caption?, hasPreview }`: what the file is,
   * never its host path nor its bytes. The session keeps the last
   * `SESSION_SHARED_FILES_MAX` for bots to list and show.
   */
  FILE_SHARED: FILE_SHARED_EVENT_KIND,
  /**
   * The person interacted with the session (typed into its terminal, sent a
   * cloud reply, or new cloud chat messages arrived). Payload `{ source }`.
   * Resets the idle clock without moving lifecycle or report state.
   */
  INTERACTED: 'session.interacted',
  /**
   * The agent left a report. Payload `{ hash }` — never the report itself. A
   * turn that ends publishes one of its own off `agent.observed` (`turn:<seq>`).
   */
  REPORT_PUBLISHED: 'report.published',
  /** Somebody read that report (the console opened the session). Payload `{ hash }`. */
  REPORT_ACKNOWLEDGED: 'report.acknowledged',
} as const;

/**
 * How the agent was started, as the fold keeps it: a column so a restart can
 * relaunch the session as it was launched and the console can show the engine
 * button, neither walking a log.
 *
 * `permission` is null exactly when the agent has no approvals (the blank terminal);
 * any other session was launched at some level, and an absent choice meant `ask`
 * (see `launchPermissionFor`).
 */
export interface SessionLaunchFold {
  model: string | null;
  permission: SessionPermissionDto | null;
  effort: SessionEffortDto | null;
  /**
   * A Codex cloud session's environment, as picked; null is the host's own
   * pick, the environment linked to the repository.
   */
  environment: string | null;
  /**
   * The Claude Code cloud session this one continues (`claude --teleport`);
   * null is a conversation of its own.
   */
  teleport: string | null;
  /**
   * The vendor's remote project the agent runs its conversations in, with the
   * session's terminal their client (Antigravity's Remote Agents): the
   * session's project's name when it was created. Null runs it on the host.
   */
  remoteProject: string | null;
}

export interface SessionLogEntry {
  seq: number;
  kind: string;
  /** Already parsed from the wire's JSON string. Unknown shapes are ignored, never thrown on. */
  payload: unknown;
  occurredAt: Date;
}

/**
 * A close the log asked for and the host has not answered: a `session.close_requested`
 * with no `session.closed`, refusal or restart request after it. It is what the hello
 * reconciliation sends again, with the same `acceptUnpushedWork`.
 */
export interface SessionCloseRequestFold {
  requestedAt: Date;
  acceptUnpushedWork: boolean;
}

/** The host's refusal of the last close, as its `command.failed` carried it. */
export interface SessionCloseRefusalFold {
  /** A runner catalog code (`GIT_003`), at most 32 characters like the wire's. */
  code: string;
  /** Git's or the runner's own words, at most 500 characters like the wire's. */
  detail: string | null;
}

/** The wire's bounds on a refusal (`commandFailedSchema`), and the columns'. */
const REFUSAL_CODE_MAX = 32;
const REFUSAL_DETAIL_MAX = 500;

/**
 * Who chose the name: a person, a model reading the first prompt, the first
 * prompt's own words when no model answered in time, or a model reading the
 * conversation once it had gone further (`conversation`).
 */
export type SessionNameSource = 'user' | 'model' | 'prompt' | 'conversation';

/**
 * Which name wins, whichever order the entries arrive in: a name replaces one
 * of the same rank or lower, never higher. A person's name outranks every
 * derived one, and the title written from the conversation outranks the one
 * from the first prompt alone.
 */
const NAME_SOURCE_RANK: Readonly<Record<SessionNameSource, number>> = {
  prompt: 1,
  model: 1,
  conversation: 2,
  user: 3,
};

function nameSourceRank(source: SessionNameSource | null): number {
  return source === null ? 0 : NAME_SOURCE_RANK[source];
}

/**
 * A name nobody typed: the first prompt's (by a model or its own words), or a
 * title the conversation was given. The namer may write it again as the
 * conversation goes on; a person's name it never touches.
 */
export function isDerivedName(source: SessionNameSource | null): boolean {
  return source === 'model' || source === 'prompt' || source === 'conversation';
}

/**
 * Everything the fold produces, and every one of these is a column on
 * `work_session`. That is the whole point: `group(now)` has to be a function of
 * the row, so a listing never walks a log.
 */
export interface SessionFold {
  state: SessionState;
  /** Bumped on every *change* of state, so a reader can tell a re-fold from a transition. */
  stateSeq: number;
  /** The agent's own session id, as the runner reported it. */
  agentSessionId: string | null;
  lastEventAt: Date | null;
  /** When the agent and the tmux session last ended. Null while it is running. */
  stoppedAt: Date | null;
  /**
   * Since when a stop is owed to the host: one the API recorded and no host has
   * been seen to carry out. Null when none is. What the reconciliation sends
   * again; a session that reads stopped with none owed, and runs on its host,
   * is recorded running.
   */
  stopOwedSince: Date | null;
  /** Null until something names the session; the slug stands in until then. */
  name: string | null;
  /** A derived title (`model`, `prompt` or `conversation`) never overwrites one a person typed. */
  nameSource: SessionNameSource | null;
  /** Which checkout the agent was launched in. Null is the session directory itself. */
  cwdCheckoutId: string | null;
  /** What the agent was last observed doing. Null until a runner says. */
  lastObservedState: ObservedAgentState | null;
  /**
   * When the **transition into** that state was recorded, or null when the log has
   * only ever seen it once — which is what makes the group's debounce unfakeable.
   */
  observedSince: Date | null;
  /** The agent's last report, and the last one somebody read. Equal means "seen". */
  reportHash: string | null;
  /** When that report was left: the turn's end. Kept once read, so the Inbox can time it. */
  reportAt: Date | null;
  ackedReportHash: string | null;
  /**
   * When conversation activity last occurred on this session (requested,
   * started/restarted, prompt sent, terminal or cloud interaction, the agent
   * entering or leaving work, or the session first stopping or failing). Unlike
   * `lastEventAt`, metadata changes (rename, move, read) never move it.
   */
  lastActivityAt: Date | null;
  /** The log `seq` of the event that set `lastActivityAt`: the idle period's identity. */
  lastActivitySeq: number | null;
  launch: SessionLaunchFold;
  /**
   * The project the session is listed under, once a move has said so. Null in a
   * fold that has seen no move, where the row's own `projectId` stands.
   */
  projectId: ProjectId | null;
  /**
   * The close owed to the host, or null. Folded rather than read off the log, so the
   * console's "Deleting…" and the hello reconciliation read a column, never a walk.
   */
  closeRequest: SessionCloseRequestFold | null;
  /** Why the host refused the last close, until somebody asks again or restarts. */
  closeRefusal: SessionCloseRefusalFold | null;
  /**
   * What the agent waits on the person for, as the runner last reported it:
   * cleared by its own report, by an answer, by any state but `blocked`, and by
   * the session stopping, failing or closing.
   */
  pendingDecision: SessionDecision | null;
  /**
   * The agent's own word on what it is doing (OSC 7501), from the last
   * `agent.observed` that carried one: why it is blocked, how far along it is,
   * what it says. Null when the last observation was read off the screen, and
   * cleared when the agent stops, fails, closes or starts again.
   */
  agentReport: SessionAgentReport | null;
  /**
   * The last line the agent sent the person (`agent.notified`), with when it
   * came. Kept while the session lives, whatever the agent does next: the
   * Inbox shows it until the person marks it done. Cleared when it closes.
   */
  notice: SessionNotice | null;
  /**
   * The pull requests the agent asked to be woken by, oldest first, at most
   * `SESSION_WATCHED_PULLS_MAX`. Kept while the session lives; cleared when
   * it closes.
   */
  watchedPulls: SessionWatchedPull[];
  /**
   * The files the agent shared, oldest first, at most
   * `SESSION_SHARED_FILES_MAX` (a newer one drops the oldest). Kept while
   * the session lives; cleared when it closes, when the host's copy goes.
   */
  sharedFiles: SessionSharedFile[];
  /**
   * Whether the console's sidebar leaves the session out until the person
   * shows hidden sessions. Display only; kept when it closes.
   */
  hidden: boolean;
}

export const INITIAL_SESSION_FOLD: SessionFold = {
  state: 'starting',
  stateSeq: 0,
  agentSessionId: null,
  lastEventAt: null,
  stoppedAt: null,
  stopOwedSince: null,
  name: null,
  nameSource: null,
  cwdCheckoutId: null,
  lastObservedState: null,
  observedSince: null,
  reportHash: null,
  reportAt: null,
  ackedReportHash: null,
  lastActivityAt: null,
  lastActivitySeq: null,
  launch: {
    model: null,
    permission: 'ask',
    effort: null,
    environment: null,
    teleport: null,
    remoteProject: null,
  },
  projectId: null,
  closeRequest: null,
  closeRefusal: null,
  pendingDecision: null,
  agentReport: null,
  notice: null,
  watchedPulls: [],
  sharedFiles: [],
  hidden: false,
};

/**
 * The level a session of `agent` is launched at, given what was asked for.
 *
 * The one place "unspecified" is decided. An agent the catalog gives approvals
 * gets the level asked for when it is one of the three, and `ask` otherwise —
 * never anything that escalates. An agent with none (the blank terminal) gets
 * null, whatever was asked, so a level cannot ride along from the last agent
 * the composer had picked. An agent this build does not know is treated as one
 * with approvals: `ask` is the safe reading of a session it cannot explain.
 *
 * An Antigravity conversation in Google's cloud (one with a remote project)
 * records none either: it runs in the CLI's default mode and asks as the
 * account's remote agent settings say, which no flag sets, so a level shown
 * for it would claim a safeguard that is not there.
 */
export function launchPermissionFor(
  agent: string | null,
  requested: string | null | undefined,
  remoteProject?: string | null,
): SessionPermissionDto | null {
  if (agent && isCodingAgentId(agent) && !CODING_AGENTS[agent].launch.permission) return null;
  if (agent === 'antigravity' && remoteProject) return null;
  // A vendor's agent runs under the vendor's rules: there is no level to record.
  if ((CLOUD_AGENT_IDS as readonly (string | null)[]).includes(agent)) return null;
  return SESSION_PERMISSIONS.includes(requested as SessionPermissionDto)
    ? (requested as SessionPermissionDto)
    : 'ask';
}

function stringField(payload: unknown, field: string): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const value = (payload as Record<string, unknown>)[field];
  return typeof value === 'string' && value.trim() ? value : null;
}

function projectIdField(payload: unknown, field: string): ProjectId | null {
  const value = stringField(payload, field);
  return isProjectId(value) ? value : null;
}

/** The log is ours: what it names as a project is the id the move wrote. */
function isProjectId(value: string | null): value is ProjectId {
  return value !== null;
}

/** A `session.visibility_set` payload's `hidden`, or null when it carries none. */
export function hiddenOf(payload: unknown): boolean | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const value = (payload as Record<string, unknown>).hidden;
  return typeof value === 'boolean' ? value : null;
}

/**
 * The launch a `session.requested` payload states, narrowed once here so nothing
 * downstream casts.
 *
 * A value outside the union is dropped rather than kept: these arrive from a
 * request body that a Zod pipe has already checked, so an unknown level here is a
 * log written by something else — and `ask` is the safe reading of "unknown",
 * because the alternative is a session that asks for nothing.
 */
function launchOf(payload: unknown): SessionLaunchFold | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const launch = (payload as { launch?: unknown }).launch;
  if (typeof launch !== 'object' || launch === null) return null;
  const agent = stringField(payload, 'agent');
  const model = stringField(launch, 'model');
  return {
    model,
    permission: launchPermissionFor(
      agent,
      stringField(launch, 'permission'),
      stringField(launch, 'remoteProject'),
    ),
    // The same rule the create applied (`effortLevelFor`), so a replay of the
    // log records exactly what the create did.
    effort: effortLevelFor(agent, model, stringField(launch, 'effort')),
    environment: stringField(launch, 'environment'),
    teleport: stringField(launch, 'teleport'),
    remoteProject: stringField(launch, 'remoteProject'),
  };
}

/** Whether a `session.stopped` is the API's own, which its host has yet to carry out. */
function isOwed(payload: unknown): boolean {
  if (typeof payload !== 'object' || payload === null) return false;
  return (payload as { owed?: unknown }).owed === true;
}

/** Only an explicit `true` accepts losing work: anything else is the safe reading. */
function acceptsUnpushedWork(payload: unknown): boolean {
  if (typeof payload !== 'object' || payload === null) return false;
  return (payload as { acceptUnpushedWork?: unknown }).acceptUnpushedWork === true;
}

/** The decision an `agent.decision` payload states; null for a clear or a shape it cannot read. */
function decisionOf(payload: unknown): SessionDecision | null {
  const parsed = agentDecisionPayloadSchema.safeParse(payload);
  return parsed.success ? parsed.data.decision : null;
}

/**
 * The agent's own report an `agent.observed` payload carries as `program`;
 * null for one read off the screen.
 */
function agentReportOf(payload: unknown): SessionAgentReport | null {
  if (typeof payload !== 'object' || payload === null) return null;
  return readAgentReport((payload as { program?: unknown }).program);
}

/**
 * The stored decision, read back through its schema: a `jsonb` value is only as
 * typed as whatever wrote it, and one this build cannot read is no decision.
 */
export function readDecision(value: unknown): SessionDecision | null {
  if (value === null || value === undefined) return null;
  const parsed = sessionDecisionSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * A notice narrowed by its schema, from the `jsonb` column it is folded
 * into: null for none, and for one this build cannot read.
 */
export function readNotice(value: unknown): SessionNotice | null {
  if (value === undefined || value === null) return null;
  const parsed = sessionNoticeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** The watched pull requests in a `jsonb` column, each one this build can read. */
export function readWatchedPulls(value: unknown): SessionWatchedPull[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = sessionWatchedPullSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** The shared files in a `jsonb` column, each one this build can read. */
export function readSharedFiles(value: unknown): SessionSharedFile[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = sessionSharedFileSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/**
 * A report narrowed by its schema, from the log or from the `jsonb` column it
 * is folded into: null for none, and for one this build cannot read.
 */
export function readAgentReport(value: unknown): SessionAgentReport | null {
  if (value === undefined || value === null) return null;
  const parsed = sessionAgentReportSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function observedStateOf(payload: unknown): ObservedAgentState | null {
  return oneOf(OBSERVED_AGENT_STATES, stringField(payload, 'state'));
}

/**
 * Whether a session's start can be tried again (`session.retry_requested`):
 * the one rule, which the retry asks before it writes and again under the
 * row's lock. Only a start that failed; and not a cloud task its vendor took
 * and later failed, which did start: its host keeps it, and would answer a
 * create with that task rather than a new one.
 */
export function startCanBeRetried(
  fold: Pick<SessionFold, 'state' | 'agentSessionId'>,
  place: SessionPlace,
): boolean {
  return fold.state === 'failed' && !(place === 'cloud' && fold.agentSessionId);
}

/**
 * Apply one event. Pure, total, and order-dependent only through the columns it
 * moves — an event the fold does not recognise still moves `lastEventAt`, because
 * "when did anything last happen here" is true of every entry.
 */
export function foldSessionEvent(fold: SessionFold, event: SessionLogEntry): SessionFold {
  const next: SessionFold = { ...fold, lastEventAt: event.occurredAt };

  switch (event.kind) {
    case SESSION_EVENT_KINDS.REQUESTED:
      // The request is where the launch is stated, so it is where the projection
      // takes it. A payload without one folds to `ask` with no model, which is
      // what every session created before this field existed was launched with.
      next.launch = launchOf(event.payload) ?? next.launch;
      // The quiet clock starts at the request, so a launch that never becomes
      // ready is reminded like any other open session.
      return markActivity(transition(next, 'starting'), event);
    case SESSION_EVENT_KINDS.STARTED: {
      // A start after a failure is a late event, not a recovery: the runner that
      // sends it has not heard about the failure. Only an explicit restart reopens
      // a failed session, which is the same reasoning that locks `resolved`.
      if (next.state === 'resolved' || next.state === 'failed') return next;
      return openedUnlessStopOwed(next, event);
    }
    case SESSION_EVENT_KINDS.RESTARTED: {
      if (next.state === 'resolved') return next;
      return openedUnlessStopOwed(next, event);
    }
    case SESSION_EVENT_KINDS.FAILED: {
      // A failure starts the quiet clock once: a repeated report of the same
      // failure is not news, and would reopen a reminder the person put away.
      const failed = transition(withoutAgentFacts(next), 'failed');
      return failed.state === 'failed' && fold.state !== 'failed'
        ? markActivity(failed, event)
        : failed;
    }
    case SESSION_EVENT_KINDS.STOPPED:
      if (next.state === 'resolved') return next;
      // Stopping ends the processes and leaves the worktrees, so the work is
      // exactly as unfinished as it was: the lifecycle does not move, and
      // `stoppedAt` is the whole of what changed. Nothing waits on an answer.
      // The stop starts the quiet clock, once: a stopped session still open is
      // reminded from then, and a stop reported again moves nothing.
      if (next.stoppedAt === null) markActivity(next, event);
      next.stoppedAt = event.occurredAt;
      next.stopOwedSince = isOwed(event.payload) ? event.occurredAt : null;
      return withoutAgentFacts(next);
    case SESSION_EVENT_KINDS.STOP_CONFIRMED:
      next.stopOwedSince = null;
      return next;
    case SESSION_EVENT_KINDS.CLOSE_REQUESTED:
      if (next.state === 'resolved') return next;
      // A new request replaces whatever the last one ended in: a refusal is
      // answered by asking again, typically accepting the unpushed work.
      next.closeRequest = {
        requestedAt: event.occurredAt,
        acceptUnpushedWork: acceptsUnpushedWork(event.payload),
      };
      next.closeRefusal = null;
      return next;
    case SESSION_EVENT_KINDS.RETRY_REQUESTED:
      // Only a failed start is tried again; on any other state the entry is a
      // replay that already moved it.
      if (next.state !== 'failed') return next;
      // The new attempt is wanted, whatever stopped the last one.
      next.stoppedAt = null;
      next.stopOwedSince = null;
      return markActivity(transition(next, 'starting'), event);
    case SESSION_EVENT_KINDS.RESTART_REQUESTED:
      // Restarting is keeping the session: the person changed their mind, so a
      // close still owed is no longer wanted and a refusal no longer matters.
      next.closeRequest = null;
      next.closeRefusal = null;
      next.stopOwedSince = null;
      // Stopped before its host ever started it: there is no agent to bring
      // back, so what is asked for is the launch the stop called off.
      if (next.state === 'starting') next.stoppedAt = null;
      return next;
    case SESSION_EVENT_KINDS.COMMAND_FAILED: {
      // Of a close, only while one is owed: a late refusal of a
      // close a restart superseded refuses nothing anybody still wants. The host
      // answered, so the close is no longer owed — sending it again on every
      // hello would be refused again, for ever.
      const refused = stringField(event.payload, 'command');
      // A stop the host could not carry out is not sent again either. But one
      // refused while the session is still being built only came too early.
      if (refused === 'session.stop' && next.state !== 'starting') next.stopOwedSince = null;
      if (refused !== 'session.close') return next;
      if (!next.closeRequest) return next;
      next.closeRequest = null;
      next.closeRefusal = {
        code: (stringField(event.payload, 'code') ?? 'UNKNOWN').slice(0, REFUSAL_CODE_MAX),
        detail: stringField(event.payload, 'detail')?.slice(0, REFUSAL_DETAIL_MAX) ?? null,
      };
      return next;
    }
    case SESSION_EVENT_KINDS.CLOSED: {
      const closed = transition(next, 'resolved');
      closed.stoppedAt = closed.stoppedAt ?? event.occurredAt;
      closed.stopOwedSince = null;
      closed.closeRequest = null;
      closed.closeRefusal = null;
      closed.notice = null;
      closed.watchedPulls = [];
      closed.sharedFiles = [];
      return withoutAgentFacts(closed);
    }
    case SESSION_EVENT_KINDS.NAMED: {
      const name = stringField(event.payload, 'name');
      if (!name) return next;
      const recorded = stringField(event.payload, 'source');
      const source: SessionNameSource =
        recorded === 'model' || recorded === 'prompt' || recorded === 'conversation'
          ? recorded
          : 'user';
      if (NAME_SOURCE_RANK[source] < nameSourceRank(next.nameSource)) return next;
      next.name = name;
      next.nameSource = source;
      return next;
    }
    case SESSION_EVENT_KINDS.VISIBILITY_SET: {
      const hidden = hiddenOf(event.payload);
      if (hidden === null) return next;
      next.hidden = hidden;
      return next;
    }
    case SESSION_EVENT_KINDS.MOVED:
      // Listing only. A resolved session is a tombstone and stays where it ended.
      if (next.state === 'resolved') return next;
      // `{ from, to }`; an entry written before the payload was settled carries
      // `{ projectId, fromProjectId }`, and a replay still has to read it.
      next.projectId =
        projectIdField(event.payload, 'to') ??
        projectIdField(event.payload, 'projectId') ??
        next.projectId;
      return next;
    case SESSION_EVENT_KINDS.CWD_SET:
      next.cwdCheckoutId = stringField(event.payload, 'checkoutId');
      return next;
    case SESSION_EVENT_KINDS.CHECKOUT_REMOVED: {
      // The foreign key's `ON DELETE SET NULL` never fires, because checkout rows
      // are not deleted. Stepping the agent out of a retired checkout is the fold's
      // job, so a replay rebuilds it too.
      const checkoutId = stringField(event.payload, 'checkoutId');
      if (checkoutId && next.cwdCheckoutId === checkoutId) next.cwdCheckoutId = null;
      return next;
    }
    case SESSION_EVENT_KINDS.PROMPT_FIRST:
    case SESSION_EVENT_KINDS.PROMPT_SENT:
      if (next.state === 'resolved' || next.stoppedAt !== null) return next;
      return markActivity(next, event);
    case SESSION_EVENT_KINDS.INTERACTED:
      if (next.state === 'resolved' || next.stoppedAt !== null) return next;
      return markActivity(next, event);
    case SESSION_EVENT_KINDS.AGENT_OBSERVED: {
      const state = observedStateOf(event.payload);
      if (!state) return next;
      // Every observation says where its state came from: the agent's own
      // report, or the screen, which carries none and so clears the last one.
      next.agentReport = agentReportOf(event.payload);
      if (next.lastObservedState === state) {
        // The same state again: keep the transition already recorded, which is what
        // makes a duration accumulate instead of resetting on every heartbeat.
        next.observedSince = next.observedSince ?? event.occurredAt;
        return next;
      }
      const previous = next.lastObservedState;
      const ended = turnEndReport(previous, state, event.seq);
      if (ended) {
        next.reportHash = ended;
        next.reportAt = event.occurredAt;
      }
      const enteringActive = state === 'working' || state === 'blocked';
      const leavingActive = previous === 'working' || previous === 'blocked';
      if (enteringActive || leavingActive || next.lastActivityAt === null) {
        markActivity(next, event);
      }
      // The first report of a state records the transition but claims no duration
      // yet — one report cannot be evidence of having been stuck.
      next.lastObservedState = state;
      next.observedSince = null;
      // Only a blocked agent waits on a decision; one that moved on answered it,
      // at the terminal or anywhere else.
      if (state !== 'blocked') next.pendingDecision = null;
      return next;
    }
    case SESSION_EVENT_KINDS.AGENT_DECISION:
      if (next.state === 'resolved' || next.stoppedAt) return next;
      next.pendingDecision = decisionOf(event.payload);
      return next;
    case SESSION_EVENT_KINDS.DECISION_ANSWERED:
      // Only the decision it answered: a later one the runner already reported
      // is still pending.
      if (next.pendingDecision?.id === stringField(event.payload, 'id')) {
        next.pendingDecision = null;
      }
      if (next.state !== 'resolved' && next.stoppedAt === null) {
        markActivity(next, event);
      }
      return next;
    case SESSION_EVENT_KINDS.AGENT_NOTIFIED: {
      if (next.state === 'resolved') return next;
      const parsed = agentNotifiedPayloadSchema.safeParse(event.payload);
      if (!parsed.success) return next;
      next.notice = { ...parsed.data, at: event.occurredAt.toISOString() };
      return next;
    }
    case SESSION_EVENT_KINDS.PULL_WATCHED: {
      if (next.state === 'resolved') return next;
      const parsed = pullWatchedPayloadSchema.safeParse(event.payload);
      if (!parsed.success) return next;
      const { githubRepoId, number, watch } = parsed.data;
      const others = next.watchedPulls.filter(
        (pull) => pull.githubRepoId !== githubRepoId || pull.number !== number,
      );
      next.watchedPulls = watch
        ? [...others, { githubRepoId, number }].slice(-SESSION_WATCHED_PULLS_MAX)
        : others;
      return next;
    }
    case SESSION_EVENT_KINDS.FILE_SHARED: {
      if (next.state === 'resolved') return next;
      const parsed = fileSharedPayloadSchema.safeParse(event.payload);
      if (!parsed.success) return next;
      const shared = { ...parsed.data, at: event.occurredAt.toISOString() };
      next.sharedFiles = [
        ...next.sharedFiles.filter((file) => file.id !== shared.id),
        shared,
      ].slice(-SESSION_SHARED_FILES_MAX);
      return next;
    }
    // No writer today: a turn's end is the only report, and `agent.observed`
    // derives it ({@link turnEndReport}). Kept for a report the agent leaves
    // itself, which would replace the turn's by the same comparison.
    case SESSION_EVENT_KINDS.REPORT_PUBLISHED: {
      const hash = stringField(event.payload, 'hash');
      if (hash) {
        next.reportHash = hash;
        next.reportAt = event.occurredAt;
        markActivity(next, event);
      }
      return next;
    }
    case SESSION_EVENT_KINDS.REPORT_ACKNOWLEDGED:
      next.ackedReportHash = stringField(event.payload, 'hash') ?? next.ackedReportHash;
      return next;
    default:
      return next;
  }
}

/**
 * The report an observation publishes, or null: a turn that ends leaves one
 * for the reader, and the session is `ready-for-review` until it is read. A
 * turn ends when the agent was `working` or `blocked` and is now at its prompt
 * (`idle`, or `done`, the manifest's own end); from nothing or `unknown` it is
 * the agent loading. The entry's place in the log (`seq`) is the report's
 * identity, so a replay derives the same one and the next turn's end is a new
 * report however the last one was read.
 */
function turnEndReport(
  previous: ObservedAgentState | null,
  state: ObservedAgentState,
  seq: number,
): string | null {
  const wasAtWork = previous === 'working' || previous === 'blocked';
  const atPrompt = state === 'idle' || state === 'done';
  return wasAtWork && atPrompt ? `turn:${seq}` : null;
}

/** `initial` exists so a fold can resume from a stored row. */
export function foldSessionLog(
  events: readonly SessionLogEntry[],
  initial: SessionFold = INITIAL_SESSION_FOLD,
): SessionFold {
  return events.reduce(foldSessionEvent, initial);
}

/**
 * The fold with every fact that lives only as long as one run of the agent
 * cleared: what it waits on the person for, and what it last said it is
 * doing. A session that stops, fails, closes or starts again has neither;
 * a new fact of that kind joins this list rather than every case above.
 */
function withoutAgentFacts(fold: SessionFold): SessionFold {
  fold.pendingDecision = null;
  fold.agentReport = null;
  return fold;
}

/** Stamps conversation activity onto the fold: when the quiet clock begins. */
function markActivity(fold: SessionFold, event: SessionLogEntry): SessionFold {
  fold.lastActivityAt = event.occurredAt;
  fold.lastActivitySeq = event.seq;
  return fold;
}

/**
 * A host that says it started (or restarted) a session whose stop it is still
 * owed has not heard of the stop: the session exists there now, and it is
 * stopped here until the stop reaches it. Any restart asked for after the stop
 * ended what was owed before its answer gets here.
 */
function openedUnlessStopOwed(fold: SessionFold, event: SessionLogEntry): SessionFold {
  const { stoppedAt, stopOwedSince } = fold;
  const next = opened(fold, event);
  if (stopOwedSince !== null) next.stoppedAt = stoppedAt;
  return next;
}

/** A session that is running again: open, not stopped, and carrying the agent's id. */
function opened(fold: SessionFold, event: SessionLogEntry): SessionFold {
  const next = transition(fold, 'open');
  next.stoppedAt = null;
  // A fresh agent waits on nothing the last one asked, and has said nothing yet.
  withoutAgentFacts(next);
  next.agentSessionId = stringField(event.payload, 'agentSessionId') ?? next.agentSessionId;
  return markActivity(next, event);
}

/**
 * Move to a state, bumping `stateSeq` only when the state actually changed.
 *
 * `resolved` is terminal: the row is the tombstone `WorkSessionEntity` describes,
 * so nothing brings a closed session back.
 */
function transition(fold: SessionFold, state: SessionState): SessionFold {
  if (fold.state === 'resolved' || fold.state === state) return fold;
  return { ...fold, state, stateSeq: fold.stateSeq + 1 };
}
