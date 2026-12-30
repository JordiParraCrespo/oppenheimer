import {
  type ChatToolCall,
  type ChatToolKind,
  type ChatTurn,
  type SessionChat,
  type SessionFirstTask,
  workedMs,
} from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import type { FileHandOff } from './file-hand-off';
import type { UnsentFiles } from './unsent-files';

/** How a session pane reads its session: the grid, or the chat (0.7). */
export type SessionView = 'terminal' | 'chat';

/**
 * The view a member's session pane opens on. The terminal stays for an agent
 * that has no chat (`useChatReading`). Coming back to a session draws the chat this
 * tab kept of it (`session-chats.ts`), with no wait for the host.
 */
export const DEFAULT_SESSION_VIEW: SessionView = 'chat';

/**
 * The view a share opens on. A guest is not told which agent it is nor when it
 * waits, so their chat draws no card for a permission, or for anything else up
 * in the terminal but the agent's own questions: it only holds a message until
 * that is answered.
 */
export const DEFAULT_SHARED_VIEW: SessionView = 'terminal';

/**
 * What a session pane hands its terminal about the chat: the chat its stream
 * feeds, the view the reader picked, and the chat view itself, which the
 * terminal draws over its grid without knowing what it is.
 */
export interface PaneReading {
  chat: SessionChat;
  /** The chat is expected and has not come (`useSessionStart`): the chat view draws the session's start, or a ghost of its turns when there is none. */
  coming?: boolean;
  /**
   * What stands for a session with no terminal yet: the steps of a start, or the
   * ghost of a few lines while a stopped one comes back; null once it is up. The
   * terminal attaches to nothing until then, and draws it in its grid's place.
   */
  beforeUp?: ReactNode;
  /** What stands over the grid until its host prints on it, in place of the words for a slow one: set for a session this pane asked back. */
  whileBlank?: ReactNode;
  /** Called by the terminal when the expected chat did not come as it attached. */
  onChatLate?: () => void;
  /** Called by the terminal once it is attached and the expected chat did not come. */
  onNoChat?: () => void;
  view: SessionView;
  onViewChange: (view: SessionView) => void;
  cover: ReactNode;
  /**
   * Where the files the pane catches go while the chat shows, when its
   * composer takes files: a drop on the pane or a paste on the chat becomes
   * a chip on the next message rather than a path in the agent's prompt.
   */
  files?: FileHandOff;
}

/**
 * A session's start, as its chat draws it: what it was started on, where its
 * first turn will stand, and under it what the start is doing. It is drawn
 * until the agent writes its first turn down, which takes its place.
 */
export interface ChatStart {
  task: SessionFirstTask | null;
  since: Date;
  /** What the start is doing now, in one line. */
  line: ReactNode;
  /** Why this one is slow, when it is slow on purpose. */
  note: string | null;
}

/** What the pane lends its chat's composer: the session files go to, its hand-off, and the files it last held. */
export interface ChatAttach {
  sessionId: string;
  files: FileHandOff;
  unsent: UnsentFiles;
}

/** A tool's kind as the chat names it: a plan or a task list is never in a group. */
export type GroupKind = Exclude<ChatToolKind, 'todo' | 'plan'>;

export function groupKindOf(kind: ChatToolKind): GroupKind {
  return kind === 'todo' || kind === 'plan' ? 'other' : kind;
}

/** The order a summary names the kinds in: what was looked at, then what was changed, then the rest. */
const SUMMARY_ORDER: GroupKind[] = [
  'read',
  'search',
  'web',
  'edit',
  'write',
  'command',
  'agent',
  'mcp',
  'question',
  'other',
];

/** "Read 3 files, searched 2 patterns, ran 2 commands"; the failures are the group's `failed`. */
export function summaryOf(calls: readonly ChatToolCall[], t: TFunction): string {
  const counts = new Map<GroupKind, number>();
  for (const call of calls) {
    const kind = groupKindOf(call.kind);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const parts = SUMMARY_ORDER.flatMap((kind) => {
    const count = counts.get(kind);
    return count ? [t(`sessions.chat.summary.${kind}`, { count })] : [];
  });
  const sentence = parts.join(', ');
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

/** A span of the chat's work as its header says it, live or settled: "48s", "1m 13s". */
export function formatChatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** How long a start runs before it says for how long: most are over by then, and the turn has a clock of its own. */
const START_CLOCK_AFTER_MS = 10_000;

/** A start's span as its line says it: nothing until it is a long one. */
export function formatStartElapsed(ms: number): string {
  return ms < START_CLOCK_AFTER_MS ? '' : formatChatElapsed(ms);
}

/** How long a settled turn ran. */
export function elapsedOf(turn: ChatTurn): string | null {
  const ms = workedMs(turn);
  return ms === null ? null : formatChatElapsed(ms);
}
