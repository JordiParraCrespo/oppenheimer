import { Injectable } from '@nestjs/common';
import {
  canGrant,
  type ResourceDefinition,
  type ResourceRegistry,
} from '@oppenheimer/backend-authz';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { Paginated, ResponseMapper } from '@oppenheimer/backend-ddd';
import type { AbilityContext, AppAbility } from '@oppenheimer/shared';
import type { AccessGrantEntity } from '../domain/access-grant.entity';
import {
  AccessGrantResponseDto,
  type PaginatedAccessGrantsResponseDto,
} from './access-grant.response.dto';
import type {
  AuthzCatalogResponseDto,
  AuthzResourceDto,
  AuthzRuleDto,
} from './authz-catalog.response.dto';

/** Registry declarations → the catalog wire shape. */
export function toResourceDto(resource: ResourceDefinition): AuthzResourceDto {
  return {
    subject: resource.subject,
    label: resource.label,
    group: resource.group,
    actions: resource.actions.map((action) => ({
      name: action.name,
      ...(action.label ? { label: action.label } : {}),
      ...(action.sensitive !== undefined ? { sensitive: action.sensitive } : {}),
    })),
    ...(resource.fields ? { fields: [...resource.fields] } : {}),
    scopes: [...resource.scopes],
    ...(resource.credentialScope ? { credentialScope: resource.credentialScope } : {}),
  };
}

export function toCatalogResponse(
  registry: ResourceRegistry,
  ability: AppAbility,
  context: AbilityContext = {},
): AuthzCatalogResponseDto {
  const groups = registry.byGroup().map((group) => ({
    group: group.group,
    resources: group.resources.map(toResourceDto),
  }));

  // The same containment rule the write path enforces, evaluated up front so
  // the role builder can disable what would be rejected rather than surfacing
  // the rejection after the fact. Known rules are unconditioned, and
  // containment respects conditions, so an actor holding only conditioned
  // rules (a tenant owner) gets an empty list: the rules they may grant must
  // carry their own organization condition, which this list cannot express.
  const grantable: AuthzRuleDto[] = registry
    .knownRules()
    .filter((rule) => canGrant(ability, [rule], context))
    .map((rule) => ({ action: rule.action, subject: rule.subject }));

  return { groups, grantable };
}

@Injectable()
export class AccessGrantResponseMapper
  implements ResponseMapper<AccessGrantEntity, AccessGrantResponseDto>
{
  toResponse(entity: AccessGrantEntity): AccessGrantResponseDto {
    const dto = new AccessGrantResponseDto();
    dto.id = entity.id;
    dto.organizationId = entity.organizationId;
    dto.principalType = entity.principalType;
    dto.principalId = entity.principalId;
    dto.resourceType = entity.resourceType;
    dto.resourceId = entity.resourceId;
    dto.grantedBy = entity.grantedBy;
    dto.expiresAt = entity.expiresAt?.toISOString() ?? null;
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
  }

  toPageResponse(page: Paginated<AccessGrantEntity>): PaginatedAccessGrantsResponseDto {
    return { data: page.data.map((row) => this.toResponse(row)), meta: toPageMeta(page) };
  }
}
