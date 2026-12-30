import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type {
  MilestoneListPage,
  MilestoneRepositoryPort,
} from '../../database/milestone.repository.port';
import { decodeMilestoneListCursor } from '../../domain/milestone-list-cursor.policy';
import { MILESTONE_REPOSITORY } from '../../tasks.di-tokens';
import { FindMilestonesQuery } from './find-milestones.query';

@QueryHandler(FindMilestonesQuery)
export class FindMilestonesQueryHandler
  implements IQueryHandler<FindMilestonesQuery, MilestoneListPage>
{
  constructor(
    @Inject(MILESTONE_REPOSITORY)
    private readonly milestones: MilestoneRepositoryPort,
  ) {}

  /** A cursor this list did not issue is a 400 before anything is read. */
  async execute(query: FindMilestonesQuery): Promise<MilestoneListPage> {
    const after = query.cursor ? decodeMilestoneListCursor(query.cursor) : undefined;
    return this.milestones.findPage(query.scope, query.filter, query.limit, after);
  }
}
