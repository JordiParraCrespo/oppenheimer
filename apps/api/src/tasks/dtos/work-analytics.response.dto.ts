import {
  workAnalyticsResponseSchema,
  workCostPerCompletedSchema,
  workDurationSchema,
  workMilestoneSchema,
  workOnTimeSchema,
  workRowSchema,
  workStageWeekSchema,
  workTilesSchema,
  workTodoDaySchema,
} from '@oppenheimer/api-contracts/tasks';
import { createZodDto } from 'nestjs-zod';

/** A duration's median and 75th percentile, in hours; null when nothing was measured. */
export class WorkDurationDto extends createZodDto(workDurationSchema) {}

export class WorkOnTimeDto extends createZodDto(workOnTimeSchema) {}

export class WorkCostPerCompletedDto extends createZodDto(workCostPerCompletedSchema) {}

export class WorkStageWeekDto extends createZodDto(workStageWeekSchema) {}

export class WorkMilestoneDto extends createZodDto(workMilestoneSchema) {}

export class WorkTodoDayDto extends createZodDto(workTodoDaySchema) {}

/** One project's or milestone's row of the table. */
export class WorkRowDto extends createZodDto(workRowSchema) {}

export class WorkTilesDto extends createZodDto(workTilesSchema) {}

/** `GET /plan/analytics`: Analytics' Work tab over a range. */
export class WorkAnalyticsResponseDto extends createZodDto(workAnalyticsResponseSchema) {}
