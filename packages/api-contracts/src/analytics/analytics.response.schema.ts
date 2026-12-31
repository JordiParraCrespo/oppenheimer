import { ANALYTICS_SOURCES } from '@oppenheimer/shared';
import { calendarDateSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { analyticsRangeResponseSchema } from './analytics-range.response.schema.js';

/** The figures every row of Analytics carries. */
export const analyticsTotalsSchema = z
  .object({
    attendedSeconds: z.number().meta({
      description: 'Seconds the tab was in front, focused, with input within your idle threshold.',
    }),
    openSeconds: z.number().meta({ description: 'Seconds a session’s tab was in front.' }),
    tokens: z.number().meta({
      description:
        'Input plus output tokens the agents spent, and on the range’s totals the bots too (see `bySource`).',
    }),
    costUsd: z.number().nullable().optional().meta({
      description:
        'What those tokens would cost at API list prices, in US dollars; null when there were tokens and none of their models has a price.',
    }),
    unpricedTokens: z
      .number()
      .meta({ description: 'Input plus output tokens of models the price table has no row for.' }),
    fiveHourPercent: z.number().nullable().optional().meta({
      description:
        'Percentage points of a 5-hour plan window spent; null when no account behind the row reports its limits.',
    }),
    sevenDayPercent: z.number().nullable().optional().meta({
      description:
        'Percentage points of the weekly plan window spent; null when no account behind the row reports its limits.',
    }),
    toolCalls: z
      .number()
      .meta({ description: 'Tool calls the agents made, and on the range’s totals the bots’.' }),
  })
  .meta({ id: 'AnalyticsTotalsDto' });

/** One source's spend over the range, in the sessions' token convention. */
export const analyticsSourceFiguresSchema = z
  .object({
    tokens: z.number().meta({ description: 'Input plus output.' }),
    inputTokens: z.number().meta({ description: 'Fresh input: cache reads and writes are apart.' }),
    outputTokens: z.number(),
    cacheReadTokens: z.number(),
    cacheWriteTokens: z.number(),
    costUsd: z.number().nullable().optional().meta({
      description: 'At API list prices; null when there were tokens and none had a price.',
    }),
    unpricedTokens: z.number().meta({ description: 'Input plus output of models with no price.' }),
    messages: z.number().meta({
      description:
        'A session’s model responses, or a bot’s assistant messages in its chat: the two are not the same unit, so they are drawn apart.',
    }),
    toolCalls: z.number(),
    tokensByDay: z
      .array(z.number())
      .meta({ description: 'Input plus output per day, in the order of `days`.' }),
    costByDay: z.array(z.number()).meta({ description: 'Priced tokens only, per day.' }),
  })
  .meta({ id: 'AnalyticsSourceFiguresDto' });

/** The range's spend split by where it came from. */
export const analyticsBySourceSchema = z
  .object({
    sessions: analyticsSourceFiguresSchema.meta({ description: 'The agents in sessions.' }),
    bots: analyticsSourceFiguresSchema.nullable().optional().meta({
      description:
        'The bots, from their ledger; null when a project is picked, since bots have none.',
    }),
  })
  .meta({ id: 'AnalyticsBySourceDto' });

/** One source's part of a model's work. */
export const analyticsModelSourceSchema = z
  .object({
    tokens: z.number().meta({ description: 'Input plus output.' }),
    costUsd: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'At API list prices; null when none of its tokens has a price.' }),
    messages: z
      .number()
      .meta({ description: 'Model responses for sessions; assistant messages for bots.' }),
  })
  .meta({ id: 'AnalyticsModelSourceDto' });

/** A model's work split by source. */
export const analyticsModelSourcesSchema = z
  .object({
    sessions: analyticsModelSourceSchema,
    bots: analyticsModelSourceSchema,
  })
  .meta({ id: 'AnalyticsModelSourcesDto' });

