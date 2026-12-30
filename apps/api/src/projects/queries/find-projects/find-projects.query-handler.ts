import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type {
  ProjectListPage,
  ProjectRepositoryPort,
} from '../../database/project.repository.port';
import { decodeProjectListCursor } from '../../domain/project-list-cursor.policy';
import { PROJECT_REPOSITORY } from '../../projects.di-tokens';
import { FindProjectsQuery } from './find-projects.query';

@QueryHandler(FindProjectsQuery)
export class FindProjectsQueryHandler implements IQueryHandler<FindProjectsQuery, ProjectListPage> {
  constructor(
    @Inject(PROJECT_REPOSITORY)
    private readonly projects: ProjectRepositoryPort,
  ) {}

  /** A cursor this list did not issue is a 400 before anything is read. */
  async execute(query: FindProjectsQuery): Promise<ProjectListPage> {
    const after = query.cursor ? decodeProjectListCursor(query.cursor) : undefined;
    return this.projects.findPage(query.scope, query.filter, query.limit, after);
  }
}
