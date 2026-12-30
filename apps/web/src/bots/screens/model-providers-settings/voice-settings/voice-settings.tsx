import { SettingsGroup } from '@oppenheimer/design-system-web';
import { voiceSettingsOf } from '@oppenheimer/frontend-consumer';
import {
  useSuspenseVoiceSettings,
  useUpdateVoiceSettings,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { VoiceSettings } from '@oppenheimer/shared/schemas/voice';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SynthesisVoiceDialog } from '../../../dialogs/synthesis-voice/synthesis-voice';
import { rowChoicesOf, type VoiceRowId, voiceRows } from '../lib/voice-settings';
import { OWN_VOICE, synthesisVoiceSelect } from './lib/voice-options';
import { VoiceSelect } from './voice-select';
import { VoiceSettingsRow } from './voice-settings-row';

/**
 * Settings → Model providers, Voice: how the workspace hears and speaks, one
 * row each (`voiceRows`): Speech to text (dictation, and the voice notes bots
 * are sent), Voice notes (what bots reply in) and Transcript polish (the model
 * that tidies what was heard, or none). Every row picks a provider among those
 * the workspace can use now, or Automatic, the first it has, then that
 * provider's model; the voice-notes row alone adds the voice: one of OpenAI's
 * that the model speaks, or an ElevenLabs voice by id, a cloned one included.
 * A choice is saved as it is picked, with the rest of its row and no other
 * row's. Read under Suspense, in the screen's `QueryState`.
 */
export function VoiceSettingsSection() {
  const { t } = useTranslation();
  const { data } = useSuspenseVoiceSettings();
  const update = useUpdateVoiceSettings();
  // The settings the voice id dialog opened on: the voice is that provider's.
  const [ownVoiceOf, setOwnVoiceOf] = useState<VoiceSettings | null>(null);
  const settings = voiceSettingsOf(data);
  const save = (row: VoiceRowId, next: VoiceSettings) => update.mutate(rowChoicesOf(row, next));
  const voice = synthesisVoiceSelect(settings, t);

  return (
    <section
      aria-label={t('settings.modelProviders.voice.title')}
      className="flex flex-col gap-2.5"
    >
      <p className="mb-1 px-1 text-13 text-fg-subtle">
        {t('settings.modelProviders.voice.description')}
      </p>
      <ErrorAlert
        error={update.error}
        fallback={t('settings.modelProviders.voice.saveFailed')}
        onDismiss={() => update.reset()}
      />
      <SettingsGroup>
        {voiceRows(data).map((row) => (
          <VoiceSettingsRow
            key={row.id}
            row={row}
            settings={settings}
            disabled={update.isPending}
            onSave={save}
          >
            {row.id === 'synthesis' && voice.options.length > 0 ? (
              <VoiceSelect
                label={t('settings.modelProviders.voice.synthesis.voiceLabel')}
                value={voice.value}
                options={voice.options}
                disabled={update.isPending}
                onValueChange={(value) =>
                  value === OWN_VOICE
                    ? setOwnVoiceOf(settings)
                    : save(row.id, { ...settings, synthesisVoice: value })
                }
              />
            ) : null}
          </VoiceSettingsRow>
        ))}
      </SettingsGroup>
      {ownVoiceOf ? (
        <SynthesisVoiceDialog
          initial={ownVoiceOf.synthesisVoice}
          onClose={() => setOwnVoiceOf(null)}
          onSave={(voice) =>
            update.mutate(rowChoicesOf('synthesis', { ...ownVoiceOf, synthesisVoice: voice }), {
              onSuccess: () => setOwnVoiceOf(null),
            })
          }
          isPending={update.isPending}
          error={update.error}
        />
      ) : null}
    </section>
  );
}
