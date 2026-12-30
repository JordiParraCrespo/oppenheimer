import {
  paginatedUsersResponseSchema,
  paginationMetaSchema,
} from '@oppenheimer/api-contracts/users';
import { createZodDto } from 'nestjs-zod';

/** Where the caller is in the result set. */
export class PaginationMetaDto extends createZodDto(paginationMetaSchema) {}

export class PaginatedUsersResponseDto extends createZodDto(paginatedUsersResponseSchema) {}
