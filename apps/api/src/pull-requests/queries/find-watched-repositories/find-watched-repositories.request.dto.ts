import { findRepositoriesQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindWatchedRepositoriesRequest extends createZodDto(findRepositoriesQuerySchema) {}
