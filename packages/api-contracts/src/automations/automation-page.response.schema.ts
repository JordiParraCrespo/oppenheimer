import { TRIGGER_SOURCES } from '@oppenheimer/shared/automations';
import { uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';
import { automationResponseSchema } from './automation.response.schema.js';
import {
  automationRunResponseSchema,
  runStatusCountsResponseSchema,
} from './automation-run.response.schema.js';
import { botRoutineResponseSchema } from './bot-routine.response.schema.js';

/** Where the page is in the list the filters keep. */
export const automationListMetaSchema = z
  .object({
    total: z
      .number()
      .meta({ description: 'Rows the filters keep, status included, across every page.' }),
    page: z.number().meta({ description: '1-based page answered.', example: 1 }),
    limit: z.number().meta({ description: 'Rows per page.', example: 25 }),
    totalPages: z.number().meta({ example: 2 }),
  })
  .meta({ id: 'AutomationListMetaDto' });

/** What each status pill holds under the other filters. */
export const automationStatusCountsSchema = z
  .object({
    all: z.number(),
    active: z.number().meta({ description: 'Not paused: their triggers fire.' }),
    paused: z.number(),
  })
  .meta({ id: 'AutomationStatusCountsDto' });

/** What the filter row offers, read over every live row of the list, unfiltered. */
export const automationFacetsSchema = z
  .object({
    owners: z.array(uuidSchema).meta({
      description: 'The projects (automations) or bots (routines) some live row belongs to.',
    }),
    sources: z
      .array(z.enum(TRIGGER_SOURCES))
      .meta({ description: 'The trigger sources some live row uses, in the catalog’s order.' }),
  })
  .meta({ id: 'AutomationFacetsDto' });

/** `GET /automations`: one page of the session automations, oldest first. */
export const automationPageResponseSchema = pageSchema(
  automationResponseSchema,
  automationListMetaSchema,
)
  .extend({
    counts: automationStatusCountsSchema,
    facets: automationFacetsSchema,
  })
  .meta({ id: 'AutomationPageResponseDto' });

/** `GET /automations/routines`: one page of every bot's routines, oldest first. */
export const routinePageResponseSchema = pageSchema(
  botRoutineResponseSchema,
  automationListMetaSchema,
)
  .extend({
    counts: automationStatusCountsSchema,
    facets: automationFacetsSchema,
  })
  .meta({ id: 'RoutinePageResponseDto' });

/** `GET /bots/{id}/routines`: one page of a bot's routines, oldest first. */
export const botRoutinePageResponseSchema = pageSchema(
  botRoutineResponseSchema,
  automationListMetaSchema,
).meta({ id: 'BotRoutinePageResponseDto' });

/** `GET /automation-runs`: one page of runs, newest first. */
export const automationRunPageResponseSchema = pageSchema(
  automationRunResponseSchema,
  automationListMetaSchema,
)
  .extend({
    counts: runStatusCountsResponseSchema.meta({
      description: 'Per status tab, under the same facets but not the status filter.',
    }),
  })
  .meta({ id: 'AutomationRunPageResponseDto' });
