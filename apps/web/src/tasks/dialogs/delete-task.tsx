import type { TaskEntity } from '@oppenheimer/frontend-consumer';
import { useDeleteTask } from '@oppenheimer/frontend-consumer/react';
import { ConfirmDialog, notifySuccess } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * Delete one task, asked for from its Edit task dialog, which steps aside for
 * it. Its sessions are untouched.
 */
export function DeleteTaskDialog({
  task,
  onClose,
  onDeleted,
}: {
  task: TaskEntity;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const remove = useDeleteTask({
    onSuccess: () => {
      notifySuccess('taskDeleted');
      onDeleted();
    },
  });

  return (
    <ConfirmDialog
      title={t('tasks.dialog.deleteTitle', { title: task.title })}
      description={t('tasks.dialog.deleteDescription')}
      confirmLabel={t('tasks.dialog.delete')}
      pendingLabel={t('tasks.dialog.deleting')}
      pending={remove.isPending}
      error={remove.error}
      errorFallback={t('tasks.dialog.deleteFailed')}
      onClose={onClose}
      onConfirm={() => remove.mutate(task.id)}
    />
  );
}
