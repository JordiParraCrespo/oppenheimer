import { useDeleteTask } from '@oppenheimer/frontend-consumer/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { useState } from 'react';

/** Deleting the task: asked first (`asking`), and the dialog closes once it is gone. */
export function useTaskDelete(onClose: () => void) {
  const [asking, setAsking] = useState(false);
  const remove = useDeleteTask({
    onSuccess: () => {
      notifySuccess('taskDeleted');
      onClose();
    },
  });

  return {
    asking,
    ask: () => setAsking(true),
    cancel: () => setAsking(false),
    confirm: (taskId: string) => remove.mutate(taskId),
    pending: remove.isPending,
    error: remove.error,
  };
}
