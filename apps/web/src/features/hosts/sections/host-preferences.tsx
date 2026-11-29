import { FieldSelect, SettingsGroup, SettingsListRow } from '@oppenheimer/design-system-web';
import {
  useSuspenseHostPreferences,
  useUpdateHostPreferences,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import {
  changeOf,
  isPinned,
  PREFERENCE_ROWS,
  PREFERENCE_VARIABLES,
  type PreferenceRowId,
  preferenceChoices,
  preferenceValue,
} from '../lib/host-preferences';

/**
 * A host's settings, one row each, as its runner has them in effect: idle
 * stop, agent updates, WhatsApp, Telegram, the device screen width and the
 * release channel. A pick is saved as it is made, on the host; one the host's
 * environment sets is shown as it is, its select off, with the variable that
 * sets it. Read under Suspense, in the dialog's `QueryState`.
 */
export function HostPreferences({ hostId }: { hostId: string }) {
  const { t } = useTranslation();
  const { data } = useSuspenseHostPreferences(hostId);
  const update = useUpdateHostPreferences();

  const labelOf = (row: PreferenceRowId, value: string) => {
    if (value === 'default') return t('hosts.preferences.values.default');
    if (row === 'idleStop') {
      if (value === 'off') return t('hosts.preferences.values.never');
      // A duration set on the host in another form (`1h30m`) is shown as written.
      if (!/^\d+[mh]$/.test(value)) return value;
      const count = Number.parseInt(value, 10);
      return value.endsWith('h')
        ? t('hosts.preferences.values.hours', { count })
        : t('hosts.preferences.values.minutes', { count });
    }
    if (row === 'deviceScreenWidth') {
      return value === 'full'
        ? t('hosts.preferences.values.full')
        : t('hosts.preferences.values.pixels', { count: Number.parseInt(value, 10) });
    }
    if (value === 'on' || value === 'off' || value === 'stable' || value === 'beta') {
      return t(`hosts.preferences.values.${value}`);
    }
    return value;
  };

  return (
    <section className="flex flex-col gap-2.5">
      <ErrorAlert
        error={update.error}
        fallback={t('hosts.preferences.saveFailed')}
        onDismiss={() => update.reset()}
      />
      {data.restarting ? (
        <p className="px-1 text-13 text-fg-subtle" role="status">
          {t('hosts.preferences.restarting')}
        </p>
      ) : null}
      <SettingsGroup>
        {PREFERENCE_ROWS.map((row) => {
          const pinned = isPinned(data, row);
          const value = preferenceValue(data, row);
          return (
            <SettingsListRow
              key={row}
              align="center"
              data-testid={`host-preference-${row}`}
              meta={
                pinned
                  ? t('hosts.preferences.pinned', {
                      variable: PREFERENCE_VARIABLES[row as keyof typeof PREFERENCE_VARIABLES],
                    })
                  : t(`hosts.preferences.${row}.meta`)
              }
              actions={
                <FieldSelect
                  variant="quiet"
                  aria-label={t(`hosts.preferences.${row}.label`)}
                  value={value}
                  options={preferenceChoices(row, value).map((choice) => ({
                    value: choice,
                    label: labelOf(row, choice),
                  }))}
                  placeholder={t(`hosts.preferences.${row}.label`)}
                  searchPlaceholder={t('hosts.preferences.search')}
                  emptyText={(query: string) => t('hosts.preferences.noMatch', { query })}
                  disabled={pinned || update.isPending}
                  onValueChange={(next) =>
                    update.mutate({ id: hostId, change: changeOf(row, next) })
                  }
                />
              }
            >
              {t(`hosts.preferences.${row}.title`)}
            </SettingsListRow>
          );
        })}
      </SettingsGroup>
    </section>
  );
}
