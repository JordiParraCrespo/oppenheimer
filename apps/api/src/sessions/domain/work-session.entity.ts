import {
  AggregateRoot,
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  type CreateEntityProps,
  type ErrorDefinition,
  newId,
} from '@oppenheimer/backend-ddd/domain';
import type {
  BotId,
  HostId,
  OrganizationId,
  ProjectId,
  SessionAgentReport,
  SessionDecision,
  SessionGroup,
  SessionId,
  SessionNotice,
  SessionPlace,
  SessionSharedFile,
  SessionState,
  SessionWatchedPull,
  UserId,
} from '@oppenheimer/shared';
import { agentNotifiedPayloadSchema, wakeRequestedPayloadSchema } from '@oppenheimer/shared';
import type { ObservedAgentState } from '@oppenheimer/shared/protocol';
import {
  type SessionUnattended,
  sessionQuietPeriod,
  sessionUnattended,
} from './activity/session-unattended.policy';
import type { SessionCheckoutEntity } from './checkouts/session-checkout.entity';
import type { SessionCloudRunEntity } from './cloud/session-cloud-run.entity';
import { SessionAgentNotifiedDomainEvent } from './events/session-agent-notified.domain-event';
import { SessionCreatedDomainEvent } from './events/session-created.domain-event';
import { SessionIdleCheckScheduledDomainEvent } from './events/session-idle-check-scheduled.domain-event';
import { SessionStateChangedDomainEvent } from './events/session-state-changed.domain-event';
import { SessionTerminalMatchedDomainEvent } from './events/session-terminal-matched.domain-event';
import { SessionTurnChangedDomainEvent } from './events/session-turn-changed.domain-event';
import { SessionUpdatedDomainEvent } from './events/session-updated.domain-event';
import { SessionWakeRequestedDomainEvent } from './events/session-wake-requested.domain-event';
import { SESSION_SLUG_PATTERN } from './naming/session-slug.policy';
import { sessionGroup } from './session-group.policy';
import {
  foldSessionEvent,
  INITIAL_SESSION_FOLD,
  launchPermissionFor,
  RUNNING_SESSION_STATES,
  SESSION_EVENT_KINDS,
  type SessionAgent,
  type SessionCloseRefusalFold,
  type SessionCloseRequestFold,
  type SessionFold,
  type SessionLaunchFold,
  type SessionLogEntry,
  type SessionNameSource,
} from './session-state.policy';
import { SessionErrors } from './sessions.errors';
import {
  foldTurnEvent,
  type SessionOrigin,
  type SessionTurnFold,
  sameTurn,
} from './transcript/session-turn.policy';

/** A log entry the database took. `recordedAt` is its time for the write, the row's `updatedAt` too. */
export type RecordedLogEntry = SessionLogEntry & { recordedAt?: Date };

export interface WorkSessionProps extends SessionFold {
  organizationId: OrganizationId;
  /**
   * The project the session is listed under. Folded from `session.moved`; never
   * null on a row. A project is metadata, so nothing on disk depends on it.
   */
  projectId: ProjectId;
  createdByUserId: UserId;
  /**
   * Guarded by a handler, not a key: see `WorkSessionOrmEntity`. Null only for
   * a cloud session the control plane launched at its vendor (Cursor's), which
   * no host starts; Claude Code's cloud session names the host that started it.
   */
  hostId: HostId | null;
  slug: string;
  agent: SessionAgent;
  /**
   * The folder already on the host the session runs in, absolute; null for a
   * session that runs in a worktree per checkout, or in the cloud. Immutable,
   * like the agent.
   */
  folderPath: string | null;
  /**
   * Where it runs: a worktree per checkout, a folder on the host
   * (`folderPath`), or a vendor's cloud: Claude Code's, started from the host
   * and then living on claude.ai/code, or Cursor's, launched by the control plane with no host
   * (`cloudRun`). The one stored fact the place is; immutable, like the agent.
   */
  place: SessionPlace;
  /** The caller's `Idempotency-Key`, stored so a retry returns this session. */
  idempotencyKey: string | null;
  /** Members of the aggregate, including retired ones. */
  checkouts: SessionCheckoutEntity[];
  /**
   * A cloud session's vendor half, read with the session; null for a host
   * session. Written by the repository beside the session, never by the fold.
   */
  cloudRun: SessionCloudRunEntity | null;
  /** Who asked for the session: a person, or an automation's run. Immutable. */
  origin: SessionOrigin;
  /**
   * The bot that started it, for a `bot` session; null otherwise, and on the
   * bot sessions from before it was kept. Immutable. A routine reads it to
   * tell its own bot's pull requests from a person's (`ownSessionGuard`).
   */
  botId: BotId | null;
  /**
   * The session whose agent started this one (`session.spawn`), and null for
   * every other session, and once that session's row is gone. Immutable.
   */
  parentSessionId: SessionId | null;
  /** How the host keeps a child, resent with every launch of it. Null for no child. */
  childOptions: SessionChildOptions | null;
  /**
   * The session's latest turn, as the repository last read it under the row
   * lock. Null before the first prompt. Folded by `recordEvents` like every other
   * projection; the changed turns are written back by the repository.
   */
  latestTurn: SessionTurnFold | null;
}

