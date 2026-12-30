import { uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';
import { analyticsBreakdownMetaSchema } from './analytics-breakdown.response.schema.js';
import { sessionAnalyticsFiguresSchema } from './session-analytics.response.schema.js';

/** One row of the Sessions tab's table: a session's, a task's or a project's figures. */
export const sessionAnalyticsBreakdownRowSchema = sessionAnalyticsFiguresSchema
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
  .meta({ id: 'SessionAnalyticsBreakdownRowDto' });

export const sessionAnalyticsBreakdownResponseSchema = pageSchema(
  sessionAnalyticsBreakdownRowSchema,
  analyticsBreakdownMetaSchema,
).meta({ id: 'SessionAnalyticsBreakdownResponseDto' });
