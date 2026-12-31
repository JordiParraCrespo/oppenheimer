import { QueryBase } from '@oppenheimer/backend-ddd';
import type { FeatureFlagKey } from '@oppenheimer/shared/feature-flags';
import type { FeatureFlagEntity } from '../../domain/feature-flag.entity';

/** A catalog flag and its saved targeting, if any. */
export interface FeatureFlagView {
  key: FeatureFlagKey;
  entity: FeatureFlagEntity | undefined;
  /** When the flag was read, which says whether it is past its expiry. */
  readAt: Date;
}

export class FindFeatureFlagsQuery extends QueryBase {}
