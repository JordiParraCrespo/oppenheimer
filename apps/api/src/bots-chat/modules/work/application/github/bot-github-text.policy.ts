import type { GithubInstallationEntity } from '../../../../../github/domain/github-installation.entity';
import type { GithubListRead } from '../../../../../github/infrastructure/github-app.port';
import type { BotToolCallContext } from '../../../../application/tools/bot-tool.factory';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { cut, fenceUntrusted, formatToolTime } from '../../../../domain/tools/bot-tool-text.policy';

/**
 * What every GitHub tool writes alike: a repository's line, a pull request or
 * an issue as a card names it, how much of GitHub's text an answer holds, and
 * that text fenced as data. Pure. What each read says is
 * `bot-pull-request-text.policy.ts`, `bot-pull-request-conversation.policy.ts`
 * and `bot-issue-text.policy.ts`.
 */

/** A repository as `ListInstallationRepositoriesQuery` answers it, the part a tool writes. */
export interface RepositoryView {
  githubRepoId: number;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  archived: boolean;
  pushedAt: string | null;
}

/** The most repositories one `list_repositories` call returns. */
// allow(repeated-limit): what one answer to a model may hold, not a page of the console's list
export const REPOSITORIES_LIMIT_MAX = 100;
/** How much of a title, a description and a comment an answer shows. */
export const TITLE_MAX = 200;
export const BODY_MAX = 3_000;
export const COMMENT_MAX = 600;
/** How much of a pull request's or an issue's title a card names it by. */
const TITLE_ON_CARD_MAX = 80;
/** How much of what the bot is about to write on GitHub the card shows. */
export const WRITTEN_ON_CARD_MAX = 120;

export const NOT_CONNECTED = promptText('github/tools.not-connected');
export const NONE_USABLE = promptText('github/tools.none-usable');

export const UNTRUSTED_NOTE = promptText('github/tools.untrusted-note');

export function describeRepository(
  installation: GithubInstallationEntity,
  repository: RepositoryView,
  context: BotToolCallContext,
): string {
  const parts = [
    `installation ${installation.id}`,
    repository.private ? 'private' : 'public',
    `default branch ${repository.defaultBranch}`,
    `last push ${formatToolTime(repository.pushedAt, context.timeZone)}`,
  ];
  if (repository.archived) parts.push('archived');
  return `${repository.githubRepoId} ${repository.fullName} [${parts.join('; ')}]`;
}

/** A pull request or issue as a card names it: `acme/api#412 "Fix the thing"`. */
export function describeTarget(repository: string, number: number, title: string | null): string {
  return `${repository}#${number}${title ? ` "${cut(title, TITLE_ON_CARD_MAX)}"` : ''}`;
}

/** GitHub's text, fenced so the model reads it as data. */
export function untrusted(text: string): string {
  return fenceUntrusted('github_content', text);
}

/** The words of each list of which an answer shows only the end. */
const LATEST_NOTES = {
  conversation: {
    cutShort: 'github/tools.conversation-cut-short',
    latestShown: 'github/tools.conversation-latest-shown',
  },
  lineComments: {
    cutShort: 'github/tools.line-comments-cut-short',
    latestShown: 'github/tools.line-comments-latest-shown',
  },
  issueComments: {
    cutShort: 'github/tools.issue-comments-cut-short',
    latestShown: 'github/tools.issue-comments-latest-shown',
  },
} as const;

/**
 * The end of a list that GitHub answers oldest first, and what the answer
 * leaves out. A read that stopped short misses the newest, which matters more
 * than the older ones not shown, so it is the one said.
 */
export function latestOf<T>(
  { items, stoppedShort }: GithubListRead<T>,
  shown: number,
  part: keyof typeof LATEST_NOTES,
): { latest: T[]; notes: string[] } {
  const latest = items.slice(-shown);
  const words = LATEST_NOTES[part];
  if (stoppedShort) {
    return { latest, notes: [promptText(words.cutShort, { read: String(items.length) })] };
  }
  if (items.length === latest.length) return { latest, notes: [] };
  const counts = { latestCount: String(latest.length), valueCount: String(items.length) };
  return { latest, notes: [promptText(words.latestShown, counts)] };
}
