import type { GithubEventType } from '@oppenheimer/shared/automations';
import { recordOf, textOf } from '@oppenheimer/shared/json';
import {
  EXTERNAL_CONTEXT_BODY_MAX,
  type ExternalEvent,
  type ExternalEventContext,
  type InboundDelivery,
} from '../../inbound-events/domain/external-event.types';
import type { GithubLabeler } from '../domain/github-event-actor.policy';

/**
 * GitHub webhook deliveries → the trigger catalog's events.
 *
 * Pure: a delivery always normalizes the same way, which is what makes the
 * hub's re-processing safe. Each mapping below is the frames' description of
 * the event, as GitHub delivers it:
 *
 * | Catalog         | GitHub                                                        |
 * |-----------------|---------------------------------------------------------------|
 * | `pr_opened`     | `pull_request` `opened` (not a draft), `ready_for_review`      |
 * | `pr_draft`      | `pull_request` `opened` as a draft, `converted_to_draft`       |
 * | `pr_sync`       | `pull_request` `synchronize`                                   |
 * | `pr_merged`     | `pull_request` `closed` with `merged: true`                    |
 * | `comment`       | `issue_comment` / `pull_request_review_comment` `created`      |
 * | `mention`       | any of those, or a submitted review, whose body mentions us    |
 * | `push`          | `push` to a branch, not a tag and not a branch deletion        |
 * | `issue_labeled` | `issues` / `pull_request` `labeled`, one event per label       |
 * | `check_failed`  | `check_suite` completed failing, or a `status` failure/error   |
 * | `check_passed`  | `check_suite` completed `success` (statuses: failures only)    |
 * | `review`        | `pull_request_review` `submitted`, whatever its state          |
 * | `issue_opened`  | `issues` `opened` (reopened is a different action)             |
 * | `release`       | `release` `published`, pre-releases excluded                   |
 *
 * `check_suite` rather than `check_run`: one suite per app per commit, where a
 * workflow with twenty jobs is twenty runs — "Check failed" would otherwise
 * start twenty sessions for one red commit.
 *
 * It filters nobody out by who acted: it keeps what GitHub says of them, the
 * author's `authorAssociation` and who added a label (`labeledBy`), and
 * `githubEventByInsider` decides what a stranger's event may start.
 */
export const GITHUB_WEBHOOK_EVENTS = [
  'pull_request',
  'issues',
  'issue_comment',
  'pull_request_review',
  'pull_request_review_comment',
  'push',
  'check_suite',
  'status',
  'release',
] as const;

export interface GithubNormalizerOptions {
  /** The App's slug: its bot is `<slug>[bot]`, and its events are our own. */
  appSlug?: string;
  /** The handle a mention names, without the `@`. */
  mentionHandle: string;
}

type Json = Record<string, unknown>;

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function capped(value: unknown): string | undefined {
  const text = textOf(value);
  if (!text) return undefined;
  if (text.length <= EXTERNAL_CONTEXT_BODY_MAX) return text;
  return `${text.slice(0, EXTERNAL_CONTEXT_BODY_MAX)}\n[truncated; read the full text with gh]`;
}

