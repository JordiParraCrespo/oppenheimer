import { isAside } from './chat-asides';
import { exploredRuns } from './explored-calls';
import type { ChatSharedFile } from './session-chat-files';
import type {
  ChatFileEdit,
  ChatStep,
  ChatToolCall,
  ChatTranscriptImage,
  ChatTurn,
} from './session-chat-types';
import type { ChatTaskStatus } from './task-status';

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
  /** Where the work stood, as Claude Code summed it up, on its own or for `/recap`. */
  | { kind: 'recap'; id: string; text: string }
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
    const next = turn.steps[index + 1];
    // An aside can come a day later: it says nothing of how long the step before it took.
    const block = blockOf(step, next && isAside(next) ? undefined : next);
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
    case 'recap':
      return { kind: 'recap', id: step.id, text: step.text };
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
 * which is that command's whole answer, that it was stopped or compacted, a recap,
 * and a move to another model, which holds for the turns after it. The
 * words it said on the way there fold with the work they narrated.
 */
const SETTLED_KINDS = new Set<ChatBlock['kind']>([
  'model',
  'notice',
  'output',
  'recap',
  'plan',
  'question',
  'changes',
  'images',
  'file',
  'visual',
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
    // A background task that ends after the answer brings words of its own: both are kept.
    else if (block.kind !== 'task' && !SETTLED_KINDS.has(block.kind)) break;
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
