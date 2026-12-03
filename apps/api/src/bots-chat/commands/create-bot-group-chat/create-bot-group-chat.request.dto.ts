import { createBotGroupChatSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class CreateBotGroupChatRequest extends createZodDto(createBotGroupChatSchema) {}
