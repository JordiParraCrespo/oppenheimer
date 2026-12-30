import { pathParts } from './chat-text';
import type { ChatStatus } from './session-chat-status';
import type { ChatTodo, ChatToolCall, ChatTurn } from './session-chat-types';

/**
 * The questions the agent is stopped on, if any: the newest call in the
 * last turn that asks and has no answer yet. While it waits, Claude Code's
 * picker holds the terminal's input, so the chat answers it in the
 * composer's place rather than type a message into the picker.
 */
export function pendingQuestion(turn: ChatTurn | undefined): ChatToolCall | null {
  if (!turn?.working) return null;
  for (let i = turn.steps.length - 1; i >= 0; i -= 1) {
    const step = turn.steps[i];
    if (step?.kind !== 'tool' || step.call.kind !== 'question') continue;
    return step.call.status === 'running' && step.call.questions?.length ? step.call : null;
  }
  return null;
}

/** The model the agent last answered with, for the composer's line. */
export function latestModel(turns: readonly ChatTurn[]): string | null {
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const model = turns[i]?.model;
    if (model) return model;
  }
  return null;
}

/** How full the agent's context is: what it holds, and the window it reads. */
export interface ChatContext {
  tokens: number;
  window: number;
}

/** A Claude model's id, whose context windows are the two below. */
const CLAUDE_MODEL = /^claude-/;

/** A Gemini 3.8, 4, Helium, or Orchestrator model's id, whose published context window is 1M tokens. */
const GEMINI_MODEL = /^gemini-(?:3\.8|4|helium|pro-orchestrator)(?:-|$)/;

/** The window a Claude model reads by default. */
const CONTEXT_WINDOW = 200_000;

/** The long-context window, which a session past the default is on. */
const LONG_CONTEXT_WINDOW = 1_000_000;

/** The context window of Gemini 3.8 and 4 models (`packages/shared/src/schemas/bot.schema.ts`). */
const GEMINI_CONTEXT_WINDOW = 1_048_576;

/**
 * The context as of the agent's last answer: the CLI's own figure when its
 * status line has sent one, which knows the window the session runs with;
 * otherwise counted off the transcript, which does not, so it is the
 * default window until the tokens could only fit the long one. Only models
 * whose window is known (Claude and Gemini 3.8/4) are counted: no meter
 * beats one against the wrong window.
 */
export function latestContext(
  turns: readonly ChatTurn[],
  status: ChatStatus | null = null,
): ChatContext | null {
  if (status?.context) {
    const { usedPercent, window } = status.context;
    return { tokens: Math.round((usedPercent / 100) * window), window };
  }
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const tokens = turns[i]?.contextTokens;
    if (!tokens) continue;
    const model = turns[i]?.model ?? '';
    if (CLAUDE_MODEL.test(model)) {
      return { tokens, window: tokens > CONTEXT_WINDOW ? LONG_CONTEXT_WINDOW : CONTEXT_WINDOW };
    }
    if (GEMINI_MODEL.test(model)) {
      return { tokens, window: GEMINI_CONTEXT_WINDOW };
    }
    return null;
  }
  return null;
}

/**
 * The names the conversation has used, for dictation's tidy to spell as
 * written: every file the agent touched, by its name. Read once, when a
 * recording is sent.
 */
export function chatVocabulary(turns: readonly ChatTurn[]): string[] {
  const names = new Set<string>();
  for (const turn of turns) {
    for (const step of turn.steps) {
      if (step.kind === 'tool' && step.call.target && step.call.kind !== 'command') {
        names.add(pathParts(step.call.target).name);
      }
    }
  }
  return [...names];
}

/**
 * The agent's task list while there is work left on it, and how much is done;
 * null for none. A list the agent has finished is history, which the turn
 * already tells.
 */
export function openTasks(
  todos: readonly ChatTodo[] | null,
): { todos: readonly ChatTodo[]; done: number } | null {
  if (!todos) return null;
  const done = todos.filter((todo) => todo.status === 'completed').length;
  return done < todos.length ? { todos, done } : null;
}
