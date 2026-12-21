import { listBotsQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindBotGroupsRequest extends createZodDto(listBotsQuerySchema) {}
