import {
  automationRepositoryResponseSchema,
  automationResponseSchema,
  automationRevisionResponseSchema,
  automationRunSummaryResponseSchema,
  automationTriggerResponseSchema,
  gmailTrackResponseSchema,
  scheduleResponseSchema,
  triggerFilterResponseSchema,
} from '@oppenheimer/api-contracts/automations';
import { createZodDto } from 'nestjs-zod';

export class AutomationRepositoryResponseDto extends createZodDto(
  automationRepositoryResponseSchema,
) {}

export class AutomationRevisionResponseDto extends createZodDto(automationRevisionResponseSchema) {}

export class TriggerFilterResponseDto extends createZodDto(triggerFilterResponseSchema) {}

export class GmailTrackResponseDto extends createZodDto(gmailTrackResponseSchema) {}

export class ScheduleResponseDto extends createZodDto(scheduleResponseSchema) {}

export class AutomationTriggerResponseDto extends createZodDto(automationTriggerResponseSchema) {}

export class AutomationRunSummaryResponseDto extends createZodDto(
  automationRunSummaryResponseSchema,
) {}

export class AutomationResponseDto extends createZodDto(automationResponseSchema) {}
