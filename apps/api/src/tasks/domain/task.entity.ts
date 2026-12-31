import {
  AggregateRoot,
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  type CreateEntityProps,
  newId,
} from '@oppenheimer/backend-ddd/domain';
import {
  type OrganizationId,
  type PlanFocusedPayload,
  type PlanTaskEventKind,
  type ProjectId,
  type SessionId,
  TASK_BLOCKED_REASON_MAX,
  TASK_NOTES_MAX,
  TASK_STATUSES_BEFORE_WORK,
  TASK_TITLE_MAX,
  type TaskId,
  type TaskOrigin,
  type TaskPriority,
  type TaskStatus,
  type UserId,
} from '@oppenheimer/shared';
import { TaskActivityLoggedDomainEvent } from './events/task-activity-logged.domain-event';
import { TaskChangedDomainEvent } from './events/task-changed.domain-event';
import { TaskSessionLinkedDomainEvent } from './events/task-session-linked.domain-event';
import type { PlanActor, PlanChange, PlanWriteKind } from './plan-change.types';
import { taskActivityOf } from './task-activity.policy';
import { offTodoAfterEdit } from './task-off-todo.policy';
import { isRank } from './task-rank.policy';

/** The status of a task that is finished; every other one is open. */
export const DONE_TASK_STATUS = 'done' satisfies TaskStatus;

/** How a session came to be on a task: started from it, or linked afterwards. */
export type TaskSessionOrigin = 'started' | 'linked';

export interface TaskSessionLink {
  sessionId: SessionId;
  origin: TaskSessionOrigin;
  linkedByUserId: UserId | null;
  linkedAt: Date;
}

export interface TaskProps {
  /** Immutable: a task never moves workspace. */
  organizationId: OrganizationId;
  /** Always set; a task with no project is filed under the Unassigned one. */
  projectId: ProjectId;
  /** One of the project's milestones, or none. The database refuses a milestone of another project. */
  milestoneId: string | null;
  status: TaskStatus;
  /** Its place in the column (`task-rank.policy.ts`); empty until the repository places it. */
  rank: string;
  title: string;
  notes: string;
  /** A calendar day, `YYYY-MM-DD`, read in the viewer's timezone. */
  dueDate: string | null;
  /** `HH:MM`; only with a due date. */
  dueTime: string | null;
  /** The day it is on To do from, until it is done; apart from when it is due. */
  focusDate: string | null;
  /**
   * Taken off To do by its person: off every day's list, its due date
   * included, until it gets a TODO day again or its due date changes.
   */
  offTodo: boolean;
  /** How much it matters, or null for none; never moves it on the board. */
  priority: TaskPriority | null;
  /** When it last moved to Done; cleared when it leaves. */
  completedAt: Date | null;
  /** Why it waits on a person, or null; Done clears it. */
  blockedReason: string | null;
  blockedAt: Date | null;
  /** Goes up on every write; this is the one it was read at. */
  version: number;
  /** The `Idempotency-Key` of the create that made it. */
  idempotencyKey: string | null;
  createdByUserId: UserId | null;
  /** Who made it: its person, or an agent working for them. */
  origin: TaskOrigin;
  /**
   * When its person took it up; null while a task an agent made waits in the
   * Inbox. A task the person made is taken up when it is made.
   */
  triagedAt: Date | null;
  /** The sessions on the task, oldest first. */
  sessions: TaskSessionLink[];
}

export interface CreateTaskProps {
  organizationId: OrganizationId;
  projectId: ProjectId;
  milestoneId: string | null;
  status: TaskStatus;
  title: string;
  notes?: string;
  dueDate?: string | null;
  dueTime?: string | null;
  focusDate?: string | null;
  priority?: TaskPriority | null;
  createdByUserId: UserId;
  actor: PlanActor;
  /** Who made it, as the request came in: an agent's waits for its person. */
  origin: TaskOrigin;
  idempotencyKey?: string | null;
  now: Date;
}

/** What a person may change on the task itself; absent leaves a field, `null` clears it. */
export interface TaskEdit {
  title?: string;
  notes?: string;
  dueDate?: string | null;
  dueTime?: string | null;
  focusDate?: string | null;
  /** `true` takes it off To do; a new TODO day or due date puts it back. */
  offTodo?: boolean;
  priority?: TaskPriority | null;
}

/**
 * A task on Plan's board: work a person
 * asks for, in one of four columns, under a project and maybe one of its milestones. It
 * starts sessions or links existing ones, and attaching one is the only thing that
 * moves it on its own.
 */
