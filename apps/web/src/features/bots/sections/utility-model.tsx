import { FieldSelect, SettingsGroup, SettingsListRow } from '@oppenheimer/design-system-web';
import {
  useSuspenseUtilityModel,
  useUpdateUtilityModel,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { MODEL_PROVIDER_CATALOG } from '@oppenheimer/shared/schemas/model-provider';
import { UTILITY_MODEL_OFF } from '@oppenheimer/shared/schemas/utility-model';
import { useTranslation } from 'react-i18next';
import { utilityChoiceOf, utilityModelView, withUtilityProvider } from '../lib/utility-model';
import { AUTOMATIC } from '../lib/voice-settings';

/**
 * Settings → Model providers, Titles & briefs: the model a session is named
 * on and a pull request's brief is written on. Automatic is the server's own
 * model (or none, said so); a provider is the workspace's own credential and
 * one of its models; Off sends nothing. A choice is saved as it is picked.
 * Read under Suspense, in the screen's `QueryState`.
 */
export function UtilityModelSection() {
  const { t } = useTranslation();
  const { data } = useSuspenseUtilityModel();
  const update = useUpdateUtilityModel();
  const view = utilityModelView(data);
  const choice = utilityChoiceOf(data);
  const selectText = {
    searchPlaceholder: t('settings.modelProviders.voice.search'),
    emptyText: (query: string) => t('settings.modelProviders.voice.noMatch', { query }),
    disabled: update.isPending,
  };

  return (
    <section
      aria-label={t('settings.modelProviders.utility.title')}
      className="flex flex-col gap-2.5"
    >
      <p className="mb-1 px-1 text-13 text-fg-subtle">
        {t('settings.modelProviders.utility.description')}
      </p>
      <ErrorAlert
        error={update.error}
        fallback={t('settings.modelProviders.utility.saveFailed')}
        onDismiss={() => update.reset()}
      />
      <SettingsGroup>
        <SettingsListRow
          align="center"
          data-testid="utility-model"
          meta={t('settings.modelProviders.utility.meta')}
          actions={
            <>
              <FieldSelect
                variant="quiet"
                aria-label={t('settings.modelProviders.utility.providerLabel')}
                value={view.provider}
                options={[
                  {
                    value: AUTOMATIC,
                    label: data.server
                      ? t('settings.modelProviders.utility.automatic')
                      : t('settings.modelProviders.utility.automaticNone'),
                  },
                  ...view.options.map(({ provider, available }) => ({
                    value: provider,
                    label: available
                      ? MODEL_PROVIDER_CATALOG[provider].label
                      : t('settings.modelProviders.voice.notConnected', {
                          provider: MODEL_PROVIDER_CATALOG[provider].label,
                        }),
                  })),
                  { value: UTILITY_MODEL_OFF, label: t('settings.modelProviders.utility.off') },
                ]}
                placeholder={t('settings.modelProviders.utility.automatic')}
                onValueChange={(value) => update.mutate(withUtilityProvider(value))}
                {...selectText}
              />
              {view.models.length > 1 ? (
                <FieldSelect
                  variant="quiet"
                  aria-label={t('settings.modelProviders.utility.modelLabel')}
                  value={view.model}
                  options={view.models.map((model) => ({ value: model.id, label: model.label }))}
                  placeholder={t('settings.modelProviders.utility.modelLabel')}
                  onValueChange={(model) => update.mutate({ ...choice, model })}
                  {...selectText}
                />
              ) : null}
            </>
          }
        >
          {t('settings.modelProviders.utility.title')}
        </SettingsListRow>
      </SettingsGroup>
    </section>
  );
}
