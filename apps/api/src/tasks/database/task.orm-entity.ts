import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { OrganizationId, ProjectId, UserId } from '@oppenheimer/shared';
import {
  IDEMPOTENCY_KEY_MAX,
  TASK_BLOCKED_REASON_MAX,
  TASK_ORIGINS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TITLE_MAX,
  type TaskId,
  type TaskOrigin,
  type TaskPriority,
  type TaskStatus,
} from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/**
 * A task on Plan's board.
 *
 * `UQ_task_rank` is the board's order and its concurrency guard at once: two moves
 * into the same gap compute the same key, one loses on the constraint, and the move
 * reads its neighbours again. `rank` is `COLLATE "C"` so the database sorts
 * the keys byte by byte, as the rank policy builds them.
 *
 * The milestone key is one composite foreign key, `(organizationId, milestoneId, projectId)`
 * to the milestone's `(organizationId, id, projectId)`: a task's milestone is always of the
 * task's project; deleting a milestone nulls only `milestoneId`; and moving a milestone to another
 * project carries its tasks' `projectId` with it (`ON UPDATE CASCADE`).
 */
@Entity('task')
@Unique('UQ_task_rank', ['organizationId', 'status', 'rank'])
@Unique('UQ_task_organization_id', ['organizationId', 'id'])
@Index('IDX_task_project_column', ['organizationId', 'projectId', 'status', 'rank'])
@Index('IDX_task_milestone', ['organizationId', 'milestoneId', 'projectId'], {
  where: '"milestoneId" IS NOT NULL',
})
@Index('IDX_task_due', ['organizationId', 'dueDate'], { where: '"dueDate" IS NOT NULL' })
@Index('IDX_task_focus', ['organizationId', 'focusDate'], { where: '"focusDate" IS NOT NULL' })
@Index('IDX_task_awaiting_triage', ['organizationId', 'status', 'rank'], {
  where: `"triagedAt" IS NULL AND status <> 'done'`,
})
@Index('IDX_task_created_by', ['createdByUserId'], { where: '"createdByUserId" IS NOT NULL' })
@Check('CHK_task_status', `"status" IN (${sqlList(TASK_STATUSES)})`)
@Check('CHK_task_due_time', `"dueTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`)
@Check('CHK_task_due_time_has_date', `"dueTime" IS NULL OR "dueDate" IS NOT NULL`)
@Check('CHK_task_version', `"version" >= 1`)
@Check('CHK_task_blocked', `("blockedReason" IS NULL) = ("blockedAt" IS NULL)`)
@Check('CHK_task_origin', `"origin" IN (${sqlList(TASK_ORIGINS)})`)
@Check('CHK_task_triage', `"origin" = 'agent' OR "triagedAt" IS NOT NULL`)
@Check('CHK_task_priority', `"priority" IN (${sqlList(TASK_PRIORITIES)})`)
@Index('UQ_task_idempotency_key', ['organizationId', 'idempotencyKey'], {
  unique: true,
  where: '"idempotencyKey" IS NOT NULL',
})
export class TaskOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: TaskId;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  projectId!: ProjectId;

  @Column({ type: 'uuid', nullable: true })
  milestoneId!: string | null;

  @Column({ type: 'varchar', length: 16 })
  status!: TaskStatus;

  @Column({ type: 'varchar', length: 128, collation: 'C' })
  rank!: string;

  @Column({ type: 'varchar', length: TASK_TITLE_MAX })
  title!: string;

  @Column({ type: 'text', default: '' })
  notes!: string;

  /** A calendar day, read in the viewer's timezone; `date` comes back as `YYYY-MM-DD`. */
  @Column({ type: 'date', nullable: true })
  dueDate!: string | null;

  /** `HH:MM`, wall-clock like the date. */
  @Column({ type: 'varchar', length: 5, nullable: true })
  dueTime!: string | null;

  /** The day the person means to work on it, apart from when it is due; To do lists it from then. */
  @Column({ type: 'date', nullable: true })
  focusDate!: string | null;

  /** Taken off To do by its person, its due date included, until planned or rescheduled. */
  @Column({ type: 'boolean', default: false })
  offTodo!: boolean;

  @Column({ type: 'varchar', length: 16, nullable: true })
  priority!: TaskPriority | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  completedAt!: Date | null;

  /** Goes up on every write; a writer that read it may write only while it holds. */
  @Column({ type: 'integer', default: 1 })
  version!: number;

  /** Why the task waits on a person; set with {@link blockedAt}. */
  @Column({ type: 'varchar', length: TASK_BLOCKED_REASON_MAX, nullable: true })
  blockedReason!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  blockedAt!: Date | null;

  /** The client's `Idempotency-Key` on the create that made it. */
  @Column({ type: 'varchar', length: IDEMPOTENCY_KEY_MAX, nullable: true })
  idempotencyKey!: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdByUserId!: UserId | null;

  /** Who made it: the person, or an agent working for them. */
  @Column({ type: 'varchar', length: 16, default: 'person' })
  origin!: TaskOrigin;

  /** When its person took it up; null while an agent's task waits in the Inbox. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  triagedAt!: Date | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
