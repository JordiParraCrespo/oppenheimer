import {
  Button,
  DatePicker,
  Field,
  FieldError,
  FieldLabel,
  Input,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import { useDatePickerCopy, useZodResolver } from '@oppenheimer/frontend-web';
import {
  type CreateSubscriptionDto,
  createSubscriptionSchema,
  type SubscriptionCycle,
} from '@oppenheimer/shared/schemas/subscription';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { input } from 'zod';
import { PriceInput } from '../components/price-input';

export type SubscriptionFormValues = input<typeof createSubscriptionSchema>;

/**
 * A paid plan: its name, its price a cycle in a currency, the day of its
 * first charge (every renewal falls on that day of the month) and, once
 * cancelled, its last day.
 */
export function SubscriptionForm({
  values,
  today,
  pending,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  values: SubscriptionFormValues;
  today: string;
  pending: boolean;
  submitLabel: string;
  onSubmit: (values: CreateSubscriptionDto) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const copy = useDatePickerCopy();
  const { register, control, handleSubmit, formState } = useForm<
    SubscriptionFormValues,
    unknown,
    CreateSubscriptionDto
  >({
    resolver: useZodResolver(createSubscriptionSchema),
    defaultValues: values,
  });
  const { errors } = formState;
  const startedOn = useWatch({ control, name: 'startedOn' });

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit(onSubmit)} noValidate>
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="subscription-name">
          {t('analytics.ai.subscriptions.form.name')}
        </FieldLabel>
        <Input
          {...register('name')}
          id="subscription-name"
          placeholder={t('analytics.ai.subscriptions.form.namePlaceholder')}
          autoComplete="off"
          aria-invalid={Boolean(errors.name)}
          autoFocus
        />
        <FieldError errors={[errors.name]} />
      </Field>
      <div className="grid grid-cols-[1fr_96px] gap-3">
        <Field data-invalid={Boolean(errors.priceCents)}>
          <FieldLabel htmlFor="subscription-price">
            {t('analytics.ai.subscriptions.form.price')}
          </FieldLabel>
          <Controller
            control={control}
            name="priceCents"
            render={({ field }) => (
              <PriceInput
                cents={field.value}
                invalid={Boolean(errors.priceCents)}
                onChange={field.onChange}
              />
            )}
          />
          <FieldError errors={[errors.priceCents]} />
        </Field>
        <Field data-invalid={Boolean(errors.currency)}>
          <FieldLabel htmlFor="subscription-currency">
            {t('analytics.ai.subscriptions.form.currency')}
          </FieldLabel>
          <Input
            {...register('currency')}
            id="subscription-currency"
            maxLength={3}
            autoComplete="off"
            className="uppercase"
            aria-invalid={Boolean(errors.currency)}
          />
          <FieldError errors={[errors.currency]} />
        </Field>
      </div>
      <Field>
        <FieldLabel>{t('analytics.ai.subscriptions.form.cycle')}</FieldLabel>
        <Controller
          control={control}
          name="cycle"
          render={({ field }) => (
            <SegmentedControl
              size="md"
              value={field.value}
              onValueChange={(next) => field.onChange(next as SubscriptionCycle)}
              aria-label={t('analytics.ai.subscriptions.form.cycle')}
            >
              <SegmentedControlItem value="monthly">
                {t('analytics.ai.subscriptions.cycle.monthly')}
              </SegmentedControlItem>
              <SegmentedControlItem value="yearly">
                {t('analytics.ai.subscriptions.cycle.yearly')}
              </SegmentedControlItem>
            </SegmentedControl>
          )}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field data-invalid={Boolean(errors.startedOn)}>
          <FieldLabel>{t('analytics.ai.subscriptions.form.startedOn')}</FieldLabel>
          <Controller
            control={control}
            name="startedOn"
            render={({ field }) => (
              <DatePicker
                {...copy}
                value={field.value}
                onValueChange={(day) => day && field.onChange(day)}
                today={today}
              />
            )}
          />
          <FieldError errors={[errors.startedOn]} />
        </Field>
        <Field data-invalid={Boolean(errors.endsOn)}>
          <FieldLabel>{t('analytics.ai.subscriptions.form.endsOn')}</FieldLabel>
          <Controller
            control={control}
            name="endsOn"
            render={({ field }) => (
              <DatePicker
                {...copy}
                value={field.value ?? null}
                onValueChange={(day) => field.onChange(day)}
                today={startedOn > today ? startedOn : today}
                placeholder={t('analytics.ai.subscriptions.form.endsOnNone')}
              />
            )}
          />
          <FieldError errors={[errors.endsOn]} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" pending={pending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
