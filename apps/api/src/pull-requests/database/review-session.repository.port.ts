import type { AccessScope } from '@oppenheimer/backend-authz';
import type { KeysetCursor, KeysetPage } from '@oppenheimer/backend-ddd';
import type { SessionId } from '@oppenheimer/shared';

/** The pull request a review session reviews, as it was when it started. */
export interface ReviewSessionLink {
  sessionId: SessionId;
  installationId: string;
  githubRepoId: number;
  number: number;
  repository: string;
  title: string;
  headRef: string;
}

/** A review session as the GitHub tab counts it: what it reviewed, and when it started. */
export interface ReviewSessionStart extends ReviewSessionLink {
  createdAt: Date;
}

/** The caller's own review sessions; every read and write is narrowed to the scope's person. */
export interface ReviewSessionRepositoryPort {
  /** Idempotent on the session: a retried start finds its link in place. */
  link(scope: AccessScope, link: ReviewSessionLink): Promise<void>;
  /**
   * The ones started in the window on these repositories (GitHub's ids as
   * decimal strings), newest first, open or not: `limit` of them after
   * `after`, and the cursor of the next batch (`null` after the last).
   */
  startedIn(
    scope: AccessScope,
    window: { from: Date; to: Date; githubRepoIds: readonly string[] },
    batch: { limit: number; after: KeysetCursor | null },
  ): Promise<KeysetPage<ReviewSessionStart>>;
}
