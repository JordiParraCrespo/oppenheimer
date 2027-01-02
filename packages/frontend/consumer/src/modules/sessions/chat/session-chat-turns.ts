import { isAside } from './chat-asides';
import { answersOf, classify } from './session-chat-entries';
import { WritingClock } from './session-chat-speed';
import { ChatTaskLedger, foldTasks } from './session-chat-tasks';
import type { ChatPrompt, ChatStep, ChatToolCall, ChatTurn } from './session-chat-types';

/** The entries in turns: a turn opens at each prompt the person typed. */
export function toTurns(entries: readonly unknown[]): ChatTurn[] {
  return buildTurns(entries.length, (index) => entries[index], 0).turns;
}

/**
 * A subagent's own lines in turns, read as the session's are: its first
 * prompt is the task it was given.
 */
export function sidechainTurns(entries: readonly unknown[]): ChatTurn[] {
  return buildTurns(entries.length, (index) => entries[index], 0, true).turns;
}

/**
 * The turns from entry `from` of `count` on, with the entry each one starts
 * at. `from` is where a turn starts (a prompt), or the first entry.
 */
export function buildTurns(
  count: number,
  entryAt: (index: number) => unknown,
  from: number,
  sidechain = false,
  /** The model the agent last answered on before `from`, so a change across a build is still seen. */
  before: string | null = null,
  /** The task list the turns before `from` left. */
  tasks: ChatTaskLedger = new ChatTaskLedger(),
): { turns: ChatTurn[]; starts: number[] } {
  let model = before;
  const turns: ChatTurn[] = [];
  const starts: number[] = [];
  const calls = new Map<string, ChatToolCall>();
  const answered = new Set<ChatTurn>();
  /** How many steps a turn held when the host last woke its agent, with the asides noted since. */
  const woken = new Map<ChatTurn, number>();
  /** Turns whose process is gone, until the agent writes on them again. */
  const left = new Set<ChatTurn>();
  const writing = new WritingClock<ChatTurn>();
  const current = (id: string, at: Date | null, index: number): ChatTurn => {
    const last = turns.at(-1);
    if (last) return last;
    starts.push(index);
    return open(turns, null, id, at);
  };

  /** Nobody is at work on the turn. A wake before the agent wrote since the last one finds it at work. */
  const isSettled = (turn: ChatTurn): boolean =>
    woken.get(turn) !== turn.steps.length && (!isWorking(turn) || answered.has(turn));
  /** The agent is woken at `at`: what a settled turn waited until then was nobody's work. */
  const addWait = (turn: ChatTurn, at: Date | null): void => {
    if (!at || !turn.lastAt || at <= turn.lastAt || !isSettled(turn)) return;
    turn.idleMs = (turn.idleMs ?? 0) + (at.getTime() - turn.lastAt.getTime());
  };

  for (let index = from; index < count; index += 1) {
    const reading = classify(entryAt(index), index, sidechain);
    if (!reading) continue;
    if (reading.kind !== 'steps' && reading.kind !== 'prompt') writing.line(reading.at);
    switch (reading.kind) {
      case 'prompt': {
        const taken = takenAt(reading.prompt, index, entryAt, sidechain);
        writing.line(taken);
        // Sent while the agent worked: the turn it goes on from ran until then, its last tool included.
        // `/compact` is stamped before the summary above it too, but the turn before it had ended.
        const ended = turns.at(-1);
        const sentAt = reading.prompt.at;
        if (ended && taken && sentAt && taken > sentAt && !isSettled(ended)) ended.lastAt = taken;
        starts.push(index);
        open(turns, reading.prompt, reading.prompt.id, taken);
        continue;
      }
      case 'steps': {
        const turn = current(reading.steps[0]?.id ?? `entry-${index}`, reading.at, index);
        if (reading.steps.length > 0 && reading.steps.every(isAside)) {
          // It wakes nobody: a settled turn keeps when it ended, one at work was at work then.
          const fresh = woken.get(turn) === turn.steps.length;
          // Work nobody has begun, a prompt or a wake, may have come with the reopening.
          if (reading.reopened && !fresh && turn.steps.some((step) => !isAside(step))) {
            endCalls(turn);
            writing.line(reading.at);
            answered.add(turn);
            left.add(turn);
          }
          if (reading.at && !isSettled(turn)) turn.lastAt = reading.at;
          turn.steps.push(...reading.steps);
          if (fresh) woken.set(turn, turn.steps.length);
          continue;
        }
        const compactedAtRest = isSettled(turn) && reading.steps.every(isCompaction);
        // A background task's end wakes the agent, as the host does, and so
        // does whatever it writes first on a turn its last process left.
        const resumed = !compactedAtRest && left.delete(turn);
        if (resumed || reading.steps.some((step) => step.kind === 'task'))
          addWait(turn, reading.at);
        // The agent at work again (a background task's end woke it) after a
        // command the CLI answered: the turn is no longer settled by that answer.
        if (reading.steps.length > 0) answered.delete(turn);
        if (reading.model && model && reading.model !== model) {
          turn.steps.push({
            kind: 'model',
            id: `${reading.id}:model`,
            at: reading.at,
            model: reading.model,
          });
        }
        writing.line(reading.at, {
          turn,
          message: reading.messageId ?? reading.id,
          tokens: reading.outputTokens ?? null,
        });
        model = reading.model ?? model;
        turn.model = reading.model ?? turn.model;
        turn.contextTokens = reading.contextTokens ?? turn.contextTokens;
        if (reading.at && !compactedAtRest) turn.lastAt = reading.at;
        for (const step of reading.steps) {
          if (step.kind === 'tool') calls.set(step.call.id, step.call);
          turn.steps.push(step);
        }
        continue;
      }
      case 'woken': {
        const turn = turns.at(-1);
        if (turn) {
          addWait(turn, reading.at);
          answered.delete(turn);
          woken.set(turn, turn.steps.length);
          if (reading.at) turn.lastAt = reading.at;
        }
        continue;
      }
      case 'answered': {
        const turn = turns.at(-1);
        if (turn) {
          // What a command printed is noted on a turn that had ended without moving its end.
          if (reading.at && !isSettled(turn)) turn.lastAt = reading.at;
          answered.add(turn);
          if (reading.output) turn.steps.push(printedBy(turn, reading.output));
        }
        continue;
      }
      case 'results':
        for (const result of reading.results) {
          const call = calls.get(result.toolUseId);
          if (!call) continue;
          call.status = result.failed ? 'failed' : 'done';
          call.output = result.output;
          call.images = result.images;
          if (call.questions && !result.failed) call.answers = answersOf(result.output);
          call.truncated ||= result.truncated;
          call.finishedAt = reading.at;
        }
        if (reading.interrupted) endStopped(turns.at(-1), reading.id, reading.at);
        continue;
    }
  }

  const last = turns.at(-1);
  if (last) {
    // Woken and nothing written since: the agent is on it, as after a prompt.
    const fresh = woken.get(last) === last.steps.length;
    last.working = !answered.has(last) && (fresh || isWorking(last));
  }
  writing.settle();
  foldTasks(turns, tasks);
  return { turns, starts };
}

