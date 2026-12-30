import {
  automationRunResponseSchema,
  automationSettingsResponseSchema,
  runCauseResponseSchema,
  runHistoryDayResponseSchema,
  runHistoryResponseSchema,
  runStatusCountsResponseSchema,
  runTurnResponseSchema,
  triggerPreviewMatchResponseSchema,
  triggerPreviewResponseSchema,
} from '@oppenheimer/api-contracts/automations';
import { createZodDto } from 'nestjs-zod';

export class RunCauseResponseDto extends createZodDto(runCauseResponseSchema) {}

export class RunTurnResponseDto extends createZodDto(runTurnResponseSchema) {}

export class AutomationRunResponseDto extends createZodDto(automationRunResponseSchema) {}

export class RunStatusCountsResponseDto extends createZodDto(runStatusCountsResponseSchema) {}

export class RunHistoryDayResponseDto extends createZodDto(runHistoryDayResponseSchema) {}

export class RunHistoryResponseDto extends createZodDto(runHistoryResponseSchema) {}

export class TriggerPreviewMatchResponseDto extends createZodDto(
  triggerPreviewMatchResponseSchema,
) {}

export class TriggerPreviewResponseDto extends createZodDto(triggerPreviewResponseSchema) {}

export class AutomationSettingsResponseDto extends createZodDto(automationSettingsResponseSchema) {}
