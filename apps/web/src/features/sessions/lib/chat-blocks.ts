import type {
  ChatCommandTail,
  ChatFileEdit,
  ChatSharedFile,
  ChatStatus,
  ChatStep,
  ChatTaskStatus,
  ChatTodo,
  ChatToolCall,
  ChatToolKind,
  ChatTranscriptImage,
  ChatTurn,
  SessionChat,
} from '@oppenheimer/frontend-consumer';
import type { ChatUsageContext } from '@oppenheimer/frontend-web';
import { CODING_AGENTS } from '@oppenheimer/shared/agents';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { exploredRuns } from './explored';
import type { FileHandOff } from './file-hand-off';

/** How a session pane reads its session: the grid, or the chat (0.7). */
export type SessionView = 'terminal' | 'chat';

/**
 * The view every session pane opens on, a member's and a guest's: the
 * terminal, which draws at once from the grid this tab kept of the session
 * (`terminal-snapshots.ts`), where the chat waits for the host to resend the
 * whole transcript each time the pane mounts, moving between sessions too.
 * Chat is a press away once that transcript has come (`useChatReading`).
 */
export const DEFAULT_SESSION_VIEW: SessionView = 'terminal';

/**
 * What a session pane hands its terminal about the chat: the chat its stream
 * feeds, the view the reader picked, and the chat view itself, which the
 * terminal draws over its grid without knowing what it is.
 */
