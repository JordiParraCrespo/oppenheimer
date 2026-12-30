import { assignProps, type PageWalk } from '@oppenheimer/frontend-core/kernel';
import type { CodingAgentId } from '@oppenheimer/shared/agents';
import type {
  AutomationOverlapPolicy,
  AutomationPausedReason,
  AutomationPermission,
  AutomationPlace,
  AutomationRunCause,
  AutomationRunOutcome,
  AutomationRunStatus,
  AutomationSkipReason,
  GithubEventType,
  RunWindow,
  ScheduleFrequency,
  TriggerFilter,
  TriggerSource,
} from '@oppenheimer/shared/automations';
import type { AutomationListStatus, TriggerInputDto } from '@oppenheimer/shared/schemas/automation';
import type { CloudAgentId } from '@oppenheimer/shared/schemas/cloud-agent';

/**
 * What an automation's runs run: a coding agent on a host or in Claude Code's
 * cloud, or a vendor's own agent at the vendor.
 */
export type AutomationAgentId = CodingAgentId | CloudAgentId;

/**
 * What an automation is doing, as its row and page header say it: listening,
 * paused (triggers ignored, Run now still works) or running (a run is live).
 */
export type AutomationStatus = 'active' | 'paused' | 'running';

/** A schedule trigger: a wall-clock rule in the zone it was set in. */
export interface ScheduleTrigger {
  source: 'schedule';
  id: string | null;
  frequency: ScheduleFrequency;
  hour: number;
  minute: number;
  /** 0 = Sunday … 6 = Saturday, for `weekly`. */
  days?: number[];
  dayOfMonth?: number;
  /** `YYYY-MM-DD`, for `once`. */
  date?: string;
  /** The five cron fields, for `cron` (a bot's routine only). */
  expression?: string;
  timezone: string;
  nextFireAt: Date | null;
}

/** A GitHub trigger: an event on some of the automation's repositories, maybe narrowed. */
export interface GithubTrigger {
  source: 'github';
  id: string | null;
  event: GithubEventType;
  /** GitHub repository ids, as strings (the column is a bigint). */
  repositories: string[];
  filter: TriggerFilter;
}

/** A Gmail trigger: new mail on one of the owner's accounts, maybe narrowed by a search. Bot routines only. */
export interface GmailTrigger {
  source: 'gmail';
  id: string | null;
  event: 'mail_received';
  connectionId: string;
  /** A Gmail search a new message must match; null for every new message. */
  query: string | null;
}

/**
 * A Slack trigger: new messages in some channels of the routine's bot's own
 * Slack app, maybe one person's, maybe thread replies too. Bot routines only.
 */
export interface SlackTrigger {
  source: 'slack';
  id: string | null;
  event: 'channel_message';
  /** Slack channel ids. */
  channels: string[];
  /** The one Slack user id whose messages fire it; null for anyone's. */
  author: string | null;
  threadReplies: boolean;
}

/**
 * A webhook trigger: something posted to the routine's URL. The URL is the
 * routine's ({@link BotRoutineEntity.webhook}), not the trigger's. Bot routines only.
 */
export interface WebhookTrigger {
  source: 'webhook';
  id: string | null;
  event: 'webhook_received';
}

export type AutomationTrigger =
  | ScheduleTrigger
  | GithubTrigger
  | GmailTrigger
  | SlackTrigger
  | WebhookTrigger;

/** A repository an automation's runs clone. */
export interface AutomationRepository {
  installationId: string;
  githubRepoId: string;
  fullName: string;
}

/** What a run executes: the part of an automation that makes a new revision when it changes. */
export interface AutomationRevision {
  id: string;
  number: number;
  /** Where each run's session runs: on the host, in Claude Code's cloud from it, or at a vendor. */
  place: AutomationPlace;
  /** The host a run starts on or from; null at a vendor. */
  hostId: string | null;
  agent: AutomationAgentId;
  model: string | null;
  permission: AutomationPermission;
  effort: string | null;
  prompt: string;
  repositories: AutomationRepository[];
  createdAt: Date;
}

/** One of an automation's last runs, as the sidebar lists them under it. */
export interface AutomationRunSummary {
  id: string;
  title: string;
  status: AutomationRunStatus;
  /** The session it started, which is what opening the run shows. */
  sessionId: string | null;
  createdAt: Date;
}

