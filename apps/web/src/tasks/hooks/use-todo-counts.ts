import { type TodoOptions, todoCounts } from '@oppenheimer/frontend-consumer';
import { useSessions, useTodoTasks } from '@oppenheimer/frontend-consumer/react';

/**
 * A day's TODO counts for the header and the sidebar (`todoCounts`): what is
 * left, not counting tasks an agent is working on, and what is done, from
 * the tasks To do may list that day as the API answers them. `short` says
 * the day's read stopped before its last page, so the counts are at least
 * these: a count shows it as "*n*+". Undefined until both those tasks and
 * the sessions are read.
 */
export function useTodoCounts(day: string, options: TodoOptions) {
  const { data: sessions } = useSessions({
    select: (rows) => new Map(rows.map((row) => [row.id, row])),
  });
  const { data: counts } = useTodoTasks(day, options.today, {
    select: (walk) => {
      const counted = todoCounts(walk.tasks, day, options, sessions);
      return counted && { ...counted, short: walk.stoppedShort !== null };
    },
  });
  return counts;
}
