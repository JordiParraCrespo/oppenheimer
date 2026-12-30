import {
  issuedRoutineWebhookResponseSchema,
  routineWebhookReceivedResponseSchema,
  routineWebhookResponseSchema,
} from '@oppenheimer/api-contracts/automations';
import { createZodDto } from 'nestjs-zod';

/** A routine's webhook as its Routines tab shows it: never the URL or the secret, which are shown once. */
export class RoutineWebhookResponseDto extends createZodDto(routineWebhookResponseSchema) {}

/** A URL just issued: the only time its token and signing secret are answered. */
export class IssuedRoutineWebhookResponseDto extends createZodDto(
  issuedRoutineWebhookResponseSchema,
) {}

/** What a POST to a routine's webhook made: a run, answered before the bot starts. */
export class RoutineWebhookReceivedResponseDto extends createZodDto(
  routineWebhookReceivedResponseSchema,
) {}