/**
 * When the agent took a prompt: Claude Code stamps one sent while it worked
 * with when it was sent, before the lines above it, and takes it after them.
 * Read off those lines, back to the first the agent wrote, so a build that
 * starts at the prompt finds what a build of every line held does.
 */
function takenAt(
  prompt: ChatPrompt,
  index: number,
  entryAt: (index: number) => unknown,
  sidechain: boolean,
): Date | null {
  let taken = prompt.at;
  if (!taken) return null;
  for (let above = index - 1; above >= 0; above -= 1) {
    const reading = classify(entryAt(above), above, sidechain);
    if (!reading) continue;
    const at = reading.kind === 'prompt' ? reading.prompt.at : reading.at;
    if (at && at > taken) taken = at;
    if (at && reading.kind !== 'prompt') break;
  }
  return taken;
}

function open(turns: ChatTurn[], prompt: ChatPrompt | null, id: string, at: Date | null): ChatTurn {
  const turn: ChatTurn = {
    id,
    prompt,
    steps: [],
    model: null,
    contextTokens: null,
    startedAt: at,
    lastAt: at,
    working: false,
  };
  turns.push(turn);
  return turn;
}

/** Notes that the person stopped the turn, once the last of the calls it cut has its result. */
function endStopped(turn: ChatTurn | undefined, id: string, at: Date | null): void {
  if (!turn || turn.steps.some((step) => step.kind === 'tool' && step.call.status === 'running'))
    return;
  turn.steps.push({ kind: 'notice', id: `${id}:stopped`, at, notice: 'interrupted' });
  if (at) turn.lastAt = at;
}

/** The process that ran these calls is gone: the turn ended with its last result, and none will come for the open ones. */
function endCalls(turn: ChatTurn): void {
  for (const step of turn.steps) {
    if (step.kind !== 'tool') continue;
    const { call } = step;
    if (call.status === 'running') call.status = 'failed';
    if (call.finishedAt && (!turn.lastAt || call.finishedAt > turn.lastAt)) {
      turn.lastAt = call.finishedAt;
    }
  }
}

/** What a command printed, as the chat draws it: `/recap` prints the words Claude Code leaves on its own. */
function printedBy(turn: ChatTurn, output: Extract<ChatStep, { kind: 'output' }>): ChatStep {
  if (turn.prompt?.text !== '/recap' || output.failed) return output;
  return { kind: 'recap', id: output.id, at: output.at, text: output.text };
}

/** The context compacted, which Claude Code also does on its own while nobody works. */
function isCompaction(step: ChatStep): boolean {
  return step.kind === 'notice' && step.notice === 'compacted';
}

/** The last turn is the agent's while a call is open or it has not answered in words; a note on the way is no answer. */
function isWorking(turn: ChatTurn): boolean {
  // A model change says nothing about whether the agent is done, and neither does an aside.
  const tail = turn.steps.filter((step) => step.kind !== 'model' && !isAside(step)).at(-1);
  // Asides with no prompt over them are nobody's work.
  if (tail === undefined) return turn.prompt !== null || !turn.steps.some(isAside);
  if (turn.steps.some((step) => step.kind === 'tool' && step.call.status === 'running'))
    return true;
  // A note is written on the way to the next call.
  if (tail.kind === 'reply') return tail.note === true;
  return tail.kind !== 'notice' && tail.kind !== 'output';
}

/** The model the last of these turns answered on, for a build that starts after them. */
export function lastModel(turns: readonly ChatTurn[]): string | null {
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const model = turns[index]?.model;
    if (model) return model;
  }
  return null;
}
