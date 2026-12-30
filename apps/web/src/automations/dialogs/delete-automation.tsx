import type { AutomationEntity } from '@oppenheimer/frontend-consumer';
import { useDeleteAutomation } from '@oppenheimer/frontend-consumer/react';
import { ConfirmDialog, notifySuccess } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/** Delete an automation, from its row's menu or its own page. */
export function DeleteAutomationDialog({
  automation,
  onClose,
  onDeleted,
}: {
  automation: AutomationEntity;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const remove = useDeleteAutomation({
    onSuccess: () => notifySuccess('automationDeleted', { name: automation.name }),
  });

  return (
    <ConfirmDialog
      title={t('automations.deleteDialog.title', { name: automation.name })}
      description={t('automations.deleteDialog.description')}
      confirmLabel={t('automations.deleteDialog.confirm')}
      pendingLabel={t('automations.deleteDialog.deleting')}
      pending={remove.isPending}
      error={remove.error}
      errorFallback={t('automations.deleteDialog.failed')}
      onClose={onClose}
      // On the call, so it is dropped once the person has left: nobody is pulled back to the list.
      onConfirm={() => remove.mutate(automation.id, { onSuccess: onDeleted })}
    />
  );
}
