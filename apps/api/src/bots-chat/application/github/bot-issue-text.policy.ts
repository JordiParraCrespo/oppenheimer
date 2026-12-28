import type { GithubListRead } from '../../../github/infrastructure/github-app.port';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { cut, formatToolTime } from '../../domain/tools/bot-tool-text.policy';
import { type BotToolCallContext, describeToolFailure } from '../tools/bot-tool.factory';
import {
  BODY_MAX,
  COMMENT_MAX,
  TITLE_MAX,
  UNTRUSTED_NOTE,
  untrusted,
} from './bot-github-text.policy';

/**
 * An issue as the model reads it: its line in a list, one read whole, and its
 * latest comments. The views are what a tool writes of the GitHub queries'
 * answers. Pure.
 */

/** An issue as `FindIssuesQuery` and `FindIssueQuery` answer it, the part a tool writes. */
export interface IssueView {
  number: number;
  title: string;
  htmlUrl: string;
  state: 'open' | 'closed';
  stateReason: string | null;
  authorLogin: string;
  body: string;
  labels: string[];
  assignees: string[];
  comments: number;
  createdAt: string;
  updatedAt: string;
}

export interface IssueCommentView {
  login: string;
  body: string;
  createdAt: string;
}

/** The most issues one `list_issues` call returns. */
export const ISSUES_LIMIT_MAX = 50;
export const ISSUE_COMMENTS_SHOWN = 10;

export function describeIssueRow(issue: IssueView, context: BotToolCallContext): string {
  const parts = [
    issue.state === 'closed'
      ? `closed${issue.stateReason ? ` (${issue.stateReason})` : ''}`
      : 'open',
    `by ${issue.authorLogin}`,
    `updated ${formatToolTime(issue.updatedAt, context.timeZone)}`,
    `${issue.comments} comments`,
  ];
  if (issue.labels.length) parts.push(`labels ${issue.labels.join(', ')}`);
  if (issue.assignees.length) parts.push(`assigned to ${issue.assignees.join(', ')}`);
  return `#${issue.number} "${cut(issue.title, TITLE_MAX)}" [${parts.join('; ')}]`;
}

export function describeIssue(
  repository: { fullName: string; installationId: string; githubRepoId: number },
  issue: IssueView,
  context: BotToolCallContext,
): string[] {
  const body = issue.body.trim();
  return [
    `Issue #${issue.number} in ${repository.fullName} (installation ${repository.installationId}, repo ${repository.githubRepoId})`,
    `- title (${UNTRUSTED_NOTE}): "${cut(issue.title, TITLE_MAX)}"`,
    `- state: ${issue.state}${issue.stateReason ? ` (${issue.stateReason})` : ''}`,
    `- author: ${issue.authorLogin}; opened ${formatToolTime(issue.createdAt, context.timeZone)}, updated ${formatToolTime(issue.updatedAt, context.timeZone)}`,
    `- labels: ${issue.labels.join(', ') || 'none'}`,
    `- assignees: ${issue.assignees.join(', ') || 'none'}`,
    `- link: ${issue.htmlUrl}`,
    body
      ? `- description (${UNTRUSTED_NOTE}):\n${untrusted(cut(body, BODY_MAX))}`
      : '- description: none',
  ];
}

export function describeIssueComments(
  comments: PromiseSettledResult<GithubListRead<IssueCommentView>>,
  context: BotToolCallContext,
): string[] {
  if (comments.status === 'rejected') {
    return [
      promptText('github/tools.issue-comments-unread', {
        describeToolFailure: describeToolFailure(comments.reason),
      }),
    ];
  }
  const { items, stoppedShort } = comments.value;
  if (items.length === 0) return ['Comments: none yet.'];
  const latest = items.slice(-ISSUE_COMMENTS_SHOWN);
  const entries = latest.map(
    (comment) =>
      `[${formatToolTime(comment.createdAt, context.timeZone)}] ${comment.login}: ${cut(comment.body, COMMENT_MAX)}`,
  );
  const more = stoppedShort
    ? [promptText('github/tools.issue-comments-cut-short', { read: String(items.length) })]
    : items.length > latest.length
      ? [
          promptText('github/tools.issue-comments-latest-shown', {
            latestCount: String(latest.length),
            valueCount: String(items.length),
          }),
        ]
      : [];
  return [`Comments (${UNTRUSTED_NOTE}):\n${untrusted(entries.join('\n'))}`, ...more];
}
