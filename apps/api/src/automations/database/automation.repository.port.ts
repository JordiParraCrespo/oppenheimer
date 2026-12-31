import type { AccessScope } from '@oppenheimer/backend-authz';
import type {
  AutomationListStatus,
  BotId,
  HostId,
  OrganizationId,
  ProjectId,
} from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { WatchedSubject } from '../../inbound-events/domain/watched-subject.types';
import type { AutomationEntity } from '../domain/automation.entity';
import type { AutomationTriggerProps } from '../domain/automation.types';
import type { WorkspaceLimits } from '../domain/automation-limits.policy';
import type { AutomationFacets, AutomationListFilter } from '../domain/automation-read.types';
import type { AutomationRunEntity } from '../domain/runs/automation-run.entity';

/** A trigger that matched an event, with the automation it belongs to. */
export interface TriggerCandidate {
  automation: AutomationEntity;
  trigger: AutomationTriggerProps;
}

/**
 * What the scheduler decides for one due trigger, inside the claim: the run it
 * owes (or none), and when the trigger fires next.
 */
export interface DueScheduleDecision {
  run: AutomationRunEntity | null;
  nextFireAt: Date | null;
}

/** What a due trigger is weighed against, read inside the claim's transaction. */
export interface FiringContext {
  /** The workspace's saved limits (null columns inherit the platform's). */
  workspace: WorkspaceLimits;
  /** Pending and dispatched runs in the last hour, this batch's included. */
  recent: { automation: number; workspace: number };
}

/** One page, oldest first, with what each status pill holds under the other filters. */
export interface AutomationRowsPage {
  items: AutomationEntity[];
  /** The rows the filter keeps, status included: what the pager counts. */
  total: number;
  counts: Record<AutomationListStatus, number>;
}

export interface AutomationRepositoryPort {
  /** The automation, its first revision and its triggers, in one transaction. */
  insert(entity: AutomationEntity): Promise<void>;

  /**
   * Write an edit: the row, a new revision when the change made one, and the
   * trigger set. Refused as `conflict` when the stored version is not the one
   * the caller loaded — somebody else saved in between.
   */
  save(entity: AutomationEntity, expectedVersion: number): Promise<'saved' | 'conflict'>;

  /**
   * One bot's live routines, oldest first, every one: what its chat tools read.
   * Unbounded on purpose, like the three `…ForSystem` lists below: a person sets
   * each automation up by hand, and 10,000 of them read in well under a second.
   */
  findRoutinesOfBot(scope: AccessScope, botId: BotId): Promise<AutomationEntity[]>;

  /** One page of the live automations the caller can reach, oldest first. */
  page(
    scope: AccessScope,
    filter: AutomationListFilter,
    page: { page: number; limit: number },
  ): Promise<AutomationRowsPage>;

  /** The owners and trigger sources of the caller's live automations of one kind, unfiltered. */
  facets(
    scope: AccessScope,
    runTarget: AutomationListFilter['runTarget'],
  ): Promise<AutomationFacets>;

  /** `None` for a missing, deleted or out-of-scope automation. */
  findOneById(scope: AccessScope, id: string): Promise<Option<AutomationEntity>>;

  /** Unscoped, deleted included: the dispatcher and the scheduler, acting for the owner. */
  findOneByIdForSystem(id: string): Promise<Option<AutomationEntity>>;

  /** Several of them in one read, in no order; an id with no automation is left out. */
  findManyByIdForSystem(ids: readonly string[]): Promise<AutomationEntity[]>;

  /**
   * A pending run's automation as it stood when the run last claimed its slot
   * to launch, at the revision it claimed with; `None` before it has. To
   * launch from and never to save, since it may hold an older revision.
   */
  findOneClaimedByRunForSystem(runId: string): Promise<Option<AutomationEntity>>;

  /**
   * Every subject live, unpaused triggers of a source watch, across workspaces,
   * with their filters; with `only`, just that subject, when it is watched.
   */
  findWatchedSubjects(
    source: string,
    only?: { organizationId: OrganizationId; subjectRef: string },
  ): Promise<WatchedSubject[]>;

  /** Live automations whose triggers watch this subject for this event type. */
  findEventCandidates(
    organizationId: OrganizationId,
    source: string,
    eventType: string,
    subjectRef: string,
  ): Promise<TriggerCandidate[]>;

  /**
   * Claim due schedule triggers (`FOR NO KEY UPDATE SKIP LOCKED`, so replicas
   * take disjoint rows), take their workspaces' firing locks, read their
   * limits and the rate window's counts since `since`, ask `decide` what each
   * owes, then write the run it owes and the trigger's next slot — all in one
   * transaction, on its one connection. The counts include the runs this batch
   * queued before, so a batch cannot fire past a cap. Returns the runs that
   * were queued. Their dispatches carry `correlationId`, the tick's command's.
   */
  fireDueSchedules(
    now: Date,
    batch: number,
    since: Date,
    decide: (
      candidate: TriggerCandidate,
      scheduledFor: Date,
      context: FiringContext,
    ) => DueScheduleDecision,
    correlationId: string,
  ): Promise<AutomationRunEntity[]>;

  /** Live automations that run on a host, unscoped: the host's own lifecycle is asking. */
  findLiveOnHostForSystem(hostId: HostId): Promise<AutomationEntity[]>;

  /** Live automations in a workspace's project, unscoped. */
  findLiveInProjectForSystem(
    organizationId: OrganizationId,
    projectId: ProjectId,
  ): Promise<AutomationEntity[]>;

  /** A bot's live routines, unscoped: the loss of its Slack app is asking. */
  findRoutinesOfBotForSystem(
    organizationId: OrganizationId,
    botId: BotId,
  ): Promise<AutomationEntity[]>;

  /**
   * Write a system change (a pause) against the version it was loaded at.
   * Throws `VersionConflictException` when somebody saved in between: nothing
   * was written, and the caller reads the automation again or lets it be.
   */
  saveForSystem(entity: AutomationEntity): Promise<void>;

  /** Account erasure: every automation of a workspace, with its runs. */
  eraseWorkspace(organizationId: OrganizationId): Promise<void>;
}
