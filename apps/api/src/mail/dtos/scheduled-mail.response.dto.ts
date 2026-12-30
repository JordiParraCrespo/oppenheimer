import {
  scheduledMailPageMetaSchema,
  scheduledMailPageResponseSchema,
  scheduledMailResponseSchema,
} from '@oppenheimer/api-contracts/mail';
import { createZodDto } from 'nestjs-zod';

/** A message a bot will send from the caller's Gmail at a time, still waiting. */
export class ScheduledMailResponseDto extends createZodDto(scheduledMailResponseSchema) {}

export class ScheduledMailPageMetaDto extends createZodDto(scheduledMailPageMetaSchema) {}

/** One page of the caller's scheduled mail, soonest first. */
export class ScheduledMailPageResponseDto extends createZodDto(scheduledMailPageResponseSchema) {}
