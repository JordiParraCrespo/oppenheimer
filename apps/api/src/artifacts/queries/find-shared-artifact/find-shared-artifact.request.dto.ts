import { findSharedArtifactSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindSharedArtifactRequest extends createZodDto(findSharedArtifactSchema) {}
