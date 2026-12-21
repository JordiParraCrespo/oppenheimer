import { namedErrorClass } from '@oppenheimer/backend-core';
import { VoiceErrors } from '../domain/voice.errors';

const voiceErrorClass = (key: keyof typeof VoiceErrors) =>
  namedErrorClass('Voice', key, VoiceErrors[key]);

/**
 * The named classes of the `VoiceErrors` entries the dictation and speech commands and
 * the providers in this folder raise. Each is an `AppError` of its entry and nothing
 * more, so its problem document is the one a plain `AppError` of the entry renders.
 *
 * The gateways and the provider walk (`firstProviderAnswer`, which is handed catalog
 * entries) still raise their codes as a plain `AppError`, `VOICE_008` included, so code
 * that handles a voice failure compares `error.code` with the catalog entry's code,
 * which stays the discriminator, as the walk itself does for a rate limit.
 */
export const VoiceAudioMissingError = voiceErrorClass('AUDIO_MISSING');
export const VoiceUnsupportedAudioError = voiceErrorClass('UNSUPPORTED_AUDIO');
export const VoiceSynthesisNotConfiguredError = voiceErrorClass('SYNTHESIS_NOT_CONFIGURED');
export const VoiceSynthesisUnavailableError = voiceErrorClass('SYNTHESIS_UNAVAILABLE');
export const VoiceSynthesisTextInvalidError = voiceErrorClass('SYNTHESIS_TEXT_INVALID');
