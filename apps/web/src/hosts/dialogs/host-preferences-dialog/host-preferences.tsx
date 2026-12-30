import { FieldSelect, SettingsGroup, SettingsRow, Switch } from '@oppenheimer/design-system-web';
import {
  isPreferenceDefault,
  isPreferencePinned,
  isSwitchRow,
  PREFERENCE_VARIABLES,
  type PreferenceRowId,
  preferenceChangeOf,
  preferenceChoices,
  preferenceOn,
  preferenceValue,
  type SelectRowId,
} from '@oppenheimer/frontend-consumer';
import {
  useSuspenseHostPreferences,
  useUpdateHostPreferences,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { PREFERENCE_GROUPS } from './lib/host-preferences';

/**
 * A host's settings in three small groups, as its runner has them in
 * effect: Sessions (idle stop, agent updates), Runner (release channel,
 * device screen width) and Bots (WhatsApp, Telegram). A switch or a pick is
 * saved on the host as it is made; a select shows the value in effect,
 * never "Default". One the host's environment sets is shown as it is, its
 * control off, with the variable that sets it. Read under Suspense, in the
 * dialog's `QueryState`.
 */
export function HostPreferences({ hostId }: { hostId: string }) {
  const { t } = useTranslation();
  const { data } = useSuspenseHostPreferences(hostId);
  const update = useUpdateHostPreferences();
  const save = (row: PreferenceRowId, value: string) =>
    update.mutate({ id: hostId, change: preferenceChangeOf(row, value) });

  const labelOf = (row: SelectRowId, value: string) => {
    const label = valueLabel(row, value);
    return isPreferenceDefault(row, value)
      ? t('hosts.preferences.values.withDefault', { value: label })
      : label;
  };

  const valueLabel = (row: SelectRowId, value: string) => {
    if (row === 'releaseChannel') {
      return value === 'beta'
        ? t('hosts.preferences.values.beta')
        : t('hosts.preferences.values.stable');
    }
    if (row === 'deviceScreenWidth') {
      return value === 'full'
        ? t('hosts.preferences.values.full')
        : t('hosts.preferences.values.pixels', { count: Number.parseInt(value, 10) });
    }
    if (value === 'off') return t('hosts.preferences.values.never');
    // A duration set on the host in another form (`1h30m`) is shown as written.
    if (!/^\d+[mh]$/.test(value)) return value;
    const count = Number.parseInt(value, 10);
    return value.endsWith('h')
      ? t('hosts.preferences.values.hours', { count })
      : t('hosts.preferences.values.minutes', { count });
  };

  const rowOf = (row: PreferenceRowId) => {
    const pinned = isPreferencePinned(data, row);
    const label = t(`hosts.preferences.${row}`);
    const hint = pinned
      ? t('hosts.preferences.pinned', {
          variable: PREFERENCE_VARIABLES[row as keyof typeof PREFERENCE_VARIABLES],
        })
      : undefined;
    const disabled = pinned || update.isPending;
    if (isSwitchRow(row)) {
      return (
        <SettingsRow key={row} label={label} hint={hint} data-testid={`host-preference-${row}`}>
          <Switch
            checked={preferenceOn(data, row)}
            disabled={disabled}
            aria-label={label}
            onCheckedChange={(on) => save(row, on ? 'on' : 'off')}
          />
        </SettingsRow>
      );
    }
    const value = preferenceValue(data, row);
    return (
      <SettingsRow key={row} label={label} hint={hint} data-testid={`host-preference-${row}`}>
        <FieldSelect
          variant="quiet"
          aria-label={label}
          value={value}
          options={preferenceChoices(row, value).map((choice) => ({
            value: choice,
            label: labelOf(row, choice),
          }))}
          placeholder={label}
          searchPlaceholder={t('hosts.preferences.search')}
          emptyText={(query: string) => t('hosts.preferences.noMatch', { query })}
          disabled={disabled}
          onValueChange={(next) => save(row, next)}
        />
      </SettingsRow>
    );
  };

  return (
    <section className="flex flex-col gap-4">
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
      {PREFERENCE_GROUPS.map((group) => (
        <div key={group.id} className="flex flex-col gap-1.5">
          <h3 className="m-0 px-1 text-13 font-medium text-fg-muted">
            {t(`hosts.preferences.groups.${group.id}`)}
          </h3>
          <SettingsGroup>{group.rows.map(rowOf)}</SettingsGroup>
        </div>
      ))}
    </section>
  );
}
