/**
 * What a session's conversation is made of once read: turns, their typed
 * steps, the calls in them and the subagents those started. Types alone, so
 * the modules that build a chat and the ones that read it share them without
 * importing one another.
 */

import type { ChatImageRef } from '@oppenheimer/shared/protocol';
import type { ChatItemTodo } from '@oppenheimer/shared/schemas/chat-item';
import type { ChatToolKind } from '../../chat/chat-tools';
import type { ChatSharedFile } from './session-chat-files';
import type { ChatTaskChange } from './session-chat-tasks';
import type { ChatTaskStatus } from './task-status';

/** One item of the agent's task list: the chat module's, which the bots chat reads too. */
export type ChatTodo = ChatItemTodo;
export type ChatTodoStatus = ChatItemTodo['status'];

/** One question `AskUserQuestion` puts to the person, as the agent wrote it. */
export interface ChatQuestion {
  /** The chip over it in the terminal ("Scope"). */
  header: string | null;
  question: string;
  /** Several options may be picked. */
  multiSelect: boolean;
  options: { label: string; description: string | null }[];
}

/**
 * An image in the conversation, pasted with a prompt or in a tool's result
 * (a screenshot the agent read): the preview its host sent with it, as a URL
 * an `img` takes, or where to ask for it (`SessionChat.images`). Neither when
 * the host only named it (no room on the link, a format it cannot read, a
 * host from before previews).
 */
export interface ChatTranscriptImage {
  src: string | null;
  asked: ChatAskedImage | null;
}

/** An image its host sends when asked. `id` tells it from an image of another conversation at the same place. */
export interface ChatAskedImage {
  id: string;
  ref: ChatImageRef;
}

/** One replacement an edit made: the text it took out, empty for a write, and the text it put in. */
export interface ChatFileEdit {
  before: string;
  after: string;
}

export interface ChatToolCall {
  id: string;
  /** The tool's own name (`Bash`, `Edit`, `mcp__github__get_issue`). */
  name: string;
  kind: ChatToolKind;
  /** The tool as its CLI names it, a connected app's as `github · get_issue`; the chat words that one (`humaniseToolName`). */
  label: string;
  /** What it acted on, in a line: a path, a command, a pattern, a URL. */
  target: string | null;
  /** A web call that opens a page by its URL rather than searching for words. */
  opensPage: boolean;
  /** What it was asked to do in words, when it says (a command's description, a subagent's task). */
  description: string | null;
  /** `running` until its result is in the transcript, or its turn ended without one. */
  status: 'running' | 'done' | 'failed';
  output: string | null;
  /** Lines an edit adds and removes, counted off its old and new text. */
  diff: { additions: number; deletions: number } | null;
  /**
   * What an edit or a write put in the file, as far as the host sent it: a
   * long text arrives as its head, and `editsTruncated` says so.
   */
  edits: ChatFileEdit[] | null;
  /** The host cut the call's input, so `edits` is not the whole change (`truncated` is also a cut result). */
  editsTruncated: boolean;
  /**
   * The task list as this call left it: `TodoWrite`'s own list, or, for a
   * `TaskCreate`, `TaskUpdate`, `TaskList` or `TaskGet`, the list every task
   * call up to it made (`session-chat-tasks.ts`).
   */
  todos: ChatTodo[] | null;
  /** What a `TaskCreate`, `TaskUpdate`, `TaskList` or `TaskGet` did to the task list. */
  task: ChatTaskChange | null;
  /** The plan text `ExitPlanMode` proposes. */
  plan: string | null;
  /** What `AskUserQuestion` asks, in order. */
  questions: ChatQuestion[] | null;
  /**
   * The agent whose own dialog asks `questions`, which says the keys that
   * answer it (`questionPickerOf`). The host names it, so a guest of a shared
   * session, who is not told the agent, answers it right too. None for Claude
   * Code's, whose transcript names no dialog.
   */
  dialog: string | null;
  /**
   * The answers, by question, once they are in: read off the result's text,
   * since the host sends the words and not the CLI's own record of them.
   * Empty when the text could not be read; none while it waits.
   */
  answers: Record<string, string> | null;
  /** The images its result carried, in order; none for a result of text alone. */
  images: ChatTranscriptImage[] | null;
  /** The host cut the call's input or its output to keep the entry small. */
  truncated: boolean;
  /** When the agent made the call, and when its result landed (none while it runs). */
  startedAt: Date | null;
  finishedAt: Date | null;
  /**
   * The subagent the call started, with its own work, once the host has
   * sent it (`session-chat-subagents.ts`); none for any other call, and for
   * one from a host or an agent whose subagents it does not follow.
   */
  subagent: ChatSubagent | null;
}

