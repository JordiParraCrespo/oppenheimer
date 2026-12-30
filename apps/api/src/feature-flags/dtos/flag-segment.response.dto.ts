import {
  flagSegmentPageResponseSchema,
  flagSegmentResponseSchema,
} from '@oppenheimer/api-contracts/feature-flags';
import { createZodDto } from 'nestjs-zod';

export class FlagSegmentResponseDto extends createZodDto(flagSegmentResponseSchema) {}

/** One page of the flag segments, by key. */
export class FlagSegmentPageResponseDto extends createZodDto(flagSegmentPageResponseSchema) {}
