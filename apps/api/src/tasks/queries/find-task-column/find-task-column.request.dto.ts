import { findTaskColumnQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindTaskColumnRequest extends createZodDto(findTaskColumnQuerySchema) {}
