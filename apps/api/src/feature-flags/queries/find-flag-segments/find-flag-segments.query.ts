import { QueryBase } from '@oppenheimer/backend-ddd';
import type { FeatureFlagEntity } from '../../domain/feature-flag.entity';
import type { FlagSegmentEntity } from '../../domain/flag-segment.entity';

/** A segment and the flags whose rules target it. */
export interface FlagSegmentView {
  entity: FlagSegmentEntity;
  usedBy: string[];
}

/** Each segment with the flags whose rules target it. */
export function toSegmentViews(
  segments: readonly FlagSegmentEntity[],
  flags: readonly FeatureFlagEntity[],
): FlagSegmentView[] {
  return segments.map((entity) => ({
    entity,
    usedBy: flags
      .filter((flag) => flag.referencedSegments().includes(entity.key))
      .map((flag) => flag.key),
  }));
}

/** Every segment with the flags that use it — or just the one named by `key`. */
export class FindFlagSegmentsQuery extends QueryBase {
  readonly key?: string;

  constructor(key?: string) {
    super();
    this.key = key;
  }
}