/** One model's tokens. */
export const analyticsModelSchema = z
  .object({
    model: z.string().meta({ description: 'As the agent wrote it.', example: 'claude-opus-5-5' }),
    inputTokens: z.number().meta({ description: 'Input not read from the cache.' }),
    outputTokens: z.number(),
    cacheReadTokens: z.number(),
    cacheWriteTokens: z.number(),
    tokens: z.number().meta({ description: 'Input plus output.' }),
    tokensByDay: z
      .array(z.number())
      .meta({ description: 'Input plus output per day, in the order of `days`.' }),
    costByDay: z
      .array(z.number())
      .meta({ description: 'Priced tokens per day, in the order of `days`.' }),
    cacheHitByDay: z.array(z.number().nullable()).meta({
      description:
        'Cache reads as a share of all input (fresh, cache read and cache write) per day, 0 to 1; null on a day with no input.',
    }),
    messages: z.number().meta({
      description: 'Messages the model wrote in sessions; the bots’ are in `sources.bots`.',
    }),
    sessions: z.number().meta({ description: 'Sessions that used it.' }),
    agents: z
      .array(z.string())
      .meta({ description: 'The session agents that ran it.', example: ['claude-code'] }),
    bots: z.number().meta({ description: 'Bots that ran it.' }),
    sources: analyticsModelSourcesSchema,
    costUsd: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'At API list prices; null when the price table has no row for it.' }),
  })
  .meta({ id: 'AnalyticsModelDto' });

/** One tool's calls. */
export const analyticsToolSchema = z
  .object({
    source: z
      .enum(ANALYTICS_SOURCES)
      .meta({ description: 'Whose tool: an agent’s in a session, or a bot’s own.' }),
    tool: z.string().meta({
      description: 'As the agent calls it; an MCP tool keeps `mcp__server__tool`.',
      example: 'Bash',
    }),
    server: z.string().nullable().optional().meta({
      description: 'The MCP server of an MCP tool. Null for an agent’s own tools and every bot’s.',
    }),
    calls: z.number(),
    errors: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Calls whose result was an error; null when the agent did not say.' }),
    previousCalls: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Calls in the range before; null without `compare=true`.' }),
  })
  .meta({ id: 'AnalyticsToolDto' });

/** A person's analytics over a range. */
export const analyticsResponseSchema = analyticsRangeResponseSchema
  .extend({
    totals: analyticsTotalsSchema.meta({
      description:
        'Sessions and bots together; attended and open time and the plan’s share are the sessions’ alone.',
    }),
    bySource: analyticsBySourceSchema,
    botsLeftOut: z.boolean().meta({
      description:
        'Whether the bots were left out because a project is picked: a bot has no project.',
    }),
    openByDay: z.array(z.number()),
    attendedByDay: z.array(z.number()),
    tokensByDay: z.array(z.number()),
    costByDay: z.array(z.number()).meta({ description: 'Priced tokens only.' }),
    messagesByHour: z.array(z.number()).meta({
      description:
        "The sessions' messages by the clock hour they were written in: 24 entries, 0 to 23, in the range's timezone.",
    }),
    unpricedModels: z
      .array(z.string())
      .meta({ description: 'Models whose tokens have no price, for the price table to learn.' }),
    models: z.array(analyticsModelSchema).meta({ description: 'Most tokens first.' }),
    tools: z.array(analyticsToolSchema).meta({ description: 'Most calls first.' }),
    previous: analyticsTotalsSchema
      .nullable()
      .optional()
      .meta({ description: 'The range before; null without `compare=true`.' }),
    previousFrom: calendarDateSchema
      .nullable()
      .optional()
      .meta({ description: 'The first day of the range before; null without `compare=true`.' }),
    previousTo: calendarDateSchema
      .nullable()
      .optional()
      .meta({ description: 'The last day of the range before; null without `compare=true`.' }),
  })
  .meta({ id: 'AnalyticsResponseDto' });
