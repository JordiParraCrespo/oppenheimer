import type { ChatStep } from './session-chat-types';

/**
 * What Claude Code notes in the conversation without the agent taking it up: a
 * recap, and a task that its last process left unfinished, which it writes on
 * a resume and starts no turn for.
 */
export function isAside(step: ChatStep): boolean {
  return step.kind === 'recap' || (step.kind === 'task' && !step.wakes);
}
