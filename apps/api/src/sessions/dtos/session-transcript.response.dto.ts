import {
  sessionTranscriptEntryResponseSchema,
  sessionTranscriptPageResponseSchema,
  sessionTranscriptPartResponseSchema,
} from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

/** One part of a transcript entry: words, a tool's call or result, an image. */
export class SessionTranscriptPartResponseDto extends createZodDto(
  sessionTranscriptPartResponseSchema,
) {}

/** One message of the conversation. */
export class SessionTranscriptEntryResponseDto extends createZodDto(
  sessionTranscriptEntryResponseSchema,
) {}

/** A page of a session's conversation, and how much of it the page is. */
export class SessionTranscriptPageResponseDto extends createZodDto(
  sessionTranscriptPageResponseSchema,
) {}