/**
 * How a subagent stands: at work, finished, failed, or stopped before it
 * finished (a Codex turn aborted).
 */
export type ChatSubagentState = 'running' | 'completed' | 'failed' | 'stopped';

/** A subagent one of the agent's calls started, and what it did. */
export interface ChatSubagent {
  id: string;
  /** Its kind, as the agent names it (`Explore`, `general-purpose`, a Codex role). */
  type: string | null;
  /** The name the agent gave it (Codex's nickname). */
  name: string | null;
  model: string | null;
  state: ChatSubagentState;
  /** Its own steps, in order: what it read, ran and said, its subagents among them. */
  steps: ChatStep[];
  /** What its context held at its last answer, when counted. */
  tokens: number | null;
  /** How many calls it made. */
  calls: number;
  startedAt: Date | null;
  lastAt: Date | null;
}

/** What the transcript, or the agent's screen, says happened to the turn: stopped by the person, cut off, or compacted. */
export type ChatNotice = 'interrupted' | 'cut' | 'compacted';

/** `at` is when the agent wrote the step, from its transcript line; of the step that ends a turn left open, the turn's last time. */
export type ChatStep =
  /**
   * What the agent said. `note` when it is what it told the person between two
   * calls, as its API summed it up: the agent is still at work after it.
   */
  | {
      kind: 'reply';
      id: string;
      at: Date | null;
      text: string;
      truncated: boolean;
      note?: boolean;
    }
  | { kind: 'thinking'; id: string; at: Date | null; text: string }
  | { kind: 'tool'; id: string; at: Date | null; call: ChatToolCall }
  | { kind: 'notice'; id: string; at: Date | null; notice: ChatNotice }
  /**
   * The agent answered on another model than it last did (a `/model`, a plan
   * mode that switches, a fallback): placed before the first step it wrote
   * on the new one. Never for the first model the chat holds.
   */
  | { kind: 'model'; id: string; at: Date | null; model: string }
  /**
   * What a command the CLI answers itself printed (`/context`, `/cost`; `/recap`'s words are a `recap`), as
   * text with the terminal's colours taken out; `failed` when it wrote to
   * stderr.
   */
  | {
      kind: 'output';
      id: string;
      at: Date | null;
      text: string;
      failed: boolean;
    }
  /** Where the work stood, as Claude Code summed it up: once the person had
   * been away, or for `/recap`. */
  | { kind: 'recap'; id: string; at: Date | null; text: string }
  /**
   * A background task ended, or was left unfinished when Claude Code closed: a
   * line Claude Code writes, not a prompt. `wakes` when the agent takes it up.
   */
  | {
      kind: 'task';
      id: string;
      at: Date | null;
      status: ChatTaskStatus;
      summary: string | null;
      wakes: boolean;
    }
  /** A file the agent showed the person (`runner sessions send-file`), placed by when. */
  | { kind: 'file'; id: string; at: Date | null; file: ChatSharedFile }
  /** A visual the agent showed the person (`runner sessions show`), placed by when; checked where it is drawn. */
  | { kind: 'visual'; id: string; at: Date | null; spec: unknown };

export interface ChatPrompt {
  id: string;
  text: string;
  /** Images and documents pasted with it. */
  files: number;
  /** The images among them, each with the host's preview when it sent one. */
  images: ChatTranscriptImage[];
  at: Date | null;
}

export interface ChatTurn {
  id: string;
  /** What the person sent; none for the work before the first prompt. */
  prompt: ChatPrompt | null;
  steps: ChatStep[];
  model: string | null;
  /**
   * How many tokens the agent's context held at its last answer in the turn:
   * what it was sent, cached or not, and what it wrote. None from a host
   * that does not send the counts.
   */
  contextTokens: number | null;
  startedAt: Date | null;
  lastAt: Date | null;
  /**
   * How long nobody worked before the agent was woken again, by the host or by
   * a background task's end, or went on after Claude Code was closed and opened
   * again, in milliseconds, added up. A clock of the turn's work leaves it out.
   * Absent for none.
   */
  idleMs?: number;
  /**
   * What the model wrote in the turn and how long it took to write it, for
   * its speed: the output tokens of each answer, and the time from what the
   * agent was handed (the prompt, a tool's result) to the answer's last
   * line, so time spent running tools is left out. Absent from a host that
   * does not send the counts.
   */
  output?: { tokens: number; ms: number };
  /** The last turn, while the agent has not answered in words (a note on the
   * way is no answer) or a call is open, until its screen shows it back at its prompt (`endLeftTurns`). */
  working: boolean;
}
