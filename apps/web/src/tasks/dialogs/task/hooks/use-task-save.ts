import type { TaskEntity } from '@oppenheimer/frontend-consumer';
import { useCreateTask, useUpdateTask } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type TaskFormOutput, taskChangesOf, taskInputOf } from '../../../lib/task-form';

/**
 * Saving the form: a new task is added, one that exists sent only the fields
 * that changed, and either closes the dialog. `offTodo` is Remove from TODO, which waits for the save
 * too; a done task has none.
 */
export function useTaskSave(task: TaskEntity | null | undefined, onClose: () => void) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  // Only Remove from TODO pressed in this dialog, not a copy of the task's flag, which another
  // writer may change while it is open: the row shows the live flag, and Save sends `offTodo`
  // only when the reader pressed Remove. A day picked after it drops it, and the server's rule
  // puts the task back on To do.
  const [removed, setRemoved] = useState(false);
  const create = useCreateTask({
    onSuccess: () => {
      notifySuccess('taskAdded');
      onClose();
    },
  });
  const update = useUpdateTask({ onSuccess: onClose });
  const failure = create.error ?? update.error;

  return {
    submit: (next: TaskFormOutput) => {
      if (!task) {
        create.mutate(taskInputOf(next));
        return;
      }
      const changes = taskChangesOf(task, next);
      // Remove from TODO takes the day off too, one somebody gave it meanwhile included.
      const input = removed ? { ...changes, focusDate: null, offTodo: true } : changes;
      if (Object.keys(input).length === 0) onClose();
      else update.mutate({ id: task.id, input });
    },
    pending: create.isPending || update.isPending,
    error: failure ? resolveError(failure, t('tasks.dialog.saveFailed')) : null,
    offTodo:
      task && !task.isDone ? { value: removed || task.offTodo, onChange: setRemoved } : undefined,
  };
}
