import { findBotGroupChatLinesSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindBotGroupChatLinesRequest extends createZodDto(findBotGroupChatLinesSchema) {}
