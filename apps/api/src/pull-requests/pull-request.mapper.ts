import { Injectable } from '@nestjs/common';
import type {
  PullRequestAnalyticsRange,
  PullRequestLane,
  PullRequestQueueName,
} from '@oppenheimer/shared';
import type {
  ClosedPullRequestSnapshot,
  PullRequestRead,
  PullRequestSnapshot,
  RepositoryPulls,
  WorkspaceRepository,
} from '../github/application/pull-request-access.port';
import { addressKeyOf, installationIdOf } from '../github/domain/repository-address.policy';
import type {
  GithubPullRequestFile,
  GithubPullRequestSummary,
  GithubReviewComment,
  GithubTimelineItem,
} from '../github/infrastructure/github-pulls.port';
import type { ReviewSessionRow } from './database/review-session.repository.port';
import {
  type AnalyticsWindow,
  barOf,
  barsOf,
  bucketOf,
  hoursBetween,
  median,
  periodOf,
} from './domain/pull-request-analytics.policy';
import { decideLane } from './domain/pull-request-lane.policy';
import {
  isSessionBranch,
  latestVerdicts,
  type MergeBlocker,
  type MergeFacts,
  mergeBlocker,
  mergeGates,
  scopeOf,
} from './domain/pull-request-merge.policy';
import type {
  PullRequestActivityItemDto,
  PullRequestCommentDto,
  PullRequestDetailResponseDto,
  PullRequestFileDto,
  PullRequestQueueResponseDto,
  PullRequestReviewerDto,
  PullRequestRowDto,
  UnreadableRepositoryDto,
  WatchedRepositoryDto,
} from './dtos/pull-request.response.dto';
import type {
  PullRequestAnalyticsProjectDto,
  PullRequestAnalyticsResponseDto,
} from './dtos/pull-request-analytics.response.dto';

/** The period as GitHub's own answers draw it; what our own rows add is the kept analytics mapper's. */
export type LivePullRequestAnalytics = Omit<
  PullRequestAnalyticsResponseDto,
  'ci' | 'agentFunnel' | 'reviewSessions'
>;

import type { ReviewSessionDto } from './dtos/review-session.response.dto';

const LANES: PullRequestLane[] = ['deep', 'medium', 'quick'];

