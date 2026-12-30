import {
  clientFeatureFlagsResponseSchema,
  featureFlagConfigResponseSchema,
  featureFlagResponseSchema,
  flagConditionSchema,
  flagEvaluationResponseSchema,
  flagRuleSchema,
  flagServeSchema,
  flagSplitArmSchema,
} from '@oppenheimer/api-contracts/feature-flags';
import { createZodDto } from 'nestjs-zod';

export class FlagConditionDto extends createZodDto(flagConditionSchema) {}

export class FlagSplitArmDto extends createZodDto(flagSplitArmSchema) {}

/** Exactly one of `value` or `split` is present. */
export class FlagServeDto extends createZodDto(flagServeSchema) {}

export class FlagRuleDto extends createZodDto(flagRuleSchema) {}

export class FeatureFlagConfigResponseDto extends createZodDto(featureFlagConfigResponseSchema) {}

/** A catalog flag, with its targeting on this deployment if any has been saved. */
export class FeatureFlagResponseDto extends createZodDto(featureFlagResponseSchema) {}

export class FlagEvaluationResponseDto extends createZodDto(flagEvaluationResponseSchema) {}

export class ClientFeatureFlagsResponseDto extends createZodDto(clientFeatureFlagsResponseSchema) {}