export interface CreateWorkSessionProps {
  organizationId: OrganizationId;
  projectId: ProjectId;
  createdByUserId: UserId;
  hostId: HostId;
  slug: string;
  agent: SessionAgent;
  /**
   * A folder already on the host to run in. Absent is a worktree session, whose
   * checkouts are attached after the request.
   */
  folder?: string | null;
  /**
   * Where it runs. Absent is a worktree session; `folder` needs `folder`, the
   * path it runs in, and no other place takes one.
   */
  place?: SessionPlace;
  name?: string;
  idempotencyKey?: string | null;
  /** Absent is a person's session. */
  origin?: SessionOrigin;
  /** The bot that asked, with origin `bot` and only with it. */
  botId?: BotId | null;
  /** The session whose agent asked for this one, and how the host keeps it. */
  child?: SessionChild;
}

/** How a host keeps a child session: `session.create`'s `child` block, less the parent. */
export interface SessionChildOptions {
  outliveParent: boolean;
  quiet: boolean;
  keep: boolean;
}

export interface SessionChild extends SessionChildOptions {
  parentSessionId: SessionId;
}

/** A session in a vendor's cloud: no host, folder or checkout; its agent is the vendor's. */
export interface CreateCloudSessionProps {
  /** Chosen before the vendor is asked, so the vendor's agent can carry it. */
  id: SessionId;
  /**
   * What the vendor started under that id; null for a Claude Code session
   * started on claude.ai that the browser extension brought here, which no
   * vendor run of ours describes.
   */
  cloudRun: SessionCloudRunEntity | null;
  organizationId: OrganizationId;
  projectId: ProjectId;
  createdByUserId: UserId;
  slug: string;
  agent: SessionAgent;
  name?: string;
  /**
   * Who chose `name`: the person (the default), or a model elsewhere (an
   * adopted session's claude.ai title), which the namer may replace.
   */
  nameSource?: 'user' | 'model';
  idempotencyKey?: string | null;
  origin?: SessionOrigin;
  botId?: BotId | null;
}

/**
 * Work-session aggregate root: a terminal, an agent, and a set of checkouts —
 * or, in the place `cloud`, a vendor's agent: Claude Code's, which a host
 * starts and the browser extension follows, or one the control plane launched
 * (Cursor's), whose log the API writes from what the vendor says about its
 * run.
 *
 * **`recordEvents` is the only mutator.** There are no setters:
 * every `work_session` column, launch checkout and sidebar inputs included,
 * is a projection of the append-only log, and a direct write would be a
 * second truth a replay disagrees with.
 *
 * The one non-fold is **adding a member**: a checkout is a row in another table with
 * its own unique constraints. Retiring one follows from an event, so
 * `session.checkout_removed` marks the child and steps the agent out of it.
 *
 * Never hard-deleted: closing folds to `resolved` and the row stays, since
 * `uq (organizationId, slug)` is the tombstone that stops a new session inheriting a
 * retired directory name, and with it a stranger's agent conversation state.
 */
