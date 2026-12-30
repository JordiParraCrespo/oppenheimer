import { ComposerStackRow, ComposerTaskList } from '@oppenheimer/design-system-web';
import { ListChecks } from '@oppenheimer/design-system-web/icons';
import type { ChatTodo } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';

/** How the list draws each state of the agent's own. */
const STATES = {
  completed: 'done',
  in_progress: 'running',
  pending: 'todo',
} as const satisfies Record<ChatTodo['status'], string>;

/** The agent's current task list on the composer's stack, the way Codex keeps it in reach. */
export function ChatTasks({ todos, done }: { todos: readonly ChatTodo[]; done: number }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col">
      <ComposerStackRow icon={<ListChecks />} muted>
        {t('sessions.chat.tasks', { done, count: todos.length })}
      </ComposerStackRow>
      <ComposerTaskList
        tasks={todos.map((todo, index) => ({
          id: String(index),
          label: todo.text,
          state: STATES[todo.status],
        }))}
      />
    </div>
  );
}
