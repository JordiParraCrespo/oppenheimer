import { classifyTool, toolLine } from '../../chat/chat-tools';
import type { BotMessageEntity, BotToolStep } from '../bot-conversation.entity';

/**
 * What a bot's tool calls did, as a chat may say it: which kind each call is
 * and what it was pointed at, never the tools' own names. The words are the
 * caller's.
 */

/** What one call did, as the chat says it. */
export type ToolAction =
  /** A web search, run by the provider; `query` is what it searched for. */
  | { kind: 'search'; query: string | undefined }
  /** The bot's to-do list, written again. */
  | { kind: 'plan' }
  /** Subagents run in parallel (`delegate`); `tasks` is how many it handed out. */
  | { kind: 'delegate'; tasks: number }
  /** Any other tool, by its name in words ("Read document") and what it was given. */
  | { kind: 'tool'; label: string; target: string | undefined };

/**
 * What a call did, read from the shared classification of its tool
 * (`classifyTool`, the one the session chat reads Claude Code's tools with):
 * a provider-run web search, the to-do list, `delegate`, or any other tool by
 * its name in words and the first text it was given.
 */
export function toolAction(step: Pick<BotToolStep, 'name' | 'input'>): ToolAction {
  const call = classifyTool(step.name, step.input, 'bot');
  if (call.kind === 'web' && !call.opensPage) {
    return { kind: 'search', query: call.target === null ? undefined : toolLine(call.target) };
  }
  if (call.kind === 'todo') return { kind: 'plan' };
  if (call.kind === 'agent') {
    return {
      kind: 'delegate',
      tasks: Array.isArray(step.input.tasks) ? step.input.tasks.length : 0,
    };
  }
  return {
    kind: 'tool',
    label: call.label,
    target: call.target === null ? undefined : toolLine(call.target),
  };
}

/** The one kind every call in a group shares; nothing for a mix or no calls. */
export function sharedKind(actions: readonly ToolAction[]): ToolAction['kind'] | undefined {
  const kinds = new Set(actions.map((action) => action.kind));
  return kinds.size === 1 ? [...kinds][0] : undefined;
}

/** The call still running in a turn's work, if one is: the last with no output yet. */
export function runningStep(answer: readonly BotMessageEntity[]): BotToolStep | undefined {
  const steps = answer.flatMap((message) => (message.role === 'activity' ? message.steps : []));
  return [...steps].reverse().find((step) => step.output === null);
}

/** The sessions these calls started or pointed at, each once, in the order the calls ran. */
export function sessionsOf(steps: readonly Pick<BotToolStep, 'sessionId'>[]): string[] {
  return [...new Set(steps.flatMap((step) => step.sessionId ?? []))];
}