export class TaskEntity extends AggregateRoot<TaskProps, TaskId> {
  /**
   * Where it was filed when it was read. Its milestone moving or going refiles
   * the row without moving its version on, so an edit is held to this as well.
   */
  readonly filingRead = { projectId: this.props.projectId, milestoneId: this.props.milestoneId };
  private actor: PlanActor | null = null;
  private expected: number | null = null;
  private changes: PlanChange[] = [];
  /** The column before this write's first placement, so a retried placement logs once. */
  private statusAtFirstPlace: TaskStatus | null = null;
  private placeChange: PlanChange | null = null;

  static create(create: CreateEntityProps<TaskProps, TaskId>): TaskEntity {
    return new TaskEntity(create);
  }

  static createNew(props: CreateTaskProps): TaskEntity {
    const { now } = props;
    const task = new TaskEntity({
      id: newId(),
      props: {
        organizationId: props.organizationId,
        projectId: props.projectId,
        milestoneId: props.milestoneId,
        status: props.status,
        rank: '',
        title: props.title.trim(),
        notes: props.notes ?? '',
        dueDate: props.dueDate ?? null,
        dueTime: props.dueDate ? (props.dueTime ?? null) : null,
        focusDate: props.focusDate ?? null,
        offTodo: false,
        priority: props.priority ?? null,
        completedAt: props.status === 'done' ? now : null,
        blockedReason: null,
        blockedAt: null,
        version: 1,
        idempotencyKey: props.idempotencyKey ?? null,
        createdByUserId: props.createdByUserId,
        origin: props.origin,
        triagedAt: props.origin === 'person' ? now : null,
        sessions: [],
      },
    });
    task.validate();
    task.actingAs(props.actor);
    task.record('created', {}, now);
    if (task.props.focusDate !== null) {
      task.recordFocus({ focusDate: null, offTodo: false }, now);
    }
    if (props.status === 'done') task.record('completed', {}, now);
    task.touched('created');
    return task;
  }

  /** Who the changes that follow are by. Every write names one. */
  actingAs(actor: PlanActor): this {
    this.actor = actor;
    return this;
  }

  /**
   * The version the writer read, when it names one: the write then lands only
   * while the row still holds it (`TASKS_008` otherwise).
   */
  expectVersion(version: number | null | undefined): this {
    this.expected = version ?? null;
    return this;
  }

  get expectedVersion(): number | null {
    return this.expected;
  }

  /**
   * The changes to log, oldest first. The repository writes them in the write's
   * transaction and clears them once it commits, so a retried transaction
   * writes them again.
   */
  get changesToLog(): readonly PlanChange[] {
    return this.changes;
  }

  clearChanges(): void {
    this.changes = [];
  }

