import type { AccessScope } from '@oppenheimer/backend-authz';
import type {
  AutomationId,
  BotId,
  HostId,
  OrganizationId,
  ProjectId,
  SessionId,
} from '@oppenheimer/shared';
import type { AutomationRunStatus, AutomationSkipReason } from '@oppenheimer/shared/automations';
import type { Option } from 'oxide.ts';
import type { AutomationRunTargetKind } from '../domain/automation.types';
import type {
  AutomationRunDigest,
  RunHistoryBucket,
  RunPage,
  RunReadModel,
} from '../domain/automation-read.types';
import type { AutomationRunEntity } from '../domain/runs/automation-run.entity';

export interface RunFilters {
  automationId?: AutomationId;
  projectId?: ProjectId;
  statuses?: readonly AutomationRunStatus[];
  since: Date;
  /** Excluded; none reads up to now. */
  until?: Date;
}

/** A live run, as the run-limit sweep needs it. */
export interface LiveRun {
  runId: string;
  organizationId: OrganizationId;
  automationId: AutomationId;
  sessionId: SessionId;
  dispatchedAt: Date;
}

/** The session a run started, and the revision the run claimed to start it. */
export interface StartedSession {
  sessionId: SessionId;
  revisionId: string;
}

/** The workspace's calendar days from `from` to `to`, both included, cut in `timeZone`. */
export interface RunDayRange {
  from: string;
  to: string;
  timeZone: string;
}

/** A day's runs of one automation that read one way, by the day they fired. */
export interface AutomationRunDayCount {
  /** `YYYY-MM-DD`, in the range's zone. */
  day: string;
  automationId: AutomationId;
  automationName: string;
  /** A bot's routine wakes a bot; any other automation starts a session. */
  runTarget: AutomationRunTargetKind;
  /** The bot a routine wakes; null for a session's automation. */
  botId: BotId | null;
  deleted: boolean;
  status: AutomationRunStatus;
  skipReason: AutomationSkipReason | null;
  runs: number;
}

export interface AutomationRunRepositoryPort {
  /**
   * Insert a firing unless its cause already fired this automation, and stage
   * its dispatch when it is pending — together. A duplicate cause inserts
   * nothing and answers with the run that cause already made, so a retried
   * request reads the same run. The staged dispatch carries `correlationId`,
   * the firing command's.
   */
  insertFiring(
    run: AutomationRunEntity,
    correlationId: string,
  ): Promise<{ runId: string; inserted: boolean }>;

  findOneForSystem(id: string): Promise<Option<AutomationRunEntity>>;

  /** The run that started a session, if one did (`UQ_automation_run_session`). */
  findOneBySessionForSystem(sessionId: SessionId): Promise<Option<AutomationRunEntity>>;

  /**
   * The session this run's own launch made, whether or not the run recorded
   * it: the one under `idempotencyKey` in the run's workspace, started by an
   * automation as this automation's owner. A session a person made under the
   * same key is not it.
   */
  findStartedSessionForSystem(
    runId: string,
    idempotencyKey: string,
  ): Promise<Option<StartedSession>>;

  /** When a run still pending last claimed its slot, just before its launch; None when it never did. */
  findClaimedAtForSystem(runId: string): Promise<Option<Date>>;

  /**
   * The sweep: re-stage the dispatch of runs still pending since before
   * `staleBefore` — their job ran out of retries, or Redis lost it — and move
   * their `availableAt` to `now`, so each is re-staged at most once per window.
   * The dispatcher's stale guard expires what is too old to still run.
   */
  restageStalled(sweep: { staleBefore: Date; now: Date; batch: number }): Promise<number>;

  /**
   * Write the outcome; a deferred run re-stages its dispatch for `availableAt`,
   * carrying `correlationId` (the dispatching command's). Writes nothing over
   * an outcome another job recorded first, except a launch over a skip or expiry.
   */
  save(run: AutomationRunEntity, correlationId: string): Promise<void>;

