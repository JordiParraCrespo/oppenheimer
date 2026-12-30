import { BOT_IMAGE_MAX_BYTES } from '@oppenheimer/shared';
import { FileUploadInterceptor } from '../../profile/interceptors/file-upload.interceptor';
import {
  BotsChatAttachmentTooLargeError,
  BotsChatAttachmentTypeUnsupportedError,
} from '../application/bots-chat-errors.factory';

/**
 * An image's upload to a bot's chat: the `file` field, the cap, and the bots
 * catalog's refusals. The multer handling itself is shared with the avatar.
 */
export const BotAttachmentInterceptor = FileUploadInterceptor({
  field: 'file',
  maxBytes: BOT_IMAGE_MAX_BYTES,
  tooLarge: BotsChatAttachmentTooLargeError,
  missing: BotsChatAttachmentTypeUnsupportedError,
});
