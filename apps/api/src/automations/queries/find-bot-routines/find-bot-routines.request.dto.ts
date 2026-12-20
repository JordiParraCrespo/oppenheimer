import { listBotRoutinesQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindBotRoutinesRequest extends createZodDto(listBotRoutinesQuerySchema) {}