function dateOf(...candidates: unknown[]): Date | null {
  for (const candidate of candidates) {
    const text = textOf(candidate);
    if (!text) continue;
    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return null;
}

/** GitHub's `author_association` word (`OWNER`, `NONE`…), or null when there is none. */
function association(value: unknown): string | null {
  const text = textOf(value);
  return text && /^[A-Z_]{1,32}$/.test(text) ? text : null;
}

/**
 * Who added a label: the item's own author (an issue form applies its labels
 * as the author), an app, or another person, which takes triage access.
 */
function labelerOf(sender: Json, item: Json): GithubLabeler {
  const login = textOf(sender.login);
  if (sender.type === 'Bot') return 'app';
  if (!login || login === textOf(recordOf(item.user).login)) return 'author';
  return 'person';
}

function branchOfRef(ref: unknown): string | null {
  const text = textOf(ref);
  return text?.startsWith('refs/heads/') ? text.slice('refs/heads/'.length) : null;
}

export function isOwnAppActor(sender: Json, options: GithubNormalizerOptions): boolean {
  if (!options.appSlug) return false;
  return sender.type === 'Bot' && sender.login === `${options.appSlug}[bot]`;
}

export function mentions(body: unknown, handle: string): boolean {
  const text = textOf(body);
  if (!text || !handle) return false;
  const escaped = handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\w/])@${escaped}(?![\\w-])`, 'i').test(text);
}

export function normalizeGithubDelivery(
  delivery: Pick<InboundDelivery, 'deliveryId' | 'eventName' | 'payload' | 'receivedAt'>,
  options: GithubNormalizerOptions,
): ExternalEvent[] {
  const payload = delivery.payload;
  const repository = recordOf(payload.repository);
  const repoId = num(repository.id);
  const repoName = textOf(repository.full_name);
  if (repoId === null || !repoName) return [];
  const sender = recordOf(payload.sender);
  const action = textOf(payload.action);

  const make = (
    type: GithubEventType,
    attributes: ExternalEvent['attributes'],
    context: ExternalEventContext,
    occurredAt: Date | null,
    suffix = '',
  ): ExternalEvent => ({
    source: 'github',
    type,
    externalId: `${delivery.deliveryId}:${type}${suffix}`,
    subject: { kind: 'repository', ref: String(repoId), name: repoName },
    actor: {
      login: textOf(sender.login),
      isOwnApp: isOwnAppActor(sender, options),
      id: num(sender.id) === null ? null : String(num(sender.id)),
    },
    attributes,
    context: { repository: repoName, ...context },
    occurredAt: occurredAt ?? delivery.receivedAt,
    schemaVersion: 1,
  });

  switch (delivery.eventName) {
    case 'pull_request':
      return pullRequestEvents(payload, action, make);
    case 'issues':
      return issueEvents(payload, action, make);
    case 'issue_comment':
    case 'pull_request_review_comment':
      return commentEvents(payload, action, options, make);
    case 'pull_request_review':
      return reviewEvents(payload, action, options, make);
    case 'push':
      return pushEvents(payload, make);
    case 'check_suite':
      return checkSuiteEvents(payload, action, make);
    case 'status':
      return statusEvents(payload, make);
    case 'release':
      return releaseEvents(payload, action, make);
    default:
      return [];
  }
}

type Make = (
  type: GithubEventType,
  attributes: ExternalEvent['attributes'],
  context: ExternalEventContext,
  occurredAt: Date | null,
  suffix?: string,
) => ExternalEvent;

function pullRequestParts(pr: Json) {
  const base = recordOf(pr.base);
  const head = recordOf(pr.head);
  const headRepo = recordOf(head.repo);
  const baseRepo = recordOf(base.repo);
  const number = num(pr.number);
  const fork =
    Boolean(headRepo.fork) ||
    (textOf(headRepo.full_name) ?? '') !== (textOf(baseRepo.full_name) ?? '');
  return {
    attributes: {
      isPullRequest: true,
      baseBranch: textOf(base.ref),
      branch: textOf(head.ref),
      number,
      headSha: textOf(head.sha),
      draft: Boolean(pr.draft),
      fork,
      // `fork` is also true inside a repository that is itself a fork; the
      // head's id says whether the branch lives in another repository.
      headRepoId: num(headRepo.id),
      authorAssociation: association(pr.author_association),
    },
    context: {
      ref: number === null ? undefined : `#${number}`,
      title: capped(pr.title),
      body: capped(pr.body),
      url: textOf(pr.html_url) ?? undefined,
      author: textOf(recordOf(pr.user).login) ?? undefined,
      baseBranch: textOf(base.ref) ?? undefined,
      headBranch: textOf(head.ref) ?? undefined,
    } satisfies ExternalEventContext,
  };
}

