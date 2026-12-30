import {
  sessionEventPageResponseSchema,
  sessionEventResponseSchema,
} from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

/** One entry of a session's append-only log. */
export class SessionEventResponseDto extends createZodDto(sessionEventResponseSchema) {}

/** A page of the log, as a cursor rather than a page number. */
export class SessionEventPageResponseDto extends createZodDto(sessionEventPageResponseSchema) {}
