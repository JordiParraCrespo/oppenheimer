import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd';

/**
 * Raised when a committed write puts a live session into a quiet period whose
 * unattended check has not been scheduled yet (or resets an existing quiet
 * period to a newer activity epoch). The handler stages a delayed job on
 * `session-idle-checks` for `quietSince` plus the deployment's threshold.
 */
export class SessionIdleCheckScheduledDomainEvent extends DomainEvent {
  readonly organizationId: string;
  readonly activitySeq: number;
  /** When the quiet period began: the session's last conversation activity. */
  readonly quietSince: string;
  /**
   * Kept for one release, for a replica still running the handler that reads
   * only `dueAt`: always `quietSince`, so that handler stages a check that runs
   * at once and is rescheduled for the real due time, instead of none.
   */
  readonly dueAt: string;

  constructor(props: Omit<DomainEventProps<SessionIdleCheckScheduledDomainEvent>, 'dueAt'>) {
    super(props);
    this.organizationId = props.organizationId;
    this.activitySeq = props.activitySeq;
    this.quietSince = props.quietSince;
    this.dueAt = props.quietSince;
  }
}
