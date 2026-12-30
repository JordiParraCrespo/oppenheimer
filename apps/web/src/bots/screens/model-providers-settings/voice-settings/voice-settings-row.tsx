import { SettingsListRow } from '@oppenheimer/design-system-web';
import type { VoiceSettings } from '@oppenheimer/shared/schemas/voice';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { VoiceRow, VoiceRowId } from '../lib/voice-settings';
import { providerOptions } from './lib/voice-options';
import { VoiceSelect } from './voice-select';

/**
 * One Voice row: its provider, then that provider's model where there is a
 * choice of one. `children` is what a row adds after them: the voice-notes
 * row's voice.
 */
export function VoiceSettingsRow({
  row,
  settings,
  disabled,
  onSave,
  children,
}: {
  row: VoiceRow;
  settings: VoiceSettings;
  disabled: boolean;
  /** Saves the settings picked, of which only this row's are sent. */
  onSave: (row: VoiceRowId, next: VoiceSettings) => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <SettingsListRow
      align="center"
      data-testid={`voice-${row.id}`}
      meta={t(`settings.modelProviders.voice.${row.id}.meta`)}
      actions={
        <>
          <VoiceSelect
            label={t(`settings.modelProviders.voice.${row.id}.providerLabel`)}
            placeholder={t('settings.modelProviders.voice.automatic')}
            value={row.provider}
            options={providerOptions(row, t)}
            disabled={disabled}
            onValueChange={(value) => onSave(row.id, row.withProvider(settings, value))}
          />
          {row.models.length > 1 ? (
            <VoiceSelect
              label={t(`settings.modelProviders.voice.${row.id}.modelLabel`)}
              value={row.model}
              options={row.models.map((model) => ({ value: model.id, label: model.label }))}
              disabled={disabled}
              onValueChange={(model) => onSave(row.id, row.withModel(settings, model))}
            />
          ) : null}
          {children}
        </>
      }
    >
      {t(`settings.modelProviders.voice.${row.id}.title`)}
    </SettingsListRow>
  );
}
