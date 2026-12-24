import {
  SegmentedControl,
  SegmentedControlItem,
  SettingsGroup,
  SettingsHeading,
  SettingsRow,
} from '@oppenheimer/design-system-web';
import { useSetAttentionIdle, useUserSettings } from '@oppenheimer/frontend-core/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { ATTENTION_IDLE_SECONDS } from '@oppenheimer/shared/schemas/profile';
import { useTranslation } from 'react-i18next';

/** The thresholds offered, in seconds, across the range the API takes. */
const PRESETS = [15, 30, 60, 120, 300, 600] as const;

/**
 * Time tracking: how long the person may sit still before their time on a
 * session stops counting as attended. One value for the account, so every
 * browser counts the same way. It applies when picked; it shows what is being
 * saved while the request runs, and is disabled until the settings are read
 * and while a save runs, so two quick picks cannot answer out of order. A
 * value set through the API that is not one of the presets is offered too.
 */
export function TimeTrackingSection() {
  const { t } = useTranslation();
  const settings = useUserSettings();
  const update = useSetAttentionIdle();
  const saved = settings.data?.attentionIdleSeconds ?? ATTENTION_IDLE_SECONDS.default;
  const current = update.isPending ? update.variables : saved;
  const offered = PRESETS.some((seconds) => seconds === saved)
    ? [...PRESETS]
    : [...PRESETS, saved].sort((a, b) => a - b);

  return (
    <section className="flex flex-col gap-3">
      <SettingsHeading>{t('settings.timeTracking.heading')}</SettingsHeading>
      <ErrorAlert error={settings.error} fallback={t('settings.timeTracking.loadFailed')} />
      <SettingsGroup>
        <SettingsRow
          label={t('settings.timeTracking.idle')}
          hint={t('settings.timeTracking.idleHint')}
        >
          <SegmentedControl
            aria-label={t('settings.timeTracking.idle')}
            value={String(current)}
            disabled={!settings.data || update.isPending}
            onValueChange={(value) => update.mutate(Number(value))}
          >
            {offered.map((seconds) => (
              <SegmentedControlItem key={seconds} value={String(seconds)}>
                {seconds < 60
                  ? t('settings.timeTracking.seconds', { count: seconds })
                  : t('settings.timeTracking.minutes', { count: seconds / 60 })}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </SettingsRow>
      </SettingsGroup>
      <ErrorAlert
        error={update.error}
        fallback={t('settings.timeTracking.saveFailed')}
        onDismiss={() => update.reset()}
      />
    </section>
  );
}
