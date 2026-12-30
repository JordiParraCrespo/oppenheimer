import {
  botRoutineResponseSchema,
  botRoutineRunResponseSchema,
} from '@oppenheimer/api-contracts/automations';
import { createZodDto } from 'nestjs-zod';

/**
 * One run of a routine as its card's history reads it: whether it ran, how its
 * turn ended for the person, and what became of the notices it sent, each its
 * own field. Nothing the event or the bot said is carried.
 */
export class BotRoutineRunResponseDto extends createZodDto(botRoutineRunResponseSchema) {}

/**
 * One of a bot's routines as its Routines tab reads it: what it is told, when
 * it runs, whether it is on, and how it last went.
 * Where and how it runs are its bot's, so it has no host, agent or project.
 */
export class BotRoutineResponseDto extends createZodDto(botRoutineResponseSchema) {}
