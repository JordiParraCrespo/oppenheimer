import {
  isLiveTurn,
  type SessionTurnFold,
} from '../../../../../sessions/domain/transcript/session-turn.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';

/**
 * What comes after a bot types into a session (`send_to_session`,
 * `answer_session`): the task its words land in, and where to read on.
 */

/**
 * The task a follow-up prompt lands in, from the latest as it stood before
 * the prompt: the next one, or the live one it joins (`foldTurnEvent`).
 */
export function sentTurnOf(latest: Pick<SessionTurnFold, 'seq' | 'state'> | null): number {
  if (latest && isLiveTurn(latest)) return latest.seq;
  return (latest?.seq ?? 0) + 1;
}

/**
 * The hint a tool that typed into a session ends with: the log entry its
 * input was recorded as, so `sessions_read` after it reads only the answer.
 * None when the command recorded none.
 */
export function readAfterHint(seq: number | undefined): string {
  return seq === undefined
    ? ''
    : ` ${promptText('sessions/tools.read-after-hint', { seq: String(seq) })}`;
}
