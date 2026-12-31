import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { Paginated, ResponseMapper } from '@oppenheimer/backend-ddd';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import { userRoleCursor } from '../application/user-role-cursor.policy';
import type { RoleEntity } from '../domain/role.entity';
import type { PaginatedRolesResponseDto, UserRolePageResponseDto } from './role.response.dto';
import { RoleResponseDto } from './role.response.dto';

@Injectable()
export class RoleResponseMapper implements ResponseMapper<RoleEntity, RoleResponseDto> {
  toResponse(entity: RoleEntity): RoleResponseDto {
    const dto = new RoleResponseDto();
    dto.id = entity.id;
    dto.name = entity.name;
    dto.description = entity.description;
    dto.isSystem = entity.isSystem;
    dto.organizationId = entity.organizationId;
    dto.permissions = entity.permissions.map((permission) => ({ ...permission.toDefinition() }));
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  toPageResponse(page: ListPage<RoleEntity>, limit: number): UserRolePageResponseDto {
    return toListPageResponse(page, limit, userRoleCursor.encode, (row) => this.toResponse(row));
  }

  /** The numbered pages of `GET /roles`; {@link toPageResponse} is a user's roles, by cursor. */
  toNumberedPageResponse(page: Paginated<RoleEntity>): PaginatedRolesResponseDto {
    return { data: page.data.map((row) => this.toResponse(row)), meta: toPageMeta(page) };
  }
}