/**
 * Every shape the Pull requests area answers, built from GitHub's snapshots and
 * the domain's policies. Pure: no DI, no I/O.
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
      authorKind: isSessionBranch(pull.headRef) ? 'session' : 'person',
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
      mergeable: pull.mergeable !== false && pull.mergeableState !== 'dirty',
      blocker: mergeBlocker(this.factsOf(snapshot)),
      waitingSeconds: Math.max(
        0,
        Math.round((now.getTime() - new Date(pull.createdAt).getTime()) / 1000),
      ),
      draft: pull.draft,
      htmlUrl: pull.htmlUrl,
    };
  }

  toQueue(
    rows: PullRequestRowDto[],
    scope: PullRequestQueueName,
    viewerLogin: string | null,
    reads: RepositoryPulls<PullRequestSnapshot>[],
  ): PullRequestQueueResponseDto {
    const items = (scope === 'all' ? [...rows] : rows.filter((row) => row.scope === scope)).sort(
      queueOrder,
    );
    const count = (predicate: (row: PullRequestRowDto) => boolean) =>
      items.filter(predicate).length;
    return {
      items,
      scopes: {
        all: rows.length,
        mine: rows.filter((row) => row.scope === 'mine').length,
        requested: rows.filter((row) => row.scope === 'requested').length,
        watching: rows.filter((row) => row.scope === 'watching').length,
      },
      lanes: {
        deep: count((r) => r.lane === 'deep'),
        medium: count((r) => r.lane === 'medium'),
        quick: count((r) => r.lane === 'quick'),
      },
      readyToMerge: count((row) => row.blocker === null),
      withConflicts: count((row) => row.blocker === 'conflicts'),
      oldestWaitingSeconds: items.length
        ? Math.max(...items.map((row) => row.waitingSeconds))
        : null,
      viewerLogin,
      // This read left pull requests for the next one, so there are more rows
      // to come: the client polls while that holds.
      filling: reads.some((read) => read.deferred > 0),
      unreadable: this.toUnreadable(reads),
    };
  }

  /**
   * Every gap the reads left, with GitHub's own refusal, once per part and
   * refusal — deliberately not per repository. One toast says what
   * GitHub did, so a second repository refusing the same part the same way
   * adds nothing a reader could act on, and naming the repository would put
   * it in the browser's persisted cache.
   */
  toUnreadable(reads: RepositoryPulls<PullRequestRead>[]): UnreadableRepositoryDto[] {
    const gaps = new Map<string, UnreadableRepositoryDto>();
    for (const read of reads) {
      for (const gap of read.gaps) {
        const entry = { what: gap.what, refusal: gap.refusal };
        gaps.set(`${entry.what}|${entry.refusal}`, entry);
      }
    }
    return [...gaps.values()];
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

  toReviewSession(row: ReviewSessionRow): ReviewSessionDto {
    return {
      sessionId: row.sessionId,
      installationId: row.installationId,
      githubRepoId: row.githubRepoId,
      number: row.number,
      repository: row.repository,
      title: row.title,
      headRef: row.headRef,
      hostId: row.hostId,
      state: row.state,
      createdAt: row.createdAt.toISOString(),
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

  /** A period over no repository: nothing was read, so nothing is missing. */
  toEmptyAnalytics(input: {
    range: PullRequestAnalyticsRange;
    window: AnalyticsWindow;
    now: Date;
    project: PullRequestAnalyticsProjectDto | null;
  }): LivePullRequestAnalytics {
    return this.toAnalytics({
      ...input,
      open: [],
      closed: [],
      counted: [],
      viewerLogin: null,
      complete: true,
      unreadable: [],
    });
  }

  toAnalytics(input: {
    range: PullRequestAnalyticsRange;
    window: AnalyticsWindow;
    open: PullRequestSnapshot[];
    closed: ClosedPullRequestSnapshot[];
    /** Every pull request the window holds, as its listing gave it: what the figures count. */
    counted: GithubPullRequestSummary[];
    viewerLogin: string | null;
    now: Date;
    complete: boolean;
    unreadable: UnreadableRepositoryDto[];
    /** The project the read was narrowed to, counted; absent for every watched repository. */
    project?: PullRequestAnalyticsProjectDto | null;
  }): LivePullRequestAnalytics {
    const { window, viewerLogin, now } = input;
    const all = dedupe([...input.open, ...input.closed]);
    // A figure counts listings, not snapshots: a pull request this read had no
    // budget to fill is still one that was opened or merged, and the numbers
    // must not move with how much of it we happened to read. The
    // medians and the lane mix below stay on what was read, and deepen.
    const everyPull = dedupePulls([...all.map((s) => s.pull), ...input.counted]);
    const figure = (at: (pull: GithubPullRequestSummary) => string | null) => ({
      value: everyPull.filter((pull) => periodOf(at(pull), window) === 'current').length,
      previous: everyPull.filter((pull) => periodOf(at(pull), window) === 'previous').length,
    });
    // What only a read can answer — who reviewed, and when — is counted over
    // what was read, and grows as later views fill more.
    const readFigure = (at: (s: PullRequestRead) => string | null) => ({
      value: all.filter((s) => periodOf(at(s), window) === 'current').length,
      previous: all.filter((s) => periodOf(at(s), window) === 'previous').length,
    });
    // Unread reviews count in neither review figure: GitHub saying no is not nobody reviewing.
    const reviewedAt = (s: PullRequestRead) =>
      viewerLogin
        ? (s.reviews.value?.find((r) => r.login === viewerLogin && r.submittedAt)?.submittedAt ??
          null)
        : null;
    const firstReviewHours = (s: PullRequestRead) => {
      if (!s.reviews.value) return null;
      const first = s.reviews.value
        .filter((r) => r.login !== s.pull.authorLogin && r.submittedAt)
        .map((r) => r.submittedAt as string)
        .sort()[0];
      return first ? hoursBetween(s.pull.createdAt, first) : null;
    };
    const medianOf = (
      filter: (s: PullRequestRead) => boolean,
      measure: (s: PullRequestRead) => number | null,
      at: (s: PullRequestRead) => string | null,
    ) => {
      const values = (period: 'current' | 'previous') =>
        all
          .filter((s) => filter(s) && periodOf(at(s), window) === period)
          .map(measure)
          .filter((v): v is number => v !== null);
      return { value: median(values('current')), previous: median(values('previous')) };
    };
    const created = (pull: GithubPullRequestSummary) => pull.createdAt;
    const merged = (pull: GithubPullRequestSummary) => pull.mergedAt;
    const createdOf = (s: PullRequestRead) => s.pull.createdAt;
    const mergedOf = (s: PullRequestRead) => s.pull.mergedAt;
    // One bar per day, or per week over a quarter, as the artboard draws it.
    const bucket = bucketOf(input.range);
    const barOfMoment = (at: string) => barOf(at, window, bucket);
    // Each bar counts this period only, the same test the headline figures use,
    // so the bars sum to them. Over a quarter the first bar is the Monday of
    // the week the window opens in, which is usually before `from`: without
    // this, every pull request opened in the previous period's tail counted in
    // the current quarter's first bar and the chart disagreed with the figure
    // above it.
    const inPeriod = (at: string | null) => at !== null && periodOf(at, window) === 'current';
    const days = barsOf(window, bucket).map((date) => ({
      date,
      created: everyPull.filter(
        (pull) => inPeriod(pull.createdAt) && barOfMoment(pull.createdAt) === date,
      ).length,
      merged: everyPull.filter(
        (pull) => inPeriod(pull.mergedAt) && barOfMoment(pull.mergedAt as string) === date,
      ).length,
    }));
    // The lane mix counts only pull requests whose files were read: a guessed lane would skew it.
    const laneOf = (s: PullRequestRead) =>
      s.files.value ? decideLane(s.files.value, s.pull.additions, s.pull.deletions).lane : null;
    const waiting = new Map<MergeBlocker, number[]>();
    for (const s of input.open) {
      const blocker = mergeBlocker(this.factsOf(s));
      if (!blocker) continue;
      waiting.set(blocker, [...(waiting.get(blocker) ?? []), hoursBetween(s.pull.createdAt, now)]);
    }

    return {
      range: input.range,
      from: window.from.toISOString(),
      to: window.to.toISOString(),
      created: figure(created),
      merged: figure(merged),
      reviewedByYou: readFigure(reviewedAt),
      waitForReview: medianOf(() => true, firstReviewHours, createdOf),
      waitForReviewAgents: medianOf(
        (s) => isSessionBranch(s.pull.headRef),
        firstReviewHours,
        createdOf,
      ),
      waitForReviewPeople: medianOf(
        (s) => !isSessionBranch(s.pull.headRef),
        firstReviewHours,
        createdOf,
      ),
      timeToMerge: medianOf(
        (s) => s.pull.mergedAt !== null,
        (s) => hoursBetween(s.pull.createdAt, s.pull.mergedAt as string),
        mergedOf,
      ),
      days,
      bucket,
      lanes: LANES.map((lane) => ({
        lane,
        value: all.filter(
          (s) => laneOf(s) === lane && periodOf(s.pull.mergedAt, window) === 'current',
        ).length,
        previous: all.filter(
          (s) => laneOf(s) === lane && periodOf(s.pull.mergedAt, window) === 'previous',
        ).length,
      })),
      waiting: [...waiting.entries()]
        .map(([reason, hours]) => ({ reason, value: hours.length, medianHours: median(hours) }))
        .sort((a, b) => b.value - a.value),
      complete: input.complete,
      unreadable: input.unreadable,
      project: input.project ?? null,
    };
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
    const reviewed = new Map<string, PullRequestReviewerDto['state']>();
    for (const review of snapshot.reviews.value ?? []) {
      if (review.login === snapshot.pull.authorLogin) continue;
      const state =
        review.state === 'APPROVED'
          ? 'approved'
          : review.state === 'CHANGES_REQUESTED'
            ? 'changes_requested'
            : review.state === 'COMMENTED'
              ? 'commented'
              : null;
      if (state && !(state === 'commented' && reviewed.has(review.login)))
        reviewed.set(review.login, state);
    }
    for (const login of snapshot.pull.requestedReviewers) reviewed.set(login, 'requested');
    return [...reviewed.entries()].map(([login, state]) => ({ login, state }));
  }
}

/** The queue's one order: the deepest reading first, and within a lane the longest wait. */
function queueOrder(a: PullRequestRowDto, b: PullRequestRowDto): number {
  return LANES.indexOf(a.lane) - LANES.indexOf(b.lane) || b.waitingSeconds - a.waitingSeconds;
}

/** Top-level directories, most-touched first; a file at the root counts as `/`. */
function foldersOf(paths: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const path of paths) {
    const folder = path.includes('/') ? `${path.split('/')[0]}/` : '/';
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([folder]) => folder);
}

function dedupe<T extends PullRequestRead>(snapshots: T[]): T[] {
  const seen = new Map<string, T>();
  for (const s of snapshots) seen.set(`${addressKeyOf(s.repository)}:${s.pull.number}`, s);
  return [...seen.values()];
}

/**
 * The same pull request reached twice — once as a snapshot's own detail, once
 * as a listing row — is one pull request. Keyed by the html URL, which names
 * the repository and the number without either being carried separately.
 */
function dedupePulls(pulls: GithubPullRequestSummary[]): GithubPullRequestSummary[] {
  const seen = new Map<string, GithubPullRequestSummary>();
  for (const pull of pulls) seen.set(pull.htmlUrl, pull);
  return [...seen.values()];
}
