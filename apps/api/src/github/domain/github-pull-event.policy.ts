import { PULL_REQUEST_WAKE_EVENTS, type PullRequestWakeEvent } from '@oppenheimer/shared';
import { githubEventByInsider } from './github-event-actor.policy';

/**
 * What a GitHub event on a pull request says to whoever it wakes, a session's
 * agent or a bot: made only of what the event's metadata states, its kind, a
 * check's conclusion and name, a review's state and who acted, each held to the
 * characters GitHub allows. Never a comment's or a review's words: anyone who
 * can comment on a public repository could write them. Whoever is woken reads
 * them itself, with its own tools. Pure.
 */

export function isPullRequestWakeEvent(type: string): type is PullRequestWakeEvent {
  return (PULL_REQUEST_WAKE_EVENTS as readonly string[]).includes(type);
}

/** The event that ends a pull request's life, and with it whatever follows it. */
export function endsPullRequest(type: PullRequestWakeEvent): boolean {
  return type === 'pr_merged';
}

/**
 * The pull request's number from the event's attributes, or null when it has
 * none (a status on a commit) or names an issue rather than a pull request.
 */
export function pullNumberOf(attributes: Record<string, unknown> | undefined): number | null {
  const number = attributes?.number;
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1) return null;
  if (attributes?.isPullRequest === false) return null;
  return number;
}

/** A pull request a stored GitHub event moved, as whoever follows it reads it. */
export interface FollowedPullEvent {
  /** GitHub's repository id, as the event's subject names it. */
  githubRepoId: string;
  number: number;
  type: PullRequestWakeEvent;
}

/**
 * The pull request a stored event moved, or null when it wakes no follower:
 * another source, our own app's doing, a stranger's doing
 * (`githubEventByInsider`), an event nobody is woken by, or one
 * that names no pull request by a repository id and a number. The one place
 * that knows how a GitHub event names a followed pull request.
 */
export function followedPullEvent(event: {
  source: string;
  eventType: string;
  subjectRef: string;
  actorIsOwnApp: boolean;
  attributes?: Record<string, unknown>;
}): FollowedPullEvent | null {
  if (event.source !== 'github' || event.actorIsOwnApp) return null;
  if (!isPullRequestWakeEvent(event.eventType)) return null;
  // A stranger's comment or review wakes nobody: anyone can write one on a
  // public repository, and the follower would spend a turn and a wake on it.
  if (!githubEventByInsider(event.eventType, event.attributes)) return null;
  const number = pullNumberOf(event.attributes);
  if (number === null || !/^[1-9]\d{0,18}$/.test(event.subjectRef)) return null;
  return { githubRepoId: event.subjectRef, number, type: event.eventType };
}

/**
 * The handle a comment mentions Oppenheimer by (`@oppenheimer`): what the
 * `mention` event is, and what asks a bot by name (`@oppenheimer <bot>`).
 */
export const GITHUB_MENTION_HANDLE = 'oppenheimer';

/** A login as GitHub allows one, or nothing: no other character reaches the reader. */
export function githubLogin(value: string | null): string | null {
  return value && /^[A-Za-z0-9-]{1,39}(\[bot\])?$/.test(value) ? value : null;
}

/** A word from GitHub's own vocabulary (a conclusion, a review state), or nothing. */
function githubWord(value: unknown): string | null {
  return typeof value === 'string' && /^[a-z_]{1,32}$/.test(value)
    ? value.replace(/_/g, ' ')
    : null;
}

/** How much of a check's name goes in the phrase, in characters. */
const CHECK_NAME_CHARS = 60;

/** A check's name, kept to plain characters and cut short. */
function checkName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const plain = value.replace(/[^A-Za-z0-9 ._()-]/g, '').trim();
  return plain ? plain.slice(0, CHECK_NAME_CHARS) : null;
}

/** `owner/name`, with the characters and the lengths GitHub allows. */
export const GITHUB_REPOSITORY_NAME_PATTERN = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;

/** `owner/name` as GitHub allows one, or nothing. */
export function githubRepositoryName(value: string | null): string | null {
  return value && GITHUB_REPOSITORY_NAME_PATTERN.test(value) ? value : null;
}

/**
 * What happened, in a few words: "checks failed (CI): failure", "review
 * submitted by @octocat: changes requested", "merged by @octocat".
 */
export function pullEventPhrase(
  type: PullRequestWakeEvent,
  attributes: Record<string, unknown>,
  actorLogin: string | null,
): string {
  const by = githubLogin(actorLogin);
  const who = by ? ` by @${by}` : '';
  const check = checkName(attributes.check);
  switch (type) {
    case 'check_failed':
      return `checks failed${check ? ` (${check})` : ''}: ${githubWord(attributes.conclusion) ?? 'failure'}`;
    case 'check_passed':
      return `checks passed${check ? ` (${check})` : ''}`;
    case 'review':
      return `review submitted${who}: ${githubWord(attributes.state) ?? 'commented'}`;
    case 'comment':
      return `new comment${who}`;
    case 'pr_merged':
      return `merged${who}`;
  }
}
