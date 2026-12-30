import {
  automationFacetsSchema,
  automationListMetaSchema,
  automationPageResponseSchema,
  automationRunPageResponseSchema,
  automationStatusCountsSchema,
  botRoutinePageResponseSchema,
  routinePageResponseSchema,
} from '@oppenheimer/api-contracts/automations';
import { createZodDto } from 'nestjs-zod';

/** Where the page is in the list the filters keep. */
export class AutomationListMetaDto extends createZodDto(automationListMetaSchema) {}

/** What each status pill holds under the other filters. */
export class AutomationStatusCountsDto extends createZodDto(automationStatusCountsSchema) {}

/** What the filter row offers, read over every live row of the list, unfiltered. */
export class AutomationFacetsDto extends createZodDto(automationFacetsSchema) {}

/** `GET /automations`: one page of the session automations, oldest first. */
export class AutomationPageResponseDto extends createZodDto(automationPageResponseSchema) {}

/** `GET /automations/routines`: one page of every bot's routines, oldest first. */
export class RoutinePageResponseDto extends createZodDto(routinePageResponseSchema) {}

/** `GET /bots/{id}/routines`: one page of a bot's routines, oldest first. */
export class BotRoutinePageResponseDto extends createZodDto(botRoutinePageResponseSchema) {}

/** `GET /automation-runs`: one page of runs, newest first. */
export class AutomationRunPageResponseDto extends createZodDto(automationRunPageResponseSchema) {}
