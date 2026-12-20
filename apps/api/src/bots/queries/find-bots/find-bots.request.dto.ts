import { listBotsQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindBotsRequest extends createZodDto(listBotsQuerySchema) {}
