import { sessionNoticeResponseSchema } from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

/**
 * A line the session's agent sent the person (`runner sessions notify`,
 * `SessionNotice` in `@oppenheimer/shared`): the latest one, by the runner's
 * id, so a mark on it never hides the next.
 */
export class SessionNoticeResponseDto extends createZodDto(sessionNoticeResponseSchema) {}
