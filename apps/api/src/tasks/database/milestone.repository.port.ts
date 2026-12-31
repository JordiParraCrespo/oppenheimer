import type { AccessScope } from '@oppenheimer/backend-authz';
import type { KeysetCursor } from '@oppenheimer/backend-ddd';
import type { ProjectId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { MilestoneEntity } from '../domain/milestone.entity';

/** How far a milestone is: its tasks, and those of them Done. Read by the query, never stored. */
export interface MilestoneProgress {
  done: number;
  total: number;
}

export interface MilestoneWithProgress {
  milestone: MilestoneEntity;
  progress: MilestoneProgress;
}

/** What the milestones list narrows to: one project's or several's, and those whose name holds `q`. */
export interface MilestoneListFilter {
  projectId?: ProjectId;
  projectIds?: readonly ProjectId[];
  q?: string;
}

/** One page of the milestones, oldest first; `next` is where the following page starts. */
export interface MilestoneListPage {
  items: MilestoneWithProgress[];
  /** How many the filter keeps in all. */
  total: number;
  next: KeysetCursor | null;
}

/** A create answered by the milestone an earlier request with the same idempotency key made. */
export type MilestoneInsertOutcome = 'inserted' | { existingId: string };

/** `version-conflict` when the row no longer holds the version the write needs; nothing changed. */
export type MilestoneWriteOutcome = 'saved' | 'version-conflict';

/**
 * Reads take an {@link AccessScope}; writes take a milestone the caller already
 * read through one. Every write bumps the version, logs the milestone's changes
 * to `plan_event` and stages its events, in one transaction.
 */
export interface MilestoneRepositoryPort {
  /**
   * Every milestone of one project, or of the workspace, oldest first: what the
   * plan summary counts, beside every task it counts. The HTTP list pages.
   */
  findAll(scope: AccessScope, filter: { projectId?: ProjectId }): Promise<MilestoneEntity[]>;
  /** One page of the milestones the filter keeps, oldest first, with their progress. */
  findPage(
    scope: AccessScope,
    filter: MilestoneListFilter,
    limit: number,
    after?: KeysetCursor,
  ): Promise<MilestoneListPage>;
  findOneById(scope: AccessScope, id: string): Promise<Option<MilestoneEntity>>;
  progressOf(milestone: MilestoneEntity): Promise<MilestoneProgress>;
  insert(milestone: MilestoneEntity): Promise<MilestoneInsertOutcome>;
  /**
   * Write the name, dates and project. A new project carries the milestone's tasks
   * with it in the same statement, through their milestone key's `ON UPDATE CASCADE`.
   * Always only over the version `milestone` was read at, named or not, as
   * `TaskRepositoryPort.saveFields` does.
   */
  save(milestone: MilestoneEntity): Promise<MilestoneWriteOutcome>;
  /** Delete the milestone. Its tasks stay, with no milestone. */
  delete(milestone: MilestoneEntity): Promise<MilestoneWriteOutcome>;
}
