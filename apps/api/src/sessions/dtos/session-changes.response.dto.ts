import {
  sessionChangedFileSchema,
  sessionChangesResponseSchema,
  sessionCheckoutChangesSchema,
} from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

export class SessionChangedFileDto extends createZodDto(sessionChangedFileSchema) {}

export class SessionCheckoutChangesDto extends createZodDto(sessionCheckoutChangesSchema) {}

export class SessionChangesResponseDto extends createZodDto(sessionChangesResponseSchema) {}
