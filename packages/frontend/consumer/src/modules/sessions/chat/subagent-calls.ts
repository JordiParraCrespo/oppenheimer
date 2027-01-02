import { firstLine } from '../../chat/first-line';
import type {
  ChatStep,
  ChatSubagent,
  ChatSubagentState,
  ChatToolCall,
  ChatTurn,
} from './session-chat-types';

/**
 * How a subagent row reads its call: how the subagent stands, what it is
 * doing now, how it ended. A call whose subagent the host did not send (an
 * older host, Grok, a bot) reads the same off the call alone.
 */
export type SubagentRowState = ChatSubagentState;

/**
 * How the subagent stands: its own word when the host sent it, else the
 * call's. A call that failed failed its subagent, whatever it last said.
 */
export function subagentStateOf(call: ChatToolCall): SubagentRowState {
  if (call.status === 'failed') return 'failed';
  if (call.subagent) return call.subagent.state;
  return call.status === 'running' ? 'running' : 'completed';
}

/** Whether it ended without doing its task: it failed, or was stopped. */
export function subagentFailed(call: ChatToolCall): boolean {
  const state = subagentStateOf(call);
  return state === 'failed' || state === 'stopped';
}

/** The call it is making now, the newest one still open. */
export function subagentActivityOf(subagent: ChatSubagent | null): ChatToolCall | null {
  if (!subagent) return null;
  for (let index = subagent.steps.length - 1; index >= 0; index -= 1) {
    const step = subagent.steps[index];
    if (step?.kind === 'tool' && step.call.status === 'running') return step.call;
  }
  return null;
}

/** How it ended, whole: its call's answer, else the last thing it said. */
export function subagentAnswerOf(call: ChatToolCall): string | null {
  const answer = call.output?.trim();
  // Codex's `spawn_agent` answers with the new thread, not with an outcome.
  if (answer && !answer.startsWith('{')) return answer;
  const said = [...(call.subagent?.steps ?? [])]
    .reverse()
    .find((step): step is Extract<ChatStep, { kind: 'reply' }> => step.kind === 'reply');
  return said?.text ?? null;
}

/** How it ended, in a line. */
export const subagentOutcomeOf = (call: ChatToolCall): string | null =>
  firstLine(subagentAnswerOf(call));

/** When it started, and when it was last heard from, for its clock. */
export function subagentSpanOf(call: ChatToolCall): { from: Date | null; to: Date | null } {
  const from = call.subagent?.startedAt ?? call.startedAt;
  const to = call.subagent?.lastAt ?? call.finishedAt;
  return { from, to };
}

/** Its steps as a turn of their own, for the chat's blocks: open while it works. */
export function subagentTurnOf(subagent: ChatSubagent, running: boolean): ChatTurn {
  return {
    id: subagent.id,
    prompt: null,
    steps: subagent.steps,
    model: subagent.model,
    contextTokens: subagent.tokens,
    startedAt: subagent.startedAt,
    lastAt: subagent.lastAt,
    working: running,
  };
}
