import {
  milestonePageMetaSchema,
  milestonePageResponseSchema,
  milestoneResponseSchema,
} from '@oppenheimer/api-contracts/tasks';
import { createZodDto } from 'nestjs-zod';

export class MilestoneResponseDto extends createZodDto(milestoneResponseSchema) {}

export class MilestonePageMetaDto extends createZodDto(milestonePageMetaSchema) {}

/** One page of the milestones, oldest first. */
export class MilestonePageResponseDto extends createZodDto(milestonePageResponseSchema) {}
