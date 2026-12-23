import { VOICE_AUDIO_MAX_BYTES } from '@oppenheimer/shared';
import { FileUploadInterceptor } from '../../profile/interceptors/file-upload.interceptor';
import {
  VoiceAudioMissingError,
  VoiceAudioTooLargeError,
} from '../application/voice-errors.factory';

/**
 * A dictation's upload: the `audio` field, the cap, and this module's
 * refusals. The multer handling itself is shared with the avatar and session
 * files.
 */
export const VoiceAudioInterceptor = FileUploadInterceptor({
  field: 'audio',
  maxBytes: VOICE_AUDIO_MAX_BYTES,
  tooLarge: VoiceAudioTooLargeError,
  missing: VoiceAudioMissingError,
});
