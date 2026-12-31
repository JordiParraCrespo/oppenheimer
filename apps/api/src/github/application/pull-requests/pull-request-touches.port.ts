import type { PullRequestTouchedDomainEvent } from '../../domain/events/pull-request-touched.domain-event';

/** Tells the rest of the API that a webhook moved a repository's pull requests. */
export interface PullRequestTouchesPort {
  /** Resolves once the event is kept, so a restart does not lose it. */
  announce(event: PullRequestTouchedDomainEvent): Promise<void>;
}
