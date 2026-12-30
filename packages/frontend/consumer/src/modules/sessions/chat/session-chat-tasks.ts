import type { ChatItemTodo } from '@oppenheimer/shared/schemas/chat-item';
import type { ChatToolCall, ChatTurn } from './session-chat-types';

/**
 * Claude Code's task list as the newer CLIs keep it: `TaskCreate` adds one
 * task, `TaskUpdate` moves or renames one by its number, `TaskList` and
 * `TaskGet` read it. Unlike `TodoWrite`, no call restates the list, so the
 * chat folds the calls in order and hands each one the list as it stood
 * after it, the shape a `TodoWrite` call already has.
 */

/** What one task call did to the list. */
export type ChatTaskChange =
  | { op: 'create'; subject: string }
  | {
      op: 'update';
      /** The task's number, as the CLI gave it back (`Task #3 created…`). */
      id: string;
      subject: string | null;
      status: ChatTaskStatus | null;
    }
  | { op: 'read' };

/** A status `TaskUpdate` sets: a list item's, or `deleted`, which takes the task out. */
type ChatTaskStatus = ChatItemTodo['status'] | 'deleted';

const STATUSES: readonly ChatTaskStatus[] = ['pending', 'in_progress', 'completed', 'deleted'];

function isTaskStatus(value: unknown): value is ChatTaskStatus {
  return STATUSES.some((status) => status === value);
}

/** The number `TaskCreate` answers with: "Task #12 created successfully: …". */
const CREATED = /\bTask #(\w+)\b/;

function words(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** What a task tool's call does to the list; none for a tool that is not one. */
export function taskChangeOf(
  name: string,
  input: Readonly<Record<string, unknown>>,
): ChatTaskChange | null {
  switch (name) {
    case 'TaskCreate': {
      const subject = words(input.subject);
      return subject ? { op: 'create', subject } : { op: 'read' };
    }
    case 'TaskUpdate': {
      const id =
        words(input.taskId) ?? (typeof input.taskId === 'number' ? String(input.taskId) : null);
      if (!id) return { op: 'read' };
      return {
        op: 'update',
        id,
        subject: words(input.subject),
        status: isTaskStatus(input.status) ? input.status : null,
      };
    }
    case 'TaskList':
    case 'TaskGet':
      return { op: 'read' };
    default:
      return null;
  }
}

/** The list as the calls so far left it, in the order the tasks were made. */
export class ChatTaskLedger {
  private readonly tasks = new Map<string, ChatItemTodo>();
  /**
   * Whether this ledger has seen every task made. It has not when the lines
   * it reads start after the conversation's first (the console opens a long
   * session on its last turns), when an update names a task it never saw
   * made, or when a create ends without the number its result is read for:
   * the list would then be part of the CLI's, drawn as the whole of it, so
   * there is none until the earlier lines are read.
   */
  private whole: boolean;

  constructor(whole = true) {
    this.whole = whole;
  }

  /**
   * Applies a call. A failed one changed nothing; a create still running
   * holds its place under the call's id until its number is in.
   */
  apply(call: ChatToolCall): void {
    const change = call.task;
    if (!change || change.op === 'read' || call.status === 'failed') return;
    if (change.op === 'create') {
      const id = CREATED.exec(call.output ?? '')?.[1];
      if (!id && call.status === 'done') this.whole = false;
      this.tasks.set(id ?? `call:${call.id}`, { text: change.subject, status: 'pending' });
      return;
    }
    const task = this.tasks.get(change.id);
    if (!task) {
      this.whole = false;
      return;
    }
    if (change.status === 'deleted') {
      this.tasks.delete(change.id);
      return;
    }
    this.tasks.set(change.id, {
      text: change.subject ?? task.text,
      status: change.status ?? task.status,
    });
  }

  /** The list, or none while it may be missing tasks (`whole`). */
  list(): ChatItemTodo[] | null {
    return this.whole ? [...this.tasks.values()] : null;
  }
}

/**
 * Folds the task calls of these turns, in order, onto `ledger`, and gives
 * each one the list as it stood after it.
 */
export function foldTasks(turns: readonly ChatTurn[], ledger: ChatTaskLedger): void {
  for (const call of taskCalls(turns)) {
    ledger.apply(call);
    call.todos = ledger.list();
  }
}

/**
 * The ledger these turns leave, for a build that starts after them; `whole`
 * when they start at the conversation's first line.
 */
export function ledgerOf(turns: readonly ChatTurn[], whole: boolean): ChatTaskLedger {
  const ledger = new ChatTaskLedger(whole);
  for (const call of taskCalls(turns)) ledger.apply(call);
  return ledger;
}

function* taskCalls(turns: readonly ChatTurn[]): Generator<ChatToolCall> {
  for (const turn of turns) {
    for (const step of turn.steps) {
      if (step.kind === 'tool' && step.call.task) yield step.call;
    }
  }
}

/**
 * The task list the composer keeps in reach: the last one the agent wrote.
 * A `TodoWrite` list is its turn's plan and goes with that turn; Claude
 * Code's task list is the session's (the ledger above), so it stays in
 * reach across turns until the agent changes it again.
 */
export function latestTodos(turns: readonly ChatTurn[]): ChatItemTodo[] | null {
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
