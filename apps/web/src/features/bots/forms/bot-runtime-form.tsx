import { RadioGroup, RadioGroupItem, SettingsForm } from '@oppenheimer/design-system-web';
import {
  DROP_TYPED,
  ErrorAlert,
  KEEP_TYPED,
  type ResolvedErrorMessage,
  SettingsFormSaveRow,
  useZodResolver,
} from '@oppenheimer/frontend-web';
import { BOT_RUNTIMES, type BotRuntime } from '@oppenheimer/shared/schemas/bot';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

const botRuntimeSchema = z.object({ runtime: z.enum(BOT_RUNTIMES) });

export type BotRuntimeValues = z.input<typeof botRuntimeSchema>;

/**
 * Where the owner's turns run: in Oppenheimer, or as Claude Code in the
 * bot's home on its home host. The second needs a home host and a provider
 * Claude Code speaks; without either it stays visible but cannot be picked,
 * and says why. A saved `host` with the home host since cleared, or the
 * provider since changed, is shown as saved: its turns run in Oppenheimer
 * until both hold again, which is what the API does. A refetch keeps an
 * unsaved pick.
 */
export function BotRuntimeForm({
  values,
  hasHomeHost,
  providerRunsOnHost,
  pending,
  saved,
  error,
  onSubmit,
  onDiscard,
}: {
  values: BotRuntimeValues;
  hasHomeHost: boolean;
  providerRunsOnHost: boolean;
  pending: boolean;
  saved: boolean;
  error?: ResolvedErrorMessage;
  /** `onSaved` takes what the save answered, so the card is clean on it. */
  onSubmit: (values: { runtime: BotRuntime }, onSaved: (saved: BotRuntimeValues) => void) => void;
  onDiscard: () => void;
}) {
  const { t } = useTranslation();
  const { control, handleSubmit, reset } = useForm<BotRuntimeValues>({
    resolver: useZodResolver(botRuntimeSchema),
    values,
    resetOptions: KEEP_TYPED,
  });
  const resetTo = (to: BotRuntimeValues) => reset(to, DROP_TYPED);

  return (
    <SettingsForm
      noValidate
      onSubmit={handleSubmit((form) => onSubmit(botRuntimeSchema.parse(form), resetTo))}
    >
      <div className="p-1.5">
        <Controller
          control={control}
          name="runtime"
          render={({ field }) => (
            <RadioGroup
              value={field.value}
              onValueChange={(value) => field.onChange(value)}
              disabled={pending}
              aria-label={t('bots.settings.runtime.title')}
            >
              <RadioGroupItem
                value="oppenheimer"
                label={t('bots.settings.runtime.oppenheimer')}
                description={t('bots.settings.runtime.oppenheimerHint')}
              />
              <RadioGroupItem
                value="host"
                disabled={!hasHomeHost || !providerRunsOnHost}
                label={t('bots.settings.runtime.host')}
                description={
                  !providerRunsOnHost
                    ? t('bots.settings.runtime.needsProvider')
                    : hasHomeHost
                      ? t('bots.settings.runtime.hostHint')
                      : t('bots.settings.runtime.needsHost')
                }
              />
            </RadioGroup>
          )}
        />
      </div>
      {error ? (
        <div className="border-t border-border-subtle px-5 py-3">
          <ErrorAlert message={error.message} correlationId={error.correlationId} />
        </div>
      ) : null}
      <SettingsFormSaveRow
        control={control}
        pending={pending}
        saved={saved}
        labels={{
          discard: t('bots.settings.runtime.discard'),
          save: t('bots.settings.runtime.save'),
          saving: t('bots.settings.runtime.saving'),
          saved: t('bots.settings.runtime.saved'),
        }}
        onDiscard={() => {
          resetTo(values);
          onDiscard();
        }}
      />
    </SettingsForm>
  );
}
