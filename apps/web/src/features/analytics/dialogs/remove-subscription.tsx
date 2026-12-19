import type { SubscriptionEntity } from '@oppenheimer/frontend-consumer';
import { useDeleteSubscription } from '@oppenheimer/frontend-consumer/react';
import { ConfirmDialog } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/** Forget a plan and what it charged; a plan that stopped is cancelled from Edit instead. */
export function RemoveSubscriptionDialog({
  subscription,
  onClose,
}: {
  subscription: SubscriptionEntity;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const remove = useDeleteSubscription({ onSuccess: onClose });

  return (
    <ConfirmDialog
      title={t('analytics.ai.subscriptions.removeTitle', { name: subscription.name })}
      description={t('analytics.ai.subscriptions.removeBody')}
      confirmLabel={t('analytics.ai.subscriptions.remove')}
      pendingLabel={t('analytics.ai.subscriptions.removing')}
      pending={remove.isPending}
      error={remove.error}
      errorFallback={t('analytics.ai.subscriptions.removeFailed')}
      onClose={onClose}
      onConfirm={() => remove.mutate(subscription.id)}
    />
  );
}