export class WorkSessionEntity extends AggregateRoot<WorkSessionProps, SessionId> {
  /**
   * Turns the fold changed since the repository last took them. Not a prop: it
   * is the write-back list of one append, never part of what the row is.
   */
  private changedTurns = new Map<number, SessionTurnFold>();

  static create(create: CreateEntityProps<WorkSessionProps, SessionId>): WorkSessionEntity {
    return new WorkSessionEntity(create);
  }

  /**
   * A requested session: the row, its slug, and the first entry of its log.
   *
   * The name starts equal to the slug. It reads fine on its own
   * ("bold-otter-3f9a7k") and is replaced by a title derived from the first
   * prompt, so a deployment that names nothing loses nothing.
   */
  static request(props: CreateWorkSessionProps): WorkSessionEntity {
    const place = props.place ?? 'worktree';
    if ((place === 'folder') !== Boolean(props.folder)) {
      throw new ArgumentInvalidException('A folder session names its folder, and only it does');
    }
    const session = new WorkSessionEntity({
      id: newId(),
      props: {
        ...INITIAL_SESSION_FOLD,
        // The request event states the launch; until it is folded, the level is
        // the agent's absent one — `ask`, or none for the blank terminal.
        launch: {
          ...INITIAL_SESSION_FOLD.launch,
          permission: launchPermissionFor(props.agent, null),
        },
        organizationId: props.organizationId,
        projectId: props.projectId,
        createdByUserId: props.createdByUserId,
        hostId: props.hostId,
        slug: props.slug,
        agent: props.agent,
        place,
        folderPath: place === 'folder' ? (props.folder ?? null) : null,
        idempotencyKey: props.idempotencyKey ?? null,
        checkouts: [],
        cloudRun: null,
        origin: props.origin ?? 'person',
        botId: botIdOf(props),
        parentSessionId: props.child?.parentSessionId ?? null,
        childOptions: props.child
          ? {
              outliveParent: props.child.outliveParent,
              quiet: props.child.quiet,
              keep: props.child.keep,
            }
          : null,
        latestTurn: null,
        name: props.name ?? props.slug,
        nameSource: props.name ? 'user' : null,
      },
    });

    session.addEvent(
      new SessionCreatedDomainEvent({
        aggregateId: session.id,
        reason: 'a session was requested and owes its host a job',
        organizationId: props.organizationId,
        projectId: props.projectId,
        hostId: props.hostId,
        slug: props.slug,
        agent: props.agent,
      }),
    );
    return session;
  }

  /**
   * A requested cloud session: the row, its slug and its first entry, with
   * the id the vendor's agent was started under. No host is owed a job, so it
   * raises nothing: what the vendor says next is written to its log by
   * whoever reads it (`CloudSessionSyncResolver`). An adopted Claude Code
   * session (`adoptedCloudEntries`) is one too, with no vendor run.
   */
  static requestCloud(props: CreateCloudSessionProps): WorkSessionEntity {
    return new WorkSessionEntity({
      id: props.id,
      props: {
        ...INITIAL_SESSION_FOLD,
        launch: { ...INITIAL_SESSION_FOLD.launch, permission: null },
        organizationId: props.organizationId,
        projectId: props.projectId,
        createdByUserId: props.createdByUserId,
        hostId: null,
        slug: props.slug,
        agent: props.agent,
        place: 'cloud',
        folderPath: null,
        idempotencyKey: props.idempotencyKey ?? null,
        checkouts: [],
        cloudRun: props.cloudRun,
        origin: props.origin ?? 'person',
        botId: botIdOf(props),
        parentSessionId: null,
        childOptions: null,
        latestTurn: null,
        name: props.name ?? props.slug,
        nameSource: props.name ? (props.nameSource ?? 'user') : null,
      },
    });
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }

  get origin(): SessionOrigin {
    return this.props.origin;
  }

  get botId(): BotId | null {
    return this.props.botId;
  }

  get parentSessionId(): SessionId | null {
    return this.props.parentSessionId;
  }

  get childOptions(): SessionChildOptions | null {
    return this.props.childOptions;
  }

  get latestTurn(): SessionTurnFold | null {
    return this.props.latestTurn;
  }

