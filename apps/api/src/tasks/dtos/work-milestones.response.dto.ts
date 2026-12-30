import {
  workMilestonesMetaSchema,
  workMilestonesResponseSchema,
} from '@oppenheimer/api-contracts/tasks';
import { createZodDto } from 'nestjs-zod';

/** Where the page is in the open milestones. */
export class WorkMilestonesMetaDto extends createZodDto(workMilestonesMetaSchema) {}

/** `GET /plan/analytics/milestones`: one page of the open milestones, late ones first. */
export class WorkMilestonesResponseDto extends createZodDto(workMilestonesResponseSchema) {}
