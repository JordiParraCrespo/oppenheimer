import type { ChatItemTodo } from '@oppenheimer/shared/schemas/chat-item';
import type { ChatToolCall, ChatTurn } from './session-chat';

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
      status: ChatItemTodo['status'] | 'deleted' | null;
    }
  | { op: 'read' };

const STATUSES: ReadonlySet<unknown> = new Set(['pending', 'in_progress', 'completed', 'deleted']);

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
        status: STATUSES.has(input.status) ? (input.status as ChatItemTodo['status']) : null,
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
   * Applies a call. A failed one changed nothing; a create still running
   * holds its place under the call's id until its number is in.
   */
  apply(call: ChatToolCall): void {
    const change = call.task;
    if (!change || change.op === 'read' || call.status === 'failed') return;
    if (change.op === 'create') {
      const id = CREATED.exec(call.output ?? '')?.[1] ?? `call:${call.id}`;
      this.tasks.set(id, { text: change.subject, status: 'pending' });
      return;
    }
    const task = this.tasks.get(change.id);
    if (!task) return;
    if (change.status === 'deleted') {
      this.tasks.delete(change.id);
      return;
    }
    this.tasks.set(change.id, {
      text: change.subject ?? task.text,
      status: change.status ?? task.status,
    });
  }

  list(): ChatItemTodo[] {
    return [...this.tasks.values()];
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

/** The ledger these turns leave, for a build that starts after them. */
export function ledgerOf(turns: readonly ChatTurn[]): ChatTaskLedger {
  const ledger = new ChatTaskLedger();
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
