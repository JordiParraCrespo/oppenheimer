import { namedErrorClass } from '@oppenheimer/backend-core';
import { VoiceErrors } from '../domain/voice.errors';

const voiceErrorClass = (key: keyof typeof VoiceErrors) =>
  namedErrorClass('Voice', key, VoiceErrors[key]);

/**
 * The named classes of the `VoiceErrors` entries this module raises, each an `AppError`
 * of its entry and nothing more. The provider walk (`firstProviderAnswer`) and the
 * request helper (`speech-request.util.ts`) are handed the entry to raise, and the rate
 * limiter raises its own, so those stay a plain `AppError`: compare `error.code`, as the
 * walk itself does for a rate limit.
 */
export const VoiceAudioMissingError = voiceErrorClass('AUDIO_MISSING');
export const VoiceUnsupportedAudioError = voiceErrorClass('UNSUPPORTED_AUDIO');
export const VoiceSynthesisNotConfiguredError = voiceErrorClass('SYNTHESIS_NOT_CONFIGURED');
export const VoiceSynthesisUnavailableError = voiceErrorClass('SYNTHESIS_UNAVAILABLE');
export const VoiceSynthesisTextInvalidError = voiceErrorClass('SYNTHESIS_TEXT_INVALID');
export const VoiceNotConfiguredError = voiceErrorClass('NOT_CONFIGURED');
export const VoiceProviderUnavailableError = voiceErrorClass('PROVIDER_UNAVAILABLE');
