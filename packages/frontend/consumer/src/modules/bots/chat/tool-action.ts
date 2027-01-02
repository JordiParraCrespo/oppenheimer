import { classifyTool, isWebSearch, pageAddress, toolLine } from '../../chat/chat-tools';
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
  /** A page opened: its `address` as a line reads it (`bun.sh/docs`), its `url` whole. */
  | { kind: 'page'; address: string | undefined; url: string | undefined }
  /** A command run on a host, whole, as it would be typed. */
  | { kind: 'command'; command: string | undefined }
  /** The bot's to-do list, written again. */
  | { kind: 'plan' }
  /** Subagents run in parallel (`delegate`); `tasks` is how many it handed out. */
  | { kind: 'delegate'; tasks: number }
  /**
   * Any other tool, by its name in words ("Read document") and what it was given; `connected` when
   * it is a connected app's. `sessionId` is set when what it was given is a session, to name it by.
   */
  | {
      kind: 'tool';
      label: string;
      target: string | undefined;
      sessionId?: string;
      connected: boolean;
    };

/**
 * What a call did, read from the shared classification of its tool
 * (`classifyTool`, the one the session chat reads Claude Code's tools with):
 * a provider-run web search, a page opened, a command, the to-do list,
 * `delegate`, or any other tool by its name in words and the first text it
 * was given.
 */
export function toolAction(step: Pick<BotToolStep, 'name' | 'input'>): ToolAction {
  const call = classifyTool(step.name, step.input, 'bot');
  const target = call.target === null ? undefined : toolLine(call.target);
  switch (call.kind) {
    case 'web':
      if (isWebSearch(call)) return { kind: 'search', query: target };
      return {
        kind: 'page',
        address: call.target === null ? undefined : pageAddress(call.target),
        url: call.target ?? undefined,
      };
    case 'command':
      return { kind: 'command', command: call.target ?? undefined };
    case 'todo':
      return { kind: 'plan' };
    case 'agent':
      return {
        kind: 'delegate',
        tasks: Array.isArray(step.input.tasks) ? step.input.tasks.length : 0,
      };
    default:
      return {
        kind: 'tool',
        label: call.label,
        target,
        // A connected app's `session_id` is its own, not one of ours.
        ...(call.kind !== 'mcp' && target !== undefined && target === step.input.session_id
          ? { sessionId: target }
          : {}),
        connected: call.kind === 'mcp',
      };
  }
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

/** The sessions these calls reached, each once, in the order the calls ran. */
export function sessionsOf(steps: readonly Pick<BotToolStep, 'sessionId'>[]): string[] {
  return [...new Set(steps.flatMap((step) => step.sessionId ?? []))];
}

/** The tools that exchange something with a session already there. */
const EXCHANGES: ReadonlySet<string> = new Set([
  'send_to_session',
  'answer_session',
  'type_in_terminal',
  'wait_for_session',
]);

/**
 * The session a call's own line opens, and its approval's: one it started or
 * showed. A call that exchanged something with a session keeps the room for
 * what it said; the line over the bot's next words opens that one
 * (`sessionThreads`).
 */
export function sessionToOpen(tool: string, sessionId: string | null): string | null {
  return EXCHANGES.has(tool) ? null : sessionId;
}
