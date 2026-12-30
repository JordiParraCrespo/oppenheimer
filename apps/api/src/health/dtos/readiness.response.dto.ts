import {
  dependencyStatusSchema,
  livenessResponseSchema,
  readinessChecksSchema,
  readinessResponseSchema,
} from '@oppenheimer/api-contracts/health';
import { createZodDto } from 'nestjs-zod';

export class DependencyStatusDto extends createZodDto(dependencyStatusSchema) {}

export class ReadinessChecksDto extends createZodDto(readinessChecksSchema) {}

export class ReadinessResponseDto extends createZodDto(readinessResponseSchema) {}

export class LivenessResponseDto extends createZodDto(livenessResponseSchema) {}
