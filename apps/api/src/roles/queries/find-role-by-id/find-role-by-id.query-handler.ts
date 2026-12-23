import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import { RoleNotFoundError } from '../../application/role-errors.factory';
import type { RoleRepositoryPort } from '../../database/role.repository.port';
import type { RoleEntity } from '../../domain/role.entity';
import { ROLE_REPOSITORY } from '../../roles.di-tokens';
import { FindRoleByIdQuery } from './find-role-by-id.query';

@QueryHandler(FindRoleByIdQuery)
export class FindRoleByIdQueryHandler implements IQueryHandler<FindRoleByIdQuery, RoleEntity> {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepositoryPort,
  ) {}

  async execute(query: FindRoleByIdQuery): Promise<RoleEntity> {
    const found = await this.roleRepository.findOneById(query.roleId, query.organizationId);
    return requireFound(found, RoleNotFoundError);
  }
}
