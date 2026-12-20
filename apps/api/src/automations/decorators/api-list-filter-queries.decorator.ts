import { applyDecorators } from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';
import {
  AUTOMATION_LIST_STATUSES,
  AUTOMATIONS_MAX_LIMIT,
  AUTOMATIONS_PAGE_SIZE,
  AUTOMATIONS_QUERY_MAX,
} from '@oppenheimer/shared';
import { TRIGGER_SOURCES } from '@oppenheimer/shared/automations';

/**
 * The filters and the page the automations and the routines lists share,
 * beside the one owner facet each has: a project, a bot.
 */
export function ApiListFilterQueries(owner: 'projectId' | 'botId', ownerDescription: string) {
  return applyDecorators(
    ApiQuery({ name: owner, required: false, type: String, description: ownerDescription }),
    ApiQuery({
      name: 'status',
      required: false,
      enum: AUTOMATION_LIST_STATUSES,
      description: '`active` is not paused. Default `all`',
    }),
    ApiQuery({
      name: 'trigger',
      required: false,
      enum: TRIGGER_SOURCES,
      description: 'Only the ones with a trigger of this source',
    }),
    ApiQuery({
      name: 'q',
      required: false,
      type: String,
      description: `Text in the name (or, for an automation, its project’s), case-insensitive; at most ${AUTOMATIONS_QUERY_MAX} characters`,
    }),
    ApiQuery({ name: 'page', required: false, type: Number, description: 'From 1' }),
    ApiQuery({
      name: 'limit',
      required: false,
      type: Number,
      description: `Default ${AUTOMATIONS_PAGE_SIZE}, at most ${AUTOMATIONS_MAX_LIMIT}`,
    }),
  );
}
