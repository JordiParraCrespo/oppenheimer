import { synthesisModels, synthesisVoices } from '@oppenheimer/frontend-consumer';
import {
  MODEL_PROVIDER_CATALOG,
  type ModelProvider,
} from '@oppenheimer/shared/schemas/model-provider';
import { POLISH_OFF, type VoiceSettings } from '@oppenheimer/shared/schemas/voice';
import type { TFunction } from 'i18next';
import { AUTOMATIC, shownModel, type VoiceRow } from '../../lib/voice-settings';

/** A select's value for "a voice of the account's own", which opens the voice id dialog. */
export const OWN_VOICE = '__own_voice__';

function providerLabel(provider: string, t: TFunction): string {
  return provider === 'speech_key'
    ? t('settings.modelProviders.voice.server')
    : MODEL_PROVIDER_CATALOG[provider as ModelProvider].label;
}

/** A row's provider select: Automatic, its providers (one with no key says so), and the polish's Off. */
export function providerOptions(row: VoiceRow, t: TFunction) {
  const options = [
    { value: AUTOMATIC, label: t('settings.modelProviders.voice.automatic') },
    ...row.choices.map(({ value, available }) => ({
      value,
      label: available
        ? providerLabel(value, t)
        : t('settings.modelProviders.voice.notConnected', { provider: providerLabel(value, t) }),
    })),
  ];
  if (row.off) {
    options.push({ value: POLISH_OFF, label: t('settings.modelProviders.voice.polish.off') });
  }
  return options;
}

/**
 * The voice-notes row's voice select: the voices the chosen provider's model
 * speaks, one of the account's own that is saved, and a way to give one where
 * the provider takes it; with the voice it shows. No options for a provider
 * with no voices to pick.
 */
export function synthesisVoiceSelect(settings: VoiceSettings, t: TFunction) {
  const voices = synthesisVoices(
    settings.synthesisProvider,
    shownModel(synthesisModels(settings.synthesisProvider), settings.synthesisModel),
  );
  const value = settings.synthesisVoice ?? voices?.default ?? null;
  if (!voices) return { value, options: [] };
  const options = voices.voices.map((row) => ({ value: row.id, label: row.label }));
  if (value && !voices.voices.some((row) => row.id === value)) {
    options.push({ value, label: t('settings.modelProviders.voice.synthesis.own', { id: value }) });
  }
  if (voices.custom) {
    options.push({
      value: OWN_VOICE,
      label: t('settings.modelProviders.voice.synthesis.ownVoice'),
    });
  }
  return { value, options };
}