/** What a {@link AutomationEntity} is made from: every field. */
export type AutomationEntityProps = Pick<
  AutomationEntity,
  | 'id'
  | 'projectId'
  | 'name'
  | 'ownedByMe'
  | 'status'
  | 'pausedAt'
  | 'pausedReason'
  | 'nextRunAt'
  | 'revision'
  | 'triggers'
  | 'overlap'
  | 'maxRunsPerHour'
  | 'version'
  | 'runCount'
  | 'lastRuns'
  | 'createdAt'
  | 'updatedAt'
>;

/**
 * An automation: a saved prompt that starts a session of its owner on a
 * schedule, on a GitHub event, or on Run now. The console lists and edits
 * these; the runs they made are {@link AutomationRunEntity}.
 */
export class AutomationEntity {
  readonly id!: string;
  readonly projectId!: string;
  readonly name!: string;
  readonly ownedByMe!: boolean;
  /** What the row says: running wins over paused while a run is live. */
  readonly status!: AutomationStatus;
  /** When it was paused: a fact of its own, since a paused automation can still have a live run. */
  readonly pausedAt!: Date | null;
  readonly pausedReason!: AutomationPausedReason | null;
  readonly nextRunAt!: Date | null;
  readonly revision!: AutomationRevision;
  readonly triggers!: AutomationTrigger[];
  readonly overlap!: AutomationOverlapPolicy | null;
  readonly maxRunsPerHour!: number | null;
  /** The optimistic-lock version an edit must name. */
  readonly version!: number;
  /** Runs that became sessions in the last 30 days (`RUN_HISTORY_DAYS`). */
  readonly runCount!: number;
  /** The last six, newest first. */
  readonly lastRuns!: AutomationRunSummary[];
  readonly createdAt!: Date;
  readonly updatedAt!: Date;

  constructor(props: AutomationEntityProps) {
    assignProps(this, props);
  }

  get isPaused(): boolean {
    return this.pausedAt !== null;
  }

  get isRunning(): boolean {
    return this.status === 'running';
  }

  /** The trigger the row's glyph and line describe: the first one. */
  get primaryTrigger(): AutomationTrigger | undefined {
    return this.triggers[0];
  }

  /** A schedule-only automation's glyph is a clock; anything with an event shows GitHub's mark. */
  get isScheduled(): boolean {
    return this.triggers.every((trigger) => trigger.source === 'schedule');
  }
}

/** Why a run started, in the words its row says it. */
export interface RunCause {
  label: string;
  text: string;
  ref?: string;
  actor?: string;
  url?: string;
  eventType: string;
}

/** The first turn of a run's session: its prompt, and how it ended. */
export interface RunTurn {
  state: string;
  exitCode: number | null;
  result: string | null;
  failureDetail: string | null;
  costUsd: number | null;
  permissionDenials: number;
  prompt: string | null;
}

/** What a {@link AutomationRunEntity} is made from: every field, the defaulted ones optional. */
export type AutomationRunEntityProps = Pick<
  AutomationRunEntity,
  | 'id'
  | 'automationId'
  | 'automationName'
  | 'automationDeleted'
  | 'projectId'
  | 'status'
  | 'outcome'
  | 'skipReason'
  | 'cause'
  | 'causeSummary'
  | 'title'
  | 'sessionId'
  | 'branch'
  | 'revisionNumber'
  | 'agent'
  | 'model'
  | 'hostId'
  | 'createdAt'
  | 'startedAt'
  | 'endedAt'
  | 'durationMs'
  | 'turn'
>;

/**
 * One firing of an automation. Its status is read from the session it
 * started — queued until the session exists, running while its first turn is,
 * then completed or failed as that turn ended — or it never started a session
 * (skipped, expired), and says why.
 */
