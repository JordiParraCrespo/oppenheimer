import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { ProjectListPage } from '../database/project.repository.port';
import type { ProjectEntity } from '../domain/project.entity';
import { encodeProjectListCursor } from '../domain/project-list-cursor.policy';
import {
  ProjectPageResponseDto,
  ProjectRepositoryResponseDto,
  ProjectResponseDto,
} from './project.response.dto';

@Injectable()
export class ProjectResponseMapper implements ResponseMapper<ProjectEntity, ProjectResponseDto> {
  toResponse(entity: ProjectEntity): ProjectResponseDto {
    const dto = new ProjectResponseDto();
    dto.id = entity.id;
    dto.organizationId = entity.organizationId;
    dto.name = entity.name;
    dto.slug = entity.slug;
    dto.repositories = entity.repositories.map((repository) => {
      const item = new ProjectRepositoryResponseDto();
      item.installationId = repository.installationId;
      item.githubRepoId = repository.githubRepoId;
      item.repositoryFullName = repository.repositoryFullName;
      item.baseBranch = repository.baseBranch;
      item.isDefault = repository.isDefault;
      return item;
    });
    dto.defaultHostId = entity.defaultHostId;
    dto.defaultAgent = entity.defaultAgent;
    dto.isUnassigned = entity.isUnassigned;
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  toPageResponse(page: ProjectListPage, limit: number): ProjectPageResponseDto {
    const dto = new ProjectPageResponseDto();
    dto.data = page.items.map((project) => this.toResponse(project));
    dto.meta = {
      total: page.total,
      limit,
      nextCursor: page.next ? encodeProjectListCursor(page.next) : null,
    };
    return dto;
  }
}
