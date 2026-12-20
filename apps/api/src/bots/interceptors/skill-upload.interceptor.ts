import { FileUploadInterceptor } from '../../profile/interceptors/file-upload.interceptor';
import { BotErrors } from '../domain/bots.errors';
import { SKILL_UPLOAD_BYTES_MAX } from '../infrastructure/skill-archive.util';

/** A skill's upload, a zip of its folder or one `SKILL.md`, in the `file` field. */
export const SkillUploadInterceptor = FileUploadInterceptor({
  field: 'file',
  maxBytes: SKILL_UPLOAD_BYTES_MAX,
  tooLarge: BotErrors.SKILL_PACKAGE_REFUSED,
  missing: BotErrors.SKILL_SOURCE_INVALID,
});
