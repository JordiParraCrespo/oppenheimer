import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { cut, formatToolTime } from '../../domain/tools/bot-tool-text.policy';
import { type BotToolCallContext, describeToolFailure } from '../tools/bot-tool.factory';
import { COMMENT_MAX, UNTRUSTED_NOTE, untrusted } from './bot-github-text.policy';

/**
 * What was said on a pull request, as the model reads it: the latest
 * comments, reviews, pushes and events, and the comments on its lines, each
 * naming who wrote it and whether they are part of the repository. Pure.
 */

export interface PullRequestActivityView {
  kind: 'comment' | 'commit' | 'review' | 'event';
  author: string;
  /** Whether a comment's or a review's author is part of the repository; null when not known. */
  authorIsInsider?: boolean | null;
  at: string;
  body: string | null;
  state: string | null;
  sha: string | null;
  event: string | null;
  subject: string | null;
}

export interface PullRequestCommentView {
  path: string;
  line: number | null;
  body: string;
  author: string;
  authorIsInsider?: boolean | null;
  createdAt: string;
}

/** How many entries and line comments `get_pull_request` shows, the latest. */
export const ACTIVITY_SHOWN = 10;
export const LINE_COMMENTS_SHOWN = 10;

/**
 * Who wrote a comment or a review, as the model reads it: a collaborator is
 * part of the repository; anyone else wrote from outside it, and their words
 * are the ones a prompt injection would come in, so the tag says so.
 */
export function authorTag(author: string, insider: boolean | null | undefined): string {
  if (insider === true) return `${author} (collaborator)`;
  if (insider === false) return promptText('github/tools.author-tag', { author });
  return author;
}

export function describeConversation(
  activity: PromiseSettledResult<PullRequestActivityView[]>,
  comments: PromiseSettledResult<PullRequestCommentView[]>,
  context: BotToolCallContext,
): string[] {
  const entries: string[] = [];
  const notes: string[] = [];
  if (activity.status === 'rejected') {
    notes.push(
      promptText('github/tools.conversation-unread', {
        describeToolFailure: describeToolFailure(activity.reason),
      }),
    );
  } else {
    const latest = activity.value.slice(-ACTIVITY_SHOWN);
    if (activity.value.length > latest.length) {
      notes.push(
        promptText('github/tools.conversation-latest-shown', {
          latestCount: String(latest.length),
          valueCount: String(activity.value.length),
        }),
      );
    }
    for (const item of latest) entries.push(describeActivity(item, context));
  }
  if (comments.status === 'rejected') {
    notes.push(
      promptText('github/tools.line-comments-unread', {
        describeToolFailure: describeToolFailure(comments.reason),
      }),
    );
  } else {
    const latest = comments.value.slice(-LINE_COMMENTS_SHOWN);
    if (comments.value.length > latest.length) {
      notes.push(
        promptText('github/tools.line-comments-latest-shown', {
          latestCount: String(latest.length),
          valueCount: String(comments.value.length),
        }),
      );
    }
    for (const comment of latest) {
      entries.push(
        `[${formatToolTime(comment.createdAt, context.timeZone)}] ${authorTag(comment.author, comment.authorIsInsider)} on ${comment.path}${comment.line ? `:${comment.line}` : ''}: ${cut(comment.body, COMMENT_MAX)}`,
      );
    }
  }
  const block = entries.length
    ? [
        promptText('github/tools.conversation-and-line-comments', {
          untrustedNote: UNTRUSTED_NOTE,
          untrusted: untrusted(entries.join('\n')),
        }),
      ]
    : activity.status === 'fulfilled' && comments.status === 'fulfilled'
      ? [promptText('github/tools.conversation-empty')]
      : [];
  return [...block, ...notes];
}

export function describeActivity(
  item: PullRequestActivityView,
  context: BotToolCallContext,
): string {
  const at = `[${formatToolTime(item.at, context.timeZone)}] ${authorTag(item.author, item.authorIsInsider)}`;
  switch (item.kind) {
    case 'commit':
      return `${at} pushed ${item.sha?.slice(0, 7) ?? 'a commit'}: ${cut(firstLine(item.body ?? ''), COMMENT_MAX)}`;
    case 'review':
      return `${at} reviewed (${item.state ?? 'commented'})${item.body ? `: ${cut(item.body, COMMENT_MAX)}` : ''}`;
    case 'event':
      return `${at} ${item.event ?? 'event'}${item.subject ? ` ${item.subject}` : ''}`;
    default:
      return `${at} commented: ${cut(item.body ?? '', COMMENT_MAX)}`;
  }
}

export function firstLine(text: string): string {
  return text.split('\n', 1)[0] ?? '';
}
