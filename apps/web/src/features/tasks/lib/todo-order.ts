import { accountStorage } from '@oppenheimer/frontend-core';
import { addDays } from '@oppenheimer/frontend-web';

/**
 * A day's To do order, kept on this device: a list of task ids per day. A day's rows are pinned where they are first
 * drawn (`useTodoOrder`), and a drag reorders them; a task the stored order
 * does not name yet (added or due since) is drawn after the ones it does.
 */
export const TODO_ORDER_KEY = 'oppenheimer.plan.todo.order';

/** Days older than this are dropped on the next write, so storage does not grow without end. */
const KEEP_DAYS = 60;

type Stored = Record<string, string[]>;

function readAll(): Stored {
  try {
    const value: unknown = JSON.parse(accountStorage.getItem(TODO_ORDER_KEY) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const out: Stored = {};
    for (const [day, ids] of Object.entries(value)) {
      if (Array.isArray(ids)) out[day] = ids.filter((id): id is string => typeof id === 'string');
    }
    return out;
  } catch {
    // Storage switched off, or something unreadable: the list's own order.
    return {};
  }
}

export function storedTodoOrder(day: string): string[] {
  return readAll()[day] ?? [];
}

export function rememberTodoOrder(day: string, ids: readonly string[], today: string) {
  const oldest = addDays(today, -KEEP_DAYS);
  const kept = Object.fromEntries(Object.entries(readAll()).filter(([key]) => key >= oldest));
  try {
    accountStorage.setItem(TODO_ORDER_KEY, JSON.stringify({ ...kept, [day]: ids }));
  } catch {
    // Private browsing or a full quota: the order holds until the page reloads.
  }
}

/** `ids` in the stored order: the stored ones first, as stored, then the rest as they came. */
export function inStoredOrder(ids: readonly string[], stored: readonly string[]): string[] {
  const present = new Set(ids);
  const first = stored.filter((id) => present.has(id));
  const placed = new Set(first);
  return [...first, ...ids.filter((id) => !placed.has(id))];
}

/**
 * The stored order with `shown` (the rows drawn, in their order) pinned into
 * it: the stored rows drawn now take their slots in `shown`'s order, those not
 * drawn (a project filter hides them) keep theirs, and the rest of `shown`
 * joins at the foot.
 */
export function pinnedOrder(stored: readonly string[], shown: readonly string[]): string[] {
  const drawn = new Set(shown);
  const queue = [...shown];
  const out = stored.map((id) => (drawn.has(id) ? (queue.shift() ?? id) : id));
  return [...out, ...queue];
}