  /**
   * One event per change it logs, for whoever follows its project or
   * milestone. Built from the log when the
   * write stages it, so a placement retried after a rank race raises what
   * it logs and nothing it replaced.
   */
  activityEvents(): TaskActivityLoggedDomainEvent[] {
    // A TODO day is the person's own planning: no follower is woken by it.
    return this.changes.flatMap((change) => {
      if (change.kind === 'focused') return [];
      const activity = taskActivityOf(change, this.props.status);
      return [
        new TaskActivityLoggedDomainEvent({
          aggregateId: this.id,
          organizationId: this.props.organizationId,
          projectId: change.projectId,
          milestoneId: change.milestoneId,
          title: this.props.title,
          actor: change.actor,
          ...activity,
          reason: `A task was ${activity.kind.replace('_', ' ')}; owed to those following its project`,
        }),
      ];
    });
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get projectId(): ProjectId {
    return this.props.projectId;
  }
  get milestoneId(): string | null {
    return this.props.milestoneId;
  }
  get status(): TaskStatus {
    return this.props.status;
  }
  get rank(): string {
    return this.props.rank;
  }
  get title(): string {
    return this.props.title;
  }
  get notes(): string {
    return this.props.notes;
  }
  get dueDate(): string | null {
    return this.props.dueDate;
  }
  get dueTime(): string | null {
    return this.props.dueTime;
  }
  get focusDate(): string | null {
    return this.props.focusDate;
  }
  get offTodo(): boolean {
    return this.props.offTodo;
  }
  get priority(): TaskPriority | null {
    return this.props.priority;
  }
  get completedAt(): Date | null {
    return this.props.completedAt;
  }
  get blockedReason(): string | null {
    return this.props.blockedReason;
  }
  get blockedAt(): Date | null {
    return this.props.blockedAt;
  }
  get version(): number {
    return this.props.version;
  }
  get idempotencyKey(): string | null {
    return this.props.idempotencyKey;
  }
  get createdByUserId(): UserId | null {
    return this.props.createdByUserId;
  }
  get origin(): TaskOrigin {
    return this.props.origin;
  }
  get triagedAt(): Date | null {
    return this.props.triagedAt;
  }

  /**
   * Its person took up a task an agent made: gave it a TODO day, started or
   * linked a session on it, or
   * dismissed it from the Inbox. Only the person's own request counts; an
   * agent's write leaves it waiting. Taken up once, it stays so.
   */
  triage(by: TaskOrigin, now: Date): void {
    if (by !== 'person' || this.props.triagedAt !== null) return;
    this.props.triagedAt = now;
    this.setUpdatedAt(now);
    this.touched('updated');
  }
  /** A copy: links change through {@link attach} and the repository's unlink. */
  get sessions(): TaskSessionLink[] {
    return this.props.sessions.map((link) => ({ ...link }));
  }

  edit(changes: TaskEdit, now: Date): void {
    const due = { dueDate: this.props.dueDate, dueTime: this.props.dueTime };
    const focus = { focusDate: this.props.focusDate, offTodo: this.props.offTodo };
    if (changes.title !== undefined) this.props.title = changes.title.trim();
    if (changes.notes !== undefined) this.props.notes = changes.notes;
    if (changes.dueDate !== undefined) {
      this.props.dueDate = changes.dueDate;
      // A time without its day would be a time of no day in particular.
      if (changes.dueDate === null) this.props.dueTime = null;
    }
    if (changes.dueTime !== undefined) this.props.dueTime = changes.dueTime;
    if (changes.focusDate !== undefined) this.props.focusDate = changes.focusDate;
    if (changes.priority !== undefined) this.props.priority = changes.priority;
    const rescheduled = due.dueDate !== this.props.dueDate || due.dueTime !== this.props.dueTime;
    this.props.offTodo = offTodoAfterEdit({
      current: this.props.offTodo,
      offTodo: changes.offTodo,
      focusDate: changes.focusDate,
      dueDateBefore: due.dueDate,
      dueDateAfter: this.props.dueDate,
    });
    this.setUpdatedAt(now);
    this.validate();
    if (rescheduled) {
      const to = { dueDate: this.props.dueDate, dueTime: this.props.dueTime };
      this.record('rescheduled', { from: due, to }, now);
    }
    if (focus.focusDate !== this.props.focusDate || focus.offTodo !== this.props.offTodo) {
      this.recordFocus(focus, now);
    }
    this.touched('updated');
  }

  /** File under a project and one of its milestones, or none. The caller resolved both. */
  file(projectId: ProjectId, milestoneId: string | null, now: Date): void {
    const from = { projectId: this.props.projectId, milestoneId: this.props.milestoneId };
    this.props.projectId = projectId;
    this.props.milestoneId = milestoneId;
    this.setUpdatedAt(now);
    if (from.projectId !== projectId || from.milestoneId !== milestoneId) {
      this.record('reassigned', { from, to: { projectId, milestoneId } }, now);
    }
    this.touched('updated');
  }

  /**
   * Mark the task blocked and say why, or unblock it with `null`. A Done task
   * is not blocked: there is nothing left to wait for.
   */
  block(reason: string | null, now: Date): void {
    const next = reason === null || this.props.status === 'done' ? null : reason.trim();
    const previous = this.props.blockedReason;
    if (next === previous) return;
    this.props.blockedReason = next;
    this.props.blockedAt = next === null ? null : now;
    this.setUpdatedAt(now);
    this.validate();
    if (next === null) this.record('unblocked', {}, now);
    else this.record('blocked', { reason: next }, now);
    this.touched('updated');
  }

  /**
   * Put the task in a column at a key the repository chose. Into Done it is
   * completed and unblocked; out of Done, reopened; between the other columns
   * the status change is logged. A reorder within a column logs nothing.
   */
  place(status: TaskStatus, rank: string, now: Date): void {
    this.statusAtFirstPlace ??= this.props.status;
    const from = this.statusAtFirstPlace;
    this.syncPlace(status, rank, now);
    if (status === 'done') {
      this.props.blockedReason = null;
      this.props.blockedAt = null;
    }
    // A placement retried after losing a rank race replaces the change it logged.
    if (this.placeChange) this.changes = this.changes.filter((c) => c !== this.placeChange);
    this.placeChange = null;
    if (from !== status) {
      if (status === 'done') this.record('completed', { from }, now);
      else if (from === 'done') this.record('reopened', { to: status }, now);
      else this.record('status_changed', { from, to: status }, now);
      this.placeChange = this.changes[this.changes.length - 1] ?? null;
    }
    this.touched(this.isNew ? 'created' : 'updated');
  }

  /**
   * Take the place the row holds now, read under a lock: a correction of what
   * this instance was loaded with, not a change of its own, so nothing is logged.
   */
  syncPlace(status: TaskStatus, rank: string, now: Date): void {
    if (status === 'done' && this.props.status !== 'done') this.props.completedAt = now;
    if (status !== 'done') this.props.completedAt = null;
    this.props.status = status;
    this.props.rank = rank;
    this.setUpdatedAt(now);
    this.validate();
  }

  /** Take a session off the task; the repository removes the link. */
  detach(): void {
    this.touched('updated');
  }

  /** The task is being deleted. Its sessions are their own and stay. */
  remove(now: Date): void {
    this.record('deleted', {}, now);
    this.touched('deleted');
  }

  private get isNew(): boolean {
    return this.domainEvents.some(
      (event) => event instanceof TaskChangedDomainEvent && event.change === 'created',
    );
  }

  /**
   * Its TODO day or its place on To do moved, from `before`: what lets a past
   * day's list be rebuilt, since the row keeps only the latest.
   */
  private recordFocus(before: { focusDate: string | null; offTodo: boolean }, now: Date): void {
    const payload: PlanFocusedPayload = {
      from: before.focusDate,
      to: this.props.focusDate,
      wasOffTodo: before.offTodo,
      offTodo: this.props.offTodo,
    };
    this.record('focused', { ...payload }, now);
  }

  private record(kind: PlanTaskEventKind, payload: Record<string, unknown>, now: Date): void {
    if (!this.actor) {
      throw new ArgumentNotProvidedException('A change to a task names who made it');
    }
    this.changes.push({
      kind,
      projectId: this.props.projectId,
      milestoneId: this.props.milestoneId,
      actor: this.actor,
      payload,
      occurredAt: now,
    });
  }

  /** One change event per write, however many fields it touched. */
  private touched(change: PlanWriteKind): void {
    const pending = this.domainEvents.find(
      (event): event is TaskChangedDomainEvent => event instanceof TaskChangedDomainEvent,
    );
    if (pending && (pending.change === 'created' || pending.change === change)) return;
    this.addEvent(
      new TaskChangedDomainEvent({
        aggregateId: this.id,
        organizationId: this.props.organizationId,
        change,
        reason: `A task was ${change}`,
      }),
    );
  }

  /**
   * The attach rule, shared by Start and Link existing: a session moves a task that
   * has not started to In progress, but only while it is still where the person saw
   * it when they clicked. A drag made after the click wins.
   */
  startsWorkOnAttach(seenStatus: TaskStatus): boolean {
    return TASK_STATUSES_BEFORE_WORK.includes(seenStatus) && this.props.status === seenStatus;
  }

  /** Record a session on the task. Linking one twice records it once. */
  attach(link: TaskSessionLink, now: Date): void {
    if (this.props.sessions.some((existing) => existing.sessionId === link.sessionId)) return;
    this.props.sessions.push({ ...link });
    this.record('session_linked', { sessionId: link.sessionId, origin: link.origin }, now);
    this.touched('updated');
    this.addEvent(
      new TaskSessionLinkedDomainEvent({
        aggregateId: this.id,
        organizationId: this.props.organizationId,
        sessionId: link.sessionId,
        origin: link.origin,
        reason: 'A session was attached to a task',
      }),
    );
  }

  public validate(): void {
    if (!this.props.organizationId) {
      throw new ArgumentNotProvidedException('A task must belong to an organization');
    }
    if (!this.props.projectId) {
      throw new ArgumentNotProvidedException('A task is always filed under a project');
    }
    if (!this.props.title || this.props.title.length > TASK_TITLE_MAX) {
      throw new ArgumentInvalidException(`A task's title is 1 to ${TASK_TITLE_MAX} characters`);
    }
    if (this.props.notes.length > TASK_NOTES_MAX) {
      throw new ArgumentInvalidException(`A task's notes are at most ${TASK_NOTES_MAX} characters`);
    }
    if (this.props.dueTime && !this.props.dueDate) {
      throw new ArgumentInvalidException('A due time needs a due date');
    }
    if (
      this.props.blockedReason !== null &&
      this.props.blockedReason.length > TASK_BLOCKED_REASON_MAX
    ) {
      throw new ArgumentInvalidException(
        `A blocked reason is at most ${TASK_BLOCKED_REASON_MAX} characters`,
      );
    }
    if (this.props.origin === 'person' && this.props.triagedAt === null) {
      throw new ArgumentInvalidException('A task its person made is taken up when it is made');
    }
    if (this.props.rank && !isRank(this.props.rank)) {
      throw new ArgumentInvalidException('A task rank is a fractional key');
    }
  }
}
