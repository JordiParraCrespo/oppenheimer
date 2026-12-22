import { namedErrorClass } from '@oppenheimer/backend-core';
import { FeatureFlagErrors } from '../domain/feature-flags.errors';

const featureFlagErrorClass = (key: keyof typeof FeatureFlagErrors) =>
  namedErrorClass('FeatureFlag', key, FeatureFlagErrors[key]);

/**
 * The named classes of the `FeatureFlagErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const FeatureFlagUnknownFlagError = featureFlagErrorClass('UNKNOWN_FLAG');
export const FeatureFlagInvalidTargetingError = featureFlagErrorClass('INVALID_TARGETING');
export const FeatureFlagFeatureDisabledError = featureFlagErrorClass('FEATURE_DISABLED');
export const FeatureFlagSegmentNotFoundError = featureFlagErrorClass('SEGMENT_NOT_FOUND');
export const FeatureFlagSegmentKeyTakenError = featureFlagErrorClass('SEGMENT_KEY_TAKEN');
export const FeatureFlagSegmentInUseError = featureFlagErrorClass('SEGMENT_IN_USE');
export const FeatureFlagInvalidSegmentError = featureFlagErrorClass('INVALID_SEGMENT');
