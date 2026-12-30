import { findScheduledMailSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindScheduledMailRequest extends createZodDto(findScheduledMailSchema) {}
