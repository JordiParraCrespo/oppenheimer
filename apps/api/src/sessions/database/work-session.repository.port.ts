import type { AccessScope } from '@oppenheimer/backend-authz';
import type { SessionSortDto, SessionState } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { SessionCheckoutEntity } from '../domain/checkouts/session-checkout.entity';
import type { SessionCloudRunEntity } from '../domain/cloud/session-cloud-run.entity';
import type { SessionLaunchFile } from '../domain/launch/session-launch-file.types';
import type { ConversationMark } from '../domain/naming/session-name.policy';
import type { SessionListCursor } from '../domain/session-list-cursor.policy';
import type { SessionFold } from '../domain/session-state.policy';
import type { SessionTurnFold } from '../domain/transcript/session-turn.policy';
import type { WorkSessionEntity } from '../domain/work-session.entity';
import type { NewSessionEvent, WorkSessionEventEntity } from '../domain/work-session-event.entity';

/**
 * Named here for the port's callers: `NewSessionEvent` is built in the domain
 * (`session-log-entry.factory.ts`), and the list's keyset position and its wire
 * format live in `session-list-cursor.policy.ts`.
 */
export type { NewSessionEvent, SessionListCursor };

/**
 * What an append came back with, in the shape the link's `events.ack` needs.
 *
 * `accepted` is every key now durable — the rows that landed **and** the rows a
 * previous attempt had already landed, because `DO NOTHING` makes those
 * indistinguishable and both mean "stop resending this". A key in neither list was
 * not accounted for, so the writer resends the batch.
 */
export interface SessionAppendOutcome {
  accepted: string[];
  rejected: { idempotencyKey: string; reason: string }[];
  /** The rows this call created, in `seq` order. */
  appended: WorkSessionEventEntity[];
}

/** What {@link WorkSessionRepositoryPort.createIfUnclaimed} did. */
export interface SessionCreateOutcome {
  session: WorkSessionEntity;
  created: boolean;
  refused: 'project-archived' | 'host-unpaired' | 'too-many-children' | null;
}

export interface SessionFilters {
  /** Page mode: 1-based. Ignored when `cursor` is set. */
  page: number;
  limit: number;
  /** Cursor mode: the rows after this one, in the same sort, with no count. */
  cursor?: SessionListCursor;
  projectId?: string;
  hostId?: string;
  /** The stored lifecycle. The derived group is computed on read and cannot be filtered. */
  state?: SessionState;
  /** Sessions with a live checkout of this repository. */
  githubRepoId?: number;
  agent?: string;
  /** `false` leaves resolved sessions out, `true` keeps only them; absent, both. */
  resolved?: boolean;
  /** The session search, `SESSION_SEARCH_FIELDS` in `@oppenheimer/shared`. */
  q?: string;
  /** With `q`: the term matched the reader's label for the Unassigned project. */
  unassigned?: boolean;
  /** Last activity first by default. */
  sort?: SessionSortDto;
}

/**
 * One page of the list. `total` and `page` are page mode's alone: a cursor walk
 * never counts. `nextCursor` is there in both modes, null on the last page, so a
 * client can start with a page and carry on by cursor.
 */
export interface SessionListPage {
  data: WorkSessionEntity[];
  limit: number;
  total?: number;
  page?: number;
  nextCursor: SessionListCursor | null;
}

export interface SessionEventPage {
  events: WorkSessionEventEntity[];
  /** The `seq` to ask after next, or null at the end of the log. */
  nextSeq: number | null;
}

/**
 * A session on a host as the link's hello reconciliation reads it: the row, and
 * for one still `starting` the first prompt if the log holds one — everything a
 * re-dispatched `session.create` needs. No other state is launched again, so
 * theirs is not read.
 */
export interface HostSessionRow {
  session: WorkSessionEntity;
  prompt?: string;
  /** The images the first task carries, off the same `prompt.first` entry. */
  images?: SessionLaunchFile[];
}

/** What an attachment is checked against: where the session runs, and whether it still does. */
export interface SessionAttachRow {
  id: string;
  organizationId: string;
  hostId: string | null;
  state: SessionState;
  stoppedAt: Date | null;
}

/** What a search across the caller's sessions looks for (`sessions_list`). */
export interface SessionSearchCriteria {
  /** Web-search syntax: `"exact phrase"`, `-excluded`, `OR`. */
  query: string;
  hostId?: string;
  projectId?: string;
  /** Only entries that happened at or after this; a name, the session's last activity. */
  since?: Date;
  /** The most sessions answered. */
  limit: number;
}

