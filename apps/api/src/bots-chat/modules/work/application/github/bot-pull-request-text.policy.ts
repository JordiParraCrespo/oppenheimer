import { Duration } from '@oppenheimer/backend-core';
import type { GithubListRead } from '../../../../../github/infrastructure/github-app.port';
import {
  type BotToolCallContext,
  describeToolFailure,
} from '../../../../application/tools/bot-tool.factory';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { cut } from '../../../../domain/tools/bot-tool-text.policy';
import { BODY_MAX, TITLE_MAX, UNTRUSTED_NOTE, untrusted } from './bot-github-text.policy';

/** How much of what broke a check, as an investigation found it, an answer shows. */
const CI_ROOT_CAUSE_MAX = 200;
/** How much of what a failing check says of itself an answer shows. */
const CHECK_SUMMARY_MAX = 300;

/**
 * A pull request as the model reads it: its line in a queue, and one read
 * whole with its checks, what was already found of them, and its files. The
 * views are what a tool writes of the pull-requests queries' answers. Pure.
 */

/** A queue row as `FindPullRequestsQuery` answers it, the part a tool writes. */
export interface PullRequestRowView {
  installationId: string;
  githubRepoId: number;
  repository: string;
  number: number;
  title: string;
  author: string;
  authorKind: 'session' | 'person';
  headRef: string;
  scope: string;
  lane: string;
  additions: number;
  deletions: number;
  checks: string;
  blocker: string | null;
  waitingSeconds: number;
  draft: boolean;
}

export interface PullRequestQueueView {
  data: PullRequestRowView[];
  meta: { total: number };
  scopes: { mine: number; requested: number; watching: number };
  viewerLogin: string | null;
  unreadable: { what: string; refusal: string }[];
  syncing: boolean;
}

/** One pull request as `FindPullRequestQuery` answers it. */
export interface PullRequestDetailView extends PullRequestRowView {
  body: string;
  baseRef: string;
  headSha: string;
  fromFork: boolean;
  state: 'open' | 'merged' | 'closed';
  changedFiles: number;
  folders: string[];
  checkCounts: {
    state: string;
    total: number;
    passed: number;
    failed: number;
    pending: number;
    failing: { name: string; url: string | null; title: string | null; summary: string | null }[];
  };
  gates: { id: string; state: string }[];
  reviewers: { login: string; state: string }[];
  mergeable: boolean;
  htmlUrl: string;
  ciFindings: {
    check: string;
    relation: string;
    flake: string;
    action: string;
    confidence: string;
    rootCause: string;
  }[];
}

export interface PullRequestFileView {
  path: string;
  previousPath: string | null;
  status: string;
  additions: number;
  deletions: number;
}

/** The most pull requests one `list_pull_requests` call returns. */
export const PULL_REQUESTS_LIMIT_MAX = 30;
/** How many of a pull request's files `get_pull_request` shows. */
export const FILES_SHOWN = 30;

export function describePullRequestRow(row: PullRequestRowView): string {
  const parts = [
    `installation ${row.installationId}`,
    `repo ${row.githubRepoId} ${row.repository}`,
    `by ${row.author}${row.authorKind === 'session' ? ' (a session)' : ''}`,
    `branch ${row.headRef}`,
    `lane ${row.lane}`,
    `checks ${row.checks}`,
    row.blocker ? `held by ${row.blocker}` : 'ready to merge',
    `+${row.additions} -${row.deletions}`,
    `waiting ${formatWait(row.waitingSeconds)}`,
  ];
  if (row.draft) parts.push('draft');
  return `#${row.number} "${cut(row.title, TITLE_MAX)}" [${parts.join('; ')}]`;
}

