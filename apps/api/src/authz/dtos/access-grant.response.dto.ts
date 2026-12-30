import {
  accessGrantPaginationMetaSchema,
  accessGrantResponseSchema,
  paginatedAccessGrantsResponseSchema,
} from '@oppenheimer/api-contracts/authz';
import { createZodDto } from 'nestjs-zod';

export class AccessGrantResponseDto extends createZodDto(accessGrantResponseSchema) {}

export class AccessGrantPaginationMetaDto extends createZodDto(accessGrantPaginationMetaSchema) {}

export class PaginatedAccessGrantsResponseDto extends createZodDto(
  paginatedAccessGrantsResponseSchema,
) {}
