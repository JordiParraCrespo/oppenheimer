import { z } from 'zod';
import { pageSchema } from '../common/index.js';
import { workMilestoneSchema } from './work-analytics.response.schema.js';

/** Where the page is in the open milestones. */
export const workMilestonesMetaSchema = z
  .object({
    total: z
      .number()
      .meta({ description: 'Open milestones in all, across every page.', example: 23 }),
    page: z.number().meta({
      description: '1-based page answered; the last one when the one asked for is past the end.',
      example: 1,
    }),
    limit: z.number().meta({ description: 'Milestones per page.', example: 10 }),
    totalPages: z.number().meta({ example: 3 }),
  })
  .meta({ id: 'WorkMilestonesMetaDto' });

/** `GET /plan/analytics/milestones`: one page of the open milestones, late ones first. */
export const workMilestonesResponseSchema = pageSchema(
  workMilestoneSchema,
  workMilestonesMetaSchema,
).meta({ id: 'WorkMilestonesResponseDto' });
