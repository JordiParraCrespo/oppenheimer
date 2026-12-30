import { sessionAttachmentResponseSchema } from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

/** A file waiting for the `POST /sessions` that names it in `attachmentIds`. */
export class SessionAttachmentResponseDto extends createZodDto(sessionAttachmentResponseSchema) {}