/** One matching entry: a log entry's words, or the session's name. */
export interface SessionSearchHit {
  /** The log entry's kind, or `SESSION_NAME_HIT`. */
  kind: string;
  /** When the entry happened (the writer's clock); for a name, the session's last activity. */
  at: Date;
  /** The words the search matched in, as `sessionSearchText` reads them. */
  text: string;
}

/** A session that matched, with its best few hits, best first. */
export interface SessionSearchMatch {
  session: WorkSessionEntity;
  hits: SessionSearchHit[];
}

/** A folder a person ran sessions in on a host, and when they last started one there. */
export interface RecentFolder {
  path: string;
  lastUsedAt: Date;
}

/**
 * Every person-facing read takes an {@link AccessScope}, so authorization is something
 * the compiler asks for, not something a handler remembers. Writes take the
 * **aggregate**, the proof it was loaded under a scope: no `appendEvents(sessionId, …)`
 * is reachable with an id a person never had permission to read.
 *
 * The **machine path** is the named exception, `appendEventsForHost(hostId, sessionId,
 * …)`: the proof is the host's credential, checked by the link, and the row lock
 * appends only when the locked row names that host, the reasoning
 * `findOneByIdForMachine` rests on too.
 *
 * The children have no scoped reads: `session_checkout` and `work_session_event` are
 * read only through their session, keeping one tenant predicate instead of three.
 */
export interface WorkSessionRepositoryPort {
  /**
   * Every unresolved session on a host (`starting`, `open` and `failed`, which a
   * person may delete too), unscoped: the host proved who it is.
   *
   * One read, never batches: a hello says what the host held when it was sent, and
   * a session read later than that can have started since, which would look like
   * one the host lost. What bounds it is what one machine keeps unresolved.
   */
  findUnresolvedForHostForMachine(hostId: string): Promise<HostSessionRow[]>;

  /**
   * The host's unresolved sessions with a stop still owed (`stopOwedSince`),
   * and those that read stopped among the ones it says it runs, unscoped for
   * the same reason. Read on every heartbeat, and nearly always empty.
   */
  findStoppedToSettleForMachine(
    hostId: string,
    heldSessionIds: readonly string[],
  ): Promise<WorkSessionEntity[]>;

  /**
   * The sessions on a host whose agent is up — neither resolved nor stopped —
   * unscoped, because the caller is the host's own lifecycle rather than a
   * person: removing a machine stops whatever runs on it, whichever workspace
   * started it. In batches, oldest first: nothing caps how many a host holds.
   */
  findRunningOnHostForSystem(hostId: string): AsyncIterable<WorkSessionEntity[]>;

  /**
   * Every session on a host not yet resolved, running or stopped, unscoped for
   * the same reason, and in batches too: a removal that cleans the machine up
   * closes them all.
   */
  findUnresolvedOnHostForSystem(hostId: string): AsyncIterable<WorkSessionEntity[]>;

  /**
   * The open sessions in a workspace whose agent asked to be woken by this pull
   * request (`pull.watched`), for a GitHub event on it, in batches, oldest first.
   * No person scopes a webhook; the workspace is the event's.
   */
  findWatchingPullForSystem(
    organizationId: string,
    githubRepoId: string,
    number: number,
  ): AsyncIterable<WorkSessionEntity[]>;

  /**
   * The bots that started a session in this workspace on this repository's
   * branch: a host session's checkout of it (retired ones included), or a
   * cloud session's run that pushed it, whose repository is its URL. Ended
   * sessions count: a pull request outlives the session that opened it. For
   * a routine woken by a GitHub event on that branch; no person scopes a
   * webhook.
   */
  findBotsOnBranchForSystem(
    organizationId: string,
    repository: { githubRepoId: string; repositoryFullName: string; branch: string },
  ): Promise<string[]>;

  /**
   * How many sessions are running on each of these hosts, by the same rule.
   * The hosts were read under the caller's scope before they got here, and the
   * answer is a count, never a row. A host with none is absent from the map.
   */
  countRunningByHost(hostIds: readonly string[]): Promise<Map<string, number>>;

  /**
   * How many of a session's children are running, by the same rule, for the
   * cap on a spawn. Unscoped: the host that asks proved the parent is its own.
   */
  countRunningChildrenForMachine(parentSessionId: string): Promise<number>;
  /**
   * Delete every session of a workspace with its checkouts and log, in one
   * transaction. Only deleting the account that owns the workspace asks it:
   * a session is otherwise never hard-deleted.
   */
  eraseWorkspace(organizationId: string): Promise<void>;

