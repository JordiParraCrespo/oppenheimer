import { findTaskCountsQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindTaskCountsRequest extends createZodDto(findTaskCountsQuerySchema) {}
