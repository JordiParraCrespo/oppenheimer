import {
  permissionCatalogResponseSchema,
  permissionGroupSchema,
  scopeLevelSchema,
  scopeLevelsSchema,
  scopePolicySchema,
} from '@oppenheimer/api-contracts/api-tokens';
import { createZodDto } from 'nestjs-zod';

/**
 * A CASL rule backing a permission level. A user may only grant the level if
 * their own ability satisfies at least one of these.
 */
export class ScopePolicyDto extends createZodDto(scopePolicySchema) {}

/** One access level (Read or Edit) of a permission group. */
export class ScopeLevelDto extends createZodDto(scopeLevelSchema) {}

/** The two levels every permission group offers. Edit implies Read. */
export class ScopeLevelsDto extends createZodDto(scopeLevelsSchema) {}

/** A resource a credential can be scoped to, with its Read and Edit levels. */
export class PermissionGroupDto extends createZodDto(permissionGroupSchema) {}

/**
 * The permission catalog plus the subset the caller may actually grant. The
 * catalog itself is static and also available from `@oppenheimer/shared`; what only
 * the server can answer is `grantable`, which depends on the caller's roles.
 */
export class PermissionCatalogResponseDto extends createZodDto(permissionCatalogResponseSchema) {}