export interface PaneReading {
  chat: SessionChat;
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

/** What the chat's composer needs to carry files: the session they go to, and the pane's hand-off. */
export interface ChatAttach {
  sessionId: string;
  files: FileHandOff;
}

/**
 * A file a turn changed: its line counts summed over every edit to it, and
 * the edits themselves in order, for the viewer its row opens. `truncated`
 * when the host cut one of them, so what is shown is not the whole change.
 */
export interface ChangedFile {
  path: string;
  additions: number;
  deletions: number;
  edits: ChatFileEdit[];
  truncated: boolean;
}

/**
 * How a turn of the chat view is drawn: its steps in blocks. A run of tool
 * calls folds into one group with a verb summary ("Read 3 files, ran 2
 * commands"), the way Synara and Codex fold work, and a run of calls that
 * only look around (reads, searches, listings, `ls` and `rg`) is an
 * `explored` group of its own, which names what it looked at; a call of
 * the other sort ends either run. A plan is a card of its
 * own, and so are questions the agent asked, with what was answered; the
 * images a call's result carried (a screenshot the agent read) follow its
 * group as tiles that open; a turn that has settled after changing files ends on the
 * card that lists them, as Codex's does. The task list is not here: the composer keeps
 * it (`latestTodos`), because each `TodoWrite` restates the whole list.
 */
export type ChatBlock =
  | { kind: 'reply'; id: string; text: string }
  | { kind: 'thinking'; id: string; text: string; seconds: number | null }
  | { kind: 'tools'; id: string; calls: ChatToolCall[] }
  | { kind: 'explored'; id: string; calls: ChatToolCall[] }
  /** Calls that each started a subagent, side by side, each with what it did. */
  | { kind: 'subagents'; id: string; calls: ChatToolCall[] }
  | { kind: 'plan'; id: string; call: ChatToolCall }
  | { kind: 'question'; id: string; call: ChatToolCall }
  | { kind: 'notice'; id: string; notice: 'interrupted' | 'compacted' }
  /** The agent moved to another model: the id it answers on from here. */
  | { kind: 'model'; id: string; model: string }
  /** What a command the CLI answered itself printed (`/context`). */
  | { kind: 'output'; id: string; text: string; failed: boolean }
  | { kind: 'task'; id: string; status: ChatTaskStatus; summary: string | null }
  | { kind: 'changes'; id: string; files: ChangedFile[] }
  /** What the call read them from, a path or a URL, when it says. */
  | { kind: 'images'; id: string; source: string | null; images: ChatTranscriptImage[] }
  /** A file the agent showed the person (`runner sessions send-file`). */
  | { kind: 'file'; id: string; file: ChatSharedFile }
  /** A visual the agent showed the person (`runner sessions show`), as its host sent it. */
  | { kind: 'visual'; id: string; spec: unknown };

export function blocksOf(turn: ChatTurn): ChatBlock[] {
  const blocks: ChatBlock[] = [];
  turn.steps.forEach((step, index) => {
    const block = blockOf(step, turn.steps[index + 1]);
    if (!block) return;
    const previous = blocks.at(-1);
    if (
      (block.kind === 'tools' && previous?.kind === 'tools') ||
      (block.kind === 'subagents' && previous?.kind === 'subagents')
    ) {
      previous.calls.push(...block.calls);
      return;
    }
    blocks.push(block);
  });
  const files = turn.working ? [] : changedFiles(turn.steps);
  if (files.length > 0) blocks.push({ kind: 'changes', id: `${turn.id}:changes`, files });
  return blocks.flatMap((block) =>
    block.kind === 'tools' ? runsOf(block).flatMap((run) => [run, ...imagesOf(run)]) : [block],
  );
}

type CallsBlock = Extract<ChatBlock, { kind: 'tools' | 'explored' }>;

/** A run of calls as the blocks it is: each stretch of exploring calls `explored`, the rest `tools`. */
function runsOf(group: Extract<ChatBlock, { kind: 'tools' }>): CallsBlock[] {
  return exploredRuns(group.calls).map((run, index) => ({
    kind: run.explored ? 'explored' : 'tools',
    id: index === 0 ? group.id : (run.items[0]?.id ?? group.id),
    calls: run.items,
  }));
}

/**
 * The images a group's calls read, one block per call, after the group:
 * placed once the calls are folded, so a call that read a picture never
 * splits the run it belongs to.
 */
function imagesOf(group: CallsBlock): ChatBlock[] {
  return group.calls.flatMap((call) => {
    const images = shownImages(call.images);
    return images.length > 0
      ? [{ kind: 'images' as const, id: `${call.id}:images`, source: call.target, images }]
      : [];
  });
}

function blockOf(step: ChatStep, next: ChatStep | undefined): ChatBlock | null {
  switch (step.kind) {
    case 'reply':
      return { kind: 'reply', id: step.id, text: step.text };
    case 'thinking':
      return {
        kind: 'thinking',
        id: step.id,
        text: step.text,
        seconds: secondsBetween(step, next),
      };
    case 'notice':
      return { kind: 'notice', id: step.id, notice: step.notice };
    case 'model':
      return { kind: 'model', id: step.id, model: step.model };
    case 'output':
      return { kind: 'output', id: step.id, text: step.text, failed: step.failed };
    case 'task':
      return { kind: 'task', id: step.id, status: step.status, summary: step.summary };
    case 'file':
      return { kind: 'file', id: step.id, file: step.file };
    case 'visual':
      return { kind: 'visual', id: step.id, spec: step.spec };
    case 'tool':
      if (step.call.kind === 'todo') return null;
      if (step.call.kind === 'plan' && step.call.plan) {
        return { kind: 'plan', id: step.id, call: step.call };
      }
      if (step.call.kind === 'question' && step.call.questions?.length) {
        return { kind: 'question', id: step.id, call: step.call };
      }
      if (step.call.kind === 'agent') return { kind: 'subagents', id: step.id, calls: [step.call] };
      return { kind: 'tools', id: step.id, calls: [step.call] };
  }
}

/**
 * What a folded turn keeps besides its answer: its cards and its pictures,
 * what was asked and answered among them, what a slash command printed,
 * which is that command's whole answer, and a move to another model, which
 * holds for the turns after it. The words it said on the way there fold
 * with the work they narrated.
 */
const SETTLED_KINDS = new Set<ChatBlock['kind']>([
  'model',
  'output',
  'plan',
  'question',
  'changes',
  'images',
  'file',
  'subagents',
]);

/**
 * What a folded turn shows: its cards, and its answer, the words it said
 * after its last piece of work, every one of them, since one message's text
 * blocks arrive as replies of their own. The cards it closes on do not end
 * the answer.
 */
export function foldedBlocks(blocks: ChatBlock[]): ChatBlock[] {
  const answer = new Set<ChatBlock>(answerOf(blocks));
  return blocks.filter((block) => answer.has(block) || SETTLED_KINDS.has(block.kind));
}

/** A turn's answer: its reply blocks after its last piece of work, in order. */
function answerOf(blocks: ChatBlock[]): Extract<ChatBlock, { kind: 'reply' }>[] {
  const answer: Extract<ChatBlock, { kind: 'reply' }>[] = [];
  for (let index = blocks.length - 1; index >= 0; index--) {
    const block = blocks[index];
    if (block.kind === 'reply') answer.unshift(block);
    else if (!SETTLED_KINDS.has(block.kind)) break;
  }
  return answer;
}

/** What copying a settled turn's answer puts on the clipboard: its replies, a blank line apart. */
export function answerTextOf(blocks: ChatBlock[]): string {
  return answerOf(blocks)
    .map((block) => block.text)
    .join('\n\n');
}

/** The images that came with a preview: one the host only named has nothing to show. */
export function shownImages(images: readonly ChatTranscriptImage[] | null): ChatTranscriptImage[] {
  return images?.filter((image) => image.src !== null) ?? [];
}

/**
 * How long the agent thought, read off the transcript: from the thinking's
 * line to the next one. None when either has no time, or for the last step,
 * which may still be under way.
 */
function secondsBetween(step: ChatStep, next: ChatStep | undefined): number | null {
  if (!step.at || !next?.at) return null;
  return Math.max(1, Math.round((next.at.getTime() - step.at.getTime()) / 1000));
}

/** Every file the turn's edits and writes touched, in the order first touched. */
function changedFiles(steps: readonly ChatStep[]): ChangedFile[] {
  const files = new Map<string, ChangedFile>();
  for (const step of steps) {
    if (step.kind !== 'tool' || !step.call.diff || !step.call.target) continue;
    if (step.call.status === 'failed') continue;
    const file = files.get(step.call.target) ?? {
      path: step.call.target,
      additions: 0,
      deletions: 0,
      edits: [],
      truncated: false,
    };
    file.additions += step.call.diff.additions;
    file.deletions += step.call.diff.deletions;
    file.edits.push(...(step.call.edits ?? []));
    file.truncated ||= step.call.editsTruncated;
    files.set(file.path, file);
  }
  return [...files.values()];
}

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

/**
 * The task list the composer keeps in reach: the last one the agent wrote in
 * the latest turn. A `TodoWrite` list is that turn's plan and goes with it;
 * Claude Code's task list (`TaskCreate`, `TaskUpdate`) is the session's,
 * so it stays in reach across turns until the agent changes it again.
 */
export function latestTodos(turns: readonly ChatTurn[]): ChatTodo[] | null {
  for (let t = turns.length - 1; t >= 0; t -= 1) {
    const steps = turns[t]?.steps ?? [];
    for (let i = steps.length - 1; i >= 0; i -= 1) {
      const step = steps[i];
      if (step?.kind !== 'tool' || step.call.kind !== 'todo') continue;
      return t === turns.length - 1 || step.call.task ? step.call.todos : null;
    }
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

/** A Claude model's id, whose context windows are the two below. */
const CLAUDE_MODEL = /^claude-/;
/** The window a Claude model reads by default. */
const CONTEXT_WINDOW = 200_000;
/** The long-context window, which a session past the default is on. */
const LONG_CONTEXT_WINDOW = 1_000_000;

/**
 * The context as of the agent's last answer: the CLI's own figure when its
 * status line has sent one, which knows the window the session runs with;
 * otherwise counted off the transcript, which does not, so it is the
 * default window until the tokens could only fit the long one. That guess
 * is a Claude model's windows, so a turn another model answered (OpenCode
 * on GPT, say) is not counted: no meter beats one against the wrong window.
 */
export function latestContext(
  turns: readonly ChatTurn[],
  status: ChatStatus | null = null,
): ChatUsageContext | null {
  if (status?.context) {
    const { usedPercent, window } = status.context;
    return { tokens: Math.round((usedPercent / 100) * window), window };
  }
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const tokens = turns[i]?.contextTokens;
    if (!tokens) continue;
    if (!CLAUDE_MODEL.test(turns[i]?.model ?? '')) return null;
    return { tokens, window: tokens > CONTEXT_WINDOW ? LONG_CONTEXT_WINDOW : CONTEXT_WINDOW };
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

/** A tool's kind as the chat names it: a plan or a task list is never in a group. */
export type GroupKind = Exclude<ChatToolKind, 'todo' | 'plan'>;

export function groupKindOf(kind: ChatToolKind): GroupKind {
  return kind === 'todo' || kind === 'plan' ? 'other' : kind;
}

/**
 * What a command was for, in the agent's own words ("Measuring gas vs
 * execution time across iteration counts"), as its terminal names the call;
 * none for any other kind of call, or a command that did not say.
 */
export function commandPurposeOf(call: ChatToolCall): string | null {
  return call.kind === 'command' && call.description ? call.description : null;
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

/** The one kind every call in a group shares, for its glyph; `other` when they differ. */
export function sharedKindOf(calls: readonly ChatToolCall[]): GroupKind {
  const [first, ...rest] = calls;
  if (!first) return 'other';
  const kind = groupKindOf(first.kind);
  return rest.every((call) => groupKindOf(call.kind) === kind) ? kind : 'other';
}

/** A path as the eye reads it: the file's name first, its folder after it. */
export function pathParts(path: string): { name: string; folder: string } {
  const trimmed = path.replace(/\/+$/, '');
  const slash = trimmed.lastIndexOf('/');
  return slash < 0
    ? { name: trimmed, folder: '' }
    : { name: trimmed.slice(slash + 1), folder: trimmed.slice(0, slash) };
}

const SIZE_UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;
const sizeFormats = new Map<string, Intl.NumberFormat>();

/** A file's size in the reader's words ("2.4 MB"), its formatters made once per locale and unit. */
export function fileSize(bytes: number, locale: string): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const key = `${locale}:${unit}`;
  let format = sizeFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: SIZE_UNITS[unit],
      unitDisplay: unit === 0 ? 'long' : 'short',
      maximumFractionDigits: unit === 0 ? 0 : 1,
    });
    sizeFormats.set(key, format);
  }
  return format.format(value);
}

/** The first line of a failure, shown under its call without opening it. */
export function firstLine(text: string | null): string | null {
  const line = text
    ?.split('\n')
    .map((part) => part.trim())
    .find(Boolean);
  return line ?? null;
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * What a running command printed, off the agent's screen, if it is this
 * command's: the screen names the call it draws (cut short, or with a
 * prefix the agent drops), so the call's command has to hold what the
 * screen shows of it. None when it is another command's, or there is none.
 */
export function tailLinesOf(
  tail: ChatCommandTail | undefined,
  command: string | null,
): readonly string[] | null {
  if (!tail) return null;
  if (tail.command && !squash(command ?? '').includes(squash(tail.command))) return null;
  return tail.lines;
}

/** A span of the chat's work as its header says it, live or settled: "48s", "1m 13s". */
export function formatChatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** How long a settled turn ran. */
export function elapsedOf(turn: ChatTurn): string | null {
  if (!turn.startedAt || !turn.lastAt) return null;
  return formatChatElapsed(turn.lastAt.getTime() - turn.startedAt.getTime() - (turn.idleMs ?? 0));
}

/**
 * Where a live turn's clock counts from: its start, moved on by the time it
 * sat settled before a wake, so the clock says how long the agent has worked.
 */
export function workingSince(turn: ChatTurn): Date | null {
  if (!turn.startedAt) return null;
  return new Date(turn.startedAt.getTime() + (turn.idleMs ?? 0));
}

/**
 * The agent catalog's models by id, as people say them ("GPT-6.1 Sol"):
 * each id as the CLI takes it, and without the provider OpenCode puts in
 * front of it (`anthropic/`), which is how OpenCode names the model that
 * answered.
 */
const MODEL_LABELS: ReadonlyMap<string, string> = new Map(
  Object.values(CODING_AGENTS).flatMap((agent) =>
    agent.models.flatMap((model): [string, string][] => [
      [model.id, model.label],
      [model.id.slice(model.id.indexOf('/') + 1), model.label],
    ]),
  ),
);

/**
 * A model id as people say it: the catalog's name for it ("GPT-6.1 Sol"),
 * else a Claude id read as one (`claude-opus-5-5` reads "Opus 5.5"). Any
 * other is shown as it came.
 */
export function modelName(model: string | null): string | null {
  if (!model) return null;
  const known = MODEL_LABELS.get(model);
  if (known) return known;
  const match = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(model);
  if (!match) return model;
  const [, family = '', major, minor] = match;
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ''}`;
}
