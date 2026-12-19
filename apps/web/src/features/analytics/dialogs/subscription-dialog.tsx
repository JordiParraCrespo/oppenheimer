import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@oppenheimer/design-system-web';
import type { SubscriptionEntity } from '@oppenheimer/frontend-consumer';
import { useCreateSubscription, useUpdateSubscription } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { CreateSubscriptionDto } from '@oppenheimer/shared/schemas/subscription';
import { useTranslation } from 'react-i18next';
import { SubscriptionForm } from '../forms/subscription-form';
import { editsOf } from '../lib/subscriptions-view';

/** Add a plan, or change one: given a subscription, it edits that one. */
export function SubscriptionDialog({
  subscription,
  today,
  onClose,
}: {
  subscription?: SubscriptionEntity;
  today: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const create = useCreateSubscription({ onSuccess: onClose });
  const update = useUpdateSubscription({ onSuccess: onClose });
  const save = subscription ? update : create;
  const submit = (values: CreateSubscriptionDto) =>
    subscription
      ? update.mutate({ id: subscription.id, input: editsOf(subscription, values) })
      : create.mutate(values);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>
            {subscription
              ? t('analytics.ai.subscriptions.editTitle')
              : t('analytics.ai.subscriptions.addTitle')}
          </DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4 pb-7">
            <ErrorAlert error={save.error} fallback={t('analytics.ai.subscriptions.saveFailed')} />
            <SubscriptionForm
              values={
                subscription ?? {
                  name: '',
                  priceCents: Number.NaN,
                  currency: 'USD',
                  cycle: 'monthly',
                  startedOn: today,
                  endsOn: null,
                }
              }
              today={today}
              pending={save.isPending}
              submitLabel={
                subscription
                  ? t('analytics.ai.subscriptions.save')
                  : t('analytics.ai.subscriptions.add')
              }
              onSubmit={submit}
              onCancel={onClose}
            />
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