export class AutomationRunEntity {
  readonly id!: string;
  readonly automationId!: string;
  readonly automationName!: string;
  readonly automationDeleted!: boolean;
  /** Null for a bot routine's run, which belongs to no project. */
  readonly projectId!: string | null;
  readonly status!: AutomationRunStatus;
  readonly outcome!: AutomationRunOutcome;
  readonly skipReason!: AutomationSkipReason | null;
  readonly cause!: AutomationRunCause;
  readonly causeSummary!: RunCause;
  readonly title!: string;
  readonly sessionId!: string | null;
  readonly branch!: string | null;
  readonly revisionNumber!: number;
  /** Null for a bot routine's run, as `hostId` is: its bot runs it. */
  readonly agent!: string | null;
  readonly model!: string | null;
  readonly hostId!: string | null;
  readonly createdAt!: Date;
  readonly startedAt!: Date | null;
  readonly endedAt!: Date | null;
  readonly durationMs!: number | null;
  readonly turn!: RunTurn | null;

  constructor(props: AutomationRunEntityProps) {
    assignProps(this, props);
  }

  get isLive(): boolean {
    return this.status === 'queued' || this.status === 'running';
  }
}

/** What a page of automations or routines is narrowed to; a default is left out. */
export interface AutomationListFilter {
  status?: AutomationListStatus;
  trigger?: TriggerSource;
  /** Text in the name, or for an automation its project's. */
  q?: string;
  page?: number;
  limit?: number;
}

/** A page of a list, with where it sits in the whole. */
export interface ListPageOf<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

/** What each status pill holds under the other filters. */
export type AutomationStatusCounts = Record<AutomationListStatus, number>;

/** What a list's filter row offers: the owners (projects, bots) and trigger sources some live row has. */
export interface AutomationFacets {
  owners: string[];
  sources: TriggerSource[];
}

/** One page of the session automations, oldest first. */
export interface AutomationPage extends ListPageOf<AutomationEntity> {
  counts: AutomationStatusCounts;
  facets: AutomationFacets;
}

/**
 * Every automation a walk read (the calendar's scheduled ones), and why it
 * stopped before the last page, if it did.
 */
export type AutomationWalk = PageWalk<AutomationEntity>;

/** The counts on the Runs tab's status pills, under the same facets as the page. */
export interface RunStatusCounts {
  all: number;
  completed: number;
  failed: number;
  running: number;
}

export interface RunPage extends ListPageOf<AutomationRunEntity> {
  counts: RunStatusCounts;
}

/**
 * Every run a filter matches, walked page by page. `stoppedShort` is why the
 * walk ended before the last page (a page after the first failed, or the
 * walk reached its bound); `items` are the runs read until then.
 */
export type RunWalk = PageWalk<AutomationRunEntity>;

export interface RunsFilter {
  automationId?: string;
  projectId?: string;
  statuses?: readonly AutomationRunStatus[];
  window?: RunWindow;
  /** Calendar days in `timeZone`, both included; together they win over `window`. */
  from?: string;
  to?: string;
  timeZone?: string;
  page?: number;
  limit?: number;
}

export interface RunHistoryDay {
  /** `YYYY-MM-DD`, a local day of the zone asked for. */
  date: string;
  succeeded: number;
  failed: number;
}

export interface RunHistory {
  days: RunHistoryDay[];
  succeeded: number;
  failed: number;
  total: number;
  timezone: string;
}

export interface RunHistoryFilter {
  automationId?: string;
  projectId?: string;
  days?: number;
  /** Picked days in `timezone`, both included; together they win over `days`. */
  from?: string;
  to?: string;
  timezone: string;
}

/** One event a GitHub trigger would have matched, as the editor's preview lists it. */
export interface TriggerPreviewMatch {
  repository: string;
  ref?: string;
  title?: string;
  actor?: string;
  url?: string;
  occurredAt: Date;
}

export interface TriggerPreview {
  count: number;
  days: number;
  matches: TriggerPreviewMatch[];
}

/**
 * A trigger as the editor saves it: the shared schema's own input type, so
 * the console and the API validate one vocabulary.
 */
export type TriggerInput = TriggerInputDto;

export interface AutomationInput {
  projectId: string;
  repositories: { installationId: string; githubRepoId: number }[];
  place: AutomationPlace;
  hostId: string | null;
  name: string;
  triggers: TriggerInput[];
  prompt: string;
  agent: AutomationAgentId;
  launch?: { model?: string; permission?: AutomationPermission };
}

export type UpdateAutomationInput = Partial<AutomationInput> & { version: number };
