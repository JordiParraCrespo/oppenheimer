import type { AutomationListStatus, BotRoutineOrder, GmailTrackDto } from '@oppenheimer/shared';
import type {
  AutomationRunCause,
  AutomationRunOutcome,
  AutomationRunStatus,
  AutomationSkipReason,
  TriggerSource,
} from '@oppenheimer/shared/automations';
import type { StoredExternalEvent } from '../../inbound-events/domain/external-event.types';
import type { AutomationEntity } from './automation.entity';
import type { RunCauseSummary } from './automation-run.entity';
import type { RoutineTurnTrace } from './routine-run-report.policy';
import type { RoutineWebhookView } from './routine-webhook.types';

/** A bot routine as its bot's chat names it. */
export interface BotRoutineRef {
  organizationId: string;
  botId: string;
  name: string;
}

/**
 * A run as the lists read it: the firing joined to its automation, its
 * revision, and — once dispatched — its session and that session's first
 * turn, where execution lives. Status is derived once, in the repository's SQL.
 */
export interface RunReadModel {
  id: string;
  automationId: string;
  automationName: string;
  automationDeleted: boolean;
  /** Null for a bot routine's run, which belongs to no project. */
  projectId: string | null;
  status: AutomationRunStatus;
  outcome: AutomationRunOutcome;
  skipReason: AutomationSkipReason | null;
  cause: AutomationRunCause;
  causeSummary: RunCauseSummary;
  sessionId: string | null;
  sessionName: string | null;
  sessionNamed: boolean;
  branch: string | null;
  revisionNumber: number;
  /** Null for a bot routine's run, as `projectId` and `hostId` are: its bot runs it. */
  agent: string | null;
  model: string | null;
  hostId: string | null;
  createdAt: Date;
  scheduledFor: Date | null;
  dispatchedAt: Date | null;
  turn: {
    state: string;
    startedAt: Date | null;
    endedAt: Date | null;
    exitCode: number | null;
    result: string | null;
    failureDetail: string | null;
    costUsd: number | null;
    permissionDenials: number;
    prompt: string | null;
  } | null;
  /**
   * What a bot routine's turn kept, for its report; null for a session's run,
   * and on any read but a digest's, which is the only one that shows it.
   */
  routineTrace: RoutineTurnTrace | null;
}

export interface RunPage {
  items: RunReadModel[];
  total: number;
  counts: { all: number; completed: number; failed: number; running: number };
}

export interface RunHistoryBucket {
  /** `YYYY-MM-DD` in the zone asked for. */
  date: string;
  succeeded: number;
  failed: number;
}

/** The sidebar and table columns that come from runs, per automation. */
export interface AutomationRunDigest {
  running: boolean;
  runCount: number;
  lastRuns: RunReadModel[];
}

/** The sidebar and the table: every live automation and what its runs say. */
export interface AutomationListing {
  automations: AutomationEntity[];
  digests: Map<string, AutomationRunDigest>;
  /** Routines' webhook URLs by routine id, for the lists that show routines; absent elsewhere. */
  webhooks?: Map<string, RoutineWebhookView>;
}

/**
 * What a page of a list of automations is narrowed to: session automations or
 * bot routines, one project's or one bot's, a status, a trigger source, and a
 * search over the automation's name and its project's.
 */
export interface AutomationListFilter {
  runTarget: 'session' | 'bot';
  projectId?: string;
  botId?: string;
  status: AutomationListStatus;
  trigger?: TriggerSource;
  q?: string;
  /** Oldest first unless `next`: only the ones with a run coming or paused, soonest first. */
  order?: BotRoutineOrder;
}

/** What a list's facets offer: the owners (projects or bots) and the trigger sources some live row has. */
export interface AutomationFacets {
  owners: string[];
  sources: TriggerSource[];
}

/** A bot's routines, and how many it has in all: more than these when they are a page. */
export interface BotRoutineListing extends AutomationListing {
  total: number;
}

/** A page of a list: its rows with their digests, the pager's total, the pills' counts and the facets. */
export interface AutomationPage extends AutomationListing {
  total: number;
  counts: Record<AutomationListStatus, number>;
  facets: AutomationFacets;
}

export interface AutomationDetail {
  automation: AutomationEntity;
  digest: AutomationRunDigest | undefined;
}

/** The history chart: every local day of the window, oldest first. */
export interface RunHistory {
  days: RunHistoryBucket[];
  timezone: string;
}

/** A GitHub card replayed against what the webhook received. */
export interface TriggerPreview {
  count: number;
  days: number;
  matches: StoredExternalEvent[];
}

/**
 * A subject some live trigger watches, and what the triggers on it narrow
 * by: each filter value, or `null` for a trigger that takes everything. A
 * tracked mail watch is listed apart, by its trigger, since what it is told
 * depends on what that trigger alone has told before.
 */
export interface WatchedSubject {
  organizationId: string;
  subjectRef: string;
  filters: (string | null)[];
  tracked: TrackedWatch[];
}

/** One live tracked mail watch: its trigger, its Gmail query (null for the inbox) and how it tracks. */
export interface TrackedWatch {
  triggerId: string;
  query: string | null;
  track: GmailTrackDto;
}
