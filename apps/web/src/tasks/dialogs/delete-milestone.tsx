import type { MilestoneEntity } from '@oppenheimer/frontend-consumer';
import { useDeleteMilestone } from '@oppenheimer/frontend-consumer/react';
import { ConfirmDialog } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * Delete a milestone, asked for from its Edit milestone dialog, which steps
 * aside for it. Its tasks stay, with no milestone.
 */
export function DeleteMilestoneDialog({
  milestone,
  onClose,
  onDeleted,
}: {
  milestone: MilestoneEntity;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const remove = useDeleteMilestone({
    onSuccess: () => onDeleted(),
  });

  return (
    <ConfirmDialog
      title={t('tasks.milestone.deleteTitle', { name: milestone.name })}
      description={t('tasks.milestone.deleteDescription')}
      confirmLabel={t('tasks.milestone.delete')}
      pendingLabel={t('tasks.milestone.deleting')}
      pending={remove.isPending}
      error={remove.error}
      errorFallback={t('tasks.milestone.deleteFailed')}
      onClose={onClose}
      onConfirm={() => remove.mutate(milestone.id)}
    />
  );
}