  /**
   * Fire under the workspace's rate caps: in one transaction, take the
   * workspace's firing lock, count the last hour's firings (skipped and
   * expired ones do not count), let `decide` build the run from that count, and insert it —
   * with its dispatch staged when pending. Serialised with every other firing
   * in the workspace, the scheduler's included, so two events cannot both
   * take the last slot. A duplicate cause inserts nothing and answers with the
   * run that cause already made, as {@link insertFiring} does.
   */
  fireUnderCaps(
    organizationId: OrganizationId,
    automationId: AutomationId,
    since: Date,
    decide: (recent: { automation: number; workspace: number }) => AutomationRunEntity,
    correlationId: string,
  ): Promise<{ run: AutomationRunEntity; runId: string; inserted: boolean }>;

  /**
   * Other runs of this automation that are still live — their session's
   * first turn not yet ended — among those dispatched since `since` (the run
   * limit: an older one is being stopped and holds no place).
   */
  countLiveForAutomation(
    automationId: AutomationId,
    excludingRunId: string,
    since: Date,
  ): Promise<number>;

  /** Live automation runs on a host, across workspaces: capacity is the machine's. */
  countLiveOnHost(hostId: HostId, excludingRunId: string, since: Date): Promise<number>;

  /**
   * Reserve the run's slot on `hostId`, atomically, or answer false when there
   * is none: the host is full, or another run of the automation is live or
   * starting. Counts and writes under the locks of the automation and the host,
   * so concurrent dispatches cannot all pass the same count — see the adapter. A
   * run whose session holds no place on a host (one in the cloud) passes `null`:
   * only the automation's own runs are counted. The claim also
   * records the revision the run is about to launch, and is refused when an
   * earlier claim already launched another one at a vendor.
   */
  claimSlot(params: {
    revisionId: string;
    runId: string;
    automationId: AutomationId;
    hostId: HostId | null;
    liveRunsPerHost: number;
    liveSince: Date;
    claimFloor: Date;
    now: Date;
  }): Promise<boolean>;

  /**
   * Runs still live that were dispatched between `notBefore` and `before`,
   * oldest first: the candidates the run-limit sweep weighs against each
   * workspace's limit. A run live since before `notBefore` is one the stop
   * could not end; it is not retried for ever, so it cannot take every slot.
   */
  findLiveDispatchedBefore(before: Date, notBefore: Date, batch: number): Promise<LiveRun[]>;

  page(scope: AccessScope, filters: RunFilters, page: number, limit: number): Promise<RunPage>;

  history(
    scope: AccessScope,
    filters: Omit<RunFilters, 'statuses'>,
    timezone: string,
  ): Promise<RunHistoryBucket[]>;

  findOne(scope: AccessScope, id: string): Promise<Option<RunReadModel>>;

  /**
   * Every run of the workspace that fired in the range, bots' routines and
   * sessions' automations alike, counted by day, automation, status and skip
   * reason: what Analytics charts, with no run read whole.
   */
  countsByDay(scope: AccessScope, range: RunDayRange): Promise<AutomationRunDayCount[]>;

  /**
   * For each automation: whether a run is live, how many ran since `since`,
   * and the last six, of `statuses` (the listed ones, those that became
   * sessions, unless asked otherwise).
   */
  digests(
    scope: AccessScope,
    automationIds: readonly AutomationId[],
    since: Date,
    statuses?: readonly AutomationRunStatus[],
  ): Promise<Map<string, AutomationRunDigest>>;

  deleteBefore(cutoff: Date, batch: number): Promise<number>;
}

/** What Analytics reads of the runs: counts, never a run. */
export type AutomationRunCountReader = Pick<AutomationRunRepositoryPort, 'countsByDay'>;

/** What the workspace feed reads of the runs: the one a session was started for. */
export type SessionRunReader = Pick<AutomationRunRepositoryPort, 'findOneBySessionForSystem'>;
