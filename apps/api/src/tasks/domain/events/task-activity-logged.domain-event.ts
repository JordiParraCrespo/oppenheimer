import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId, ProjectId, TaskId, TaskStatus } from '@oppenheimer/shared';
import type { PlanActor } from '../plan-change.types';
import type { TaskActivityKind } from '../task-activity.policy';

/**
 * Plan logged a change to a task: one event per `plan_event` row, staged in
 * the same transaction, for whoever follows the task's project or milestone
 * (bots). It carries what a follower is told
 * and nothing of the task's notes.
 */
export class TaskActivityLoggedDomainEvent extends DomainEvent<TaskId> {
  readonly organizationId: OrganizationId;
  readonly kind: TaskActivityKind;
  /** Where the task is filed after the change. */
  readonly projectId: ProjectId;
  readonly milestoneId: string | null;
  /** Where it was filed before, for a `reassigned`; null otherwise. */
  readonly previous: { projectId: ProjectId; milestoneId: string | null } | null;
  readonly title: string;
  readonly from: TaskStatus | null;
  readonly to: TaskStatus | null;
  readonly actor: PlanActor;

  constructor(props: DomainEventProps<TaskActivityLoggedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.kind = props.kind;
    this.projectId = props.projectId;
    this.milestoneId = props.milestoneId;
    this.previous = props.previous;
    this.title = props.title;
    this.from = props.from;
    this.to = props.to;
    this.actor = props.actor;
  }
}