  /**
   * Whether a session names `userId` as who started it, or ran on a host of
   * theirs, whoever started it, in any workspace but `organizationIds`. Unscoped: it is asked for deleting the account.
   */
  namesUserOutside(userId: string, organizationIds: readonly string[]): Promise<boolean>;

  /**
   * Insert the session, its checkouts and its first log entries in one transaction,
   * unless the caller's `Idempotency-Key` already created it or its project or host
   * went out from under it. `created: false, refused: null` is the retry after a
   * lost response and returns the existing session, never a second directory and
   * branch. `refused` is the race a lock decides: the project's archive or the
   * host's unpair committed first, or a child's parent already runs
   * `SESSION_CHILD_MAX_RUNNING` children.
   */
  createIfUnclaimed(
    session: WorkSessionEntity,
    events: NewSessionEvent[],
  ): Promise<SessionCreateOutcome>;

  /**
   * Write what a cloud session's vendor last said, only if the run still has
   * `runIdAtLoad` as its latest: a read that asked about an older run than the
   * row now holds writes nothing. False is that, or a run that is not there.
   */
  saveCloudRunIf(run: SessionCloudRunEntity, runIdAtLoad: string): Promise<boolean>;

  /**
   * Append to the log and fold onto the row, in one transaction.
   *
   * `seq` is allocated under `SELECT … FOR UPDATE` on the session row, so
   * concurrent appenders serialise and the log stays dense. The batch lands in one
   * `INSERT` that skips keys already in the log, so a replay is idempotent per key. The append and
   * the fold commit together, so the sidebar is never eventually-consistent with
   * its own log.
   */
  appendEvents(
    session: WorkSessionEntity,
    events: NewSessionEvent[],
  ): Promise<SessionAppendOutcome>;

  /**
   * {@link appendEvents}, only while `holds` is true of the row as it stands under
   * the lock: the test and the append are one step, so of two writers that both
   * read the row in the state `holds` asks for, one appends and the other gets
   * `null` and wrote nothing. What a transition two requests can race is built on
   * (an answer to the decision a session waits on). `holds` also sees the latest
   * turn as it stands under the lock, for a claim the fold alone does not record
   * (a prompt the agent has not taken yet).
   */
  appendEventsIf(
    session: WorkSessionEntity,
    events: NewSessionEvent[],
    holds: (fold: SessionFold, latestTurn: SessionTurnFold | null) => boolean,
  ): Promise<SessionAppendOutcome | null>;

  /**
   * Runs `send` under the session's lock, only while the stop owed since `since`
   * still is, and says whether it was sent. A restart takes the owed stop's place under the
   * same lock before it is sent to the host, so the stop it replaced never follows it
   * there. `send` queues on the host's link and must not touch the session's row.
   */
  whileStopOwed(
    session: WorkSessionEntity,
    since: Date,
    send: () => Promise<boolean>,
  ): Promise<boolean>;

  /**
   * Records a title from the conversation, only while, under the session's
   * lock, its name is still derived (a person's rename typed while the model
   * was thinking wins) and no title has been recorded at this mark or past it
   * (an answer that comes back after a newer one, from another replica, is
   * dropped rather than putting the older title and its mark back). Whether
   * it was written.
   */
  appendConversationName(
    session: WorkSessionEntity,
    event: NewSessionEvent,
    mark: ConversationMark,
  ): Promise<boolean>;

  /**
   * The runner's append to a session its authenticated host holds. The row lock
   * checks the host, so nothing is read before the transaction, and the aggregate is
   * built from the locked row. Checkouts are loaded, in the transaction, only when
   * the batch holds a `session.checkout_removed`, the one entry whose fold touches
   * them.
   *
   * `None` when the session is missing or on another host, answered alike so a host
   * cannot probe for ids; nothing was written.
   */
  appendEventsForHost(
    hostId: string,
    sessionId: string,
    events: NewSessionEvent[],
  ): Promise<Option<{ session: WorkSessionEntity; outcome: SessionAppendOutcome }>>;

  /**
   * Append a move and fold it, in one transaction with a share lock on the target
   * project — the same lock creating a session takes, and for the same reason: the
   * archive command takes `FOR UPDATE` on that row and then counts the sessions
   * listed in it, so a move and an archive cannot both win. `project-archived`
   * when the archive committed first.
   */
  appendMove(
    session: WorkSessionEntity,
    targetProjectId: string,
    events: NewSessionEvent[],
  ): Promise<'moved' | 'project-archived'>;

