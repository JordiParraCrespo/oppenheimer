import {
  paginatedRolesResponseSchema,
  rolePaginationMetaSchema,
  roleResponseSchema,
  userRolePageResponseSchema,
} from '@oppenheimer/api-contracts/roles';
import { createZodDto } from 'nestjs-zod';

export class RoleResponseDto extends createZodDto(roleResponseSchema) {}

export class RolePaginationMetaDto extends createZodDto(rolePaginationMetaSchema) {}

export class PaginatedRolesResponseDto extends createZodDto(paginatedRolesResponseSchema) {}

/** One page of the roles a person holds, by name. */
export class UserRolePageResponseDto extends createZodDto(userRolePageResponseSchema) {}
