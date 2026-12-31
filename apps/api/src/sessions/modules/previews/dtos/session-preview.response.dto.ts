import {
  sessionPortSchema,
  sessionPortsResponseSchema,
  sessionPreviewResponseSchema,
} from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

export class SessionPreviewResponseDto extends createZodDto(sessionPreviewResponseSchema) {}

export class SessionPortDto extends createZodDto(sessionPortSchema) {}

export class SessionPortsResponseDto extends createZodDto(sessionPortsResponseSchema) {}
