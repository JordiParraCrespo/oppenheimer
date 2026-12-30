import {
  authzCatalogResponseSchema,
  authzResourceGroupSchema,
  authzResourceSchema,
  authzRuleSchema,
  resourceActionSchema,
} from '@oppenheimer/api-contracts/authz';
import { createZodDto } from 'nestjs-zod';

export class ResourceActionDto extends createZodDto(resourceActionSchema) {}

export class AuthzResourceDto extends createZodDto(authzResourceSchema) {}

export class AuthzResourceGroupDto extends createZodDto(authzResourceGroupSchema) {}

export class AuthzRuleDto extends createZodDto(authzRuleSchema) {}

export class AuthzCatalogResponseDto extends createZodDto(authzCatalogResponseSchema) {}