function pullRequestEvents(payload: Json, action: string | null, make: Make): ExternalEvent[] {
  const pr = recordOf(payload.pull_request);
  const { attributes, context } = pullRequestParts(pr);
  switch (action) {
    case 'opened':
      return [
        make(pr.draft ? 'pr_draft' : 'pr_opened', attributes, context, dateOf(pr.created_at)),
      ];
    case 'ready_for_review':
      return [make('pr_opened', attributes, context, dateOf(pr.updated_at))];
    case 'converted_to_draft':
      return [make('pr_draft', attributes, context, dateOf(pr.updated_at))];
    case 'synchronize':
      return [make('pr_sync', attributes, context, dateOf(pr.updated_at))];
    case 'closed':
      return pr.merged ? [make('pr_merged', attributes, context, dateOf(pr.merged_at))] : [];
    case 'labeled': {
      const label = textOf(recordOf(payload.label).name);
      if (!label) return [];
      return [
        make(
          'issue_labeled',
          { ...attributes, label, labeledBy: labelerOf(recordOf(payload.sender), pr) },
          { ...context, label },
          dateOf(pr.updated_at),
          `:${label}`,
        ),
      ];
    }
    default:
      return [];
  }
}

function issueParts(issue: Json) {
  const number = num(issue.number);
  return {
    attributes: {
      number,
      isPullRequest: issue.pull_request !== undefined,
      authorAssociation: association(issue.author_association),
    },
    context: {
      ref: number === null ? undefined : `#${number}`,
      title: capped(issue.title),
      body: capped(issue.body),
      url: textOf(issue.html_url) ?? undefined,
      author: textOf(recordOf(issue.user).login) ?? undefined,
    } satisfies ExternalEventContext,
  };
}

function issueEvents(payload: Json, action: string | null, make: Make): ExternalEvent[] {
  const issue = recordOf(payload.issue);
  const { attributes, context } = issueParts(issue);
  if (action === 'opened')
    return [make('issue_opened', attributes, context, dateOf(issue.created_at))];
  if (action === 'labeled') {
    const label = textOf(recordOf(payload.label).name);
    if (!label) return [];
    return [
      make(
        'issue_labeled',
        { ...attributes, label, labeledBy: labelerOf(recordOf(payload.sender), issue) },
        { ...context, label },
        dateOf(issue.updated_at),
        `:${label}`,
      ),
    ];
  }
  return [];
}

function commentEvents(
  payload: Json,
  action: string | null,
  options: GithubNormalizerOptions,
  make: Make,
): ExternalEvent[] {
  if (action !== 'created') return [];
  const comment = recordOf(payload.comment);
  const parent = recordOf(payload.issue ?? payload.pull_request);
  const number = num(parent.number);
  const context: ExternalEventContext = {
    ref: number === null ? undefined : `#${number}`,
    title: capped(parent.title),
    body: capped(comment.body),
    url: textOf(comment.html_url) ?? undefined,
    author: textOf(recordOf(comment.user).login) ?? undefined,
  };
  // A line comment's parent is a pull request; a conversation comment's is an
  // issue, which is a pull request's when GitHub links one.
  const isPullRequest = payload.pull_request !== undefined || parent.pull_request !== undefined;
  const attributes = {
    number,
    commentId: num(comment.id),
    isPullRequest,
    authorAssociation: association(comment.author_association),
  };
  const at = dateOf(comment.created_at);
  const events = [make('comment', attributes, context, at)];
  if (mentions(comment.body, options.mentionHandle)) {
    events.push(make('mention', attributes, context, at));
  }
  return events;
}

function reviewEvents(
  payload: Json,
  action: string | null,
  options: GithubNormalizerOptions,
  make: Make,
): ExternalEvent[] {
  if (action !== 'submitted') return [];
  const review = recordOf(payload.review);
  const pr = recordOf(payload.pull_request);
  const parts = pullRequestParts(pr);
  const { context } = parts;
  // The review's author is who acted, not the pull request's.
  const attributes = {
    ...parts.attributes,
    authorAssociation: association(review.author_association),
  };
  const reviewContext = {
    ...context,
    body: capped(review.body),
    url: textOf(review.html_url) ?? context.url,
    author: textOf(recordOf(review.user).login) ?? context.author,
  };
  const at = dateOf(review.submitted_at);
  const events = [
    make(
      'review',
      {
        ...attributes,
        state: textOf(review.state)?.toLowerCase() ?? null,
        reviewId: num(review.id),
      },
      reviewContext,
      at,
      `:${num(review.id) ?? ''}`,
    ),
  ];
  if (mentions(review.body, options.mentionHandle)) {
    events.push(make('mention', attributes, reviewContext, at));
  }
  return events;
}

