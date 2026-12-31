import {
  ANALYTICS_SOURCES,
  TOOL_FAILURE_RATE_MIN_CALLS,
  TOOL_RANKED_ROWS,
} from '@oppenheimer/shared';
import { calendarDateSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** Calls, and how many failed. */
export const toolCallsSchema = z
  .object({
    calls: z.number(),
    errors: z.number().nullable().optional().meta({
      description: 'Calls whose result was an error; null when no agent behind them said.',
    }),
    measuredCalls: z.number().meta({
      description: 'Calls whose agent said whether they failed: what a failure rate divides by.',
    }),
  })
  .meta({ id: 'ToolCallsDto' });

/** The range's calls, split by source. */
export const toolCallsBySourceSchema = z
  .object({
    sessions: toolCallsSchema,
    bots: toolCallsSchema
      .nullable()
      .optional()
      .meta({ description: 'Null when a project is picked: a bot has no project.' }),
  })
  .meta({ id: 'ToolCallsBySourceDto' });

/** Calls per day, split by source. */
export const toolCallsByDaySchema = z
  .object({
    sessions: z.array(z.number()),
    bots: z.array(z.number()).nullable().optional().meta({
      description: 'The bots’ calls; null when a project is picked, since a bot has none.',
    }),
  })
  .meta({ id: 'ToolCallsByDayDto' });

/** The range's headline. */
export const toolAnalyticsTotalsSchema = toolCallsSchema
  .extend({
    tools: z.number().meta({ description: 'Tools called.' }),
    newTools: z
      .number()
      .meta({ description: 'Tools called in the range and not in the one before.' }),
    previousCalls: z.number().meta({ description: 'Calls in the range before.' }),
  })
  .meta({ id: 'ToolAnalyticsTotalsDto' });

/** One tool of one source. */
export const toolAnalyticsToolSchema = toolCallsSchema
  .extend({
    source: z
      .enum(ANALYTICS_SOURCES)
      .meta({ description: 'An agent’s tool in a session, or a bot’s own.' }),
    tool: z
      .string()
      .meta({ description: 'As called; an agent’s MCP tool keeps `mcp__server__tool`.' }),
    server: z.string().nullable().optional().meta({
      description:
        'The MCP server of an agent’s MCP tool; null for an agent’s own tools and every bot’s.',
    }),
    previousCalls: z
      .number()
      .meta({ description: 'Calls in the range before; 0 for a tool that appeared.' }),
  })
  .meta({ id: 'ToolAnalyticsToolDto' });

/** A tool ranked by how often it failed. */
export const toolAnalyticsFailingToolSchema = toolAnalyticsToolSchema
  .extend({
    rate: z.number().meta({
      description: 'Failures over the calls whose agent reported them, 0 to 1.',
      example: 0.25,
    }),
  })
  .meta({ id: 'ToolAnalyticsFailingToolDto' });

/** One MCP server's tools. */
export const toolAnalyticsServerSchema = toolCallsSchema
  .extend({
    server: z.string(),
    tools: z.number().meta({ description: 'Its tools called.' }),
    callsByDay: z.array(z.number()),
  })
  .meta({ id: 'ToolAnalyticsServerDto' });

/** The tools the agents and bots called over a range. */
export const toolAnalyticsResponseSchema = z
  .object({
    from: calendarDateSchema,
    to: calendarDateSchema,
    timeZone: z.string(),
    projectId: uuidSchema
      .nullable()
      .optional()
      .meta({ description: 'The project the read was narrowed to; null for every project.' }),
    previousFrom: calendarDateSchema.meta({ description: 'The range before starts here.' }),
    previousTo: calendarDateSchema,
    botsLeftOut: z
      .boolean()
      .meta({ description: 'Whether the bots were left out because a project is picked.' }),
    days: z.array(z.string()).meta({ description: 'Every day of the range, `YYYY-MM-DD`.' }),
    totals: toolAnalyticsTotalsSchema,
    bySource: toolCallsBySourceSchema,
    callsByDay: toolCallsByDaySchema,
    errorsByDay: z
      .array(z.number())
      .meta({ description: 'Reported failures per day, both sources.' }),
    grown: z.array(toolAnalyticsToolSchema).meta({
      description: `At most ${TOOL_RANKED_ROWS} tools whose calls grew most against the range before, a tool that appeared by all its calls. Every tool is \`GET /analytics/tools/breakdown\`.`,
    }),
    failing: z.array(toolAnalyticsFailingToolSchema).meta({
      description: `At most ${TOOL_RANKED_ROWS} tools by the share of their reported calls that failed, of those with at least ${TOOL_FAILURE_RATE_MIN_CALLS} reported calls and a failure.`,
    }),
    servers: z.array(toolAnalyticsServerSchema).meta({ description: 'Most calls first.' }),
  })
  .meta({ id: 'ToolAnalyticsResponseDto' });
