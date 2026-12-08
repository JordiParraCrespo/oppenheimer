import type { AccessScope } from '@oppenheimer/backend-authz';
import type { CiFindingEntity } from '../domain/ci-finding.entity';
import type { CiDiagnosisTally } from '../domain/pull-request-analytics.policy';

/** A pull request's head, as its findings are filed: its repository's id, its number and the commit. */
export interface CiFindingHead {
  githubRepoId: number;
  number: number;
  headSha: string;
}

/** A span of time over some repositories, by GitHub's id as a decimal string. */
export interface CiFindingWindow {
  from: Date;
  to: Date;
  githubRepoIds: readonly string[];
}

/** What failing checks came to, filed by the workspace's pull request heads. */
export interface CiFindingRepositoryPort {
  /**
   * Files the findings, in one write: each replaces the one already filed
   * for its check on its commit, keeping that row's id.
   */
  record(findings: readonly CiFindingEntity[]): Promise<void>;
  /** A head's findings in the caller's workspace, by check. */
  findForHead(scope: AccessScope, head: CiFindingHead): Promise<CiFindingEntity[]>;
  /**
   * The workspace's findings first filed in the window, counted by check,
   * flake verdict and relation. A second look keeps the first one's time, so
   * a diagnosis counts in the period it was first made.
   */
  tallyIn(scope: AccessScope, window: CiFindingWindow): Promise<CiDiagnosisTally[]>;
  /** The `limit` findings filed last in the window, newest first. */
  latestIn(scope: AccessScope, window: CiFindingWindow, limit: number): Promise<CiFindingEntity[]>;
}
