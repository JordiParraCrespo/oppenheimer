import type { ChatTodo } from '@oppenheimer/frontend-consumer';

/**
 * The agent's task list while there is work left on it, and how much is done;
 * null for none. A list the agent has finished is history, which the turn
 * already tells.
 */
export function openTasks(
  todos: readonly ChatTodo[] | null,
): { todos: readonly ChatTodo[]; done: number } | null {
  if (!todos) return null;
  const done = todos.filter((todo) => todo.status === 'completed').length;
  return done < todos.length ? { todos, done } : null;
}