  /**
   * Re-seat the latest turn on what the database holds, inside the row lock —
   * the turn counterpart of {@link reseatFold}, and for the same reason.
   */
  reseatLatestTurn(turn: SessionTurnFold | null): void {
    this.props.latestTurn = turn;
    this.changedTurns.clear();
  }

  /** The turns the folds since the last call moved, for the repository to write. */
  takeChangedTurns(): SessionTurnFold[] {
    const turns = [...this.changedTurns.values()].sort((a, b) => a.seq - b.seq);
    this.changedTurns.clear();
    return turns;
  }

  get projectId(): ProjectId {
    return this.props.projectId;
  }

  /**
   * The session's working branch, as its checkouts recorded it, or null before it
   * has any. Every checkout of a session is on the same branch, and a recorded
   * branch is never re-derived: sessions from before the flat layout keep theirs.
   */
  get branch(): string | null {
    return this.props.checkouts[0]?.branch ?? null;
  }

  get createdByUserId(): UserId {
    return this.props.createdByUserId;
  }

  /** A cloud session's vendor half; null for a host session. */
  get cloudRun(): SessionCloudRunEntity | null {
    return this.props.cloudRun;
  }

  /** Null for a cloud session no host started; a host-only command asks {@link hostRefusal} first. */
  get hostId(): HostId | null {
    return this.props.hostId;
  }

  /**
   * Why something only a host session has (a terminal, a checkout, a restart)
   * cannot be asked of this one, or `null` when it can.
   */
  get hostRefusal(): ErrorDefinition | null {
    return this.props.hostId === null ? SessionErrors.VENDOR_SESSION : null;
  }

  get slug(): string {
    return this.props.slug;
  }

  /** The display name, which is the slug until something names the session. */
  get name(): string {
    return this.props.name ?? this.props.slug;
  }

  get nameSource(): SessionNameSource | null {
    return this.props.nameSource;
  }

  get agent(): SessionAgent {
    return this.props.agent;
  }

  /** Where it runs: a worktree per checkout, a folder on the host, or a vendor's cloud. */
  get place(): SessionPlace {
    return this.props.place;
  }

  /**
   * The cloud session's id at its vendor, once the host has started it:
   * Claude Code's (`session_…`, what claude.ai/code and `claude --teleport`
   * name it by), Codex's cloud thread (an older session's is a task,
   * `task_…`) or Antigravity's Remote Agents conversation. Null otherwise.
   */
  get cloudSessionId(): string | null {
    return this.place === 'cloud' ? this.props.agentSessionId : null;
  }

  /**
   * Where a cloud session is read and followed at its vendor: Claude Code's
   * on claude.ai/code; Codex's on chatgpt.com/codex (an older session's task
   * at its own page, a thread's web address not being known); Antigravity's
   * in its app on the web, which names no page for a conversation; or the page a
   * launching vendor gave (Cursor's). Null for a host session, and for a
   * cloud session that has none yet.
   */
  get vendorUrl(): string | null {
    const id = this.cloudSessionId;
    if (id) {
      const encoded = encodeURIComponent(id);
      if (this.agent === 'antigravity') return 'https://antigravity.google.com';
      if (this.agent !== 'codex') return `https://claude.ai/code/${encoded}`;
      return id.startsWith('task_')
        ? `https://chatgpt.com/codex/tasks/${encoded}`
        : 'https://chatgpt.com/codex';
    }
    return this.place === 'cloud' ? (this.props.cloudRun?.url ?? null) : null;
  }

  /** The folder a folder session runs in; null for a worktree session. */
  get folderPath(): string | null {
    return this.props.folderPath;
  }

  get cwdCheckoutId(): string | null {
    return this.props.cwdCheckoutId;
  }

  /**
   * How this session was launched. Read by the dispatcher building a job for the
   * host, and by the console's engine button.
   */
  get launch(): SessionLaunchFold {
    return this.props.launch;
  }

  get idempotencyKey(): string | null {
    return this.props.idempotencyKey;
  }

  /** What the agent was last observed doing, and since when that was confirmed; null until reported. */
  get lastObservedState(): ObservedAgentState | null {
    return this.props.lastObservedState;
  }

  get observedSince(): Date | null {
    return this.props.observedSince;
  }

  get state(): SessionState {
    return this.props.state;
  }