export function describePullRequest(pull: PullRequestDetailView): string[] {
  const checks = pull.checkCounts;
  const reviewers = pull.reviewers.length
    ? pull.reviewers.map((reviewer) => `${reviewer.login} ${reviewer.state}`).join(', ')
    : 'none';
  const lines = [
    promptText('github/tools.pull-request-header', {
      number: String(pull.number),
      repository: pull.repository,
      installationId: pull.installationId,
      githubRepoId: String(pull.githubRepoId),
    }),
    `- title (${UNTRUSTED_NOTE}): "${cut(pull.title, TITLE_MAX)}"`,
    `- state: ${pull.state}${pull.draft ? ', draft' : ''}`,
    `- author: ${pull.author}${pull.authorKind === 'session' ? ' (a session)' : ''}`,
    `- branches: ${pull.headRef} into ${pull.baseRef}${pull.fromFork ? ' (from a fork)' : ''}; head ${pull.headSha}`,
    `- size: ${pull.changedFiles} files, +${pull.additions} -${pull.deletions}; lane ${pull.lane}`,
    promptText('github/tools.pull-request-checks', {
      state: checks.state,
      passed: String(checks.passed),
      failed: String(checks.failed),
      pending: String(checks.pending),
      total: String(checks.total),
    }),
    `- reviewers: ${reviewers}`,
    `- held by: ${pull.blocker ?? 'nothing, it can merge'}${pull.mergeable ? '' : '; conflicts with the base'}`,
    `- gates: ${pull.gates.map((gate) => `${gate.id} ${gate.state}`).join(', ') || 'none'}`,
    `- link: ${pull.htmlUrl}`,
  ];
  const body = pull.body.trim();
  lines.push(
    body
      ? `- description (${UNTRUSTED_NOTE}):\n${untrusted(cut(body, BODY_MAX))}`
      : '- description: none',
  );
  lines.push(...describeFailingChecks(checks.failing));
  lines.push(...describeCiFindings(pull.ciFindings));
  return lines;
}

/**
 * What failing checks on this head were already found to be
 * (`record_ci_findings`), so a look is not repeated. A finding's check name
 * and cause can repeat what a check printed, so they come back fenced too.
 */
function describeCiFindings(findings: PullRequestDetailView['ciFindings']): string[] {
  if (findings.length === 0) return [];
  const rows = findings.map(
    (finding) =>
      `- ${finding.check}: ${finding.relation}, ${finding.flake}, ${finding.action} (${finding.confidence}). ${cut(finding.rootCause, CI_ROOT_CAUSE_MAX)}`,
  );
  return [
    promptText('github/tools.describe-ci-findings', { untrustedNote: UNTRUSTED_NOTE }),
    untrusted(rows.join('\n')),
  ];
}

/**
 * The checks that failed on the head, each with what it said and where its
 * log is: what an investigation of CI starts from (`record_ci_findings`).
 * Their names and words are the CI's, so they come back fenced.
 */
function describeFailingChecks(failing: PullRequestDetailView['checkCounts']['failing']): string[] {
  if (failing.length === 0) return [];
  const rows = failing.map((check) =>
    [
      `- ${check.name}${check.title ? `: ${check.title}` : ''}`,
      check.url ? `  log: ${check.url}` : null,
      check.summary
        ? `  summary: ${cut(check.summary.replace(/\s+/g, ' '), CHECK_SUMMARY_MAX)}`
        : null,
    ]
      .filter(Boolean)
      .join('\n'),
  );
  return [`Failing checks (${UNTRUSTED_NOTE}):`, untrusted(rows.join('\n'))];
}

export function describeFiles(
  files: PromiseSettledResult<GithubListRead<PullRequestFileView>>,
  context: BotToolCallContext,
): string[] {
  if (files.status === 'rejected') {
    return [`Files: could not be read. ${describeToolFailure(files.reason, context)}`];
  }
  const { items, stoppedShort } = files.value;
  if (items.length === 0) return ['Files: none changed.'];
  const shown = items.slice(0, FILES_SHOWN).map((file) => {
    const renamed = file.previousPath ? ` (from ${file.previousPath})` : '';
    return `- ${file.status} ${file.path}${renamed} +${file.additions} -${file.deletions}`;
  });
  const more =
    items.length > FILES_SHOWN
      ? [
          promptText('github/tools.describe-files', {
            filesShown: String(FILES_SHOWN),
            valueCount: String(items.length),
          }),
        ]
      : [];
  const unread = stoppedShort
    ? [promptText('github/tools.files-cut-short', { read: String(items.length) })]
    : [];
  return [`Files (${items.length}):`, ...shown, ...more, ...unread];
}

const HOUR_SECONDS = Duration.hours(1).toSeconds();
const DAY_SECONDS = Duration.days(1).toSeconds();

export function formatWait(seconds: number): string {
  if (seconds < HOUR_SECONDS) return `${Math.max(1, Math.round(seconds / 60))} min`;
  if (seconds < DAY_SECONDS) return `${Math.round(seconds / HOUR_SECONDS)} h`;
  return `${Math.round(seconds / DAY_SECONDS)} d`;
}
