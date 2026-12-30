import { pageSchema } from '../common/index.js';
import { analyticsBreakdownMetaSchema } from './analytics-breakdown.response.schema.js';
import { toolAnalyticsToolSchema } from './tool-analytics.response.schema.js';

export const toolAnalyticsBreakdownResponseSchema = pageSchema(
  toolAnalyticsToolSchema,
  analyticsBreakdownMetaSchema,
).meta({ id: 'ToolAnalyticsBreakdownResponseDto' });
