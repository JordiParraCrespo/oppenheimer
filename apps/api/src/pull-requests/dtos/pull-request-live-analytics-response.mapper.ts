import { Injectable } from '@nestjs/common';
import type { PullRequestAnalyticsRange, PullRequestLane } from '@oppenheimer/shared';
import type {
  ClosedPullRequestSnapshot,
  PullRequestRead,
  PullRequestSnapshot,
  RepositoryPulls,
} from '../../github/application/pull-requests/pull-request-access.port';
import { addressKeyOf } from '../../github/domain/repository-address.policy';
import type { GithubPullRequestSummary } from '../../github/infrastructure/github-pulls.port';
import { blockerOf } from '../application/merge-facts.factory';
import {
  type AnalyticsWindow,
  bucketOf,
  reviewWaitOf,
  timeToMergeOf,
} from '../domain/pull-request-analytics.policy';
import {
  chartBarsOf,
  countedOnce,
  laneMixOf,
  periodFigureOf,
  viewerReviewedAt,
  waitingMixOf,
} from '../domain/pull-request-figures.policy';
import { decideLane } from '../domain/pull-request-lane.policy';
import type { UnreadableRepositoryDto } from './pull-request.response.dto';
import type {
  PullRequestAnalyticsProjectDto,
  PullRequestAnalyticsResponseDto,
} from './pull-request-analytics.response.dto';
import type { KeptPullRequestAnalytics } from './pull-request-kept-analytics-response.mapper';

/** The period as GitHub's own answers draw it; what our own rows add is the kept analytics mapper's. */
export type LivePullRequestAnalytics = Omit<
  PullRequestAnalyticsResponseDto,
  'ci' | 'agentFunnel' | 'reviewSessions'
>;

/**
 * The GitHub tab's figures from what GitHub answers: which facts of each
 * snapshot and listing row a figure counts. What a figure is, the domain
 * decides; what we keep ourselves is `PullRequestKeptAnalyticsResponseMapper`'s.
 */
@Injectable()
export class PullRequestLiveAnalyticsResponseMapper {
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

  /** The whole answer: what GitHub said of the period, and beside it what we keep. */
  toResponse(
    live: LivePullRequestAnalytics,
    kept: KeptPullRequestAnalytics,
  ): PullRequestAnalyticsResponseDto {
    return { ...live, ...kept };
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
    const bucket = bucketOf(input.range);
    const read = countedOnce<PullRequestRead>(
      [...input.open, ...input.closed],
      (s) => `${addressKeyOf(s.repository)}:${s.pull.number}`,
    );
    // A figure counts listings, not snapshots: a pull request this read had no
    // budget to fill is still one that was opened or merged, and the numbers
    // must not move with how much of it we happened to read. The review
    // figures, the medians and the lane mix stay on what was read, and deepen.
    const listed = countedOnce(
      [...read.map((s) => s.pull), ...input.counted],
      (pull) => pull.htmlUrl,
    );
    const reviewFacts = read.map((s) => ({
      createdAt: s.pull.createdAt,
      authorLogin: s.pull.authorLogin,
      headRef: s.pull.headRef,
      reviews: s.reviews.value,
    }));

    return {
      range: input.range,
      from: window.from.toISOString(),
      to: window.to.toISOString(),
      created: periodFigureOf(
        listed.map((pull) => pull.createdAt),
        window,
      ),
      merged: periodFigureOf(
        listed.map((pull) => pull.mergedAt),
        window,
      ),
      reviewedByYou: periodFigureOf(
        read.map((s) => viewerReviewedAt(s.reviews.value, viewerLogin)),
        window,
      ),
      waitForReview: reviewWaitOf(reviewFacts, window, 'all'),
      waitForReviewAgents: reviewWaitOf(reviewFacts, window, 'agents'),
      waitForReviewPeople: reviewWaitOf(reviewFacts, window, 'people'),
      timeToMerge: timeToMergeOf(
        read.map((s) => s.pull),
        window,
      ),
      days: chartBarsOf(listed, window, bucket),
      bucket,
      lanes: laneMixOf(
        read.map((s) => ({ lane: this.readLaneOf(s), mergedAt: s.pull.mergedAt })),
        window,
      ),
      waiting: waitingMixOf(
        input.open.map((s) => ({
          blocker: blockerOf(s),
          createdAt: s.pull.createdAt,
        })),
        now,
      ),
      complete: input.complete,
      unreadable: input.unreadable,
      project: input.project ?? null,
    };
  }

  /** Null when GitHub did not give the files: `decideLane` would answer from the size alone. */
  private readLaneOf({ files, pull }: PullRequestRead): PullRequestLane | null {
    return files.value ? decideLane(files.value, pull.additions, pull.deletions).lane : null;
  }
}
