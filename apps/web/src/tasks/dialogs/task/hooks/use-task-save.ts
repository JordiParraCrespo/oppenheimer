import type { TaskEntity } from '@oppenheimer/frontend-consumer';
import { useCreateTask, useUpdateTask } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TaskFormOutput } from '../../../lib/task-form';

/**
 * Saving the form: a new task is added, one that exists updated, and either
 * closes the dialog. `offTodo` is Remove from TODO, which waits for the save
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
      const input = { ...next, notes: next.notes?.trim() ?? '' };
      if (task)
        update.mutate({
          id: task.id,
          input: removed ? { ...input, offTodo: true } : input,
        });
      else create.mutate(input);
    },
    pending: create.isPending || update.isPending,
    error: failure ? resolveError(failure, t('tasks.dialog.saveFailed')) : null,
    offTodo:
      task && !task.isDone ? { value: removed || task.offTodo, onChange: setRemoved } : undefined,
  };
}
