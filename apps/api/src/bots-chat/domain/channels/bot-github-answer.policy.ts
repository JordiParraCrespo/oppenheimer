import type { BotTurnOrigin } from '@oppenheimer/shared';
import { startOf } from '../tools/bot-tool-text.policy';
import { channelReplyOf } from './bot-channel-turn.policy';

/**
 * A turn an ask on GitHub opened, at its end: the one comment its answer
 * becomes, and the tools it is not offered so that nothing else answers. Pure.
 */

/**
 * The turns not offered a tool that writes on GitHub in the owner's name or
 * asks another bot for an answer: a turn an ask on GitHub opened. Its answer
 * is the App's one comment; a comment of its own would be a second answer
 * under another name, and, being the owner's, one that names a bot would ask
 * that bot again with nothing to bound the chain. An answer another bot sends
 * back arrives as a turn of its own, which posts nothing on GitHub.
 */
export const NOT_ON_A_GITHUB_ASK = ['github'] as const satisfies readonly BotTurnOrigin[];

/** GitHub refuses a comment past 65,536 characters; the answer is cut short of it. */
export const GITHUB_ANSWER_MAX = 60_000;

/**
 * The comment a turn's end posts: its last text, or what happened to it
 * (`channelReplyOf`), cut short of GitHub's limit.
 */
export function githubAnswerOf(
  turn: { status: string; error: string | null },
  texts: readonly string[],
): string {
  const answer = channelReplyOf(turn, texts);
  return answer.length > GITHUB_ANSWER_MAX ? `${startOf(answer, GITHUB_ANSWER_MAX)}…` : answer;
}