  insertCheckout(
    session: WorkSessionEntity,
    checkout: SessionCheckoutEntity,
    events: NewSessionEvent[],
  ): Promise<SessionAppendOutcome>;

  /**
   * Retire a checkout: `removedAt`, the session's `cwdCheckoutId` when it pointed
   * at it, and the log entries, together. The row itself is never deleted.
   */
  retireCheckout(
    session: WorkSessionEntity,
    checkout: SessionCheckoutEntity,
    events: NewSessionEvent[],
  ): Promise<SessionAppendOutcome>;

  /**
   * Sessions the caller can reach, last activity first unless `sort` says
   * otherwise: by page with a count, or by `cursor` without one.
   */
  findAllPaginated(scope: AccessScope, filters: SessionFilters): Promise<SessionListPage>;

  /**
   * The caller's sessions whose name or log matches the words, closed ones
   * included: sessions by their best hit, best first and the latest on a
   * tie, each with at most `SESSION_SEARCH_HITS_PER_SESSION` hits.
   */
  search(scope: AccessScope, criteria: SessionSearchCriteria): Promise<SessionSearchMatch[]>;

  /** `None` both for a missing session and for one outside the caller's scope. */
  findOneById(scope: AccessScope, id: string): Promise<Option<WorkSessionEntity>>;

  /**
   * Whether the caller's workspace has a cloud session for this Claude Code id
   * in any state, a closed one included: what decides that a claude.ai
   * session the browser extension reads is new here, and adopted, or not.
   */
  hasCloudSessionFor(scope: AccessScope, cloudId: string): Promise<boolean>;

  /**
   * The caller's unresolved cloud sessions among these Claude Code ids: what the
   * browser extension's status report can touch. An id this workspace did not
   * launch matches nothing.
   */
  findCloudByCloudIds(
    scope: AccessScope,
    cloudIds: readonly string[],
  ): Promise<WorkSessionEntity[]>;

  /** The session a client's `Idempotency-Key` already created, if any. */
  findOneByIdempotencyKey(scope: AccessScope, key: string): Promise<Option<WorkSessionEntity>>;

  /**
   * The session an attach ticket or a runner's credential ask names. Unscoped by
   * necessity: the proof is the ticket or the host's credential, not a person's
   * scope. The caller must check the session against what that proof covers.
   */
  findOneByIdForMachine(id: string): Promise<Option<WorkSessionEntity>>;

  /**
   * `findOneByIdForMachine` for an attachment's repeated check, which asks once
   * a minute for each open terminal: five columns of the row, with no checkouts
   * and no turns. Unscoped for the same reason, and read fresh every time.
   */
  findAttachTargetForMachine(id: string): Promise<SessionAttachRow | null>;

  /**
   * The session's first task, with the images it names, off its `prompt.first`
   * entry: what a retried start sends again. Empty when it has none. The
   * session is the authorization.
   */
  findFirstPrompt(session: WorkSessionEntity): Promise<Omit<HostSessionRow, 'session'>>;

  /**
   * How far the conversation had gone when the namer last titled the session
   * from it, or `null` when it never has. The session is the authorization.
   */
  findConversationNameMark(session: WorkSessionEntity): Promise<ConversationMark | null>;

  /** A page of the log, by `seq`. The session is the authorization. */
  findEvents(
    session: WorkSessionEntity,
    afterSeq: number | undefined,
    limit: number,
  ): Promise<SessionEventPage>;

  /**
   * The last `limit` entries of the log, oldest first: what a session did
   * lately, without paging through all of it. The session is the authorization.
   */
  findLatestEvents(session: WorkSessionEntity, limit: number): Promise<WorkSessionEventEntity[]>;

  /**
   * The one question archiving a project has to ask (`SessionProjectUsage`): a
   * placeholder answering "none" would be fail-open on a destructive path.
   */
  countUnresolvedForProject(scope: AccessScope, projectId: string): Promise<number>;

  /**
   * The folder picker's recent folders: the distinct folders of `userId`'s own
   * folder sessions on `hostId` that the caller can reach, last started first,
   * at most `limit` (`IDX_work_session_recent_folders`).
   */
  findRecentFolders(
    scope: AccessScope,
    hostId: string,
    userId: string,
    limit: number,
  ): Promise<RecentFolder[]>;
}
