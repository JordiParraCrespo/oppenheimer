import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { flagSegmentCursor } from '../../application/flag-segment-cursor.policy';
import type { FeatureFlagRepositoryPort } from '../../database/feature-flag.repository.port';
import type { FlagSegmentRepositoryPort } from '../../database/flag-segment.repository.port';
import { FEATURE_FLAG_REPOSITORY, FLAG_SEGMENT_REPOSITORY } from '../../feature-flags.di-tokens';
import {
  type FlagSegmentView,
  toSegmentViews,
} from '../find-flag-segments/find-flag-segments.query';
import { FindFlagSegmentsPageQuery } from './find-flag-segments-page.query';

/** One page of the segments. The flags are read whole: they are the catalog the code declares. */
@QueryHandler(FindFlagSegmentsPageQuery)
export class FindFlagSegmentsPageQueryHandler
  implements IQueryHandler<FindFlagSegmentsPageQuery, ListPage<FlagSegmentView>>
{
  constructor(
    @Inject(FLAG_SEGMENT_REPOSITORY) private readonly segments: FlagSegmentRepositoryPort,
    @Inject(FEATURE_FLAG_REPOSITORY) private readonly flags: FeatureFlagRepositoryPort,
  ) {}

  async execute({ page }: FindFlagSegmentsPageQuery): Promise<ListPage<FlagSegmentView>> {
    const [found, flags] = await Promise.all([
      this.segments.findPage(listPageRequestOf(page, flagSegmentCursor)),
      this.flags.findAll(),
    ]);
    return { ...found, items: toSegmentViews(found.items, flags) };
  }
}