function pushEvents(payload: Json, make: Make): ExternalEvent[] {
  if (payload.deleted === true) return [];
  const branch = branchOfRef(payload.ref);
  if (!branch) return []; // a tag
  const head = recordOf(payload.head_commit);
  const after = textOf(payload.after);
  const commits = Array.isArray(payload.commits) ? payload.commits.length : 0;
  return [
    make(
      'push',
      { branch, headSha: after, commits, forced: Boolean(payload.forced) },
      {
        ref: after ? after.slice(0, 7) : undefined,
        title: capped(head.message),
        url: textOf(payload.compare) ?? undefined,
        author: textOf(recordOf(payload.pusher).name) ?? undefined,
        branch,
      },
      dateOf(head.timestamp),
    ),
  ];
}

const FAILING_CONCLUSIONS = new Set(['failure', 'timed_out', 'action_required', 'startup_failure']);

function checkSuiteEvents(payload: Json, action: string | null, make: Make): ExternalEvent[] {
  if (action !== 'completed') return [];
  const suite = recordOf(payload.check_suite);
  const conclusion = textOf(suite.conclusion);
  const passed = conclusion === 'success';
  if (!conclusion || (!passed && !FAILING_CONCLUSIONS.has(conclusion))) return [];
  const branch = textOf(suite.head_branch);
  const app = recordOf(suite.app);
  const pulls = Array.isArray(suite.pull_requests) ? suite.pull_requests.map(recordOf) : [];
  const number = pulls.length > 0 ? num(pulls[0].number) : null;
  const headSha = textOf(suite.head_sha);
  return [
    make(
      passed ? 'check_passed' : 'check_failed',
      { branch, headSha, conclusion, number, check: textOf(app.name) },
      {
        ref: textOf(app.name) ?? (headSha ? headSha.slice(0, 7) : undefined),
        title: `${textOf(app.name) ?? 'A check'} ${conclusion.replace('_', ' ')} on ${branch ?? headSha ?? 'a commit'}`,
        url: textOf(suite.url) ?? undefined,
        branch: branch ?? undefined,
        pullRequest: number === null ? undefined : `#${number}`,
      },
      dateOf(suite.updated_at),
      `:${textOf(suite.id) ?? num(suite.id) ?? ''}`,
    ),
  ];
}

function statusEvents(payload: Json, make: Make): ExternalEvent[] {
  const state = textOf(payload.state);
  if (state !== 'failure' && state !== 'error') return [];
  const branches = Array.isArray(payload.branches) ? payload.branches.map(recordOf) : [];
  const branch = branches.length > 0 ? textOf(branches[0].name) : null;
  const sha = textOf(payload.sha);
  const contextName = textOf(payload.context);
  return [
    make(
      'check_failed',
      { branch, headSha: sha, conclusion: state, number: null, check: contextName },
      {
        ref: contextName ?? (sha ? sha.slice(0, 7) : undefined),
        title: capped(payload.description) ?? `${contextName ?? 'A status'} ${state}`,
        url: textOf(payload.target_url) ?? undefined,
        branch: branch ?? undefined,
      },
      dateOf(payload.updated_at, payload.created_at),
      `:${contextName ?? ''}`,
    ),
  ];
}

function releaseEvents(payload: Json, action: string | null, make: Make): ExternalEvent[] {
  if (action !== 'published') return [];
  const release = recordOf(payload.release);
  if (release.prerelease === true) return [];
  const tag = textOf(release.tag_name);
  return [
    make(
      'release',
      { tag },
      {
        ref: tag ?? undefined,
        title: capped(release.name) ?? tag ?? undefined,
        body: capped(release.body),
        url: textOf(release.html_url) ?? undefined,
        author: textOf(recordOf(release.author).login) ?? undefined,
      },
      dateOf(release.published_at),
    ),
  ];
}