  get stateSeq(): number {
    return this.props.stateSeq;
  }

  get agentSessionId(): string | null {
    return this.props.agentSessionId;
  }

  get lastEventAt(): Date | null {
    return this.props.lastEventAt;
  }

  get stoppedAt(): Date | null {
    return this.props.stoppedAt;
  }

  /** Since when a stop is owed to the host, which the reconciliation sends again. */
  get stopOwedSince(): Date | null {
    return this.props.stopOwedSince;
  }

  get isResolved(): boolean {
    return this.props.state === 'resolved';
  }

  /** The close owed to the host, which the hello reconciliation sends again. */
  get closeRequest(): SessionCloseRequestFold | null {
    return this.props.closeRequest;
  }

  get closeRefusal(): SessionCloseRefusalFold | null {
    return this.props.closeRefusal;
  }

  /** What the agent waits on the person for, or null. */
  get pendingDecision(): SessionDecision | null {
    return this.props.pendingDecision;
  }

  /** The agent's own word on what it is doing (OSC 7501), or null. */
  get agentReport(): SessionAgentReport | null {
    return this.props.agentReport;
  }

  /** The last line the agent sent the person (`agent.notified`), or null. */
  get notice(): SessionNotice | null {
    return this.props.notice;
  }

  /** The pull requests the agent asked to be woken by (`pull.watched`). */
  get watchedPulls(): readonly SessionWatchedPull[] {
    return this.props.watchedPulls;
  }

  /** The files the agent shared (`file.shared`), oldest first, the last 20. */
  get sharedFiles(): readonly SessionSharedFile[] {
    return this.props.sharedFiles;
  }

  /**
   * The report somebody has yet to read (the last turn's end), or null when
   * there is none or it was read: what an acknowledgement records.
   */
  get unreadReportHash(): string | null {
    const { reportHash, ackedReportHash } = this.props;
    return reportHash && reportHash !== ackedReportHash ? reportHash : null;
  }

  /** The last turn's end, read or not. */
  get lastReport(): { hash: string; at: Date } | null {
    const { reportHash, reportAt } = this.props;
    return reportHash && reportAt ? { hash: reportHash, at: reportAt } : null;
  }

  /** When conversation activity last occurred on this session: what the idle timer counts from. */
  get lastActivityAt(): Date | null {
    return this.props.lastActivityAt;
  }

  /** The log seq of the event that set `lastActivityAt`. */
  get lastActivitySeq(): number | null {
    return this.props.lastActivitySeq;
  }

  /** Left out of the console's sidebar until the person shows hidden sessions. */
  get hidden(): boolean {
    return this.props.hidden;
  }

  /**
   * Whether closing it is the control plane's alone to record, its host there or
   * not (a removed host is `HostAccessPort.isRemoved`'s to say). A cloud session
   * keeps nothing on its host — no worktree, no branch of ours, no terminal —
   * so there is nothing for the host to push or remove, and nothing to wait for
   * it to answer. The session stays at its vendor, where it is archived.
   */
  get closesWithoutItsHost(): boolean {
    return this.place === 'cloud';
  }

  /**
   * How the removal of its host leaves it: closed when a close is owed, since nobody
   * is left to answer it, stopped when it still runs, and as it is (null) otherwise.
   */
  get endWithoutItsHost():
    | typeof SESSION_EVENT_KINDS.CLOSED
    | typeof SESSION_EVENT_KINDS.STOPPED
    | null {
    if (this.isResolved) return null;
    if (this.closeRequest) return SESSION_EVENT_KINDS.CLOSED;
    const running =
      RUNNING_SESSION_STATES.some((state) => state === this.state) && this.stoppedAt === null;
    return running ? SESSION_EVENT_KINDS.STOPPED : null;
  }

  /**
   * Whether a restart sends its launch again: its host has not said it
   * started it, so the launch is still owed to that host.
   */
  get restartLaunches(): boolean {
    return this.state === 'starting';
  }

