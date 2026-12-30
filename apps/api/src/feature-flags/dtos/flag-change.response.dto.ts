import {
  flagChangePaginationMetaSchema,
  flagChangeResponseSchema,
  paginatedFlagChangesResponseSchema,
} from '@oppenheimer/api-contracts/feature-flags';
import { createZodDto } from 'nestjs-zod';

export class FlagChangeResponseDto extends createZodDto(flagChangeResponseSchema) {}

export class FlagChangePaginationMetaDto extends createZodDto(flagChangePaginationMetaSchema) {}

export class PaginatedFlagChangesResponseDto extends createZodDto(
  paginatedFlagChangesResponseSchema,
) {}
