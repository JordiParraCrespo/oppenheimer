import { saveBotMemorySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class SaveBotMemoryRequest extends createZodDto(saveBotMemorySchema) {}
