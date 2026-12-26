import { SESSION_FILE_MAX_BYTES } from '@oppenheimer/shared/protocol';
import { FileUploadInterceptor } from '../../profile/interceptors/file-upload.interceptor';
import {
  SessionFileMissingError,
  SessionFileTooLargeError,
} from '../application/session-errors.factory';

/**
 * A session file's upload (pasted or attached): the `file` field, the cap, and this
 * module's refusals. The multer handling itself is shared with the avatar.
 */
export const SessionFileInterceptor = FileUploadInterceptor({
  field: 'file',
  maxBytes: SESSION_FILE_MAX_BYTES,
  tooLarge: SessionFileTooLargeError,
  missing: SessionFileMissingError,
});
