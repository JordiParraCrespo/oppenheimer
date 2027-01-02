import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId, SessionId } from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';

/** The threshold the previous release hard-coded, which its replicas still apply. */
const PREVIOUS_RELEASE_UNATTENDED_AFTER = Duration.minutes(30);

/**
 * Raised when a committed write puts a live session into a quiet period whose
 * unattended check has not been scheduled yet (or resets an existing quiet
 * period to a newer activity epoch). The handler stages a delayed job on
 * `session-idle-checks` for `quietSince` plus the deployment's threshold.
 */
export class SessionIdleCheckScheduledDomainEvent extends DomainEvent<SessionId> {
  readonly organizationId: OrganizationId;
  readonly activitySeq: number;
  /** When the quiet period began: the session's last conversation activity. */
  readonly quietSince: string;
  /**
   * Kept for one release, for a replica still running the handler that reads
   * only `dueAt`. It is the due time that release computes (`quietSince` plus
   * its fixed 30 minutes): its check handler treats any earlier run as clock
   * skew and adds the whole gap again, so a check due sooner would land near
   * an hour. A new worker that runs this check emits on the spot, late.
   */
  readonly dueAt: string;

  constructor(props: Omit<DomainEventProps<SessionIdleCheckScheduledDomainEvent>, 'dueAt'>) {
    super(props);
    this.organizationId = props.organizationId;
    this.activitySeq = props.activitySeq;
    this.quietSince = props.quietSince;
    this.dueAt = Time.fromDate(new Date(props.quietSince))
      .add(PREVIOUS_RELEASE_UNATTENDED_AFTER)
      .toISOString();
  }
}
