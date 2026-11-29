import {
  AgentMark,
  SettingsGroup,
  SettingsHeading,
  SettingsRow,
  Switch,
} from '@oppenheimer/design-system-web';
import { useSetClaudeRemoteControl, useUserSettings } from '@oppenheimer/frontend-core/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * Show sessions in the Claude app: one switch for the account, which every
 * host follows (sent to the ones online at once, to the others when they
 * connect). It applies the moment it flips, so it is a `Switch`; it shows
 * what is being saved while the request runs, and what was saved after. It
 * is disabled until the settings are read (never drawn as off) and while a
 * save runs, so two quick flips cannot answer out of order.
 */
export function ClaudeRemoteControl() {
  const { t } = useTranslation();
  const settings = useUserSettings();
  const update = useSetClaudeRemoteControl();
  const checked = update.isPending
    ? update.variables
    : (settings.data?.claudeRemoteControl ?? false);

  return (
    <section aria-labelledby="agents-claude-code" className="flex flex-col gap-2.5">
      <SettingsHeading id="agents-claude-code" className="flex items-center gap-2">
        <AgentMark agent="claude-code" />
        {t('settings.agents.claudeCode')}
      </SettingsHeading>
      <ErrorAlert error={settings.error} fallback={t('settings.agents.remoteControlFailed')} />
      <SettingsGroup>
        <SettingsRow
          label={t('settings.agents.remoteControl')}
          hint={t('settings.agents.remoteControlHint')}
        >
          <Switch
            checked={checked}
            disabled={!settings.data || update.isPending}
            onCheckedChange={(next) => update.mutate(next)}
            aria-label={t('settings.agents.remoteControl')}
          />
        </SettingsRow>
      </SettingsGroup>
      <ErrorAlert
        error={update.error}
        fallback={t('settings.agents.remoteControlFailed')}
        onDismiss={() => update.reset()}
      />
    </section>
  );
}