  /**
   * Why this session cannot take input right now — typed keys, a pasted
   * image — or `null` when it can. Closed is final and stopped has no window
   * to type into; both are facts about the session, whatever the input is.
   */
  get inputRefusal(): ErrorDefinition | null {
    if (this.isResolved) return SessionErrors.ALREADY_RESOLVED;
    // A session no host started has no terminal anywhere of ours.
    const noHost = this.hostRefusal;
    if (noHost) return noHost;
    // A cloud session has no terminal on its host to type into: it is
    // answered and prompted at its vendor (claude.ai, chatgpt.com/codex).
    if (this.place === 'cloud') return SessionErrors.CLOUD_TAKES_NO_INPUT;
    if (this.stoppedAt) return SessionErrors.NOT_RUNNING;
    return null;
  }

  get checkouts(): readonly SessionCheckoutEntity[] {
    return this.props.checkouts;
  }

  /** The checkouts still on disk, in the order they were added. */
  get liveCheckouts(): readonly SessionCheckoutEntity[] {
    return this.props.checkouts.filter((checkout) => !checkout.isRemoved);
  }

  /** Every directory name this session has ever used, so none is reissued. */
  get usedDirectoryNames(): string[] {
    return this.props.checkouts.map((checkout) => checkout.directoryName);
  }

  group(now: Date): SessionGroup {
    return sessionGroup(this.fold, now);
  }

  /** Whether this live session has sat quiet for `afterMinutes` and should appear in the Inbox. */
  unattended(afterMinutes: number, now: Date): SessionUnattended | null {
    return sessionUnattended(this.id, this.fold, afterMinutes, now);
  }

  /** The fold as a value, for a policy or a mapper that wants it without the aggregate. */
  get fold(): SessionFold {
    return {
      state: this.props.state,
      stateSeq: this.props.stateSeq,
      agentSessionId: this.props.agentSessionId,
      lastEventAt: this.props.lastEventAt,
      stoppedAt: this.props.stoppedAt,
      stopOwedSince: this.props.stopOwedSince,
      name: this.props.name,
      nameSource: this.props.nameSource,
      cwdCheckoutId: this.props.cwdCheckoutId,
      lastObservedState: this.props.lastObservedState,
      observedSince: this.props.observedSince,
      reportHash: this.props.reportHash,
      reportAt: this.props.reportAt,
      ackedReportHash: this.props.ackedReportHash,
      lastActivityAt: this.props.lastActivityAt,
      lastActivitySeq: this.props.lastActivitySeq,
      launch: this.props.launch,
      projectId: this.props.projectId,
      closeRequest: this.props.closeRequest,
      closeRefusal: this.props.closeRefusal,
      pendingDecision: this.props.pendingDecision,
      agentReport: this.props.agentReport,
      notice: this.props.notice,
      watchedPulls: this.props.watchedPulls,
      sharedFiles: this.props.sharedFiles,
      hidden: this.props.hidden,
    };
  }

  /**
   * Re-seat the projection on what the database says it is.
   *
   * The repository calls this **inside the row lock**, before folding a new batch:
   * an instance loaded before the lock may have been overtaken — a close can commit
   * while a stop is waiting — and folding onto the stale copy would write a
   * projection the log does not support. It is not a setter in the mutator sense;
   * it is the same load `toDomain` does, repeated once the row can no longer move.
   */
  reseatFold(fold: SessionFold): void {
    this.props.state = fold.state;
    this.props.stateSeq = fold.stateSeq;
    this.props.agentSessionId = fold.agentSessionId;
    this.props.lastEventAt = fold.lastEventAt;
    this.props.stoppedAt = fold.stoppedAt;
    this.props.stopOwedSince = fold.stopOwedSince;
    this.props.name = fold.name;
    this.props.nameSource = fold.nameSource;
    this.props.cwdCheckoutId = fold.cwdCheckoutId;
    this.props.lastObservedState = fold.lastObservedState;
    this.props.observedSince = fold.observedSince;
    this.props.reportHash = fold.reportHash;
    this.props.reportAt = fold.reportAt;
    this.props.ackedReportHash = fold.ackedReportHash;
    this.props.lastActivityAt = fold.lastActivityAt;
    this.props.lastActivitySeq = fold.lastActivitySeq;
    this.props.launch = fold.launch;
    this.props.projectId = fold.projectId ?? this.props.projectId;
    this.props.closeRequest = fold.closeRequest;
    this.props.closeRefusal = fold.closeRefusal;
    this.props.pendingDecision = fold.pendingDecision;
    this.props.agentReport = fold.agentReport;
    this.props.notice = fold.notice;
    this.props.watchedPulls = fold.watchedPulls;
    this.props.sharedFiles = fold.sharedFiles;
    this.props.hidden = fold.hidden;
  }

