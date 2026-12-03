import { updateBotGroupChatSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class UpdateBotGroupChatRequest extends createZodDto(updateBotGroupChatSchema) {}
