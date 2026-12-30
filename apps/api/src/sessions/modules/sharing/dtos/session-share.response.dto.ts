import {
  sessionShareOwnerResponseSchema,
  sessionShareResponseSchema,
  sessionShareStateResponseSchema,
  sharedSessionResponseSchema,
} from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

/** The person a share acts as. */
export class SessionShareOwnerResponseDto extends createZodDto(sessionShareOwnerResponseSchema) {}

/** How a session is shared, as its workspace's members see it. */
export class SessionShareResponseDto extends createZodDto(sessionShareResponseSchema) {}

/** `GET /sessions/{id}/share`: the share, or `null` when the session is not shared. */
export class SessionShareStateResponseDto extends createZodDto(sessionShareStateResponseSchema) {}

/** What a guest may know about the session a share opens, and nothing more. */
export class SharedSessionResponseDto extends createZodDto(sharedSessionResponseSchema) {}