  /**
   * Apply a batch of committed log entries in order. Asks for at most one
   * unattended check per batch when the final folded state enters or advances
   * a live quiet period; the handler times it from the deployment's setting.
   */
  recordEvents(entries: readonly RecordedLogEntry[]): void {
    if (entries.length === 0) return;
    const beforeQuiet = sessionQuietPeriod(this.fold);
    for (const entry of entries) {
      this.applyEvent({
        seq: entry.seq,
        kind: entry.kind,
        payload: entry.payload,
        occurredAt: entry.occurredAt,
      });
      if (entry.recordedAt) this.setUpdatedAt(entry.recordedAt);
    }
    const afterQuiet = sessionQuietPeriod(this.fold);
    if (
      afterQuiet !== null &&
      (beforeQuiet === null ||
        beforeQuiet.activitySeq !== afterQuiet.activitySeq ||
        beforeQuiet.since.getTime() !== afterQuiet.since.getTime())
    ) {
      this.addEvent(
        new SessionIdleCheckScheduledDomainEvent({
          aggregateId: this.id,
          reason: `session quiet since activity #${afterQuiet.activitySeq} at ${afterQuiet.since.toISOString()}`,
          organizationId: this.props.organizationId,
          activitySeq: afterQuiet.activitySeq,
          quietSince: afterQuiet.since.toISOString(),
        }),
      );
    }
  }

  private applyEvent(entry: SessionLogEntry): void {
    const before = this.props.state;
    this.reseatFold(foldSessionEvent(this.fold, entry));
    if (entry.kind === SESSION_EVENT_KINDS.CHECKOUT_REMOVED) {
      const checkoutId = checkoutIdOf(entry.payload);
      const checkout = this.props.checkouts.find((candidate) => candidate.id === checkoutId);
      checkout?.remove(entry.occurredAt);
    }
    const folded = this.fold;
    this.foldTurn(entry);
    this.validate();

    // One per write, however many entries it lands: the row is re-read once.
    if (!this.domainEvents.some((event) => event instanceof SessionUpdatedDomainEvent)) {
      this.addEvent(
        new SessionUpdatedDomainEvent({
          aggregateId: this.id,
          reason: `the session log took a ${entry.kind} entry`,
          organizationId: this.props.organizationId,
          origin: this.props.origin,
        }),
      );
    }

    if (entry.kind === SESSION_EVENT_KINDS.TERMINAL_MATCHED) {
      const match = terminalMatchOf(entry.payload);
      if (match) {
        this.addEvent(
          new SessionTerminalMatchedDomainEvent({
            aggregateId: this.id,
            reason: `a terminal watch on this session matched (${match.count} so far)`,
            organizationId: this.props.organizationId,
            watchId: match.watchId,
            count: match.count,
          }),
        );
      }
    }

    // A notice the fold kept from this entry (a resolved session keeps none,
    // and a malformed one leaves the last) is news to whoever follows it.
    if (
      entry.kind === SESSION_EVENT_KINDS.AGENT_NOTIFIED &&
      folded.notice &&
      folded.notice.id === agentNotifiedPayloadSchema.safeParse(entry.payload).data?.id
    ) {
      this.addEvent(
        new SessionAgentNotifiedDomainEvent({
          aggregateId: this.id,
          reason: `this session's agent sent a notice (${folded.notice.id})`,
          organizationId: this.props.organizationId,
          noticeId: folded.notice.id,
        }),
      );
    }

    if (entry.kind === SESSION_EVENT_KINDS.WAKE_REQUESTED) {
      const wake = wakeRequestedPayloadSchema.safeParse(entry.payload);
      if (wake.success) {
        this.addEvent(
          new SessionWakeRequestedDomainEvent({
            aggregateId: this.id,
            reason: `the session's agent asked to be woken at ${wake.data.at}`,
            organizationId: this.props.organizationId,
            wakeId: wake.data.id,
            at: wake.data.at,
            text: wake.data.text,
          }),
        );
      }
    }

    if (folded.state !== before) {
      this.addEvent(
        new SessionStateChangedDomainEvent({
          aggregateId: this.id,
          reason: `the session log moved this session from ${before} to ${folded.state}`,
          organizationId: this.props.organizationId,
          from: before,
          to: folded.state,
          stateSeq: folded.stateSeq,
        }),
      );
    }
  }

