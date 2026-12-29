import { BOT_PROVIDER_CATALOG } from '@oppenheimer/shared/schemas/bot';
import {
  POLISH_OFF,
  type PolishChoice,
  type VoiceSettings,
} from '@oppenheimer/shared/schemas/voice';
import {
  SYNTHESIS_MODELS,
  SYNTHESIS_VOICES,
  type SynthesisProvider,
  synthesisVoiceFor,
  synthesisVoicesFor,
  TRANSCRIPTION_MODELS,
  type VoiceModel,
  type VoiceProvider,
} from '@oppenheimer/shared/schemas/voice-catalog';

/** The models a transcription provider offers; none where it takes no choice. */
export function transcriptionModels(provider: VoiceProvider | null): readonly VoiceModel[] {
  return provider ? TRANSCRIPTION_MODELS[provider] : [];
}

/** The models a voice-note provider offers; none for the deployment's server. */
export function synthesisModels(provider: SynthesisProvider | null): readonly VoiceModel[] {
  return provider ? SYNTHESIS_MODELS[provider] : [];
}

/** The models the polish may run on: the chosen bot provider's; none when automatic or off. */
export function polishModels(provider: PolishChoice | null): readonly VoiceModel[] {
  if (provider === null || provider === POLISH_OFF) return [];
  return BOT_PROVIDER_CATALOG[provider].models.map((row) => ({
    id: row.id,
    label: row.label,
    ...(row.default ? { default: true as const } : {}),
  }));
}

/**
 * The voices a provider lists that `model` speaks, the one it uses when none
 * is chosen, and whether it takes an id of the account's own.
 */
export function synthesisVoices(provider: SynthesisProvider | null, model: string | null) {
  if (!provider) return null;
  const { default: fallback, custom } = SYNTHESIS_VOICES[provider];
  return { voices: synthesisVoicesFor(provider, model), default: fallback, custom };
}

/** The settings on another voice-note model: a voice that model does not speak goes back to the default. */
export function withSynthesisModel(settings: VoiceSettings, model: string): VoiceSettings {
  const provider = settings.synthesisProvider;
  const keeps =
    provider !== null &&
    synthesisVoiceFor(provider, settings.synthesisVoice, model) === settings.synthesisVoice;
  return {
    ...settings,
    synthesisModel: model,
    synthesisVoice: keeps ? settings.synthesisVoice : null,
  };
}

/** The settings with another transcription provider: its model back to that provider's default. */
export function withTranscriptionProvider(
  settings: VoiceSettings,
  provider: VoiceProvider | null,
): VoiceSettings {
  return { ...settings, transcriptionProvider: provider, transcriptionModel: null };
}

/** The settings with another voice-note provider: its model and voice back to that provider's defaults. */
export function withSynthesisProvider(
  settings: VoiceSettings,
  provider: SynthesisProvider | null,
): VoiceSettings {
  return { ...settings, synthesisProvider: provider, synthesisModel: null, synthesisVoice: null };
}

/** The settings with another polish choice: its model back to that provider's default. */
export function withPolishProvider(
  settings: VoiceSettings,
  provider: PolishChoice | null,
): VoiceSettings {
  return { ...settings, polishProvider: provider, polishModel: null };
}

/** The settings alone, without what the workspace can choose from: what `PUT` takes. */
export function voiceSettingsOf(dto: VoiceSettings): VoiceSettings {
  return {
    transcriptionProvider: dto.transcriptionProvider,
    transcriptionModel: dto.transcriptionModel,
    synthesisProvider: dto.synthesisProvider,
    synthesisModel: dto.synthesisModel,
    synthesisVoice: dto.synthesisVoice,
    polishProvider: dto.polishProvider,
    polishModel: dto.polishModel,
  };
}
