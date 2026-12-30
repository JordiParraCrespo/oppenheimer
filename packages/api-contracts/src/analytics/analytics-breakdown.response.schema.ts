import { uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';
import { analyticsTotalsSchema } from './analytics.response.schema.js';

/** One row of a breakdown: a session's, a task's or a project's figures. */
export const analyticsBreakdownRowSchema = analyticsTotalsSchema
  .extend({
    id: uuidSchema.meta({ description: 'The session, task or project.' }),
    name: z.string().nullable().optional().meta({
      description: "A session's name or a task's title; null for a project, which clients name.",
    }),
    projectId: uuidSchema.nullable().optional().meta({
      description: 'The project a session or a project row is; null for a task, which spans them.',
    }),
    sessions: z.number().meta({ description: 'Sessions counted; 1 for a session.' }),
  })
  .meta({ id: 'AnalyticsBreakdownRowDto' });

/** Where the page is in the breakdown. */
export const analyticsBreakdownMetaSchema = z
  .object({
    total: z
      .number()
      .meta({ description: 'Rows in the whole breakdown, across all pages.', example: 59 }),
    page: z.number().meta({
      description: '1-based page answered; the last one when the one asked for is past the end.',
      example: 1,
    }),
    limit: z.number().meta({ description: 'Rows per page.', example: 10 }),
    totalPages: z.number().meta({ example: 6 }),
  })
  .meta({ id: 'AnalyticsBreakdownMetaDto' });

export const analyticsBreakdownResponseSchema = pageSchema(
  analyticsBreakdownRowSchema,
  analyticsBreakdownMetaSchema,
).meta({ id: 'AnalyticsBreakdownResponseDto' });