  /**
   * Hold a checkout the caller has built — a **new row**, not a projection, which
   * is why it is not a fold. The caller derives its directory name from
   * `checkoutDirectoryName` over {@link usedDirectoryNames}, so a name is never
   * reissued inside a session; where the agent then runs is `session.cwd_set`,
   * which is.
   */
  attachCheckout(checkout: SessionCheckoutEntity): void {
    // A folder is the person's: nothing is cloned into it, so it holds no checkout.
    if (this.place === 'folder') {
      throw new ArgumentInvalidException('A session in a folder on the host has no checkouts');
    }
    if (this.props.checkouts.some((existing) => existing.id === checkout.id)) return;
    this.props.checkouts.push(checkout);
  }

  /** The key the API uses for its own log entries: the command that caused them. */
  static apiIdempotencyKey(commandId: string, kind: string): string {
    return `${kind}:${commandId}`;
  }

  private foldTurn(entry: SessionLogEntry): void {
    const before = this.props.latestTurn;
    // The same second report the sidebar waits for. What a cloud vendor says of
    // its own session is no guess from a screen, and it says so once a minute.
    const blockConfirmed = this.props.observedSince !== null || this.props.place === 'cloud';
    const after = foldTurnEvent(before, entry, this.props.origin, blockConfirmed);
    if (!after || sameTurn(before, after)) return;
    this.props.latestTurn = after;
    this.changedTurns.set(after.seq, after);
    const from = before && before.seq === after.seq ? before.state : null;
    if (from === after.state) return;
    this.addEvent(
      new SessionTurnChangedDomainEvent({
        aggregateId: this.id,
        reason: `turn ${after.seq} of this session moved to ${after.state}`,
        organizationId: this.props.organizationId,
        turn: after.seq,
        origin: after.origin,
        from,
        to: after.state,
      }),
    );
  }

  public validate(): void {
    if (!this.props.organizationId?.trim()) {
      throw new ArgumentNotProvidedException('A session must belong to an organization');
    }
    if (!this.props.projectId?.trim()) {
      throw new ArgumentNotProvidedException('A session must belong to a project');
    }
    // Every session names the host that runs or started it, except a cloud
    // session the control plane launched at its vendor, which has none.
    if (this.props.hostId !== null && !this.props.hostId.trim()) {
      throw new ArgumentNotProvidedException('A session on a host must name it');
    }
    if (this.props.hostId === null && this.props.place !== 'cloud') {
      throw new ArgumentInvalidException('Only a cloud session runs without a host');
    }
    if (!SESSION_SLUG_PATTERN.test(this.props.slug)) {
      throw new ArgumentInvalidException(
        'A session slug is <adjective>-<noun>-<6 base36 characters>',
      );
    }
  }
}

/** The checkout an event names, narrowed once so the aggregate does not cast. */
function checkoutIdOf(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const value = (payload as { checkoutId?: unknown }).checkoutId;
  return typeof value === 'string' ? value : null;
}

/** A `terminal.matched` payload, narrowed once; anything else is no match. */
function terminalMatchOf(payload: unknown): { watchId: string; count: number } | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { watchId, count } = payload as Record<string, unknown>;
  return typeof watchId === 'string' && Number.isInteger(count) && (count as number) > 0
    ? { watchId, count: count as number }
    : null;
}

/** A session names the bot that started it only when a bot did; the row's CHECK holds the same. */
function botIdOf(props: { origin?: SessionOrigin; botId?: BotId | null }): BotId | null {
  if (!props.botId) return null;
  if (props.origin !== 'bot') {
    throw new ArgumentInvalidException('Only a bot session names the bot that started it');
  }
  return props.botId;
}
