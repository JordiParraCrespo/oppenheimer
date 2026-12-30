import {
  projectPageResponseSchema,
  projectRepositoryResponseSchema,
  projectResponseSchema,
} from '@oppenheimer/api-contracts/projects';
import { createZodDto } from 'nestjs-zod';

export class ProjectRepositoryResponseDto extends createZodDto(projectRepositoryResponseSchema) {}

export class ProjectResponseDto extends createZodDto(projectResponseSchema) {}

/** One page of the projects, newest first. */
export class ProjectPageResponseDto extends createZodDto(projectPageResponseSchema) {}
