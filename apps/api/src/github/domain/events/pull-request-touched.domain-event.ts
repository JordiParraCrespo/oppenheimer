import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';

/** What a webhook says of a repository's pull requests: one closed, some changed, or a commit's status did. */
export type PullRequestTouchKind = 'closed' | 'changed' | 'head';

/** What moved on a pull request that changed. */
export type PullRequestMove = 'pull' | 'review' | 'checks';

/**
 * Raised when a verified webhook says a repository's pull requests moved
 * (`pullRequestTouchOf`): which ones, or the head commit a status names, and
 * whether one closed with GitHub's `updated_at` on it. It names no workspace:
 * GitHub's repository id is the same for every workspace that watches it, and
 * each one reads it again with its own credential.
 */
export class PullRequestTouchedDomainEvent extends DomainEvent {
  readonly githubRepoId: number;
  readonly kind: PullRequestTouchKind;
  readonly numbers: number[];
  /** What moved on them, for how long the read that follows waits. */
  readonly moved: PullRequestMove | null;
  readonly headSha: string | null;
  /** GitHub's `updated_at` on a pull request that closed. */
  readonly updatedAt: string | null;

  constructor(props: DomainEventProps<PullRequestTouchedDomainEvent>) {
    super(props);
    this.githubRepoId = props.githubRepoId;
    this.kind = props.kind;
    this.numbers = props.numbers;
    this.moved = props.moved;
    this.headSha = props.headSha;
    this.updatedAt = props.updatedAt;
  }
}
