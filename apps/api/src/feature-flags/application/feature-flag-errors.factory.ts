import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { FeatureFlagErrors } from '../domain/feature-flags.errors';

const { classes } = namedCatalogErrors('FeatureFlag', FeatureFlagErrors);

/**
 * The named classes of the `FeatureFlagErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const FeatureFlagUnknownFlagError = classes.UNKNOWN_FLAG;
export const FeatureFlagInvalidTargetingError = classes.INVALID_TARGETING;
export const FeatureFlagFeatureDisabledError = classes.FEATURE_DISABLED;
export const FeatureFlagSegmentNotFoundError = classes.SEGMENT_NOT_FOUND;
export const FeatureFlagSegmentKeyTakenError = classes.SEGMENT_KEY_TAKEN;
export const FeatureFlagSegmentInUseError = classes.SEGMENT_IN_USE;
export const FeatureFlagInvalidSegmentError = classes.INVALID_SEGMENT;
