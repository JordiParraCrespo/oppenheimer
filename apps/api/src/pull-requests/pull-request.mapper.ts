import { Injectable } from '@nestjs/common';
import type {
  PullRequestSnapshot,
  WorkspaceRepository,
} from '../github/application/pull-requests/pull-request-access.port';
import { installationIdOf } from '../github/domain/repository-address.policy';
import type {
  GithubPullRequestFile,
  GithubReviewComment,
  GithubTimelineItem,
} from '../github/infrastructure/github-pulls.port';
import { decideLane, foldersOf } from './domain/pull-request-lane.policy';
import {
  authorKindOf,
  hasConflicts,
  latestVerdicts,
  type MergeBlocker,
  type MergeFacts,
  mergeBlocker,
  mergeGates,
  scopeOf,
  waitingSecondsOf,
} from './domain/pull-request-merge.policy';
import { reviewerStates } from './domain/pull-request-reviewer.policy';
import type {
  PullRequestActivityItemDto,
  PullRequestCommentDto,
  PullRequestDetailResponseDto,
  PullRequestFileDto,
  PullRequestReviewerDto,
  PullRequestRowDto,
  WatchedRepositoryDto,
} from './dtos/pull-request.response.dto';

/**
 * One pull request as the Pull requests area answers it (its row, detail,
 * files, comments and activity) and a watched repository, built from GitHub's
 * snapshots and the domain's policies. Pure: no DI, no I/O.
 */
@Injectable()
export class PullRequestMapper {
  toRow(snapshot: PullRequestSnapshot, viewerLogin: string | null, now: Date): PullRequestRowDto {
    const { pull, repository } = snapshot;
    const decision = decideLane(snapshot.files.value, pull.additions, pull.deletions);
    return {
      installationId: installationIdOf(repository),
      githubRepoId: repository.githubRepoId,
      repository: repository.fullName,
      number: pull.number,
      title: pull.title,
      author: pull.authorLogin,
      authorKind: authorKindOf(pull.headRef),
      headRef: pull.headRef,
      headSha: pull.headSha,
      scope: scopeOf(pull, viewerLogin),
      lane: decision.lane,
      laneReason: decision.reason,
      additions: pull.additions,
      deletions: pull.deletions,
      checks: snapshot.checks.value?.state ?? 'unavailable',
      checksRefusal: snapshot.checks.refusal,
      unread: [
        ...(snapshot.files.refusal ? (['files'] as const) : []),
        ...(snapshot.reviews.refusal ? (['reviews'] as const) : []),
      ],
      mergeable: !hasConflicts(pull),
      blocker: this.blockerOf(snapshot),
      waitingSeconds: waitingSecondsOf(new Date(pull.createdAt), now),
      draft: pull.draft,
      htmlUrl: pull.htmlUrl,
    };
  }

  toDetail(
    snapshot: PullRequestSnapshot,
    viewerLogin: string | null,
    now: Date,
  ): Omit<PullRequestDetailResponseDto, 'ciFindings'> {
    const { pull } = snapshot;
    const gates = mergeGates(this.factsOf(snapshot));
    return {
      ...this.toRow(snapshot, viewerLogin, now),
      body: pull.body,
      baseRef: pull.baseRef,
      fromFork: pull.fromFork,
      state: pull.merged ? 'merged' : pull.state,
      changedFiles: pull.changedFiles,
      folders: foldersOf(snapshot.files.value ?? []),
      checkCounts: snapshot.checks.value
        ? { ...snapshot.checks.value, failing: snapshot.checks.value.failing ?? [] }
        : { state: 'unavailable', total: 0, passed: 0, failed: 0, pending: 0, failing: [] },
      gates: (['checks', 'conflicts', 'merge'] as const).map((id) => ({
        id,
        state: gates[id],
      })),
      reviewers: this.reviewersOf(snapshot),
      viewerLogin,
    };
  }

  toFile(file: GithubPullRequestFile): PullRequestFileDto {
    return {
      path: file.path,
      previousPath: file.previousPath,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      patch: file.patch,
    };
  }

  toComment(comment: GithubReviewComment): PullRequestCommentDto {
    return {
      id: comment.id,
      path: comment.path,
      line: comment.line,
      side: comment.side,
      body: comment.body,
      author: comment.login,
      authorIsInsider: comment.insider,
      createdAt: comment.createdAt,
    };
  }

  toActivity(item: GithubTimelineItem): PullRequestActivityItemDto {
    return {
      id: item.id,
      kind: item.kind,
      author: item.login,
      authorIsInsider: item.kind === 'comment' || item.kind === 'review' ? item.insider : null,
      at: item.at,
      body: item.kind === 'commit' ? item.message : item.kind === 'event' ? null : item.body,
      state: item.kind === 'review' ? item.state : null,
      sha: item.kind === 'commit' ? item.sha : null,
      event: item.kind === 'event' ? item.event : null,
      subject: item.kind === 'event' ? item.subject : null,
    };
  }

  toWatch(repository: WorkspaceRepository, watching: boolean): WatchedRepositoryDto {
    return {
      installationId: installationIdOf(repository),
      githubRepoId: repository.githubRepoId,
      fullName: repository.fullName,
      private: repository.private,
      watching,
    };
  }

  /** What holds the pull request: the queue, the detail and the waiting breakdown name the same thing. */
  blockerOf(snapshot: PullRequestSnapshot): MergeBlocker | null {
    return mergeBlocker(this.factsOf(snapshot));
  }

  private factsOf(snapshot: PullRequestSnapshot): MergeFacts {
    const { pull } = snapshot;
    return {
      draft: pull.draft,
      merged: pull.merged,
      state: pull.state,
      mergeable: pull.mergeable,
      mergeableState: pull.mergeableState,
      checks: snapshot.checks.value?.state ?? 'unavailable',
      verdicts: latestVerdicts(snapshot.reviews.value ?? [], pull.authorLogin),
    };
  }

  private reviewersOf(snapshot: PullRequestSnapshot): PullRequestReviewerDto[] {
    const { pull } = snapshot;
    return reviewerStates(
      snapshot.reviews.value ?? [],
      pull.authorLogin,
      pull.requestedReviewers,
    ).map(({ login, state }) => ({ login, state }));
  }
}
