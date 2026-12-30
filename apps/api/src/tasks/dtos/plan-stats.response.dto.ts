import {
  planStatsModelTokensSchema,
  planStatsPeriodSchema,
  planStatsProjectSchema,
  planStatsResponseSchema,
  planStatsTotalsSchema,
} from '@oppenheimer/api-contracts/tasks';
import { createZodDto } from 'nestjs-zod';

/** One model's tokens over the period. */
export class PlanStatsModelTokensDto extends createZodDto(planStatsModelTokensSchema) {}

/** The headline numbers of one period. */
export class PlanStatsTotalsDto extends createZodDto(planStatsTotalsSchema) {}

/** The current period: its totals and its series per week. */
export class PlanStatsPeriodDto extends createZodDto(planStatsPeriodSchema) {}

/** One project's row in the table. */
export class PlanStatsProjectDto extends createZodDto(planStatsProjectSchema) {}

export class PlanStatsResponseDto extends createZodDto(planStatsResponseSchema) {}
