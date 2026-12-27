import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { VoiceErrors } from '../domain/voice.errors';

const { classes, raise } = namedCatalogErrors('Voice', VoiceErrors);

/**
 * The named classes of the `VoiceErrors` entries this module raises, each an `AppError`
 * of its entry and nothing more. The provider walk still compares `error.code` for a rate
 * limit, since any provider may have raised it.
 */
export const VoiceAudioMissingError = classes.AUDIO_MISSING;
export const VoiceUnsupportedAudioError = classes.UNSUPPORTED_AUDIO;
export const VoiceSynthesisNotConfiguredError = classes.SYNTHESIS_NOT_CONFIGURED;
export const VoiceSynthesisUnavailableError = classes.SYNTHESIS_UNAVAILABLE;
export const VoiceSynthesisTextInvalidError = classes.SYNTHESIS_TEXT_INVALID;
export const VoiceNotConfiguredError = classes.NOT_CONFIGURED;
export const VoiceProviderUnavailableError = classes.PROVIDER_UNAVAILABLE;
export const VoiceRateLimitedError = classes.RATE_LIMITED;
export const VoiceSynthesisRateLimitedError = classes.SYNTHESIS_RATE_LIMITED;
export const VoiceAudioTooLargeError = classes.AUDIO_TOO_LARGE;

/** The error of an entry chosen while running, as the same class a direct throw uses. */
export const voiceErrorOf = raise;
